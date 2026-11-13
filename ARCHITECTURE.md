# Books & Friends V1 architecture

This describes the source inspected in the November 13, 2026 documentation audit. It is an implementation map, not evidence of a hosted security penetration test.

## Frontend composition

React 19, strict TypeScript, and Vite provide a single client-rendered application. `main.tsx` mounts `App.tsx` and imports bundled fonts. `styles.css` provides the shared cozy visual design, responsive rules, focus states, and reduced-motion handling. There is no additional router, global state library, backend server, or new dependency for covers/reactions.

| Layer                 | Files                                                                                                                         | Responsibility                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Shell and hash routes | `src/App.tsx`                                                                                                                 | Auth lifecycle, navigation, account-scoped identity, dialogs, library refresh callbacks               |
| Library/discovery     | `MyReadingRoom.tsx`, `PublicSessions.tsx`, `SessionCard.tsx`                                                                  | Real account/public lists, cards, previews, joining, async states                                     |
| Real room             | `SavedSessionDetail.tsx`, `SessionDialogs.tsx`, `LeaveSavedSessionDialog.tsx`                                                 | Saved details, own progress, participants, creation/confirmation and leaving                          |
| Private invitations   | `PrivateInvitationLink.tsx`, `PrivateInvitationPage.tsx`                                                                      | Authorized retrieval/copy, authenticated preview and redemption                                       |
| Conversation          | `SavedDiscussion.tsx`, `CommentReactions.tsx`                                                                                 | Comment CRUD, own controls, reactions and feedback                                                    |
| Accounts              | `AuthDialog.tsx`, `EditProfileDialog.tsx`                                                                                     | Email/password flows, own profile and initials                                                        |
| Shared UI             | `components/ui.tsx`                                                                                                           | `Cover`, avatars, progress bars, dialogs, empty states                                                |
| Real data access      | `lib/readingSessions.ts`, `readingRoom.ts`, `invitations.ts`, `discussion.ts`, `reactions.ts`, `profile.ts`                   | Identity checks, scoped queries, exact RPC signatures, response/error validation                      |
| React state           | `useMyReadingSessions`, `usePublicReadingSessions`, `useReadingRoom`, `useDiscussion`, `useCommentReactions`, `useOwnProfile` | Per-view loading, refresh, confirmed results, stale-request isolation                                 |
| Covers                | `lib/bookCovers.ts`, `useBookCover.ts`                                                                                        | Curated editions, conservative automatic matching, request queue and caches                           |
| Separate demo         | `lib/model.ts`, `useWorkspace.ts`, `SessionDetail.tsx`                                                                        | Fixed sample identity and device-local data; never uploads seeds or substitutes them for real records |

## Authentication and identity

`lib/supabase.ts` creates one Supabase JS client from the two `VITE_SUPABASE_*` variables. Missing configuration yields a null client and unavailable account operations. Auth enables `persistSession`, `autoRefreshToken`, and `detectSessionInUrl`. This SDK-managed session persistence is separate from demo storage; the app does not deliberately persist discussion content or invitation credentials.

`App.tsx` restores a session and subscribes to Auth events. A later Auth event wins over an earlier pending restoration response. Normal explicit successful sign-in goes to `#/home`; switching accounts through an Auth event also returns Home. Signing out from a real room clears that route. Same-account token refresh/profile events and restored deep links do not reset navigation. `#/invitation/:token` is the only intentional sign-in continuation, and no generic remembered return URL is stored. Recovery events open the recovery form. A verification callback in another tab does not automatically restore the invitation; the user reopens the original link.

Data hooks check account/room IDs before exposing stored results and ignore superseded responses. Discussions/editors are keyed by user/session where appropriate. These prevent stale UI state; the backend remains authoritative for access. Two tabs at the same origin share the persisted Supabase login. Display names and initials can coincide and must never be used as identifiers.

Profiles are read from `profiles` by UUID. Own display-name editing validates 1–50 Unicode characters and sends only Auth display-name metadata to the existing `/auth/v1/user` endpoint, with the original verified token pinned to that request. The existing profile-sync trigger updates that UUID's profile. Reaction writes similarly pin their verified actor token. This is not a guarantee that every other RPC service has identical token-pinning mechanics: all mutation actors are derived/authorized by the backend, with existing frontend identity checks. No direct profile-table writes or username feature exists. Other viewers refresh to see a changed name; own visible names use confirmed canonical profile data.

## Supabase reads and mutations

All real app reads/actions require authentication. Public discovery means visible to signed-in users; it does not expose the discussion or participant progress to nonmembers.

| Flow                  | Backend operation                                                                         | Frontend behavior                                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Own library           | `list_reading_sessions(p_scope: 'mine')`                                                  | Fetches 50-row cursor pages until complete; active memberships only                                                                                                            |
| Explore               | `list_reading_sessions(p_scope: 'public')`                                                | 12-record cursor pages, public metadata and own join status                                                                                                                    |
| Create                | `create_reading_session` with title/author/chapters/visibility/cover style                | Atomic session/creator membership, exact UUID confirmation via own list; public creation returns Home, private creation opens saved room with link controls after confirmation |
| Join/leave            | `join_reading_session`, `leave_reading_session`                                           | Checked returned result, duplicate locks, confirmed leaving, library refresh; retained progress on rejoining                                                                   |
| Private preview/share | `preview_invitation`, `get_session_invitation`                                            | Authenticated limited preview and active-participant token retrieval; rejected links use generic unavailable states                                                            |
| Real room             | Own active membership, `reading_sessions`, active `session_memberships` and profile joins | Scoped UUID reads; participants fetched in 100-row keyset pages                                                                                                                |
| Progress              | `update_reading_progress`                                                                 | Only session UUID and chapter count supplied; apply confirmed own value and refresh account list                                                                               |
| Comments              | RLS-protected `comments` SELECT; `post_comment`, `edit_comment`, `delete_comment`         | Latest 20 initially, timestamp/UUID cursor for older history, chronological display; stable request UUID for unchanged post retries while mounted                              |
| Reactions             | RLS-protected `comment_reactions` SELECT; `set_comment_reaction`                          | Displayed IDs batched by 20, all reactors in 200-row keyset pages; aggregate totals and own selections; explicit desired boolean avoids retry toggles                          |

