# Milestone 4 — Real discussion comments

**Current verification status (November 13, 2026 audit):** the owner reports core V1 main workflows manually tested, including mobile layouts at 400px. This guide remains a detailed checklist, not a claim that every failure, concurrency, authorization, device or accessibility case passed. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for current feature status and remaining checks. Earlier implementation-specific observations below are historical unless explicitly updated.

The real saved reading room now displays a single flat Supabase discussion. Real reactions are now connected; see REACTIONS_TEST.md. The demo library keeps its existing local discussion behavior. Book-cover code and behavior are unchanged.

## Backend and implementation decisions

- Reads use the existing authenticated client, active `session_memberships` check, then an RLS-protected `comments` SELECT scoped by `session_id`. Author names use `author:profiles!comments_author_id_fkey(display_name)`; no email addresses are selected. The explicit FK follows the unchanged migration and avoids ambiguous profile embeddings.
- The latest 20 comments load first. Queries sort descending by `(created_at, id)`, then reverse the page for chronological display. **Load older comments** uses an exclusive timestamp/UUID cursor and prepends older results. Raw server timestamp microseconds are preserved for cursor comparisons. Server timestamps are displayed in the browser's local timezone.
- Posting uses `post_comment(p_session_id, p_body, p_client_request_id)`. The current user comes from Auth, not an RPC actor argument. The UI validates trimmed nonempty text and the existing 5,000-character limit, renders plain text, and preserves line breaks.
- A UUID is created once per submitted text and retained in memory after an unsuccessful/uncertain post. Retrying unchanged text in the same mounted discussion reuses it. Changing the text creates a new request ID; successful posts clear it. This uses the existing backend uniqueness/idempotency contract.
- Editing calls `edit_comment(p_comment_id, p_body)`; deletion calls `delete_comment(p_comment_id)` after confirmation. Controls appear only on the current user's comments. The service rechecks ownership through scoped SELECTs before each call; the RPC still enforces active membership and ownership inside the transaction. There are no host overrides.
- Successful writes refresh the latest discussion page and account-card comment counts. Write acknowledgement is separate from refresh: if the subsequent read fails, the UI still says the comment was saved, offers a read retry, and does not issue another post.
- Failed posts/edits retain their drafts. Saving locks duplicate submissions and competing discussion mutations. Cancelling an edit discards only that edit draft. Refreshing manually or saving returns the feed to its latest page.
- A read/write authorization denial hides loaded discussion content. Sign-out, changing rooms/accounts, or leaving the room unmounts its keyed discussion; stale reads, pagination responses, and write callbacks cannot populate another room/account or trigger a false success there.

No schema, migrations, RLS, RPC definitions, existing user accounts, memberships, session setup, progress, or cover implementation were changed. No hosted test writes or realtime subscriptions were introduced.

## Chrome test — Iney and Mina

Use two existing Chrome profiles (or a normal and Incognito window). Use the existing Iney and Mina credentials privately; do not recreate accounts or reset passwords.

