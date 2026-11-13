import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import {
  fetchReadingRoom,
  ReadingRoomAccessError,
  updateSavedReadingProgress,
} from './readingRoom'

const client = vi.hoisted(() => ({
  auth: { getUser: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}))
vi.mock('./supabase', () => ({ supabase: client }))
const sessionId = '10000000-0000-4000-8000-000000000001'
const userId = 'reader-a'
const book = {
  id: sessionId,
  book_title: 'Atomic Habits',
  book_author: 'James Clear',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'peach',
  created_by: userId,
  created_at: '2026-11-13T10:00:00Z',
  creator: { display_name: 'Alex Reader' },
}
const members = [
  {
    user_id: userId,
    completed_chapters: 5,
    profile: { display_name: 'Alex Reader' },
  },
  {
    user_id: 'reader-b',
    completed_chapters: 9,
    profile: { display_name: 'Sam Reader' },
  },
]
const ok = (data: unknown) => ({ data, error: null, status: 200 })
type Query = ReturnType<typeof query>
let queries: Array<{ table: string; builder: Query }>
let responses: unknown[]
function query(response: unknown) {
  const promise = Promise.resolve(response)
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(() => promise),
    then: promise.then.bind(promise),
  }
  return builder
}
beforeEach(() => {
  vi.resetAllMocks()
  queries = []
  responses = [ok({ user_id: userId }), ok(book), ok(members)]
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: userId } },
    error: null,
  })
  client.from.mockImplementation((table: string) => {
    const builder = query(responses.shift())
    queries.push({ table, builder })
    return builder
  })
})

describe('authenticated chapter progress saves', () => {
  it.each([0, 5, 20])(
    'saves chapter %s using only the existing RPC parameters',
    async (completed) => {
      client.rpc.mockResolvedValue({
        data: completed,
        error: null,
        status: 200,
      })
      expect(
        await updateSavedReadingProgress(sessionId, userId, completed, 20),
      ).toBe(completed)
      expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
        'update_reading_progress',
        { p_session_id: sessionId, p_completed_chapters: completed },
      )
      expect(client.from).not.toHaveBeenCalled()
    },
  )
  it.each([-1, 21, 1.5, NaN, Infinity])(
    'rejects invalid progress %s without sending a write',
    async (completed) => {
      await expect(
        updateSavedReadingProgress(sessionId, userId, completed, 20),
      ).rejects.toThrow('whole chapter count')
      expect(client.auth.getUser).not.toHaveBeenCalled()
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('does not send a write for a different authenticated account', async () => {
    await expect(
      updateSavedReadingProgress(sessionId, 'previous-reader', 5, 20),
    ).rejects.toThrow('sign-in changed or expired')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('reports an expired sign-in without writing', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: 'AuthSessionMissingError', status: 400 },
    })
    await expect(
      updateSavedReadingProgress(sessionId, userId, 5, 20),
    ).rejects.toThrow('sign-in changed or expired')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('preserves a useful backend validation or rate-limit error', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'P0001',
        message: 'Too many requests. Please try again shortly.',
      },
      status: 400,
    })
    await expect(
      updateSavedReadingProgress(sessionId, userId, 5, 20),
    ).rejects.toThrow('Too many requests')
  })
  it('does not confirm a save after membership authorization is denied', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'Resource unavailable.' },
      status: 403,
    })
    await expect(
      updateSavedReadingProgress(sessionId, userId, 5, 20),
    ).rejects.toThrow('no longer have permission')
  })
  it('does not accept a malformed or mismatched RPC result as a saved value', async () => {
    client.rpc.mockResolvedValue({ data: 4, error: null, status: 200 })
    await expect(
      updateSavedReadingProgress(sessionId, userId, 5, 20),
    ).rejects.toThrow('did not confirm')
  })
  it('makes no automatic write retry after a network interruption', async () => {
    client.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      updateSavedReadingProgress(sessionId, userId, 5, 20),
    ).rejects.toThrow('Could not confirm the progress save')
    expect(client.rpc).toHaveBeenCalledOnce()
  })
})

