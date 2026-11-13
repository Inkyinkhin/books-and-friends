# Milestone 1 — Real reading progress

Only progress updating is newly connected. Milestone 2 subsequently connected public discovery, joining, and leaving; see [PUBLIC_SESSIONS_TEST.md](./PUBLIC_SESSIONS_TEST.md). Real discussions and invitations remain for later milestones. Existing demo activities stay separate. No schema or RLS changes are required.

## Verify in Chrome

1. Run `npm run dev` and open the URL Vite prints. Sign in with your existing account; no account recreation or database setup is needed.
2. Open **My reading room**, then Atomic Habits or The Little Prince. Note the current completed chapters and total. Click **Update progress**.
3. Choose a whole chapter count within the book's bounds using the slider or number input. Save. Expect a saving indicator and disabled controls until the request completes, followed by a confirmation containing the saved chapters and percentage. Your bookmark and your row under **Reading together** should change; other participants should retain their own counts.
4. In Chrome DevTools → Network, filter for `update_reading_progress`. Expect a successful POST to `/rest/v1/rpc/update_reading_progress`, with only `p_session_id` and `p_completed_chapters`. Its response should be the saved integer. Never copy authorization headers or tokens into chat.
5. Return to My reading room. Its card should show the updated count and percentage. Reload Chrome and reopen the same room; the saved value should persist. Setting the count to the total should put the book in **Finished**; lowering it should move it back to **In progress**. Zero is also valid.
6. Try a negative number, a count above the total, a fractional number, and an empty field. Each must show a validation error without sending a save RPC.
7. With the dialog open, temporarily block the RPC URL using DevTools request blocking. Saving should show an error, keep the chosen value, and leave the displayed saved progress unchanged. Unblock and retry. If a response was lost after the database committed, refresh the room to check the stored value; the app does not automatically repeat uncertain writes.
8. Test keyboard use: Tab to the card and press Enter, Tab to Update progress, edit the labeled field, and save. Check visible focus and dialog dismissal when idle. At narrow phone and tablet widths, check readable labels and no horizontal overflow. Native dialog focus and visual layout still need browser verification.

Progress saves intentionally change the signed-in user's hosted progress. Record the original count and restore it afterward if desired.

## Existing-account checks

Use separate Chrome profiles or sign out between Iney, Mina (`mina@example.com`), Julies (`jules@example.com`), and Ari (`ari@example.com`), using their existing credentials privately. Do not create replacement accounts, reset passwords, or invent IDs/memberships for these checks.

- For each account already participating in a session, save its own progress and reload. Check the signed-in participant label and count.
- Where two accounts already share a session, save with one account, then open/refresh as the other. Confirm only the saving account's row changed. There is no control or RPC argument for selecting another member's progress.
- Open an existing private session URL with an account that is not a participant. Expect the generic unavailable state and no book/participant data. Signing out should immediately hide private room content.
- Under network throttling, start a save and sign out before it completes. A late response must not display the old account's room or success message. An already-authorized in-flight request may still commit for its original user; it must never write as the next user.

If the existing accounts lack the required shared/private memberships, record that scenario as untested. Joining and invitations are not part of this milestone.

## Automated evidence and limits

Run `npm run test`, `npm run typecheck`, and `npm run build`. The suite covers exact RPC arguments, authentication mismatch/expiry, bounds, errors, duplicate-submit prevention, confirmation, completion/downward corrections, account changes during saves, account-list refresh, and simulated reload persistence. Hook tests cover own-only updates and stale callbacks. Local PGlite tests execute the existing migration against synthetic users and check persisted counts, bounds, membership authorization, and denial of direct writes to another user's progress.

Frontend tests mock Supabase transport; local SQL tests do not contact the hosted project or represent Iney, Mina, Julies, or Ari. No live hosted progress writes, named-account end-to-end tests, or Chrome/mobile visual checks were performed by the assistant for this milestone. A local passing test cannot establish hosted policies, connectivity, or refresh persistence; use the steps above to verify those.
