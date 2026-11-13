# Books & Friends V1 — documentation and repository audit

Audit date: November 13, 2026. Scope: documentation/current-source consistency and local repository readiness. No application source, backend SQL, database, policies, RPCs, hosted data, account records or dependencies were changed. No commit or push was performed. Existing uncommitted login-fix changes were preserved.

## Findings and corrections

| Finding                                                                               | Resolution / evidence                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan still described disconnected real features and Milestone 5 as unstarted          | Replaced obsolete sequential status with current milestone/evidence table; Milestones 1–5 and profile/covers are implemented. Final accessibility/release verification remains partial.                                            |
| README called the work a frontend/next-backend phase and omitted current architecture | Updated implemented scope, reproducible setup/run/build/hosting steps, data boundaries and known limits; added ARCHITECTURE.md with source/service/hook/RPC map.                                                                   |
| Broad browser-pending statements conflicted with latest owner report                  | Recorded owner-reported core main-workflow testing and 400px layouts. Did not claim assistant browser testing or exhaustive checklist completion. Detailed guides now link to current evidence and label earlier notes historical. |
| Spec promised every create would open a room                                          | Corrected to actual behavior: public creation returns Home, private creation opens its saved room, confirmation offers opening the created room.                                                                                   |
| Spec implied automatic invitation return through email verification                   | Clarified same-tab login continuation and manual return to the original link if verification/recovery opens another tab. No token storage was added.                                                                               |
| Spec still called backend/framework proposed                                          | Recorded actual React/TypeScript/Vite, six cover styles, implemented tables and non-exposed invitation storage. Hosting remains a deployment choice.                                                                               |
| Spec suggested encrypted reusable invitation storage                                  | Corrected to actual restricted private-table raw token plus hash; no application-layer encryption, expiry or rotation/revocation UI.                                                                                               |
| Identity assumptions could imply unique names                                         | Documented UUID ownership, nonunique display names/initials, unsupported username editing, canonical own profiles, and shared same-origin SDK login.                                                                               |
| Covers could appear incorrectly advertised as guaranteed/edition-selected             | Documented conservative title/author/work matching, generated fallback, per-tab caching, no stored edition identity, external private-title/author disclosure and no deployment-wide limiter.                                      |
| Freshness could imply live discussion updates                                         | Explicitly documented no realtime, manual/after-mutation refresh, snapshot limitations, draft/request-UUID lifetime and uncertain-write behavior.                                                                                  |

No new missing core-feature implementation blocker was identified from source inspection. That is not a complete security, accessibility, licensing, dependency-vulnerability, or production penetration audit. The release evidence still has the limits below.

## Verified functionality and unverified edge cases

**Owner reported:** core V1 main workflows have been manually tested; mobile layout was tested at 400px. Earlier specific reports confirmed progress persistence, joining/private access, real covers, discussion and profile workflows. This collective report does not enumerate every reaction check or independently confirm the post-login Iney-to-Jules retest.

**Source/automated evidence:** real authenticated data services implement creation, own/public lists, membership, invitations, own progress, discussion CRUD and reactions. Existing SQL defines the corresponding active-member/ownership checks and constraints. Automated fixtures exercise failures and access boundaries locally, including multiple identities, duplicate prevention and stale-response guards. They do not replace live hosted verification.

**Remaining targeted checks:** production Auth confirmation/reset/redirects; login-fix Chrome retest; clipboard denial; lost-response/retry handling and expired/shared-tab sessions; hosted grants and direct nonmember access after leaving; large pagination/concurrent edit/leave/write scenarios; external API/image failure and catalog changes; keyboard/native dialog/screen-reader/contrast review; tablet, desktop and other-browser layouts. Not every remaining edge is a known defect or a mandatory feature addition.

## GitHub readiness and credential audit

The audit inspected the existing Git index/current tracked files and all locally reachable history. Findings are reported without printing credential values.

