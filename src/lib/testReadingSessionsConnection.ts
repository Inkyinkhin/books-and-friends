import { supabase } from './supabase'

type Step =
  'configuration' | 'authentication' | 'public sessions' | 'my sessions'
export interface ConnectionCheck {
  step: Step
  success: boolean
  httpStatus: number | null
  code: string | null
  message: string
  explanation: string
  rowCount?: number
}
export interface ConnectionReport {
  success: boolean
  checkedAt: string
  checks: ConnectionCheck[]
}

function explainError(code: string | null, status: number | null) {
  if (code === 'NO_SESSION' || code === 'session_not_found')
    return 'Sign in on this same origin, then retry. localhost and 127.0.0.1 have separate browser sessions.'
  if (code === 'PGRST202')
    return 'The Data API could not find this RPC signature. Check the project URL, function name, exposed public schema, and schema cache. This does not prove a permission failure.'
  if (code === '42501' || status === 403)
    return 'The server rejected authorization. Check the signed-in identity and the existing function/schema grants; this diagnostic does not change them.'
  if (status === 401 || code === 'PGRST301' || code === 'bad_jwt')
    return 'The server rejected authentication. The session or API key may be invalid, expired, or for a different project. Sign in again and check the configured project.'
  if (code === '22023')
    return 'The database rejected the RPC arguments. Compare them with the applied function signature.'
  if (status === 0 || code === 'NETWORK_ERROR')
    return 'No successful HTTP response was available. Check connectivity and the browser Network panel for DNS, CORS, blocked requests, or an unavailable project.'
  return 'Read the server message and inspect the request in the browser Network panel. No schema or policy changes were attempted.'
}

/**
 * Run manually from the Vite browser console. Uses the app's existing client and
 * stored login; does not create a second client or read/log raw session tokens.
 * Only getUser and the read-only list_reading_sessions RPC are called.
 */
export async function testReadingSessionsConnection(): Promise<ConnectionReport> {
  const checks: ConnectionCheck[] = []
  const report = () => ({
    success: checks.length === 3 && checks.every((check) => check.success),
    checkedAt: new Date().toISOString(),
    checks,
  })
  if (!import.meta.env.DEV || !supabase) {
    checks.push({
      step: 'configuration',
      success: false,
      httpStatus: null,
      code: 'NOT_CONFIGURED',
      message:
        'Run this diagnostic in the Vite development app with Supabase configured.',
      explanation:
        'Both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set before starting Vite.',
    })
    return report()
  }

  try {
    // getUser contacts Supabase Auth to verify the existing login, rather than
    // treating a locally cached user object as proof of authentication.
    const { data, error } = await supabase.auth.getUser()
    if (error || !data.user) {
      const code =
        error?.name === 'AuthSessionMissingError'
          ? 'NO_SESSION'
          : error?.name === 'AuthRetryableFetchError'
            ? 'NETWORK_ERROR'
            : error
              ? (error.code ?? 'AUTH_ERROR')
              : 'NO_SESSION'
      const status = error?.status ?? null
      checks.push({
        step: 'authentication',
        success: false,
        httpStatus: status,
        code,
        message: error?.message ?? 'No signed-in user was found.',
        explanation: explainError(code, status),
      })
      return report()
    }
    checks.push({
      step: 'authentication',
      success: true,
      httpStatus: null,
      code: null,
      message: 'Supabase Auth verified the signed-in user.',
      explanation:
        'The existing client will attach this session’s access token to each RPC. No user ID is supplied as an RPC argument.',
    })
  } catch {
    checks.push({
      step: 'authentication',
      success: false,
      httpStatus: null,
      code: 'NETWORK_ERROR',
      message: 'The authentication check could not complete.',
      explanation: explainError('NETWORK_ERROR', null),
    })
    return report()
  }

  for (const scope of ['public', 'mine'] as const) {
    const step = scope === 'public' ? 'public sessions' : 'my sessions'
    try {
      const { data, error, status } = await supabase.rpc(
        'list_reading_sessions',
        {
          p_scope: scope,
          p_limit: 5,
        },
      )
      if (error) {
        checks.push({
          step,
          success: false,
          httpStatus: status,
          code: error.code || null,
          message: error.message,
          explanation: explainError(error.code || null, status),
        })
      } else if (status >= 200 && status < 300 && Array.isArray(data)) {
        checks.push({
          step,
          success: true,
          httpStatus: status,
          code: null,
          rowCount: data.length,
          message: `list_reading_sessions returned successfully for scope "${scope}".`,
          explanation:
            data.length === 0
              ? scope === 'public'
                ? 'An empty array is valid: no public sessions were returned. Local demo books are not stored in Supabase.'
                : 'An empty array is valid: this user has no active reading sessions in Supabase. Local demo memberships are separate.'
              : `The database returned ${data.length} accessible session summary row(s). Session contents are omitted from this report.`,
        })
      } else {
        checks.push({
          step,
          success: false,
          httpStatus: status,
          code: 'UNEXPECTED_RESPONSE',
          message:
            'The RPC did not return the expected successful array response.',
          explanation:
            'Compare the deployed function result type with the migration. No rows or schema were changed.',
        })
      }
    } catch {
      checks.push({
        step,
        success: false,
        httpStatus: null,
        code: 'NETWORK_ERROR',
        message: 'The RPC request could not complete.',
        explanation: explainError('NETWORK_ERROR', null),
      })
    }
  }
  return report()
}
