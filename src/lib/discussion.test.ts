import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DiscussionAccessError,
  fetchCommentPage,
  validateCommentBody,
  writeReadingComment,
} from './discussion'
const client = vi.hoisted(() => ({
  auth: { getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}))
vi.mock('./supabase', () => ({ supabase: client }))
const sessionId = '10000000-0000-4000-8000-000000000001'
const userId = '20000000-0000-4000-8000-000000000001'
const other = '20000000-0000-4000-8000-000000000002'
const commentId = '30000000-0000-4000-8000-000000000001'
const requestId = '40000000-0000-4000-8000-000000000001'
const row = {
  id: commentId,
  session_id: sessionId,
  author_id: userId,
  body: 'A thoughtful sentence.',
  created_at: '2026-11-13T10:00:00.123456+00:00',
  updated_at: '2026-11-13T10:00:00.123456+00:00',
  author: { display_name: 'A Reader' },
}
const result = (data: unknown, status = 200, error: unknown = null) => ({
  data,
  status,
  error,
})
let responses: ReturnType<typeof result>[]
let queries: {
  table: string
  select: ReturnType<typeof vi.fn>
  eq: ReturnType<typeof vi.fn>
  is: ReturnType<typeof vi.fn>
  order: ReturnType<typeof vi.fn>
  limit: ReturnType<typeof vi.fn>
  or: ReturnType<typeof vi.fn>
  maybeSingle: ReturnType<typeof vi.fn>
}[]
beforeEach(() => {
  vi.resetAllMocks()
  queries = []
  responses = []
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: userId } },
    error: null,
  })
  client.from.mockImplementation((table) => {
    const query = {
      table,
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      or: vi.fn(),
      maybeSingle: vi.fn(),
      then: (resolve: (value: unknown) => void) =>
        Promise.resolve(responses.shift()).then(resolve),
    }
    for (const method of [
      'select',
      'eq',
      'is',
      'order',
      'limit',
      'or',
    ] as const)
      query[method].mockReturnValue(query)
    query.maybeSingle.mockImplementation(async () => responses.shift())
    queries.push(query)
    return query
  })
  client.rpc.mockResolvedValue(result(null, 204))
})
describe('RLS-scoped discussion reads', () => {
  it('requires an active membership before selecting only session comments and display names', async () => {
    responses.push(result({ user_id: userId }), result([row]))
    expect(await fetchCommentPage(sessionId, userId)).toEqual({
      comments: [
        {
          id: commentId,
          authorId: userId,
          authorName: 'A Reader',
          body: row.body,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      ],
      older: null,
    })
    expect(queries[0].table).toBe('session_memberships')
    expect(queries[0].eq).toHaveBeenCalledWith('session_id', sessionId)
    expect(queries[0].eq).toHaveBeenCalledWith('user_id', userId)
    expect(queries[0].is).toHaveBeenCalledWith('left_at', null)
    expect(queries[1].select).toHaveBeenCalledExactlyOnceWith(
      'id,session_id,author_id,body,created_at,updated_at,author:profiles!comments_author_id_fkey(display_name)',
    )
    expect(queries[1].eq).toHaveBeenCalledExactlyOnceWith(
      'session_id',
      sessionId,
    )
    expect(queries[1].order.mock.calls).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(queries[1].limit).toHaveBeenCalledWith(21)
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('builds the scoped, disambiguated cursor query through the real Supabase SDK', async () => {
    const requests: URL[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      requests.push(url)
      return new Response(
        JSON.stringify(
          url.pathname.endsWith('/session_memberships')
            ? [{ user_id: userId }]
            : [row],
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    const sdk = createClient(
      'https://bookclub-test.supabase.co',
      'test-publishable-key',
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: { fetch: fetcher },
      },
    )
    client.from.mockImplementation((table: string) => sdk.from(table))
    await fetchCommentPage(sessionId, userId, {
      createdAt: row.created_at,
      id: '30000000-0000-4000-8000-000000000002',
    })
    const url = requests[1]
    expect(url.searchParams.get('session_id')).toBe(`eq.${sessionId}`)
    expect(url.searchParams.get('select')).toContain(
      'author:profiles!comments_author_id_fkey(display_name)',
    )
    expect(url.searchParams.get('order')).toBe('created_at.desc,id.desc')
    expect(url.searchParams.get('or')).toBe(
      `(created_at.lt.${row.created_at},and(created_at.eq.${row.created_at},id.lt.30000000-0000-4000-8000-000000000002))`,
    )
    expect(url.searchParams.get('limit')).toBe('21')
  })
  it('distinguishes empty discussion from unauthorized membership', async () => {
    responses.push(result({ user_id: userId }), result([]))
    expect(await fetchCommentPage(sessionId, userId)).toEqual({
      comments: [],
      older: null,
    })
    responses.push(result(null))
    await expect(fetchCommentPage(sessionId, userId)).rejects.toBeInstanceOf(
      DiscussionAccessError,
    )
    expect(client.from).toHaveBeenCalledTimes(3)
  })
  it('loads the latest page chronologically and preserves microseconds in the timestamp/UUID cursor', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({
      ...row,
      id: `30000000-0000-4000-8000-${String(30 - i).padStart(12, '0')}`,
    }))
    responses.push(result({ user_id: userId }), result(rows))
    const page = await fetchCommentPage(sessionId, userId)
    expect(page.comments).toHaveLength(20)
    expect(page.comments[0].id).toBe(rows[19].id)
    expect(page.comments.at(-1)?.id).toBe(rows[0].id)
    expect(page.older).toEqual({ id: rows[19].id, createdAt: row.created_at })
    responses.push(result({ user_id: userId }), result([rows[20]]))
    await fetchCommentPage(sessionId, userId, page.older!)
    expect(queries[3].or).toHaveBeenCalledWith(
      `created_at.lt.${row.created_at},and(created_at.eq.${row.created_at},id.lt.${rows[19].id})`,
    )
  })
  it('uses neutral fallbacks for unavailable/deleted profiles, without reading emails', async () => {
    responses.push(
      result({ user_id: userId }),
      result([{ ...row, author_id: null, author: null }]),
    )
    expect(
      (await fetchCommentPage(sessionId, userId)).comments[0].authorName,
    ).toBe('Former reader')
  })
  it('rejects nonmember, expired-account, forbidden, malformed, and transport responses', async () => {
    await expect(fetchCommentPage(sessionId, other)).rejects.toBeInstanceOf(
      DiscussionAccessError,
    )
    expect(client.from).not.toHaveBeenCalled()
    responses.push(result(null, 403, { code: '42501' }))
    await expect(fetchCommentPage(sessionId, userId)).rejects.toBeInstanceOf(
      DiscussionAccessError,
    )
    responses.push(
      result({ user_id: userId }),
      result([{ ...row, session_id: other }]),
    )
    await expect(fetchCommentPage(sessionId, userId)).rejects.toThrow(
      'unexpected',
    )
    responses.push(
      result({ user_id: userId }),
      result(null, 503, { message: 'offline' }),
    )
    await expect(fetchCommentPage(sessionId, userId)).rejects.toThrow(
      'Could not load',
    )
    client.from.mockImplementationOnce(() => {
      throw new TypeError('Failed to fetch')
    })
    await expect(fetchCommentPage(sessionId, userId)).rejects.toThrow(
      'Failed to fetch',
    )
  })
  it('rejects invalid cursors before building a PostgREST filter', async () => {
    await expect(
      fetchCommentPage(sessionId, userId, {
        id: commentId,
        createdAt: 'unsafe,filter',
      }),
    ).rejects.toThrow('cursor')
    expect(client.from).not.toHaveBeenCalled()
  })
})
describe('checked comment mutations', () => {
  it('posts with the exact verified RPC signature and stable caller-provided request UUID', async () => {
    client.rpc.mockResolvedValue(result(commentId))
    expect(
      await writeReadingComment({
        action: 'post',
        sessionId,
        userId,
        body: '  A thought.  ',
        requestId,
      }),
    ).toBe(commentId)
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith('post_comment', {
      p_session_id: sessionId,
      p_body: 'A thought.',
      p_client_request_id: requestId,
    })
    expect(client.from).not.toHaveBeenCalled()
  })
  it.each(['', '  \n\t ', 'x'.repeat(5001)])(
    'rejects invalid body without writing',
    async (body) => {
      await expect(
        writeReadingComment({
          action: 'post',
          sessionId,
          userId,
          body,
          requestId,
        }),
      ).rejects.toThrow('1 and 5,000')
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('counts Unicode characters consistently with PostgreSQL rather than UTF-16 code units', () => {
    expect(validateCommentBody('📚'.repeat(5000))).toHaveLength(10000)
    expect(() => validateCommentBody('📚'.repeat(5001))).toThrow()
  })
  it.each(['edit', 'delete'] as const)(
    'checks ownership and calls %s without inventing a session/user RPC parameter',
    async (action) => {
      responses.push(result({ author_id: userId }))
      await writeReadingComment({
        action,
        sessionId,
        userId,
        commentId,
        body: 'Changed.',
      })
      expect(queries[0].eq).toHaveBeenCalledWith('session_id', sessionId)
      expect(queries[0].eq).toHaveBeenCalledWith('id', commentId)
      expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
        `${action}_comment`,
        action === 'edit'
          ? { p_comment_id: commentId, p_body: 'Changed.' }
          : { p_comment_id: commentId },
      )
    },
  )
  it.each(['edit', 'delete'] as const)(
    'prevents unauthorized %s in the service as well as the UI',
    async (action) => {
      responses.push(result({ author_id: other }))
      await expect(
        writeReadingComment({
          action,
          sessionId,
          userId,
          commentId,
          body: 'Changed.',
        }),
      ).rejects.toBeInstanceOf(DiscussionAccessError)
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('still handles a backend membership/ownership rejection after preflight', async () => {
    responses.push(result({ author_id: userId }))
    client.rpc.mockResolvedValue(result(null, 403, { code: '42501' }))
    await expect(
      writeReadingComment({
        action: 'edit',
        sessionId,
        userId,
        commentId,
        body: 'Changed.',
      }),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
  })
  it('rejects an expired Auth session before a read or mutation', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthSessionMissingError', status: 401 },
    })
    await expect(fetchCommentPage(sessionId, userId)).rejects.toBeInstanceOf(
      DiscussionAccessError,
    )
    await expect(
      writeReadingComment({
        action: 'post',
        sessionId,
        userId,
        body: 'Thought.',
        requestId,
      }),
    ).rejects.toBeInstanceOf(DiscussionAccessError)
    expect(client.from).not.toHaveBeenCalled()
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('does not retry an uncertain post automatically', async () => {
    client.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      writeReadingComment({
        action: 'post',
        sessionId,
        userId,
        body: 'Thought.',
        requestId,
      }),
    ).rejects.toMatchObject({ outcomeUnknown: true })
    expect(client.rpc).toHaveBeenCalledOnce()
  })
})
