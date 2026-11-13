# Milestone 5 — Emoji reaction verification

**Current verification status (November 13, 2026 audit):** the owner reports core V1 main workflows manually tested, including mobile layouts at 400px. This guide remains a detailed checklist, not a claim that every failure, concurrency, authorization, device or accessibility case passed. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for current feature status and remaining checks. Earlier implementation-specific observations below are historical unless explicitly updated.

Automated tests run with synthetic fixtures and mocked frontend transport, plus the unchanged migration in local PostgreSQL. They do not prove hosted Supabase or Chrome behavior. The assistant has not performed the following live tests. Use existing Iney and Mia Rose accounts; do not recreate them, reset credentials, or paste credentials/tokens into chat.

## Start and open a shared room

1. Run `npm run dev` and open its local URL in Chrome.
2. Sign in as Iney in one Chrome profile and Mia Rose in a separate Chrome profile or Incognito window.
3. Open an existing session both accounts actively belong to, from My reading room. Use an existing comment, or post a clearly identified test comment using the normal UI if desired.
4. Confirm each comment has six reaction buttons: 👍 ❤️ 😂 🎉 🤔 📚. Each shows its count, including zero. Your selected reactions have a highlight/check and an accessible pressed state. Loading must not invent zero counts before the read succeeds.

## Add, remove, share counts, and reload

1. As Iney, select 👍 on a comment, then ❤️ on the same comment. Both should remain selected and their counts increase by one from their original values. If already selected, toggle off first to establish a known starting state.
2. Quickly click one unselected emoji repeatedly. While saving, reaction buttons should be disabled and only one selection should be added.
3. As Mia Rose, use Refresh discussion (the circular-arrow button). Confirm the same aggregate counts, with only Mia Rose's own selections highlighted. Other members' changes are not pushed automatically.
4. Select 👍 as Mia Rose. Refresh Iney's discussion and confirm the increased count. Remove only Iney's 👍; Mia Rose's 👍 and Iney's ❤️ must remain.
5. Reload each Chrome page. Counts and each user's own selections must persist. Sign out and back in with the other account in one browser profile to check that own highlights do not carry over.
6. Confirm comment posting, own-comment editing/canceling, and confirmed deletion still work. Deleting an owned test comment removes its reaction controls with it; other authors' edit/delete controls remain unavailable.

## Failures, private access, and small screens

1. In Chrome DevTools Network, switch Offline before clicking an unselected emoji. The previous counts/highlight should remain, with an error and Retry reaction / Refresh reactions. Restore the connection and retry. Retry sends the same desired state, so a lost response after a successful backend write must not add a duplicate or reverse it. Refresh reactions checks the database without writing again.
2. To test an acknowledged write followed by a failed count read, block only the `comment_reactions` read after the write using DevTools request blocking. The confirmed own selection should remain with a counts-refresh error. Remove the block and choose Refresh reactions. This case also has automated coverage; do not mark it passed without reproducing it live.
3. For a private session that only one account belongs to, try its direct room URL as the nonmember. No private comments or reactions should appear. The existing RLS must reject unauthorized reaction writes as well; a hidden button alone is not proof. Check a member leaving a shared room only if you intend that membership change; their old reactions should remain for other members, but they lose read/write access until properly rejoining.
4. Test reaction controls with Tab and Enter/Space, and at a narrow mobile viewport. Counts, emoji, selected marks, and error/retry controls should wrap without horizontal overflow. Existing covers, invitation sharing, profile identities, and saved progress should remain unchanged.

## Automated checks

Run `npm test`, `npm run typecheck`, `npm run format:check`, and `npm run build`. Documentation formatting can also be checked with `npx prettier --check IMPLEMENTATION_PLAN.md REACTIONS_TEST.md`.

Service/UI tests exercise counts and selections across users, bounded/paginated reads, exact RPC arguments, token-bound account isolation, add/remove and multi-emoji persistence on remount, duplicate clicks, unchanged counts on failed writes, idempotent uncertain-response retries, post-acknowledgment read retries, unauthorized errors, obsolete account responses, and existing comment CRUD. Database tests exercise real local PostgreSQL constraints/RPCs/RLS, including private nonmember reads/writes, revoked membership, independent selections, and delete cascades. Live hosted transport, authentication configuration, concurrent browser behavior, and responsive visual checks remain manual.
