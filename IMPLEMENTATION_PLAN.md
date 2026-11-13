# Books & Friends — V1 implementation and verification status

Source of truth for scope: [PROJECT_SPEC.md](./PROJECT_SPEC.md). Implementation map: [ARCHITECTURE.md](./ARCHITECTURE.md). Setup/run commands: [README.md](./README.md). Submission findings: [V1_AUDIT.md](./V1_AUDIT.md).

**Current authorized work: final documentation and repository audit only.** V1 Milestones 1–5 and the cover/profile enhancements are implemented. No additional feature, redesign, database change, hosted-data edit, or GitHub push is authorized by this audit.

## Evidence and completion conventions

Status reviewed November 13, 2026 against current working-tree source and the owner's report: **core V1 main workflows have been manually tested, including mobile layouts at 400px**. Earlier messages specifically confirmed saved progress after refresh, public joining/persistence, private access controls, real covers, discussion CRUD, and Edit profile main workflows. The current report covers core functionality collectively; it does not supply a result for every checklist item, account pair, browser, or failure case.

“Implemented” means connected in source and covered by appropriate automated tests. “Owner-reported manual verification” records the user's testing, not an assistant browser session. Neither means exhaustive release certification. The assistant did not sign in to hosted accounts or modify hosted records during this audit. Named accounts in test guides are manual testing examples; automated identities are isolated synthetic fixtures.

This document replaces the obsolete sequential “implement now,” “Milestone 5 unstarted,” and disconnected-real-discussion statements. Milestone numbers are retained; later audit/release activities are not new product features.

## Current milestone status

| Milestone / enhancement                             | Implementation status                            | Verification and remaining boundary                                                                                                                                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foundation: Auth, schema, own library and creation  | Implemented                                      | Owner previously applied/verified migration and list RPC; main flows reported tested. Registration confirmation/reset email delivery on final production origin remains environment-specific.                                                           |
| 1. Reading progress updates                         | Implemented                                      | Owner explicitly confirmed saved progress persists after Chrome refresh. Automated bounds/own-user/error/stale-response tests exist; simultaneous leave/write and production-scale behavior are not certified.                                          |
| 2. Public discovery, joining, leaving               | Implemented                                      | Real public metadata, membership status, joins, confirmed leave and own-library refresh. Main joining/persistence workflows owner-verified. Full rate-limit/network/concurrency matrix remains unchecked live.                                          |
| 3. Private invitations                              | Implemented                                      | Real share/preview/join and membership gating; owner reports multi-user/private access testing. Clipboard denial, email callbacks in another tab, expiration/revocation expectations and concurrent access changes require the documented limits below. |
| Participant integration                             | Implemented as part of saved rooms               | Real authorized names/progress, explicit FK relationships, internal keyset pagination. Large participant sets and account-deletion fallbacks are automated/source-covered, not certified live at scale.                                                 |
| Automatic book covers (before M4)                   | Implemented                                      | Owner reported real covers working; curated source records and selected images were checked previously. Conservative catalog ambiguities retain generated covers. Failure injection and current catalog/CORS behavior are not fully owner-certified.    |
| 4. Real discussion comments                         | Implemented                                      | Real chronological comments and own CRUD; main workflows owner-verified. Retry failures, >20-comment pagination, concurrent edits and live permission-revocation timing remain targeted checks.                                                         |
| Edit profile (before M5)                            | Implemented for display name                     | Main workflows owner-verified. No username backend support. Cross-tab/login race, lost-response confirmation and deployed Auth HTTP/CORS/trigger edge cases remain targeted checks.                                                                     |
| 5. Emoji reactions                                  | Implemented                                      | Six emoji, multiple selections, totals, own selection, desired-state writes and safe retry. Owner's latest core-workflow verification is recorded; exact Iney/Mia Rose failure/concurrency checklist results were not individually supplied.            |
| Post-login navigation fix                           | Implemented                                      | Normal login/Home, account replacement, invitation continuation and deep-link restoration have automated regressions. Dedicated Iney-to-Jules Chrome retest is not individually documented by the broad core-flow report.                               |
| 6. Final UI/UX, responsiveness, accessibility audit | Partially verified; no further redesign in scope | Owner tested 400px mobile layouts. Keyboard/native dialog/screen-reader checks, tablet/desktop matrix, other browsers and full contrast review are not exhaustively certified.                                                                          |
| 7. Multi-user end-to-end / release verification     | Partially verified                               | Owner reports core multi-user workflows tested. Production host/origin/email setup, complete edge-case checklist and submission artifacts remain release steps.                                                                                         |

