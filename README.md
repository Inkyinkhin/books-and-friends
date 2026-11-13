# Books & Friends

A warm, responsive reading room built with React, TypeScript, and Vite. Based on [PROJECT_SPEC.md](./PROJECT_SPEC.md).

## Run locally

Use Node.js 22.12+ (Node 24 recommended).

```sh
npm ci
npm run dev
```

Open the local URL Vite prints, normally `http://127.0.0.1:5173`.

This workspace already has the supplied Supabase URL and publishable key in the ignored `.env.local` file. For another checkout, copy `.env.example` to `.env.local` and fill in both values before starting Vite. Restart Vite after changing environment variables.

## What is implemented

- Responsive My reading room page backed by the authenticated user's Supabase sessions, plus a separate demo directory and sample reading rooms.
- Database-backed single-book session creation with public/private selection, a review step, and confirmation from the authenticated user's Supabase session list.
- Cover-color selection using the existing olive, peach, blue, rose, lavender, and sand styles. The chosen style is saved through `p_cover_style`; account cards render the returned `cover_style` without changing the established cover design.
- Real session cards show book title, author, chapter totals, visibility, and saved progress. Loading, empty, error/retry, refresh, and completion filters are included. Own-member progress editing is connected to Supabase.
- Saved cards link to `#/reading-room/<session-uuid>`, with native keyboard navigation and a full-card focus indicator. The real detail page reuses the reading-room design and reads saved book details, chapter progress, and active participants through existing RLS. Public discovery, joining, and confirmed leaving are connected; private invitation sharing/joining are connected; real flat discussion, own-comment editing, and confirmed deletion are connected.
- Real public session discovery, metadata previews, Joined status, cursor pagination, and joining through the existing Supabase RPC.
- Confirmed leaving from saved rooms, preserving progress for rejoining.
- Real reusable private invitation sharing, authenticated previews, and joining through the existing protected RPCs.
- Separate demo public joining and private invitation previews.
- One flat discussion, plain-text comments, own-comment editing and deletion.
- Multiple distinct emoji reactions per real discussion comment, with aggregate counts, own selections, and safe add/remove retries.
- Leaving and rejoining, with progress and existing contributions preserved.
- Local preview persistence, validation, pagination, empty/error states, and action feedback.
- Accessible native dialogs, form labels, progress values, keyboard focus indicators, skip navigation, and reduced-motion styles.
- Supabase sign-in, registration, confirmation handling, password reset/recovery, display-name updates, and sign-out.
- Locally bundled fonts and original SVG/CSS illustrations. Verified mappings are preferred, with automatic Open Library title-and-author lookup for other displayed books and generated-cover fallbacks. See [cover sources and verification](./BOOK_COVERS.md).

Search, notifications, nested replies, and extra host permissions are intentionally excluded.

## Frontend phase and data boundaries

**My reading room** uses `list_reading_sessions` with `p_scope: 'mine'`. It displays only the signed-in member's active sessions, including sessions created by other members that the user has joined. The list reloads after creation, a successful progress save, joining, leaving, and through the refresh button. All pages are fetched using the server's timestamp/ID cursor so filters and counts use the complete list.

**Supabase Auth and Create Reading Session remain connected.** The Create Session form confirms the exact saved session ID, then refreshes My reading room and resets the book filter so the new book is visible. See [Create Session testing instructions](./CREATE_SESSION_TEST.md) and [Chrome reading-room verification](./READING_ROOM_TEST.md).

The **Demo library** navigation item opens `#/demo`, containing the existing sample books and local activities. Demo exploration (`#/demo-explore`), progress updates, discussion, joining/leaving, and invitation UI remain device-local. Samples are never uploaded or merged into account results, including when the real list is empty or fails to load. Saved cards open their own real detail route, never the demo's editing/discussion controls.

Real reading-room details verify the signed-in user and active membership before reading the selected book. Participants and their available display names/progress come from `session_memberships` joined to `profiles`. Missing names use a neutral fallback. The conversation panel reads real session comments, with author/time, post/edit/delete, pagination, and refresh; no demo comments or sample progress are inserted. See [the Iney/Mina discussion checklist](./DISCUSSION_TEST.md). Opening and refreshing details use SELECTs; saving your bookmark calls the existing `update_reading_progress` RPC. An unavailable or inaccessible room shows a generic access state, and stale responses cannot replace a different room or account's view.

Six sample books remain stored under `books-and-friends:preview:v1` in local storage. Account session lists are held separately in memory, hidden immediately on account changes, and cleared on sign-out. Late requests from an earlier account or refresh cannot overwrite the current view.

The database migration and setup instructions are in [SUPABASE_SETUP.md](./SUPABASE_SETUP.md). The user has reported applying/verifying that migration and successfully testing the authenticated list RPC. This feature uses those existing functions without schema, policy, or Supabase client configuration changes. Demo books are not uploaded automatically.

Private account sessions are returned only through the existing authenticated database operations and authorization rules. Demo private invitation links still resolve only against this browser's sample data and do not invite someone on another device. Real private invitation UI, discussion, and emoji reactions are connected. Public joining and participant leaving are connected.

To reset the sample reading room, remove that local-storage entry using your browser's developer tools and reload. Do not clear other storage if you want to keep your Supabase login.

## Supabase Auth configuration

For confirmation and password-reset links, allow the development origin in **Authentication → URL Configuration → Redirect URLs** in the Supabase dashboard. If you use both `http://127.0.0.1:5173` and `http://localhost:5173`, allow both. Add the final hosted origin when deploying.

