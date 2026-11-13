# Verify My reading room in Chrome

My reading room now shows real Supabase sessions for the signed-in account. It preserves the book-card design and displays book title, author, total/completed chapters, visibility, and chapter-based progress. No database schema or security policies were changed.

## 1. Check your existing books

1. Run `npm run dev` and open Vite's URL in Chrome, normally `http://127.0.0.1:5173`.
2. Sign in with the same account that created **Atomic Habits** and **The Little Prince**. Keep using the same origin; `localhost` and `127.0.0.1` have separate browser logins.
3. Select **My reading room** in the sidebar. While the request runs, expect **Loading your reading sessions…**.
4. Expect cards for your active account sessions, including those two books if their memberships remain active. Compare their author, chapter count, and public/private badge with Supabase.
5. Check the progress labels and bars. A newly created session starts at zero completed chapters; a sample book's demo progress does not carry over. For example, five completed chapters out of twenty displays 25%.
6. Reload Chrome. The same books should load again from Supabase. The circular-arrow **Refresh sessions** button also reloads the list without reloading the page.

**All books**, **In progress**, and **Finished** use saved chapter counts. In progress includes books with zero completed chapters. Finished means completed chapters equal the total. Six cards appear initially; **Show more sessions** reveals more. The backend list is read in cursor pages of 50 so all book counts and filters cover the complete result.

Real cards now show **Open reading room**. The title is a native link with its clickable area extended over the card. It opens the saved session's UUID route; it does not open a demo reading room. Own-progress updates and confirmed leaving are connected on the real detail page. Real comment posting/editing/deletion are now connected; see [DISCUSSION_TEST.md](./DISCUSSION_TEST.md). Private-session invitation sharing is connected; follow [the invitation checklist](./PRIVATE_INVITATIONS_TEST.md). See [progress verification](./PROGRESS_TEST.md) and [public discovery/membership verification](./PUBLIC_SESSIONS_TEST.md).

## Open a saved reading room

1. Click the cover, title, footer, or another area of your **Atomic Habits** card. Expect a URL ending in `#/reading-room/<its-Supabase-UUID>`.
2. Check the header's title, author, cover color, visibility, chapter total, and available creator attribution. Compare the UUID with `reading_sessions.id` in Supabase.
3. Check **Your bookmark** against your active membership's `completed_chapters`. A new membership's zero progress should remain zero, even if the demo copy of the same book has different progress.
4. Check **Reading together**. It shows active participants' available display names and saved progress, not the demo's sample readers. Only the current member is marked “(you).” If a name is unavailable, the page uses “Reader” instead of inventing one. No email addresses are fetched or shown.
5. The conversation area now loads real comments and provides **Share thought** after membership and discussion loading succeed. **Invite a friend** is enabled for private-session participants. **Update progress** is connected; follow [the progress checklist](./PROGRESS_TEST.md). No mutation is attempted merely by opening or refreshing the room.
6. Select **Refresh reading room** to re-read the saved values. Reload Chrome while on the UUID URL to verify direct-link access after session restoration.
7. Test both **Back to my reading room** and Chrome's Back button. Open **The Little Prince** and verify that its distinct UUID loads its own data.

For keyboard access, return to the library and use **Tab** to focus a book link. Expect a visible outline around its card. Press **Enter** to open the room; focus moves to the main content. The ordinary link also supports opening in another tab.

### Inspect detail requests in Chrome

In DevTools → Network → Fetch/XHR, filter by `session_memberships` or `reading_sessions`:

- The first membership read checks the selected `session_id`, authenticated `user_id`, and `left_at=is.null` before reading book details.
- The book read filters `reading_sessions.id` by the URL UUID and uses `creator:profiles!reading_sessions_created_by_fkey(display_name)` to select the creator relationship explicitly.
- The participant read filters the same session and active memberships, uses `profile:profiles!session_memberships_user_id_fkey(display_name)`, and orders by `user_id`. Groups exceeding 100 active members use a user-ID cursor for additional pages; the UI initially displays ten readers.
- The saved progress values in the response should match the rendered bars. There are no detail-page reads from local demo storage, session-scoped comment reads, and no INSERT/UPDATE/DELETE or mutation-RPC calls merely from opening the page. Saving progress explicitly calls `update_reading_progress`.

Existing RLS applies to every request. An inaccessible private session may produce an empty membership result with HTTP 200 rather than a 403; the app still treats it as unauthorized. A public book's metadata being readable does not grant entry to the full reading room: active membership is required.

If you previously saw **“Could not embed because more than one relationship was found”**, reload the updated app and open the saved room again. In Network, check that the decoded `select` query parameter contains the explicit `!reading_sessions_created_by_fkey` and `!session_memberships_user_id_fkey` hints above. The requests should succeed with HTTP 200 instead of a `PGRST201` ambiguity response. No migration rerun, schema-cache reset, policy change, or data change is required for this frontend fix.