## Delivery decisions and actual behavior

### Foundation, creation, and progress

- `supabase.ts` uses the supplied environment URL/publishable key with persisted Auth, token refresh, and URL-session detection. Application data is not seeded or uploaded from the demo.
- My reading room calls `list_reading_sessions('mine')` and follows 50-row timestamp/UUID cursor pages to load all active memberships before filters/counts. Explore fetches public-only 12-record pages separately.
- Create validates title/author/1–1,000 chapters/visibility and one of six cover styles, calls the existing atomic RPC, then confirms the returned UUID through the own-session list. Public creation refreshes/returns to Home; private creation opens its saved room and offers invitation controls. The confirmation dialog displays the saved book and a Done action; public sessions can then be opened from their library card. No automatic duplicate-create retry is used after an uncertain response.
- Progress sends only session UUID and completed chapters. The backend derives the member and validates bounds. Confirmed saves update the own bar/participant snapshot and reload the own library. Failed edits retain their chosen value.
- Real rooms check own active membership before scoped details and profiles; participant reads use 100-row keyset pages. Explicit FK hints avoid ambiguous PostgREST profile embeds. Stale account/room requests cannot replace the current view.

### Public membership and private invitations

- Public discovery shows title, author, creator, total chapters, participant count and own membership. Joining is idempotent, leaving is confirmed, and rejoining restores stored progress. Nonmembers get public metadata, not full discussion/progress.
- Any active private participant can retrieve the reusable invitation via `get_session_invitation`; signed-in visitors preview with `preview_invitation` and join with `join_reading_session`. Unavailable links/direct unauthorized URLs use generic errors. Private sessions remain absent from public Explore.
- Private tokens stay in intentional fragments/transient controls, not application storage/logs. Same-tab login continues the invitation. Email verification/recovery opened in another tab requires returning to the link; no cross-tab invitation restoration is implemented.
- Existing `bookclub_private` storage retains raw reusable tokens and hashes under restricted access, not application-layer encryption. Tokens do not expire and cannot be rotated/revoked through V1 UI. No backend objects were changed during the later feature implementations or this audit.

### Automatic covers and matching diagnosis

- `bookCovers.ts` / `useBookCover.ts` feed shared `Cover` across real lists, previews, details and the separate demo. Curated edition mappings are preferred; other books use exact normalized title/single-author matching plus conservative work identity checks. The sole reviewed initials alias requires Montgomery authority OL39485A.
- Repeated results for one work can be deduplicated, but different unresolved work IDs, conflicting edition/author/cover evidence, adaptations, or missing artwork retain generated covers. Anne of Green Gables and Little Women had successful catalog responses but ambiguous work identities; no popularity-based or forced override was added. Alice's source association was checked previously; the current Chrome image URL was not independently inspected by the assistant.
- Metadata cache: up to 256 entries; one-day matches, one-hour misses, five-minute failures. Failed-image cache: up to 256 URLs/five minutes. Unique searches are serialized at least 1.1 seconds apart with eight-second timeout and a one-minute cooldown on 429/503. Same-book requests deduplicate. No persistent metadata cache or automatic polling/retry loop exists; revisit/remount after expiry or reload to retry.
- Cover lookup never blocks/repeats creation or writes Supabase data. Private-book title/author can be sent externally once authorized for display, without account/session IDs or credentials. Generated art remains during lookup/image loading or failures, with preserved image proportions. See [BOOK_COVERS.md](./BOOK_COVERS.md).

### Discussion and reactions

