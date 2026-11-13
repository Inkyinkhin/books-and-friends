# Books & Friends

A cozy, responsive React/TypeScript/Vite web app for reading one book together, tracking completed chapters, and discussing it with friends. Supabase provides email/password authentication, PostgreSQL, protected RPCs, and Row Level Security (RLS).

V1 core features are implemented. The owner reports manually testing the main workflows and layouts at **400px**. This is not certification of every browser, accessibility requirement, or failure/concurrency case. See [current status and remaining checks](./IMPLEMENTATION_PLAN.md) and the [submission audit](./V1_AUDIT.md).

## Run from a fresh checkout

Prerequisites: Node.js **22.12 or newer** (audit used Node 24.13.1/npm 11.8.0), npm, and access to a configured Supabase project. The committed `package-lock.json` pins dependency resolution.

```sh
npm ci
cp .env.example .env.local
```

Edit `.env.local` with your project's values:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Use a browser-facing Supabase **publishable** key. Never use a secret/service-role key, database password, or SMTP credentials in frontend variables. Vite includes `VITE_` variables in the browser bundle; they are not secret storage. `.env.local` is ignored by Git.

For a **new Supabase project**, follow [SUPABASE_SETUP.md](./SUPABASE_SETUP.md): configure email Auth/redirect URLs, apply the initial migration once to unused application object names, run the read-only readiness checks, and keep `bookclub_private` out of exposed Data API schemas. For the existing verified project, **do not rerun the migration**. No migration, sample-user creation, or hosted-data write happens when starting Vite or running tests.

```sh
npm run dev -- --port 5173 --strictPort
```

Open `http://127.0.0.1:5173/#/home`. Allow that development origin in Supabase Auth redirect settings and use the same origin consistently. If port 5173 is occupied, stop the conflicting process or deliberately choose and configure another port. Restart Vite after changing environment variables. Without Supabase configuration, the separate demo library works, but real account/session operations do not.

Sign in with an existing account, or register an email you control and follow the project's confirmation flow. General-public confirmation/reset delivery requires appropriate Supabase email/SMTP configuration; implementation does not establish that production email is configured.

## Implemented V1

- Own-session library with saved progress, filters, refresh, and loading/empty/error states.
- Single-book creation: title, author, 1–1,000 chapters, public/private visibility, and six saved generated-cover styles.
- Public-only Explore, previews, join status, joining, confirmed leaving, and progress restoration after rejoining.
- Private invitation sharing by active participants, authenticated preview and joining; private content remains membership-gated.
- Own chapter progress updates and active participant names/progress.
- Real flat discussion with chronological comments, pagination, posting, own edits, and confirmed own deletion.
- Six persisted comment reactions (👍 ❤️ 😂 🎉 🤔 📚), multi-emoji selection, aggregate counts, own highlights, and safe desired-state retries.
- Email/password Auth, registration/confirmation handling, password recovery, sign-out, and own display-name editing. Stable UUIDs identify users; display names and initials are not unique. Username editing is unsupported by the existing backend.
- Normal successful login opens Home. Intentional invitation login stays on its invitation; authenticated room reloads and token refreshes retain the current room.
- Shared real/generated book covers, responsive layout, keyboard controls, labeled progress/reactions, native dialogs, and locally bundled fonts.

Search, product notifications, nested replies, extra host powers, session editing/deletion, and additional features are outside V1. The automatic cover request is a visual enhancement, not a book-search UI.

## Architecture and data boundaries

[ARCHITECTURE.md](./ARCHITECTURE.md) describes components/hooks/services, read and write paths, authentication, RLS, caching, and external requests. [PROJECT_SPEC.md](./PROJECT_SPEC.md) defines requirements; [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) records actual delivery and verification.

| Route                                                       | Purpose                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------- |
| `#/home`                                                    | Authenticated user's own active sessions                  |
| `#/explore`                                                 | Authenticated public discovery                            |
| `#/reading-room/:uuid`                                      | Real membership-gated reading room                        |
| `#/invitation/:token`                                       | Real private invitation preview/join after authentication |
| `#/demo`, `#/demo-explore`, `#/room/:id`, `#/invite/:token` | Separate device-local sample features                     |