To check access handling, sign out while on a saved room URL: its book and progress should disappear and a sign-in prompt should appear. An authenticated account without active membership should see **This reading room isn’t available.** without the book's details. A nonexistent or invalid UUID uses the same generic access state. Do not change policies or add memberships merely to make this check pass.

For loading/error recovery, throttle the connection or temporarily block the detail's `reading_sessions` request, then use **Refresh reading room**. Expect a loading state followed by a request error with **Try again**. Unblock the URL and retry. Neither loading nor error states substitute demo books, readers, progress, or comments.

## 2. Inspect the Supabase request

1. Open Chrome DevTools with **⌘⌥I** on macOS or **F12 / Ctrl+Shift+I** on Windows/Linux.
2. Open **Network**, select **Fetch/XHR**, and filter by `list_reading_sessions`.
3. Select **Refresh sessions** in the app.
4. Inspect the request payload. The first page should contain:

```json
{ "p_scope": "mine", "p_limit": 50 }
```

5. Expect an HTTP 200 response containing your account's session summaries. Each card uses that row's `book_title`, `book_author`, `total_chapters`, `visibility`, `completed_chapters`, and `cover_style`.
6. For additional server pages, both `p_before_created_at` and `p_before_id` are supplied from the preceding page's last row.

The existing Supabase client automatically includes the authenticated session's access token. The code verifies the user before loading; it does not supply an arbitrary member ID to the RPC or use a service-role key. Dev mode may show an extra initial read because React checks effect cleanup; only the current request's result is allowed to update the page.

If a book exists in the Table Editor but is absent here, check that the signed-in account has an active `session_memberships` row for it (`left_at` is null). The `mine` scope returns memberships, not every database book. It includes joined sessions created by another member. Supabase's administrative Table Editor can see rows that the current web user cannot.

Do not share Authorization headers or raw browser session storage when reporting errors. The response status, error message, and redacted request payload are enough to investigate.

## 3. Verify refresh after creation

1. Optionally select **Finished** first to test filter reset.
2. Create a session with a distinctive title using the existing form.
3. Wait for the success dialog, then select **Done**.
4. Expect My reading room to show the new card under **All books** without manually refreshing Chrome. If creation started from the demo library, the app returns to the account reading room.
5. In Network, confirm the sequence includes `create_reading_session`, a `mine` list read to confirm the new ID, then another `mine` list read to refresh the cards.

If the card-refresh request fails after successful creation, the saved row still exists. The list shows an error with **Try again**; retrying the list does not create another book.

## 4. Check demo separation

- Select **Demo library** to open `#/demo`. The heading and footer explicitly identify it as device-local sample content.
- **Explore sessions** remains a demo feature; its page is labeled **Explore demo sessions**.
- Demo discussions, invitations, and progress edits operate only on sample data.
- Return to **My reading room**. Demo books must not appear among your account results unless an actual, separately created database session has the same title.
- An empty or failed Supabase response never falls back to the sample grid. No demo upload, data migration, or background insert occurs.

## 5. Check loading, empty, and error states

**Loading:** In Network, select a slower throttling profile and press **Refresh sessions**. The loading state should appear with no placeholder demo books. Restore normal throttling afterward.

**Empty:** An account with no active memberships should see **Your next chapter is waiting.** with a create action. There should be no sample books in this account view.

**Error and recovery:** Use Chrome's request-blocking tools to block only the `list_reading_sessions` URL, then refresh the list. Expect **We couldn’t load your books.** and an error message, with **Try again**. Unblock that URL and retry; your books should return. No SQL or policy changes are needed for this test.

**Signed out:** Sign out using the existing account dialog. My reading room should immediately remove the previous account's cards and show a sign-in prompt. The demo library remains independently available.

**Another account:** Sign in as a different member. Only that member's active sessions should appear. A delayed request from the previous account cannot replace this view with the earlier member's private books.

**Small screens:** Use Chrome's device toolbar to inspect a narrow screen. Cards stack vertically, filters remain available, and the refresh icon stays accessible. Real-session mutations remain absent at every screen size.

## Automated validation and limits

```sh
npm run test
npm run build
npm run format:check
```

Tests cover real-card rendering, field mapping, chapter progress, filters, empty/error/loading states, manual and post-create refresh, signed-out behavior, demo separation, cursor pagination, nullable creators, and dropping stale requests on refresh or account changes. Saved-detail tests additionally cover native keyboard/mouse links, UUID routing, direct URLs, browser Back, active-membership gating, names/progress from real response data, real discussion and private invitation actions, progress saving, participant pagination, unavailable/access-denied states, and stale detail responses. Existing creation, demo, authentication, and local PostgreSQL/RLS tests also run.

DOM tests mock Supabase transport; the database tests run locally in PostgreSQL through PGlite. The in-app browser was unavailable during implementation, so the assistant did not inspect your hosted books or perform Chrome screenshot/live-user verification. Use the steps above for that final check.
