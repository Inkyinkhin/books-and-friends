import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testReadingSessionsConnection } from './testReadingSessionsConnection'

const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: client }))
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('DEV', true)
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: 'signed-in-user' } },
    error: null,
  })
})
afterEach(() => vi.unstubAllEnvs())

describe('read-only authenticated connection diagnostic', () => {
  it('verifies the user and tests both RPC scopes, treating empty arrays as success', async () => {
    client.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
    const result = await testReadingSessionsConnection()
    expect(result.success).toBe(true)
    expect(client.auth.getUser).toHaveBeenCalledOnce()
    expect(client.auth.getUser.mock.invocationCallOrder[0]).toBeLessThan(
      client.rpc.mock.invocationCallOrder[0],
    )
    expect(client.rpc.mock.calls).toEqual([
      ['list_reading_sessions', { p_scope: 'public', p_limit: 5 }],
      ['list_reading_sessions', { p_scope: 'mine', p_limit: 5 }],
    ])
    expect(
      result.checks
        .slice(1)
        .every((check) => check.rowCount === 0 && check.httpStatus === 200),
    ).toBe(true)
  })

  it('stops before RPC calls when there is no authenticated session', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: {
        name: 'AuthSessionMissingError',
        message: 'Auth session missing!',
        status: 400,
      },
    })
    const result = await testReadingSessionsConnection()
    expect(result.success).toBe(false)
    expect(result.checks[0].code).toBe('NO_SESSION')
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('reports permission rejection without trying other operations or policy changes', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      status: 403,
      error: {
        code: '42501',
        message: 'permission denied for function list_reading_sessions',
      },
    })
    const result = await testReadingSessionsConnection()
    expect(result.success).toBe(false)
    expect(result.checks[1]).toMatchObject({ httpStatus: 403, code: '42501' })
    expect(
      client.rpc.mock.calls.every(
        (call) => call[0] === 'list_reading_sessions',
      ),
    ).toBe(true)
  })

  it('distinguishes an unavailable RPC from a permission failure', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      status: 404,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function in the schema cache',
      },
    })
    const result = await testReadingSessionsConnection()
    expect(result.checks[1].code).toBe('PGRST202')
    expect(result.checks[1].explanation).toContain('signature')
  })

  it('does not report success for a successful HTTP response with an unexpected payload', async () => {
    client.rpc.mockResolvedValue({ data: null, status: 200, error: null })
    const result = await testReadingSessionsConnection()
    expect(result.success).toBe(false)
    expect(result.checks[1].code).toBe('UNEXPECTED_RESPONSE')
  })

  it('does not include the user, tokens, or book contents in the report', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: { id: 'private-user-id', email: 'private@example.com' } },
      error: null,
    })
    client.rpc.mockResolvedValue({
      data: [{ book_title: 'A private book title' }],
      status: 200,
      error: null,
    })
    const result = await testReadingSessionsConnection()
    expect(result.checks[1].rowCount).toBe(1)
    expect(JSON.stringify(result)).not.toMatch(
      /private-user-id|private@example.com|A private book title|access_token|refresh_token/,
    )
  })

  it('handles a failed network request without claiming a server permission failure', async () => {
    client.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await testReadingSessionsConnection()
    expect(result.success).toBe(false)
    expect(result.checks[1]).toMatchObject({
      code: 'NETWORK_ERROR',
      httpStatus: null,
    })
  })

  it('does not execute outside the development app', async () => {
    vi.stubEnv('DEV', false)
    expect((await testReadingSessionsConnection()).success).toBe(false)
    expect(client.auth.getUser).not.toHaveBeenCalled()
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('distinguishes an Auth transport failure from a missing session', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: {
        name: 'AuthRetryableFetchError',
        message: 'Failed to fetch',
        status: 0,
      },
    })
    const result = await testReadingSessionsConnection()
    expect(result.checks[0].code).toBe('NETWORK_ERROR')
    expect(client.rpc).not.toHaveBeenCalled()
  })
})