1. Run `npm run dev` and open the printed URL. Sign in as **Iney** in one profile and **Mina** (`mina@example.com`) in the other.
2. Open the same real saved session where both accounts are already active participants. A public or private room works; use an existing valid invitation if a membership must be joined through the established app flow. Do not alter policies or tables manually.
3. Check **The conversation**: loading should resolve to existing comments or **The first thought could be yours**. Each comment should show a real author name, body, and creation date/time. No sample comments, replies, or emoji reaction controls should appear. A missing/deleted profile uses Reader/Former reader.
4. As Iney, type and submit a short comment. Expect **Posting…**, then **Comment posted**, a cleared composer, and the persisted comment. Reload Chrome: it should remain. In Mina's profile, select **Refresh discussion** and confirm the same comment and Iney's author name appear. There is no automatic cross-profile refresh.
5. As Mina, post a different comment. Refresh Iney's discussion and confirm chronological order. The current user's comments carry “(you)”; the other user's comments must have no edit/delete controls.
6. As Iney, edit Iney's own comment. Check **Save changes** and **Cancel**. Cancel a draft once; its stored body should stay unchanged. Save a revision and expect **Comment updated** and an edited indicator. Reload both profiles (or refresh Mina's discussion) to confirm the changed body and preserved original creation time.
7. Try whitespace-only posting and editing, and text over 5,000 characters. Expect validation/no mutation. Failed validation must retain the text. Plain HTML-like text should display literally; it must never render as HTML.
8. Delete Iney's own test comment. Cancel the confirmation once to verify it remains; then confirm. Expect **Comment deleted** and its removal after the discussion reloads. Refresh Mina's discussion to verify removal there. Mina's comment must remain.
9. If the room has more than 20 comments, select **Load older comments**. Check that older messages appear before newer ones, without duplicates, and that timestamp ties retain a stable order. Do not automatically seed hosted comments for pagination testing; mark it untested if the session lacks sufficient history.
10. In a profile that is not an active member of an existing private room, open its ordinary UUID URL. Expect the established unavailable state without comments or book details. A direct `comments` SELECT with that account is also protected by the existing RLS. Sign out from a member room and confirm private content disappears.
11. Recheck book covers, private sharing/joining, and own progress updates. This milestone must preserve those flows. Account-card comment counts should refresh after your own successful mutations; use the library refresh button for other users' changes.

These actions deliberately create/edit/delete the acting user's test comments. They do not require changes to existing accounts, books, memberships, or progress.

## Failure and duplicate-request checks

- DevTools → Network: expect a session-scoped `comments` SELECT with an explicit profile relationship and the RPC signatures listed above. No direct comment INSERT/UPDATE/DELETE is used. Do not share Auth headers, invitation tokens, or other credentials.
- Block `post_comment` temporarily and submit. Expect an error and the retained draft. Unblock and retry unchanged text in the same tab; inspect that `p_client_request_id` stays the same. Duplicate pending clicks must cause only one request. If a response was lost after commit, retrying the same request should return the existing comment rather than insert another.
- A full page reload, navigation, or sign-out discards the in-memory request ID/draft. After an uncertain write, refresh/read the thread before manually posting again after such a transition. Edited text intentionally starts a new comment request. No automatic write retries or persistent private drafts are added.
- Block comment reads immediately after a successful post: the save confirmation should remain, with a discussion read error and **Retry discussion**. Retrying the read must not post again.
- Block `edit_comment`: the edit form/text must remain with an error and retry/cancel actions. Block `delete_comment`: the confirmation remains with an error; closing it and refreshing lets you check an uncertain deletion. An already-deleted or no-longer-owned comment may require a refresh rather than a successful retry.
- Throttle a mutation and attempt repeated submit/close actions. Controls should be disabled while saving. Navigate away/sign out during a pending request; its response must not reopen old content. An already-authorized request may still complete for its original account.
- Check keyboard access, visible focus, labeled textareas, confirmation controls, long unbroken text, and line breaks at phone/tablet/desktop widths. These visual/native browser checks remain manual.

## Automated verification and limits

Run `npm run test`, `npm run typecheck`, `npm run format:check`, and `npm run build`.

Coverage includes service request arguments; explicit FK query construction through the real Supabase SDK with mocked transport; membership/ownership/expiry denial; latest/older pagination including timestamp microseconds; validation/Unicode length; plain-text rendering; loading/empty/error states; post/edit/delete success and failure; confirmation/cancel; duplicate-submit prevention; retained drafts and stable retry IDs; confirmed-save/read-failure separation; simulated persistence after fresh renders; and stale-response isolation. Existing cover, Auth, session, invitation, progress, and demo regression tests also run.

Local PGlite tests execute the unchanged migration with synthetic users. They verify private discussion reads, author profile visibility after leaving, post retry deduplication, ownership rejection (including creators), preserved creation timestamps on edit, deletion, and access removal after leaving.

These tests do not establish live behavior for Iney or Mina. No live Chrome comments, hosted RLS checks, actual network/credential tests, or responsive visual checks were performed by the assistant for Milestone 4. Concurrent edits use the existing backend's last successful write; no conflict-versioning or realtime feature is added. Milestone 5 is implemented; its remaining edge-case checks are tracked separately.
