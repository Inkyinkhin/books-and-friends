# Test the frontend's authenticated Supabase connection

The existing client in `src/lib/supabase.ts` uses the Vite project URL and publishable key, persists the browser session, refreshes tokens, and handles authentication redirects. The inspected configuration points to `epczsqbkjivbelikljzu.supabase.co`, and a publishable key is present. No key values or tokens are printed by the diagnostic.

The authenticated browser is required for a real user-scoped test. A terminal process does not inherit its login, and the publishable key alone does not identify a member. The in-app browser was unavailable to the assistant, so **a successful live authenticated RPC response has not yet been observed**.

## Run the ready-made check

1. Start Vite with `npm run dev` if it is not already running.
2. Open the app and sign in. Use the same origin you used to sign in: `localhost` and `127.0.0.1` keep separate sessions.
3. Open that tab's developer tools **Console**. Run the following exact code; inspect it first if your browser asks you to review pasted code.

```js
var connectionReport = await (
  await import('/src/lib/testReadingSessionsConnection.ts')
).testReadingSessionsConnection()
console.table(connectionReport.checks)
console.log(JSON.stringify(connectionReport, null, 2))
```

This uses the same Supabase client module as the running app. It calls `auth.getUser()` to verify the existing login with Supabase, then calls:

```js
supabase.rpc('list_reading_sessions', { p_scope: 'public', p_limit: 5 })
supabase.rpc('list_reading_sessions', { p_scope: 'mine', p_limit: 5 })
```

The SDK attaches the stored user's access token. You do not need to extract a token, supply a user ID, or use a service-role key. See [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser) and [RPC calls](https://supabase.com/docs/reference/javascript/rpc).

The helper returns a report containing success flags, RPC HTTP statuses, row counts, and error explanations. It omits the verified user's details, raw session data, and book contents. It is development-only and is not imported into the app's normal entry point.

## Interpret the response

| Result                                                            | Meaning                                                                                                                                                                                        |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `success: true`, authentication verified, both RPC statuses `200` | The authenticated frontend reached the database and both list calls succeeded.                                                                                                                 |
| Successful list with `rowCount: 0`                                | Valid empty result. There may be no public sessions or no active sessions for this user. The existing local demo books are not in Supabase.                                                    |
| `NO_SESSION`                                                      | This tab's origin has no signed-in session. Sign in here and retry. The RPC was not attempted.                                                                                                 |
| `401`                                                             | Authentication was rejected. Check the existing session and project/key configuration; try signing in again.                                                                                   |
| `403` / `42501`                                                   | Authorization was rejected. Inspect the message and existing function/schema grants. Do not disable RLS to make the test pass.                                                                 |
| `404` / `PGRST202`                                                | The Data API could not find the requested function signature. Check the project, function name, parameters, exposed schema, and schema cache. It is not evidence of a missing grant by itself. |
| `22023`                                                           | The database rejected the arguments. Compare them with the installed function signature.                                                                                                       |
| Status `0`, `NETWORK_ERROR`, or “Failed to fetch”                 | No successful HTTP response was available. Inspect the browser Network panel for connectivity, CORS, DNS, or project availability errors.                                                      |

The authentication success entry has `httpStatus: null`: the Auth SDK does not expose a success HTTP status through `getUser()`. The RPC entries record the statuses actually returned by the client.

The overall `success` flag requires a verified user and successful array responses for **both** scopes. A public success and a `mine` failure should be investigated independently using the report's per-step result.

## What remains unchanged

This check calls only Auth user verification and the existing read-only list function. It does not create/join sessions, insert demo data, update progress, write comments, modify schemas/policies, or replace any demo feature. Supabase may refresh an expired login normally through the existing client's authentication behavior.

Copy the report's JSON back into the conversation for interpretation. Share the diagnostic report rather than raw browser storage, an access/refresh token, or an Authorization header.