describe('SELECT-only saved reading room', () => {
  it('disambiguates creator and participant relationships in real SDK requests when bare embeds return PGRST201', async () => {
    const requests: URL[] = []
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      requests.push(url)
      const select = url.searchParams.get('select') ?? ''
      let data: unknown
      let status = 200
      if (url.pathname.endsWith('/reading_sessions')) {
        if (
          select.includes(
            'creator:profiles!reading_sessions_created_by_fkey(display_name)',
          )
        )
          data = [book]
        else {
          status = 300
          data = {
            code: 'PGRST201',
            message:
              "Could not embed because more than one relationship was found for 'reading_sessions' and 'profiles'.",
          }
        }
      } else if (select === 'user_id') data = [{ user_id: userId }]
      else if (
        select.includes(
          'profile:profiles!session_memberships_user_id_fkey(display_name)',
        )
      )
        data = members
      else {
        status = 300
        data = {
          code: 'PGRST201',
          message: 'Ambiguous participant profile relationship.',
        }
      }
      return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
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
        global: { fetch },
      },
    )
    client.from.mockImplementation((table: string) => sdk.from(table))
    const result = await fetchReadingRoom(sessionId, userId)
    expect(result.book.creatorName).toBe('Alex Reader')
    expect(result.completed).toBe(5)
    expect(result.participants[1].displayName).toBe('Sam Reader')
    expect(requests).toHaveLength(3)
    expect(requests[1].searchParams.get('select')).toContain(
      'creator:profiles!reading_sessions_created_by_fkey(display_name)',
    )
    expect(requests[2].searchParams.get('select')).toContain(
      'profile:profiles!session_memberships_user_id_fkey(display_name)',
    )
    expect(requests[0].searchParams.get('user_id')).toBe(`eq.${userId}`)
    expect(requests[2].searchParams.get('left_at')).toBe('is.null')
  })
  it('checks active membership and returns real book, names, and saved progress', async () => {
    const result = await fetchReadingRoom(sessionId, userId)
    expect(result.book).toMatchObject({
      id: sessionId,
      title: 'Atomic Habits',
      chapters: 20,
      cover: 'peach',
      creatorName: 'Alex Reader',
    })
    expect(result.completed).toBe(5)
    expect(result.participants).toEqual([
      { userId, displayName: 'Alex Reader', completed: 5 },
      { userId: 'reader-b', displayName: 'Sam Reader', completed: 9 },
    ])
    expect(queries.map((item) => item.table)).toEqual([
      'session_memberships',
      'reading_sessions',
      'session_memberships',
    ])
    expect(queries[0].builder.eq.mock.calls).toEqual([
      ['session_id', sessionId],
      ['user_id', userId],
    ])
    expect(queries[0].builder.is).toHaveBeenCalledWith('left_at', null)
    expect(queries[1].builder.eq).toHaveBeenCalledWith('id', sessionId)
    expect(queries[2].builder.is).toHaveBeenCalledWith('left_at', null)
    expect(queries[2].builder.select).toHaveBeenCalledWith(
      'user_id,completed_chapters,profile:profiles!session_memberships_user_id_fkey(display_name)',
    )
  })
  it.each([null, { user_id: 'someone-else' }])(
    'stops before book queries when membership is unavailable: %j',
    async (membership) => {
      responses = [ok(membership)]
      await expect(fetchReadingRoom(sessionId, userId)).rejects.toBeInstanceOf(
        ReadingRoomAccessError,
      )
      expect(client.from).toHaveBeenCalledTimes(1)
    },
  )
  it('does not expose public book metadata to a nonparticipant through the detail flow', async () => {
    responses = [ok(null), ok({ ...book, visibility: 'public' })]
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toThrow(
      'unavailable or you don’t have access',
    )
    expect(client.from).not.toHaveBeenCalledWith('reading_sessions')
  })
  it('treats an unavailable book as an access state without falling back to the demo', async () => {
    responses[1] = ok(null)
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toBeInstanceOf(
      ReadingRoomAccessError,
    )
    expect(client.from).toHaveBeenCalledTimes(2)
  })
  it.each([401, 403])(
    'reports a denied response as unauthorized: %s',
    async (status) => {
      responses = [
        {
          data: null,
          error: { code: '42501', message: 'permission denied' },
          status,
        },
      ]
      await expect(fetchReadingRoom(sessionId, userId)).rejects.toBeInstanceOf(
        ReadingRoomAccessError,
      )
    },
  )
  it('keeps request failures distinct from authorization failures', async () => {
    responses[2] = {
      data: null,
      error: { message: 'Failed to fetch' },
      status: 0,
    }
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toThrow(
      'Failed to fetch',
    )
  })
  it('uses the same access result for an invalid UUID without sending it to Supabase', async () => {
    await expect(
      fetchReadingRoom('midnight-library', userId),
    ).rejects.toBeInstanceOf(ReadingRoomAccessError)
    expect(client.auth.getUser).not.toHaveBeenCalled()
    expect(client.from).not.toHaveBeenCalled()
  })
  it('requires the expected authenticated account before querying', async () => {
    await expect(
      fetchReadingRoom(sessionId, 'previous-user'),
    ).rejects.toBeInstanceOf(ReadingRoomAccessError)
    expect(client.from).not.toHaveBeenCalled()
  })
  it('does not mistake an Auth network error for permission to read', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: {
        name: 'AuthRetryableFetchError',
        status: 0,
        message: 'Failed to fetch',
      },
    })
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toThrow(
      'Could not verify your sign-in',
    )
    expect(client.from).not.toHaveBeenCalled()
  })
  it('does not invent names when profiles are unavailable or the creator was deleted', async () => {
    responses[1] = ok({ ...book, created_by: null, creator: null })
    responses[2] = ok(members.map((member) => ({ ...member, profile: null })))
    const room = await fetchReadingRoom(sessionId, userId)
    expect(room.book.creatorName).toBeNull()
    expect(room.book.creatorId).toBeNull()
    expect(
      room.participants.every((member) => member.displayName === null),
    ).toBe(true)
    expect(room.completed).toBe(5)
  })
  it('rejects invalid progress instead of displaying a fake zero', async () => {
    responses[2] = ok([{ ...members[0], completed_chapters: 21 }])
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toThrow(
      'unexpected participant progress',
    )
  })
  it('fetches all active participants with a stable cursor', async () => {
    const page = [
      members[0],
      ...Array.from({ length: 99 }, (_, index) => ({
        ...members[1],
        user_id: `reader-${index.toString().padStart(3, '0')}`,
      })),
    ]
    responses[2] = ok(page)
    responses.push(ok([{ ...members[1], user_id: 'reader-last' }]))
    expect(
      (await fetchReadingRoom(sessionId, userId)).participants,
    ).toHaveLength(101)
    expect(queries[3].builder.gt).toHaveBeenCalledWith('user_id', 'reader-098')
  })
  it('does not show a room if membership disappears during retrieval', async () => {
    responses[2] = ok([members[1]])
    await expect(fetchReadingRoom(sessionId, userId)).rejects.toBeInstanceOf(
      ReadingRoomAccessError,
    )
  })
})