- Git is initialized with one reachable commit at audit start, `0859946` (`feat: complete Books and Friends V1 core features`). There were 92 tracked files and 97 reachable historical blobs. The working tree already had uncommitted changes to `src/App.tsx`, `src/components/AuthDialog.tsx`, its test, and IMPLEMENTATION_PLAN.md; `src/AuthNavigation.test.tsx` was untracked. Those application changes belong to the prior bug fix, not this audit.
- **No Git remote is configured. No push was attempted.** New audit documentation must be included with the navigation fix/test in the developer's reviewed submission commit(s).
- `.gitignore` already excludes `.env`, `.env.*` except `.env.example`, `*.local`, `node_modules/`, `dist/`, TypeScript build info, `.DS_Store` and the Sites runtime directory. `git check-ignore` confirmed local config/build/dependency files are ignored; `git ls-files -ci --exclude-standard` found no tracked ignored files. No `.gitignore` change was necessary.
- `.env.example` contains only project/key placeholders. `.env.local` is untracked/ignored and contains a project URL and browser publishable key, not an admin secret. Public Vite config is embedded in the bundle and cannot be treated as secret storage. RLS/RPC permissions remain required even with ignored local files.
- Pattern scanning found **no credential-pattern matches in tracked working-tree files or reachable historical blobs** for private-key headers, Supabase secret keys, long JWT literals, GitHub tokens, AWS access IDs, credential-bearing PostgreSQL URLs or literal Supabase publishable keys. Tracked filenames showed no env secret files, private-key files, database dumps or credential exports. Test identities/tokens are synthetic; catalog fixtures contain public book metadata.
- This was a local pattern/history review, not a guarantee that every secret format is detectable or that other machines/unreachable objects/remote repositories are clean. No remote or external secret scanner was used. No tokens were printed, rotated or transmitted by the audit.
- `package-lock.json` is tracked; no CI workflow or license file is present. CI is not required to run V1 locally. Decide redistribution/licensing expectations before public publication; API availability does not grant ownership of cover artwork. A dependency vulnerability audit was not performed.

## Reproduction and check results

Use README for exact fresh-checkout steps and SUPABASE_SETUP for a new project. Audit runtime: Node 24.13.1, npm 11.8.0. Tests ran against the existing installed dependencies and current lockfile; **a clean `npm ci` in a fresh environment was not performed during this documentation-only audit**. No production deploy or SMTP validation was performed.

Current audit results:

| Check                          | Result                                                        |
| ------------------------------ | ------------------------------------------------------------- |
| `npm test`                     | Passed: 388 tests across 29 files                             |
| `npm run typecheck`            | Passed                                                        |
| `npm run format:check`         | Passed                                                        |
| `npx prettier --check '*.md'`  | Passed for all top-level documentation                        |
| `npm run build`                | Passed; existing nonblocking >500 kB JavaScript chunk warning |
| Local documentation file links | Checked for existing targets                                  |
| Source/SQL/assets integrity    | SHA-256 comparison against audit-start snapshot: unchanged    |

Documentation edits add no product tests. Build output and TypeScript build metadata were regenerated by the checks and remain ignored. These results cover the working tree, including the existing uncommitted navigation fix/test; the committed snapshot alone is older.

## Submission steps and conditional blockers

1. Review the navigation bug fix plus its untracked regression test and this documentation. Stage/commit the intended files; confirm `git status` has no accidentally omitted source/test/docs and that ignored local env/build files remain excluded. The existing commit alone does not contain the final login fix. No staging/commit is done by this audit.
2. Reproduce `npm ci` and README checks in a fresh checkout with local public env values. Supply existing verified project configuration privately as appropriate; never commit privileged credentials. Existing verified projects must not rerun the initial migration.
3. Retest Iney → Atomic Habits → sign-out → Jules → Home and intentional invitation sign-in. Record actual results, then run/record any edge cases required by the submission rubric. Retain the owner's 400px evidence without claiming a full cross-device accessibility audit.
4. If a GitHub URL is required, create/select the intended remote and push reviewed commits yourself or authorize that separately. **No remote/repository URL is currently available from local configuration**, which blocks that submission artifact, not local app operation.
5. If a public demo is required, choose root-path HTTPS hosting, build with the intended Supabase public values, deploy `dist/`, and verify final-origin Auth Site URL/redirects, private access and real account flows. Production host/email settings are unverified. A publicly open signup submission also requires working confirmation/reset email delivery; project-team-only/default mail testing is not evidence of public readiness.
6. Include requested README/spec/architecture, setup, repository/demo links and verification evidence. The nonblocking >500 kB bundle warning and conservative cover fallback are known limitations, not reasons to add features during this audit.

**Readiness conclusion:** core V1 is implemented with owner-reported main-flow/400px testing and automated coverage. No source-level core omission was identified that requires a new feature before local demonstration. The current handoff is not yet a published repository/deployment or exhaustive acceptance certification; remaining blockers depend on whether submission requires GitHub/demo URLs, public email signup or the outstanding verification matrix. Stop after this audit.
