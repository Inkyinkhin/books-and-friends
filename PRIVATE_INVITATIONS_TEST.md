# Milestone 3 — Private reading session invitations

**Current verification status (November 13, 2026 audit):** the owner reports core V1 main workflows manually tested, including mobile layouts at 400px. This guide remains a detailed checklist, not a claim that every failure, concurrency, authorization, device or accessibility case passed. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for current feature status and remaining checks. Earlier implementation-specific observations below are historical unless explicitly updated.

This milestone connects the existing private-session backend to the web app. Comments and reactions were implemented in subsequent milestones. No schema, migration, RLS, hosted account, or existing data changes were made during implementation.

## Implemented flow and RPCs

- The existing Create session form still submits `create_reading_session` with `p_visibility: 'private'`, confirms the returned UUID in the authenticated member's session list, and refreshes My reading room. Private creation now opens that saved room behind the success dialog and presents a sharing control.
- The success/share controls call `get_session_invitation({ p_session_id })`. Only active private-session participants can obtain a token; the UI does not impose extra host privileges. Public rooms continue directing friends to Explore.
- Real invitation links use `#/invitation/<token>`. The existing `#/invite/<demo-token>` route remains device-local demo functionality.
- A visitor sees only a sign-in prompt. Signing in keeps the invitation URL in place. The preview calls `preview_invitation({ p_token })` only after the current account is verified. It displays the server-authorized title, author, chapters, cover, creator, creation date, and reader count. It does not fetch private participant identities/progress or discussion content.
- Joining calls `join_reading_session({ p_session_id, p_invitation_token })`; the database derives the member from Auth and rechecks access. Duplicate pending clicks are blocked, and repeat successful joins are safe in the existing backend.
- After successful joining, My reading room refreshes, the real UUID room opens, and the invitation is replaced in the current history entry with the room URL. Existing membership-gated detail reads and own-progress updates handle private rooms without bypasses.
- Invalid, malformed, inaccessible, or unexpected previews show a generic unavailable state. A rejected join clears preview metadata and allows revalidation. Invitation RPC errors do not echo raw database error text or credentials. Loading/error/retry, copy-success, and manual-copy fallback states are provided.

## Token handling and current boundaries

The app does not write real invitation tokens to localStorage, sessionStorage, demo data, console logs, analytics, or account/public session lists. Share tokens exist only in transient sharing controls and intentional invitation URLs/RPC requests. Closing a sharing control or leaving a room unmounts that control. Account/route changes invalidate pending preview/share/join responses.

The hash fragment is not part of HTTP page requests. Navigating away through the app or joining replaces the current invitation entry so the credential is not carried into unrelated app URLs. As with any shared link, the initial URL can still exist in copied messages, the browser's external history/sync, or the user's clipboard; this is not an expiring or revocable credential.

The existing backend supplies reusable, non-expiring invitations. Expiry, rotation, revocation, and person-specific approval are outside v1. Do not expose the private invitation schema to the Data API or add frontend table access.

Sign-in works in the same tab without storing a pending token. If registration/email verification or password recovery opens a different tab/browser, return to the original invitation afterward (or reopen the shared link). Cross-tab automatic invitation restoration is not implemented: the current Auth callback flow uses its own URL fragment, and no extra token storage, query parameters, or Auth configuration changes were introduced. Existing Mina and Iney accounts can use normal sign-in.

## Chrome test — Mina invites Iney

Use two Chrome profiles or one normal window and one Incognito window. Use the existing Mina and Iney credentials privately; do not recreate accounts, reset passwords, or invent their IDs.

