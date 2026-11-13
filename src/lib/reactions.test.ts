import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DiscussionAccessError } from './discussion'
import { fetchReadingReactions, setReadingReaction } from './reactions'
const client = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), getSession: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}))
vi.mock('./supabase', () => ({ supabase: client }))
const sessionId = '10000000-0000-4000-8000-000000000001',
  userId = '20000000-0000-4000-8000-000000000001',
  other = '20000000-0000-4000-8000-000000000002',
  commentId = '30000000-0000-4000-8000-000000000001'
const response = (data: unknown, status = 200, error: unknown = null) => ({
  data,
  status,
  error,
})
const row = (actor = userId, emoji = '👍', id = commentId) => ({
  comment_id: id,
  user_id: actor,
  emoji,
  comment: { session_id: sessionId },
})
let results: ReturnType<typeof response>[],
  rpcResult: ReturnType<typeof response>,
  rpcFailure: Error | null
let queries: Record<string, ReturnType<typeof vi.fn>>[]
const rpcHeader = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  results = []
  queries = []
  rpcResult = response(true)
  rpcFailure = null
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: userId } },
    error: null,
  })
  client.auth.getSession.mockResolvedValue({
    data: {
      session: {
        user: { id: userId },
        access_token: 'synthetic-reaction-token-A',
      },
    },
    error: null,
  })
  client.from.mockImplementation(() => {
    const query: Record<string, ReturnType<typeof vi.fn>> = {}
    for (const key of [
      'select',
      'eq',
      'is',
      'in',
      'order',
      'limit',
      'or',
      'setHeader',
    ])
      query[key] = vi.fn().mockReturnValue(query)
    query.maybeSingle = vi.fn(async () => results.shift())
    query.then = vi.fn((resolve: (value: unknown) => void) =>
      Promise.resolve(results.shift()).then(resolve),
    )
    queries.push(query)
    return query
  })
  const rpcQuery = {
    setHeader: rpcHeader,
    then: (
      resolve: (value: unknown) => void,
      reject: (error: unknown) => void,
    ) =>
      rpcFailure
        ? Promise.reject(rpcFailure).then(resolve, reject)
        : Promise.resolve(rpcResult).then(resolve, reject),
  }
  rpcHeader.mockReturnValue(rpcQuery)
  client.rpc.mockReturnValue(rpcQuery)
})
describe('RLS-scoped reaction reads', () => {
  it('aggregates multiple members, tracks only the caller selections, and preserves different emoji', async () => {
    results.push(
      response({ user_id: userId }),
      response([row(), row(other), row(userId, '❤️'), row(other, '📚')]),
    )
    expect(await fetchReadingReactions(sessionId, userId, [commentId])).toEqual(
      {
        [commentId]: {
          '👍': { count: 2, selected: true },
          '❤️': { count: 1, selected: true },
          '📚': { count: 1, selected: false },
        },
      },
    )
    expect(client.from.mock.calls.map(([table]) => table)).toEqual([
      'session_memberships',
      'comment_reactions',
    ])
    expect(queries[1].select).toHaveBeenCalledWith(
      'comment_id,user_id,emoji,comment:comments!comment_reactions_comment_id_fkey!inner(session_id)',
    )
    expect(queries[1].eq).toHaveBeenCalledWith('comment.session_id', sessionId)
    expect(queries[1].in).toHaveBeenCalledWith('comment_id', [commentId])
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('distinguishes zero reactions from unauthorized access', async () => {
    results.push(response({ user_id: userId }), response([]))
    expect(await fetchReadingReactions(sessionId, userId, [commentId])).toEqual(
      { [commentId]: {} },
    )
    results.push(response(null))
    await expect(
      fetchReadingReactions(sessionId, userId, [commentId]),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    expect(client.from).toHaveBeenCalledTimes(3)
  })
  it('paginates past the first response and deduplicates returned rows', async () => {
    const page = Array.from({ length: 200 }, (_, i) =>
      row(`20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`),
    )
    results.push(
      response({ user_id: userId }),
      response(page),
      response([page[199], row(other, '❤️')]),
    )
    const data = await fetchReadingReactions(sessionId, userId, [commentId])
    expect(data[commentId]['👍']).toEqual({ count: 200, selected: true })
    expect(data[commentId]['❤️']).toEqual({ count: 1, selected: false })
    expect(queries[2].or).toHaveBeenCalledWith(
      expect.stringContaining(`user_id.gt.${page[199].user_id}`),
    )
    expect(queries[2].or).toHaveBeenCalledWith(
      expect.stringContaining('emoji.gt.👍'),
    )
  })
  it('bounds comment-ID batches when older pages are displayed', async () => {
    const ids = Array.from(
      { length: 21 },
      (_, i) => `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    )
    results.push(response({ user_id: userId }), response([]), response([]))
    expect(
      Object.keys(await fetchReadingReactions(sessionId, userId, ids)),
    ).toHaveLength(21)
    expect(queries[1].in).toHaveBeenCalledWith('comment_id', ids.slice(0, 20))
    expect(queries[2].in).toHaveBeenCalledWith('comment_id', ids.slice(20))
  })
  it.each([
    row(other, '🚀'),
    { ...row(), comment: { session_id: other } },
    row(other, '👍', sessionId),
  ])('rejects unexpected or cross-session reaction rows', async (record) => {
    results.push(response({ user_id: userId }), response([record]))
    await expect(
      fetchReadingReactions(sessionId, userId, [commentId]),
    ).rejects.toThrow('unexpected reactions')
  })
  it('does not query reactions without a displayed comment or after an account mismatch', async () => {
    expect(await fetchReadingReactions(sessionId, userId, [])).toEqual({})
    await expect(
      fetchReadingReactions(sessionId, other, [commentId]),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    expect(client.from).not.toHaveBeenCalled()
  })
  it('surfaces forbidden and network failures instead of reporting zero counts', async () => {
    results.push(
      response({ user_id: userId }),
      response(null, 403, { code: '42501' }),
    )
    await expect(
      fetchReadingReactions(sessionId, userId, [commentId]),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    results.push(
      response({ user_id: userId }),
      response(null, 503, { message: 'Offline' }),
    )
    await expect(
      fetchReadingReactions(sessionId, userId, [commentId]),
    ).rejects.toThrow('Could not load')
  })
  it('constructs the actual SDK inner-join filters without ambiguous relationships', async () => {
    const requests: URL[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      requests.push(url)
      return new Response(
        JSON.stringify(
          url.pathname.endsWith('/session_memberships')
            ? [{ user_id: userId }]
            : [row()],
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    const sdk = createClient('https://bookclub-test.supabase.co', 'test-key', {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: fetcher },
    })
    client.from.mockImplementation((table: string) => sdk.from(table))
    await fetchReadingReactions(sessionId, userId, [commentId])
    expect(requests[1].searchParams.get('comment.session_id')).toBe(
      `eq.${sessionId}`,
    )
    expect(requests[1].searchParams.get('comment_id')).toBe(`in.(${commentId})`)
    expect(requests[1].searchParams.get('select')).toContain(
      'comments!comment_reactions_comment_id_fkey!inner(session_id)',
    )
  })
})
describe('explicit desired-state reaction writes', () => {
  it.each([true, false])(
    'sends exact RPC parameters and accepts the boolean %s acknowledgement',
    async (active) => {
      results.push(response({ id: commentId }))
      rpcResult = response(active)
      expect(
        await setReadingReaction(sessionId, userId, commentId, '❤️', active),
      ).toBe(active)
      expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
        'set_comment_reaction',
        { p_comment_id: commentId, p_emoji: '❤️', p_active: active },
      )
      expect(queries[0].eq).toHaveBeenCalledWith('session_id', sessionId)
      expect(rpcHeader).toHaveBeenCalledWith(
        'Authorization',
        'Bearer synthetic-reaction-token-A',
      )
    },
  )
  it('keeps the original verified actor token if another account signs in during the operation', async () => {
    client.auth.getUser.mockImplementation(async (token?: string) => {
      if (token)
        client.auth.getSession.mockResolvedValue({
          data: {
            session: { user: { id: other }, access_token: 'synthetic-token-B' },
          },
          error: null,
        })
      return { data: { user: { id: userId } }, error: null }
    })
    results.push(response({ id: commentId }))
    await setReadingReaction(sessionId, userId, commentId, '👍', true)
    expect(queries[0].setHeader).toHaveBeenCalledWith(
      'Authorization',
      'Bearer synthetic-reaction-token-A',
    )
    expect(rpcHeader).toHaveBeenCalledWith(
      'Authorization',
      'Bearer synthetic-reaction-token-A',
    )
  })
  it('prevents nonmember/deleted-comment writes before calling the RPC', async () => {
    results.push(response(null))
    await expect(
      setReadingReaction(sessionId, userId, commentId, '👍', true),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('handles backend authorization rejection and a lost response without retrying automatically', async () => {
    results.push(response({ id: commentId }))
    rpcResult = response(null, 403, { code: '42501' })
    await expect(
      setReadingReaction(sessionId, userId, commentId, '👍', true),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    results.push(response({ id: commentId }))
    rpcFailure = new TypeError('Failed to fetch')
    await expect(
      setReadingReaction(sessionId, userId, commentId, '👍', true),
    ).rejects.toThrow('response was lost')
    expect(client.rpc).toHaveBeenCalledTimes(2)
  })
})