Supabase Auth persists its login through the SDK. Account content stays in account-scoped React memory and is hidden/invalidated on identity changes; it is never replaced by demo records. The separate demo uses `books-and-friends:preview:v1` in local storage. To reset samples, remove only that entry, not all storage or your Supabase login. Same-origin tabs share one Supabase login; use separate Chrome profiles for simultaneous accounts.

## Known limitations

- **No realtime discussion/reactions:** load/refresh and successful mutations fetch saved data; other members' changes require refresh. Participant/profile snapshots likewise need refresh. Revoked access blocks future backend reads/writes but cannot retract content already delivered to an open page.
- **Conservative covers:** curated editions take priority; other books require careful title/author/work identity matching. Ambiguous catalog records, unknown titles, network/API/image errors, and some name/subtitle/translation variants retain the generated cover. Anne of Green Gables and Little Women can legitimately fall back. See [BOOK_COVERS.md](./BOOK_COVERS.md).
- Cover metadata/image caches are bounded and in-memory per tab; reload clears application metadata cache. Private book titles/authors are sent to Open Library when an authorized cover is displayed, without user/session IDs, credentials, or tokens. There is no deployment-wide request limiter.
- Invitations are reusable, nonexpiring bearer links without revocation/rotation UI. Tokens remain in intentional URL fragments/transient controls, not application storage or logs; browser history, clipboard, and sharing recipients still need appropriate care. Email verification/recovery in another tab requires returning to the original invitation link.
- Unsaved drafts and comment retry UUIDs disappear on unmount/reload. Creation has no backend idempotency key: after an uncertain response, check My reading room before deliberately submitting again. Reaction retries preserve the desired state; confirmed writes are separated from follow-up read failures.
- Paginated reads are not a transactional snapshot during concurrent activity; concurrent comment edits use the existing last-successful-write behavior.
- No unique usernames, photo uploads, self-service account deletion, or session deletion. Operational account/data-removal handling is not implemented in the UI.
- Automated DOM checks are not a full accessibility or device audit. Testing at 400px does not establish all tablet/desktop widths, native focus behavior, screen readers, or other browsers.

## Commands and verification

```sh
npm test                 # Frontend and isolated local PostgreSQL tests
npm run test:db          # Unchanged migration/RLS/RPCs in PGlite
npm run typecheck
npm run format:check     # Source/config + README/SUPABASE_SETUP
npx prettier --check '*.md'  # Also check all top-level documentation
npm run build            # TypeScript + static production output in dist/
npm run preview -- --port 4173 --strictPort
```

`npm run format` writes formatting to its configured source/documentation paths; use checks for a read-only review. Vitest uses mocked frontend transport and local PGlite with a stubbed Auth boundary. It does not connect to hosted Supabase, send emails, or prove live PostgREST/CORS/SMTP behavior. Existing account, invitation, progress, comment, reaction, profile, and cover test guides provide optional detailed checklists; the current evidence summary is in the implementation plan.

## Production handoff

Build with the intended project's public environment values, then serve `dist/` on an HTTPS static host. Environment values are embedded at **build time**; changing them requires rebuilding. `npm run preview` is a local smoke-test server, not the production hosting plan.

The current Vite config and absolute asset paths assume deployment at the origin root. A subdirectory deployment would require a separately reviewed base-path configuration change. Hash routes require no server rewrite for individual reading rooms, but the host must serve the root app and assets. Configure Supabase Site URL/allowed redirects for the final HTTPS root and any deliberate local preview origin. Check confirmation and password-recovery callbacks on that deployed origin; never expose `bookclub_private` or privileged keys to solve a configuration error.

No hosting provider, production SMTP, deployment, or GitHub remote is configured or verified by this audit. Before submission, review the pending navigation changes and documentation, include the new regression test in a commit, run the release checks, and supply the requested repository/demo URL. Nothing is pushed automatically. See [V1_AUDIT.md](./V1_AUDIT.md).