- `discussion.ts`, `useDiscussion.ts`, `SavedDiscussion.tsx` load real authorized comments with explicit author FK, latest 20 initially and exclusive timestamp/UUID older-page cursors. Render plain text chronologically with author/time and edited indicator. Preserve failed drafts, confirm own deletion, and enforce own controls again through the existing RPC/RLS backend.
- `post_comment` uses an in-memory client request UUID for unchanged retries; edit/delete use their verified existing signatures. Successful writes and follow-up read failures remain separate. Unsaved drafts/retry UUIDs do not survive reload/unmount; concurrent edits follow last-successful-write behavior.
- `reactions.ts`, `useCommentReactions.ts`, `CommentReactions.tsx` provide six supported emojis, aggregate totals and own highlights. Scoped reads batch 20 displayed comment IDs and paginate reactors by 200 rows. The table's `(comment_id, user_id, emoji)` key supports multiple distinct selections without duplicates; `set_comment_reaction(p_comment_id, p_emoji, p_active)` derives the actor, requires active membership, and idempotently inserts/removes only that user's desired selection.
- Reaction writes verify/pin the original actor token. Counts change after acknowledgment then re-fetch; failed/uncertain writes preserve old UI and same-intent retry. A confirmed write with failed count refresh offers a read retry without reversing the saved reaction. Access denial hides discussion content; obsolete responses are ignored. No reaction/comment realtime subscriptions exist.

### Profile identity and post-login fix

- The former editor could retain stale draft/email state when identity changed; a mutable shared Auth session could target a new account with an old draft. The account-keyed editor, verified captured token, own-profile reads and guarded callbacks now prevent that path. No hosted corruption was asserted or modified.
- Display names synchronize from Auth metadata through the existing profile trigger keyed by UUID. Confirmed own names/initials update navigation, participants and existing comment labels; other viewers refresh. Names remain nonunique; no username, photo, email-change or new password-change feature is claimed.
- The navigation bug retained the previous room hash after user changes because Auth only replaced identity and sign-in only closed the dialog. Explicit successful login now goes Home; account replacement does too. Sign-out clears saved-room routes. Restored deep links, same-user refresh events, recovery, and intentional invitation continuation are preserved. Public browsing on sign-out remains unchanged.

## Verification record and remaining edge cases

The post-login delivery baseline was **388 tests across 29 files**, passing TypeScript, formatting and production build. Current audit recheck results are recorded in [V1_AUDIT.md](./V1_AUDIT.md); the earlier Milestone 5 count of 382 is historical, not today's total.

Frontend tests use jsdom/mocked network boundaries. Database tests run the unchanged SQL/RLS/RPCs in isolated PGlite with synthetic Auth identities. Tests do not create hosted users, send email, or demonstrate deployed PostgREST/CORS/SMTP behavior. Existing detailed guides remain useful checklists, not assertions that every manual case passed:

- [Progress](./PROGRESS_TEST.md), [public membership](./PUBLIC_SESSIONS_TEST.md), [private invitations](./PRIVATE_INVITATIONS_TEST.md).
- [Discussion](./DISCUSSION_TEST.md), [reactions](./REACTIONS_TEST.md), [profile identity](./PROFILE_TEST.md), [covers](./BOOK_COVERS.md).
- [Creation](./CREATE_SESSION_TEST.md), [room data](./READING_ROOM_TEST.md), [initial connection](./CONNECTION_TEST.md).

Outstanding targeted verification: Iney-to-Jules login retest; production registration/confirmation/reset and redirects; blocked/lost RPC responses and retry confirmation; token expiry and shared-session cross-tab changes; nonmember reads/writes against hosted grants; private access after leave/rejoin; large comment/participant/reaction datasets; concurrent edits and membership changes; API/image failure and ambiguity fallback; clipboard denial; keyboard/native dialogs/screen readers; device/browser widths beyond the reported 400px checks. Do not infer that all are required new features or known defects: they are limits of the available verification evidence.

## Submission handoff

No additional product milestone is started. Review/commit the existing navigation fix and its currently untracked regression test together with the audited docs; do not omit the test. The repository audit found no tracked ignored files or credential-pattern matches in tracked files/reachable history. `.env.local` and generated output remain ignored. No remote or CI workflow is currently configured; no commit, push, dependency install, schema migration or hosted-data operation was performed by this documentation audit. See V1_AUDIT for conditional submission blockers and next steps.
