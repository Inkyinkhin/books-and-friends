# Profile identity and Edit profile enhancement

**Current verification status (November 13, 2026 audit):** the owner reports core V1 main workflows manually tested, including mobile layouts at 400px. This guide remains a detailed checklist, not a claim that every failure, concurrency, authorization, device or accessibility case passed. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for current feature status and remaining checks. Earlier implementation-specific observations below are historical unless explicitly updated.

## Diagnosis and supported scope

The code had a concrete account-isolation risk. The old account dialog was keyed only by `dialog` and initialized its name from Auth metadata once; its read-only email used `defaultValue`. Switching accounts while that form remained open could leave account A's fields/draft visible with account B's current Auth session. The old save called shared `auth.updateUser` without checking the account that opened the form. It could therefore apply A's stale name draft to the currently signed-in B. This was a stale form/write-target problem, not merely avatar styling.

Tabs in the same Chrome profile and origin intentionally share Supabase's persisted login. Signing into another account in one such tab switches the other tabs too; separate Chrome profiles/Incognito are needed to hold two independent accounts simultaneously. This expected session sharing can resemble shared profiles and must be distinguished from the stale editor bug.

There was also a freshness mismatch: navigation used Auth metadata, while participant/comment names came from separately loaded `profiles` joins. Updating a name did not invalidate or update those cached names for the same user ID. The real discussion composer additionally used a generic “You” avatar for every account.

This diagnosis is based on source inspection and automated reproductions/regressions. It is not evidence that hosted Iney/Mina rows have actually been overwritten; their live records were not accessed or modified. Similar display names and initials can also be legitimate: the existing schema intentionally allows nonunique display names and defaults missing names to Reader. The demo library continues using its fixed sample identity and is separate from authenticated account data.

The existing backend supports **display-name editing**, through Auth metadata and the `bookclub_sync_profile` trigger keyed by `new.id`. Frontend access to `profiles` is SELECT-only. There is **no username column, uniqueness constraint, or checked username operation**. Username editing is therefore not implemented; adding an unchecked metadata username would not provide uniqueness or safe identity semantics.

## Implementation and boundaries

- The account button opens **Edit profile**, keyed by the current user's stable Supabase UUID. The form loads `profiles.id,display_name` after server-verifying that UUID. Fields/drafts and pending callbacks are discarded on account changes.
- The dialog privately shows the current authenticated account email as read-only text to distinguish accounts with similar names. It does not expose email in participant lists/comments or add email editing.
- Display names must contain 1–50 Unicode characters after trimming. Loading, save-pending, validation/error, confirmation retry, and success states are included. A failure retains the draft; a failed post-save read retries confirmation without sending the accepted update again.
- `saveOwnDisplayName` captures the current session, verifies its access token using `getUser(token)`, and sends only `{data:{display_name}}` to the existing Supabase Auth `PUT /auth/v1/user` endpoint. It uses the same project URL/publishable key configuration. No target user ID, password, email change, admin credential, direct profile UPDATE, or custom backend operation is sent.
- The captured bearer token binds the request to the verified original account even if another tab changes the shared SDK session mid-request. The response cannot overwrite the SDK's newly switched session because the service does not save/replace shared Auth session storage. The existing database trigger updates the matching profile row. A subsequent own-profile SELECT confirms the saved name before UI success.
- The canonical own-profile hook hides another account's cached row immediately and ignores stale reads or confirmations. Navigation prefers this saved profile row over cached Auth metadata, including after a full reload. Existing Auth-session persistence remains managed by Supabase; this feature stores no additional profile cache/tokens in browser storage.
- Confirmed names flow to the navigation, own participant row, session creator attribution where applicable, own existing comment authors, and current-user initials avatars without changing membership/progress/comment IDs or remounting/discarding discussion drafts. Discovery/account lists refresh after a confirmed save. Other accounts see new joined profile names when they refresh their room/discussion; there is no realtime subscription.
- The previous account sign-out and password-reset entry points are retained; no new password/email/photo functionality is introduced. The original login, registration, recovery, public/private membership, invitation, comment, progress, and cover flows remain in scope for regression checks. Milestone 5 is now implemented.

