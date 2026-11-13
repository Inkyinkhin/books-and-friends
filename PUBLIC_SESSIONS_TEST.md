# Milestone 2 — Public discovery, joining, and leaving

Explore sessions (`#/explore`) now uses authenticated `list_reading_sessions` with `p_scope: 'public'`. It requests 12 sessions at a time, newest first, with timestamp/UUID cursor pagination. Cards show real book details, creator, chapter total, active reader count, and your Joined/Open to join status. A preview includes the creation date and limited metadata; full participant progress is fetched only when you open a joined room.

Joining calls `join_reading_session` with only `p_session_id`. The backend derives the member from Auth and makes repeated joins safe. The UI prevents repeated clicks while a request is pending. Success refreshes My reading room, opens the existing UUID detail route, and shows confirmation. Already-joined sessions open without another join RPC.

Leaving uses `leave_reading_session` after confirmation. It returns to My reading room, refreshes the account list, and removes the detail view. Existing SQL marks membership inactive and preserves progress/contributions. Any participant, including the creator, may leave. Leaving a private room is supported, but its confirmation explains that rejoining needs a valid invitation; invitation handling remains Milestone 3.

No migrations, schema or RLS changes, account recreation, hosted seeds, or new dependencies are needed. Demo data remains device-local under `#/demo`, with example discovery under `#/demo-explore`. Search and notifications remain absent.

## Chrome verification

1. Run `npm run dev` and open the URL printed by Vite. Sign in using an existing account.
2. Click **Explore sessions** in the main navigation. Check the title, author, creator, chapter count, participant count, cover, and membership label against known public Supabase sessions. Private sessions must not appear, even if you belong to them. Demo-only books must not appear unless an actual public record independently exists for that book.
3. Click a book title or **Meet your next read**. Check the limited preview and creation date. Before joining, there should be no participant progress or discussion content. Press Tab and Enter to verify keyboard access.
4. Select a session you have not joined and click **Join session**. Expect a pending state, then the real reading room and a confirmation. A first membership starts at zero chapters; rejoining restores previous progress.
5. Open **My reading room**. The newly joined book should appear. Reload Chrome; the book should remain. Return to Explore: it should say **Joined**, and its preview should offer **Open reading room** without another join request.
6. In the room, optionally record some progress. Click **Leave session**, cancel once to verify nothing changes, then confirm leaving. Expect confirmation and a return to My reading room with the book removed. Reload the old room URL: expect the generic unavailable/access state.
7. Return to Explore. Check that the book is **Open to join** and its reader count has decreased. Rejoin and confirm your prior progress is restored. Repeating leave/rejoin must not create multiple memberships for this user/session.
8. In DevTools → Network, inspect `list_reading_sessions`, `join_reading_session`, and `leave_reading_session`. Expect the public list scope and session UUID only for writes; there should be no client-supplied member ID, direct table writes, invitation token, or demo insertion. Join returns the session UUID. Leave is a void RPC and may return an empty body/null with a successful status. Do not share authorization headers or tokens.
9. If there are more than 12 public sessions, click **Show more sessions**. Check that existing cards remain and more records appear. If fewer exist, leave this check as untested; do not seed hosted demo records just to test pagination.
10. Temporarily block the list RPC in DevTools and refresh Explore. Expect an error and **Try again**, with no demo fallback. Unblock and retry. Block join/leave separately: expect an inline error, retained preview/confirmation, and no false success or navigation. If a response is lost after a write commits, refresh to check membership before retrying. Repeated joins are safe at the database layer.
11. Throttle a join, then sign out or navigate elsewhere before it completes. A late result should not reopen the old account's room. An already-authorized in-flight request can still complete for its original user. Sign back in to check its actual result.
12. Test desktop, tablet, and phone widths: cards should reflow; the preview should stack on phones; modal controls, navigation, and focus indicators should remain usable. Check that no search or notification controls were added.

## Existing multi-user accounts

Use existing credentials privately in separate Chrome profiles for Iney, Mina (`mina@example.com`), Julies (`jules@example.com`), and Ari (`ari@example.com`). Do not recreate these users, reset passwords, or invent their UUIDs.

- With Iney's existing public session, join as Mina. Refresh Explore and the room in both profiles; verify counts and Mina's membership.
- Use Julies to join twice through normal repeat visits. Verify one active membership and unchanged saved progress. An already-joined preview should open directly.
- Have Ari join, save progress, leave, and rejoin. Check removal from My reading room and restored progress.
- Verify each account's personal library and progress remain independent. Refresh another participant's room to see updated participant counts; there is no realtime subscription.
- Verify an existing private session never appears in Explore. Do not create or redeem private invitation links as part of this milestone.

These actions intentionally change membership/progress for the signed-in test user; existing sessions, progress rows, and contributions are retained.

## Automated evidence and limits

`npm run test` includes service argument/authentication/response-validation tests; discovery, join, leave, retry, keyboard, and account-change DOM tests; cursor/pagination/stale-response hook tests; existing progress/demo/authentication regressions; and local PGlite database tests for public/private boundaries, duplicate membership prevention, creator/member leaving, content denial after leaving, and restored progress.

Frontend tests mock Supabase transport. Database tests execute the unchanged migration against isolated synthetic fixture users. They do not contact the hosted project or represent the named accounts. Live Chrome, named-account, network, and responsive visual verification remain manual. Milestone 3 is not implemented.