1. Run `npm run dev` and open the printed URL. In the first Chrome profile, sign in as **Mina** (`mina@example.com`).
2. Create a session with book title, author, total chapters, any existing cover style, and **Private** visibility. Review and submit. Expect confirmation, an invitation-link loading state, and then **Private invitation link** / **Copy invitation link**. The saved UUID room should open behind the confirmation dialog. If using an already-created private room instead, open it from My reading room and select **Invite a friend**.
3. Copy the invitation. Confirm copy feedback appears. Select Done/close the dialog. The token/link must no longer appear in the room content. The selected book cover and layout should remain intact. Note the ordinary `#/reading-room/<uuid>` URL separately for the access test.
4. Open Explore as Mina and refresh: this private session must not appear. It should appear in Mina's My reading room with Private visibility.
5. In the second profile, sign in as **Iney**. Before using the invitation, open the ordinary UUID room URL. Expect **This reading room isn’t available** with no private book/participant details. Explore must not show the private session. If Iney already belongs to this particular session, use the newly created session for this check.
6. Open the copied invitation as Iney. Expect **You’re invited to read together**, the correct book/author/chapters/creator/count, and **Join private session**. No participant progress should appear yet. Reload this preview URL: it should be revalidated and return the same authorized metadata.
7. Click **Join private session**. Expect a joining state, disabled repeat submission, then the real UUID reading room and success feedback. The address bar should no longer contain the token. My reading room should include the private book. Reload Chrome: it should still be listed and open normally.
8. As Iney, update progress (for example 5 of 20 if the chosen book has 20 chapters). Confirm the save, reload, and check persistence. Refresh Mina's room: Iney's participant row should show the saved value while Mina's own bookmark stays unchanged. There is no realtime subscription; refresh explicitly.
9. As Iney, select **Invite a friend**. Iney is a participant and must be able to obtain/copy the same reusable invitation, despite not creating the room. Close it; the token must disappear from page content. Reopen the original invitation and join again: expect one membership and unchanged progress, without duplicate participant rows.
10. Change one character of the token to another hexadecimal character in a separate test URL, or use a malformed token. Expect a generic unavailable error with no private title, author, participant data, or invitation. Do not paste real tokens or authorization headers into chat.
11. Optional leave/rejoin check: keep the valid invitation privately, leave as Iney, and confirm the book disappears from Iney's My reading room. The UUID URL must again deny content access. Reopen the valid invitation, rejoin, and confirm previous progress is restored. Mina and other existing members must retain their own progress.
12. Signed-out flow: open the valid invitation in a signed-out window. Expect only a generic invitation/sign-in prompt, with no book metadata. Sign in as an existing account; the original invitation should then preview without re-pasting it. No account creation or email should be required for these existing accounts.

These manual actions intentionally create/join a test session and update only the acting user's progress. The assistant has not performed them against hosted Supabase.

## Failure, privacy, and responsive checks

- DevTools → Network: verify `get_session_invitation` receives only the session UUID; `preview_invitation` receives only `p_token`; private joining receives the UUID and `p_invitation_token`. No write accepts a target member ID. There should be no direct invitation-table requests. Token-bearing request bodies are expected for the protected operations; do not export or share them.
- Block each invitation RPC temporarily. Expect a useful error, no false join success, and retry/revalidation without creating another session. Clipboard access denial must leave a selectable read-only link for manual copying.
- Throttle the network, start a preview/share/join, then sign out or navigate away before completion. A late response must not reveal private content or a share link, or navigate the next account to the old room. An already-authorized in-flight write may still finish for its original account; sign back in to check the actual result.
- DevTools → Application: verify no real invitation token is added to local/session storage. Supabase's existing Auth session storage is unchanged.
- Check phone/tablet/desktop widths, keyboard navigation, labeled read-only link selection, copy feedback, and readable preview/confirmation controls. Native dialog and clipboard behavior still require Chrome verification.

## Automated verification and evidence

Run `npm run typecheck`, `npm run test`, `npm run format:check`, and `npm run build`.

Coverage includes the existing private creation tests and public-discovery exclusion; exact invitation RPC arguments; current-account/expired-account checks; malformed/unavailable responses; sanitized errors; authenticated preview; sign-in continuation; clipboard/manual copy; duplicate-submit prevention; rejected joins hiding metadata; account/route changes; simulated preview and joined-room reload persistence; own-progress updates; and preserved real-cover/demo behavior.

Local PGlite tests execute the unchanged migration with isolated synthetic users to verify atomic private creation, outsider denial, limited preview fields, token validation, noncreator sharing, revocation of sharing access on leaving, duplicate membership prevention, and restored progress after rejoining. Frontend tests mock Supabase transport. Neither test layer establishes hosted behavior for Mina/Iney.

The owner reports core private-session and multi-user workflows tested, including 400px layouts. Detailed hosted permission edge cases, denied clipboard access, email callbacks in another tab, concurrency and wider browser/layout coverage are not individually certified. Milestone 4 discussion and Milestone 5 reactions are now implemented.