## Chrome test with two existing accounts

Use Iney and Mina in two Chrome profiles/windows with their existing credentials. Do not recreate accounts, reset their passwords for this test, or paste passwords/tokens into chat.

1. Run `npm run dev`. Sign in as Iney in one Chrome profile and Mina in the other.
2. Open the account button in each profile. **Edit profile** must show that account's own email and saved display name. Similar names are allowed, but the account emails must differ appropriately. No username, upload, or email/password change field should be present.
3. As Iney, save a recognizable display name such as “Iney North.” Expect a save indicator and success after profile confirmation. In a shared room, check Iney's navigation avatar, participant row, creator name if applicable, and existing comment authors. Iney's initials should update consistently; Mina's name, progress, and comment text must remain unchanged.
4. Reload Iney's Chrome page and reopen Edit profile. The saved name must persist even if the SDK's locally cached Auth metadata was older. Navigate to My Reading Room and Explore as appropriate and check attribution.
5. Refresh the shared room/discussion in Mina's profile. Existing comments by Iney should show the new profile name without being recreated. Mina should still see Mina's own name/email in Edit profile. Save a distinct Mina name and repeat the checks in the opposite direction.
6. Test blank, whitespace-only, and more-than-50-character names. Expect validation and no update. Temporarily block `/auth/v1/user` in DevTools: a failed update must keep the draft and show an error. If the response was lost after commit, reload the profile to check the stored name before retrying.
7. To test account switching within one origin, use two tabs in the **same Chrome profile**. Keep Iney's Edit profile open with an unsaved draft in one tab; switch to Mina through the existing account flow in the other. Supabase broadcasts the account change within that browser profile. The first tab must discard Iney's email/draft and load Mina's profile. Do not perform this test by resetting or recreating users. Separate Chrome profiles intentionally do not share Auth sessions.
8. Under throttling, start a name save and switch/sign out through another tab. A late response must not display the old name as the new account or overwrite the new account's profile. An already-authorized request may finish for its original account; verify each profile separately afterward.
9. In Network, verify only an Auth metadata update and own-profile reads occur. The update body must contain only `data.display_name`, without another user's ID or email/password fields. Do not export request headers: the expected bearer token is sensitive.
10. Recheck shared memberships, saved progress, existing comments and private invitation access. Stable Supabase IDs and those records must remain unchanged. At phone/tablet/desktop widths, check the editor, account identity text wrapping, labeled input, keyboard controls, and initials.

Profile changes intentionally update only the acting user's name. Restore preferred names afterward if desired. Display names and initials are not unique public handles; the existing backend has no secure username feature.

## Automated evidence and remaining verification

Service tests verify own UUID filters, captured-token request scope during a shared-session switch, the metadata-only payload, identity mismatch/expiry rejection, length/Unicode validation, and API/confirmation errors. Hook tests verify account changes, stale reads, and stale confirmation callbacks. UI tests cover canonical profile loading, independent accounts, duplicate-save locking, preserved drafts, confirmation-only retry, late responses, refresh persistence with stale Auth metadata, consistent names/initials, and preserved discussion drafts.

Local PostgreSQL tests execute the unchanged migration against synthetic users to verify profile-trigger synchronization, one-user-only changes, stable membership/progress/comment references, updated author joins, and rejection of direct writes to another profile/Auth record. The Auth HTTP boundary is mocked in frontend tests; PGlite does not implement hosted GoTrue authorization.

Run `npm run test`, `npm run typecheck`, `npm run format:check`, and `npm run build`. The owner reports the main profile workflows manually verified and core mobile layouts checked at 400px. Deployed Auth/CORS failures, shared-tab account races and the complete accessibility/device checklist remain targeted checks. No hosted profile, account, or reading data was changed by the assistant.
