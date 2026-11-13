# Supabase setup — Books & Friends

This guide covers initial setup of a new Supabase project for the implemented V1 app. The existing Books & Friends project has already had its migration applied and verified by the owner: **do not run it again there**. Real library, creation, progress, public/private membership, invitations, comments, reactions and own-display-name editing are connected; the demo library remains device-local. See [README.md](./README.md) for fresh-checkout environment/run instructions and [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for verification status.

You need the Supabase dashboard for the project. You do **not** need to give this app a database password, secret key, or service-role key.

## 1. Configure account access

In **Authentication → Sign In / Providers**, enable **Email** and allow new users to sign up. Keep **Confirm email** enabled. Email/password is the only provider required for v1.

In **Authentication → URL Configuration**, use:

| Setting                 | Development value          |
| ----------------------- | -------------------------- |
| Site URL                | `http://127.0.0.1:5173`    |
| Redirect URLs           | `http://127.0.0.1:5173/**` |
| Additional redirect URL | `http://localhost:5173/**` |

Use the same origin consistently when testing, since browser login and demo storage are scoped to an origin. When the web app is hosted, set Site URL to its HTTPS URL and add its exact callback URL to the allowed redirects. The current app returns authentication to the root URL; it does not need an `/auth/confirm` route. See [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).

Keep the standard signup-confirmation and password-reset email templates using `{{ .ConfirmationURL }}`. If you already customized them to use a separate callback route, restore that link variable for this app. The client handles confirmation and recovery redirects through the Supabase SDK. See [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates).

## 2. Configure authentication email delivery

For registrations by people outside your Supabase project team, configure **Authentication → Custom SMTP** with your email provider's host, port, username, password, sender email, and sender name. Enter those credentials in Supabase, not in the React app. Use a sender address/domain verified with your provider.

Supabase's default sender is restricted to project-team addresses and is intended for testing. Without custom SMTP, arbitrary members cannot reliably complete the required email flows. This applies to registration and password-reset emails, even though product notifications are outside v1. See [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp).

No specific email vendor is required. If you are only testing with your project-team address for now, you can start with the default sender and add SMTP before inviting other people.

## 3. Run the database migration once

1. Open this project's **SQL Editor** and create a new query. Use the default administrative `postgres` role.
2. Open [`supabase/migrations/202611110001_initial_schema.sql`](./supabase/migrations/202611110001_initial_schema.sql).
3. Copy the **entire file**, including `begin;` and `commit;`, into the query editor and run it once.
4. The expected result is success, with no result rows.

The script is self-contained. It has no credentials or placeholders to replace and requires no optional database extension.

It creates:

- Five `public` tables: `profiles`, `reading_sessions`, `session_memberships`, `comments`, and `comment_reactions`.
- A non-exposed `bookclub_private` schema for invitation credentials, request limits, and an application migration marker.
- Row Level Security on every application/internal table, with scoped reads for signed-in members.
- Eleven checked functions for creating/listing sessions, previewing invitations, joining/leaving, updating progress, posting/editing/deleting comments, setting reactions, and retrieving an invitation.
- Automatic profiles for both existing and newly registered users. Changes to Auth `display_name` metadata update the profile automatically.
- Database constraints, indexes, and per-user request limits.

Run this migration only once against an otherwise unused set of these application object names. It intentionally stops if matching objects already exist, rather than overwriting tables or data. If you see an “already exists” error, inspect the object or share the error before retrying. Do not delete existing tables to force it through.

All changes are in one transaction. If execution fails, resolve the reported error and rerun the full script after the failed transaction has been rolled back; do not continue by running isolated sections.

Applying this file through SQL Editor does not register it in the Supabase CLI's own migration history. Use this dashboard path for now; reconcile history before later adopting `supabase db push` so the same migration is not applied twice.

## 4. Verify the installation

Create another SQL Editor query, paste the entire contents of [`supabase/verify_setup.sql`](./supabase/verify_setup.sql), and run it. It is read-only.

Expect **10 checks, all with `passed = true`**. The checks cover tables, RLS, RPC execution rights, private-table access, client write restrictions, and the Auth profile trigger.

The SQL Editor normally runs with administrative privileges that bypass RLS. Seeing all rows there does not mean the web client can see them. The automated local database tests use separate authenticated and anonymous roles to check the access boundaries.

In **Table Editor**, you should see the five public tables. There will be no production sample books. Any existing Auth accounts should already have a matching profile.

If you want to check the applied application migration marker:

```sql
select version, applied_at
from bookclub_private.schema_migrations;
```

Expected version: `202611110001`.

## 5. Check the Data API settings

In the project's **Data API** settings, keep the Data API enabled and `public` among its exposed schemas. **Do not expose `bookclub_private`.** The app needs the public tables and RPCs; it must not query internal invitation or rate-limit tables.

Do not manually add blanket table write grants or permissive policies. The migration deliberately allows the client to read permitted rows through RLS and perform mutations only through functions that validate the current user. Signed-in users cannot directly insert, update, or delete table rows, including their own memberships. See [Supabase database functions](https://supabase.com/docs/guides/database/functions) and [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).

You do not need a Storage bucket, an Edge Function, or a Realtime publication for V1. Search and product notifications remain out of scope.

## 6. Check the existing account flow

```sh
npm run dev -- --port 5173 --strictPort
```

Open `http://127.0.0.1:5173` and use **Sign in → Join us** to register an email address you control. Follow the confirmation link, then sign in. Also try password reset with that account.

In **Authentication → Users**, check that the account is confirmed. In **Table Editor → profiles**, check that the matching user ID and display name exist. Do not manually insert passwords or account records into `auth.users`.

If email is not delivered, check SMTP configuration and Auth logs. If a link opens the wrong address, check Site URL and the redirect allow list. If an Auth request reports “Database error saving new user,” inspect database/Auth logs for the profile trigger's error rather than removing its security controls.

## What happens next

After the migration succeeds, the project is ready for the connected features described in [README.md](./README.md). My reading room and creation now use authenticated database operations. Installing the SQL does not upload or migrate sample books, comments, progress, or invitation links from local storage.

The current account list uses the signed-in user and authorized session rows. Real discussion, progress editing, membership actions, and invitations remain separate next steps. The publishable key already configured in `.env.local` is sufficient for the browser integration.

## RPC contract for the next integration

All calls require a signed-in Supabase user. The acting user always comes from `auth.uid()`; there is no caller-supplied user-ID parameter.

| Function                  | Parameters                                                                                                   | Result                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `create_reading_session`  | `p_book_title`, `p_book_author`, `p_total_chapters`, `p_visibility`, optional `p_cover_style`                | New session UUID; creator is joined automatically.                                      |
| `list_reading_sessions`   | Optional `p_scope`: `public` or `mine`; `p_limit`: 1–50; cursor pair `p_before_created_at` and `p_before_id` | Newest-first session summaries with participant counts and own progress.                |
| `preview_invitation`      | `p_token`                                                                                                    | Limited private book/session preview; zero rows for an unavailable invitation.          |
| `join_reading_session`    | `p_session_id`, optional `p_invitation_token`                                                                | Session UUID on success; **null** for an unavailable session or invalid invitation.     |
| `leave_reading_session`   | `p_session_id`                                                                                               | No payload; preserves progress and contributions. Repeating is harmless.                |
| `update_reading_progress` | `p_session_id`, `p_completed_chapters`                                                                       | Saved completed-chapter count.                                                          |
| `post_comment`            | `p_session_id`, `p_body`, `p_client_request_id` (UUID)                                                       | Comment UUID; repeating the same payload/request ID returns the existing comment.       |
| `edit_comment`            | `p_comment_id`, `p_body`                                                                                     | No payload; author-only while actively participating.                                   |
| `delete_comment`          | `p_comment_id`                                                                                               | No payload; author-only; associated reactions are removed.                              |
| `set_comment_reaction`    | `p_comment_id`, `p_emoji`, `p_active`                                                                        | Desired boolean state. Multiple distinct emoji are permitted.                           |
| `get_session_invitation`  | `p_session_id`                                                                                               | Reusable private token, available to any active participant; null for a public session. |

Important integration details:

- Check both `error` and `data`: an invalid invitation preview returns `[]`; a rejected join returns `null`, without leaking whether a private session exists. These attempts still count toward rate limits.
- For public sharing, use the normal session URL. For private sharing, build the invitation URL from the token returned by `get_session_invitation`.
- `post_comment` requires a client-generated UUID reused only for retrying that submission. A changed comment needs a new request ID.
- Set reaction state explicitly instead of toggling blindly, so retries cannot undo the user's selection.
- Read session detail, active memberships, profiles, comments, and reactions from their public tables through RLS. Profiles contain no email addresses. A deleted account is represented by a null author/creator reference; display a fallback such as “Former reader.”
- Fetch comments newest first with `(created_at, id)` as the cursor pair, then reverse each displayed page to present chronological order. Participant lists can use `user_id` as a stable pagination cursor.
- Session settings are immutable to clients. Neither the creator nor other participants can change visibility, chapter totals, or other participants' content.
- Private tokens are high-entropy bearer credentials. Their hashes are used for lookup; the reusable raw token is also retained in the non-exposed private table so participants can retrieve the same link. This is access-controlled storage, not application-layer token encryption. Do not include tokens in analytics, logs, public rows, or public previews.

### Request limits

The migration enforces these per-user fixed-window limits:

| Operation           | Limit          |
| ------------------- | -------------- |
| Create sessions     | 10 per hour    |
| Preview invitations | 60 per minute  |
| Join sessions       | 30 per minute  |
| Update progress     | 60 per minute  |
| Post comments       | 20 per minute  |
| Edit comments       | 30 per minute  |
| Set reactions       | 120 per minute |
| Retrieve invitation | 30 per minute  |

The database raises `P0001` with a retry message when a quota is reached. These are application write limits; Auth email/password limits remain controlled by Supabase Auth. They do not replace broader traffic controls if the service later needs them.

### Local verification

```sh
npm run test:db
```

This runs the actual migration and readiness query in a local, in-memory PostgreSQL engine (PGlite). The tests stub only Supabase's Auth schema/identity boundary; SQL privileges, triggers, constraints, RLS, and application functions execute as database code. No hosted users are created, no emails are sent, and no hosted data is changed.

These checks do not verify the hosted Auth service, SMTP delivery, PostgREST configuration, network behavior, or concurrent transactions across multiple database connections. Run the hosted readiness query and real account-flow checks above after applying the migration.