The app requests account creation only when someone submits the registration form. Email delivery, verification requirements, password policies, and rate limits depend on the project's existing Supabase settings. No test user was created and no authentication emails were sent during implementation.

The `VITE_SUPABASE_PUBLISHABLE_KEY` is a browser-facing publishable key. Never put a service-role or secret key in a `VITE_` variable. Session creation relies on the installed migration's protected operations and database authorization.

## Commands and verification

```sh
npm run test          # Frontend and local database tests
npm run test:db       # Run the migration, access policies, and RPC tests locally
npm run typecheck     # Strict TypeScript checks
npm run build         # Type checks and production bundle in dist/
npm run preview       # Serve the production bundle locally
npm run format:check  # Check source formatting
npm run format        # Format source files
```

Automated tests cover chapter bounds, session creation, join/leave/rejoin behavior, private preview visibility, comment ownership, retry deduplication, multiple emoji, local persistence, corrupted-data recovery, and the Supabase account forms.

Creation tests cover authentication, exact RPC arguments, loading states, duplicate-submit prevention, database errors, exact-ID confirmation, pagination, account changes, and retrying confirmation without creating a duplicate. An interrupted create request is treated as uncertain rather than automatically repeated, because the current creation RPC has no idempotency argument.

Reading-room tests cover real-card rendering, chapter progress, filters, empty/error/loading states, refresh after creation, demo separation, cursor pagination, signed-out behavior, and discarding stale responses after refresh or account changes.

DOM tests use jsdom and mock Supabase calls; they do not verify live email delivery, real account credentials, native dialog focus trapping, or visual layout. The in-app browser was unavailable during implementation, so screenshot and device-width visual checks remain to be done.

## Source layout

```text
src/
  App.tsx                      Navigation, reading dashboard, application shell
  components/
    AuthDialog.tsx             Supabase account forms
    SessionCard.tsx            Reading/discovery cards
    MyReadingRoom.tsx          Account-only library, filters, and request states
    SavedSessionDetail.tsx     Real book, editable own progress, and participants
    SessionDetail.tsx          Discussion, participant list, progress summary
    SessionDialogs.tsx         Create, progress, and invitation dialogs
    ui.tsx                    Shared covers, avatars, dialogs, progress bars
  lib/
    model.ts                   Typed data, demo seeds, validation, domain rules
    readingSessions.ts         Authenticated creation, account lists, and confirmation
    readingRoom.ts             Membership-gated detail reads and own-progress RPC
    useReadingRoom.ts          Detail loading, access/error states, and stale-request protection
    useMyReadingSessions.ts    Account-scoped list loading and refresh state
    supabase.ts                Supabase client configured from environment
    useWorkspace.ts            Device-local preview loading and persistence
  main.tsx                     React entry and locally bundled fonts
  styles.css                   Visual system and responsive layouts
```

Hash routes allow static hosting without a route rewrite. `#/home` is the real account library and `#/reading-room/:uuid` is a real saved-session detail page. `#/explore` is the real authenticated public directory; `#/invitation/:token` is the real private invitation preview/join route. `#/demo`, `#/demo-explore`, `#/room/:id`, and `#/invite/:token` host demo features only. Supabase authentication fragments are left to its SDK, including password-recovery events.

## Next backend phase

Account session listing, creation, saved detail pages, and own-member progress updates are implemented. See [the staged implementation plan](./IMPLEMENTATION_PLAN.md) and [progress verification guide](./PROGRESS_TEST.md). Public discovery and membership are now connected; see [the Chrome membership guide](./PUBLIC_SESSIONS_TEST.md). Private invitations are connected too; see [the Mina/Iney invitation guide](./PRIVATE_INVITATIONS_TEST.md). Real discussion is now connected; see [DISCUSSION_TEST.md](./DISCUSSION_TEST.md). Emoji reactions are connected; see [REACTIONS_TEST.md](./REACTIONS_TEST.md) for the Iney/Mia Rose verification guide. The SQL already includes the required protected operations. Auth display-name metadata continues to synchronize into `profiles` through the existing database trigger.

The account list uses the authenticated identity; demo activities still use their fixed sample reader. Verify cross-user and private-session behavior against the hosted backend as each remaining feature is connected.

## Documentation consulted

- [React application setup](https://react.dev/learn/creating-a-react-app)
- [Vite getting started](https://vite.dev/guide/)
- [Supabase Auth with React](https://supabase.com/docs/guides/auth/quickstarts/react)
- [Supabase password-based authentication](https://supabase.com/docs/guides/auth/passwords)
- [Supabase authentication state changes](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)

Real progress saves verify the current authenticated identity and send only the session UUID and chapter count. The backend determines the member from Auth. The dialog retains failed edits, prevents repeat submissions while pending, and confirms success before updating the bookmark and your participant row. Account cards and filters then refresh from Supabase. See [PROGRESS_TEST.md](./PROGRESS_TEST.md).

Private creation opens the saved room and offers a copyable link in its confirmation. Any active private participant can retrieve the reusable link using **Invite a friend**. Invitation tokens stay in transient controls or the intentional URL fragment, never application storage or logs. Sign-in preserves the current invitation; if email verification opens another tab, return to the original link. See [PRIVATE_INVITATIONS_TEST.md](./PRIVATE_INVITATIONS_TEST.md) for limits and manual checks.

Own-account **Edit profile** loads the saved profile, allows display-name updates, and refreshes current-user names/initials across the room. It clears stale editor state on account switches and verifies the update against the original account. Display names remain nonunique; the current backend does not support usernames. See [profile diagnosis and two-account checks](./PROFILE_TEST.md). No photo, email-change, or new password functionality is added.