PostgREST embeds name the actual FK constraints: `reading_sessions_created_by_fkey`, `session_memberships_user_id_fkey`, `comments_author_id_fkey`, and `comment_reactions_comment_id_fkey`. Keep those hints aligned with the existing migration; generic `profiles(...)` embeds can be ambiguous.

Writes block duplicate pending submissions and display confirmed success separately from reload errors. Reactions update after acknowledgment, not optimistically; uncertain writes retain prior UI state and offer idempotent same-intent retry or a read refresh. Creation has no idempotency input, so an uncertain response requires checking saved sessions before another deliberate create. Comment retries use the client UUID only while the component is alive; reload loses that retry identity. Concurrent pagination is not a database snapshot, and concurrent comment edits are last-successful-write wins.

There are **no realtime subscriptions**. Discussion/reaction data reload on entry, explicit discussion refresh/pagination, and relevant successful changes. Progress, names, and participants are snapshots until their refresh path runs; already-rendered content cannot be remotely retracted after access is revoked, although subsequent reads/writes are denied.

## Authorization boundary

The checked-in migration defines five public application tables: `profiles`, `reading_sessions`, `session_memberships`, `comments`, `comment_reactions`. `bookclub_private` holds invitation credentials, request-limit rows, migration metadata, and helper functions. It must never be exposed through the Data API. Clients have permitted SELECTs and eleven checked public RPCs, not direct application-table writes.

- Public metadata is readable by authenticated users; private metadata requires active membership except for validated invitation previews.
- Participant progress, comments, and reactions require active membership (`left_at is null`). Profiles expose names only for own identity/authorized attribution; no public email directory exists.
- Checked mutations derive the user from `auth.uid()`. Own progress, author-only comment changes, and own reaction changes are enforced by the existing backend, not just hidden controls.
- Composite keys prevent duplicate memberships and repeated identical emoji selections. Multiple distinct emoji are supported. SQL validates bounds, request IDs, emoji, and per-user rate limits.
- Leaving retains saved progress/comments/reactions but revokes future content access. Rejoining restores progress; private rejoining requires an invitation. Deleting a comment cascades to its reactions.
- Creator attribution grants no extra moderation or session-editing powers. Session setup is fixed.
- Private invitations are reusable/nonexpiring, with no V1 rotation/revocation. The private table stores the raw reusable token and its hash; this is access-controlled storage, **not application-layer encryption**. Tokens are not in public list payloads. Their fragments/clipboard can still be shared; avoid recording them in analytics or diagnostic screenshots.

RLS tests execute the unchanged migration locally with synthetic users. They are not proof of every hosted Data API grant, Auth configuration, or concurrent production scenario. Setup verification and manual access checks remain part of deployment handoff.

## Automatic book covers

Shared `Cover` renders generated art immediately using the saved six-style palette. It prefers three verified title/author edition mappings (Atomic Habits, The Little Prince, Philosopher's Stone), then uses Open Library Search for other displayed books. Both title and a single author must match after normalization; reviewed Montgomery aliases additionally require author authority `OL39485A`. Duplicate rows for one work can be accepted when evidence agrees; unresolved distinct works, conflicting editions/covers, coauthors/adaptations, or missing artwork retain fallback. It never guesses from popularity alone. Sessions store neither a cover URL nor an ISBN/edition choice.

Requests examine at most ten catalog results. In-memory caches are bounded to 256 books (one-day matches, one-hour misses, five-minute failures) and 256 failed images (five-minute suppression). Same-book requests share a promise; searches are serialized at least 1.1 seconds apart, time out at eight seconds, and enter a one-minute cooldown on 429/503. There are no automatic retry loops or full-library prefetches. Expired misses require a revisit/remount; full reload clears app caches. Browser HTTP image caching is independent.

Only book title/author and minimum lookup parameters go to Open Library, including authorized private books. Fetches omit credentials/referrers; images use no-referrer, lazy loading and `object-fit: contain`. Missing/failed/tiny images retain generated art. Creation never waits for lookup or submits again because of it. The footer links to Open Library; artwork is hotlinked, not rehosted, and API availability is not a copyright license. See [BOOK_COVERS.md](./BOOK_COVERS.md) for edition provenance, catalog ambiguity evidence, and failure tests. Per-tab pacing is not a shared-IP/global rate limiter.

## Build and test boundaries

The committed npm lockfile and `.env.example` support fresh checkout setup. Vitest uses jsdom for frontend interactions and PGlite for local PostgreSQL/RLS/RPC tests; Auth/HTTP boundaries use synthetic fixtures/mocks. The suite does not create hosted accounts or call hosted services. See README for exact commands and V1_AUDIT for current results and limitations. Static deployment assumes the origin root with public config supplied at build time; no production host or CI workflow is included.
