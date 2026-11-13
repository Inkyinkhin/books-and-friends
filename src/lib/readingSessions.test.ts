import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COVER_STYLES, type CoverStyle } from './model'
import {
  createReadingSession,
  confirmCreatedReadingSession,
  SessionCreationError,
  listMyReadingSessions,
  listPublicReadingSessions,
  joinPublicReadingSession,
  leaveReadingSession,
} from './readingSessions'

const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: client }))
const input = {
  title: '  A Good Book  ',
  author: ' A. Reader ',
  chapters: 20,
  visibility: 'private' as const,
}
const receipt = { id: 'saved-session-id', userId: 'signed-in-user' }
const row = {
  id: receipt.id,
  book_title: 'A Good Book',
  book_author: 'A. Reader',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'olive',
  created_by: receipt.userId,
  created_at: '2026-11-12T09:00:00Z',
  is_joined: true,
  completed_chapters: 0,
}
beforeEach(() => {
  vi.resetAllMocks()
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: receipt.userId } },
    error: null,
  })
})

describe('authenticated My reading room reads', () => {
  const summary = {
    ...row,
    cover_style: 'olive',
    creator_name: 'Reader',
    participant_count: 2,
    comment_count: 0,
  }
  it('fetches only mine and includes joined sessions created by another member', async () => {
    client.rpc.mockResolvedValue({
      data: [{ ...summary, created_by: 'another-reader' }],
      error: null,
      status: 200,
    })
    const results = await listMyReadingSessions(receipt.userId)
    expect(results).toHaveLength(1)
    expect(results[0].created_by).toBe('another-reader')
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
      'list_reading_sessions',
      { p_scope: 'mine', p_limit: 50 },
    )
  })
  it('accepts an empty list without substituting any local books', async () => {
    client.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
    expect(await listMyReadingSessions(receipt.userId)).toEqual([])
  })
  it('handles a deleted creator and numeric counts returned as strings', async () => {
    client.rpc.mockResolvedValue({
      data: [
        {
          ...summary,
          created_by: null,
          creator_name: 'Former reader',
          participant_count: '2',
          comment_count: '3',
        },
      ],
      error: null,
      status: 200,
    })
    expect((await listMyReadingSessions(receipt.userId))[0]).toMatchObject({
      created_by: null,
      participant_count: 2,
      comment_count: 3,
    })
  })
  it('keeps pagination stable and deduplicates session IDs', async () => {
    const page = Array.from({ length: 50 }, (_, index) => ({
      ...summary,
      id: `session-${index}`,
    }))
    client.rpc
      .mockResolvedValueOnce({ data: page, error: null, status: 200 })
      .mockResolvedValueOnce({
        data: [page[49], { ...summary, id: 'last' }],
        error: null,
        status: 200,
      })
    expect(await listMyReadingSessions(receipt.userId)).toHaveLength(51)
    expect(client.rpc).toHaveBeenLastCalledWith('list_reading_sessions', {
      p_scope: 'mine',
      p_limit: 50,
      p_before_created_at: summary.created_at,
      p_before_id: 'session-49',
    })
  })
  it('does not silently show zero progress for an invalid database record', async () => {
    client.rpc.mockResolvedValue({
      data: [{ ...summary, completed_chapters: 999 }],
      error: null,
      status: 200,
    })
    await expect(listMyReadingSessions(receipt.userId)).rejects.toThrow(
      'unexpected book or progress',
    )
  })
  it('rejects a failed response rather than displaying demo data', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { message: 'permission denied' },
      status: 403,
    })
    await expect(listMyReadingSessions(receipt.userId)).rejects.toThrow(
      'permission denied',
    )
  })
  it('does not query a previous user’s list when the authenticated account changed', async () => {
    await expect(listMyReadingSessions('previous-user')).rejects.toThrow(
      'account changed',
    )
    expect(client.rpc).not.toHaveBeenCalled()
  })
})

describe('Supabase reading-session creation', () => {
  it.each(COVER_STYLES)(
    'sends the selected %s cover to the existing RPC',
    async (cover) => {
      client.rpc.mockResolvedValue({
        data: receipt.id,
        error: null,
        status: 200,
      })
      await createReadingSession({ ...input, cover })
      expect(client.rpc).toHaveBeenCalledWith(
        'create_reading_session',
        expect.objectContaining({ p_cover_style: cover }),
      )
    },
  )
  it('rejects unsupported cover values before contacting Supabase', async () => {
    await expect(
      createReadingSession({ ...input, cover: 'black' as CoverStyle }),
    ).rejects.toThrow('six supported cover colors')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('uses the existing authenticated client and sends only the exact RPC arguments', async () => {
    client.rpc.mockResolvedValue({ data: receipt.id, error: null, status: 200 })
    expect(await createReadingSession(input)).toEqual(receipt)
    expect(client.auth.getUser.mock.invocationCallOrder[0]).toBeLessThan(
      client.rpc.mock.invocationCallOrder[0],
    )
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
      'create_reading_session',
      {
        p_book_title: 'A Good Book',
        p_book_author: 'A. Reader',
        p_total_chapters: 20,
        p_visibility: 'private',
        p_cover_style: 'olive',
      },
    )
  })
  it('requires a signed-in user before any write', async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
    await expect(createReadingSession(input)).rejects.toThrow('Sign in before')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('does not mistake an Auth connection failure for a missing login', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: {
        name: 'AuthRetryableFetchError',
        status: 0,
        message: 'Failed to fetch',
      },
    })
    await expect(createReadingSession(input)).rejects.toThrow(
      'Could not verify your sign-in',
    )
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('rejects invalid form input before contacting Supabase', async () => {
    await expect(
      createReadingSession({ ...input, chapters: 0 }),
    ).rejects.toThrow('chapters')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('preserves a plain-object database error instead of reporting success', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied' },
      status: 403,
    })
    await expect(createReadingSession(input)).rejects.toThrow(
      'permission denied',
    )
  })
  it.each([0, 502])(
    'marks an unconfirmed write response as uncertain, without retrying it: %s',
    async (status) => {
      client.rpc.mockResolvedValue({
        data: null,
        error: { message: 'Unreachable' },
        status,
      })
      await expect(createReadingSession(input)).rejects.toMatchObject({
        outcomeUnknown: true,
      })
      expect(client.rpc).toHaveBeenCalledOnce()
    },
  )
  it('does not retry a thrown transport failure', async () => {
    client.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(createReadingSession(input)).rejects.toBeInstanceOf(
      SessionCreationError,
    )
    expect(client.rpc).toHaveBeenCalledOnce()
  })
  it('confirms the exact generated ID in the authenticated user’s sessions', async () => {
    client.rpc.mockResolvedValue({ data: [row], error: null, status: 200 })
    expect(await confirmCreatedReadingSession(receipt)).toEqual(row)
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
      'list_reading_sessions',
      { p_scope: 'mine', p_limit: 50 },
    )
  })
  it('can find the saved ID beyond the first page', async () => {
    const firstPage = Array.from({ length: 50 }, (_, index) => ({
      id: `newer-${index}`,
      created_at: '2026-11-12T10:00:00Z',
    }))
    client.rpc
      .mockResolvedValueOnce({ data: firstPage, error: null, status: 200 })
      .mockResolvedValueOnce({ data: [row], error: null, status: 200 })
    expect(await confirmCreatedReadingSession(receipt)).toEqual(row)
    expect(client.rpc).toHaveBeenLastCalledWith('list_reading_sessions', {
      p_scope: 'mine',
      p_limit: 50,
      p_before_created_at: '2026-11-12T10:00:00Z',
      p_before_id: 'newer-49',
    })
  })
  it('does not confirm another session with the same book title', async () => {
    client.rpc.mockResolvedValue({
      data: [{ ...row, id: 'different-id' }],
      error: null,
      status: 200,
    })
    await expect(confirmCreatedReadingSession(receipt)).rejects.toThrow(
      'not in your session list',
    )
    expect(
      client.rpc.mock.calls.every(
        (call) => call[0] === 'list_reading_sessions',
      ),
    ).toBe(true)
  })
  it('does not show confirmation after an account change', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: { id: 'another-user' } },
      error: null,
    })
    await expect(confirmCreatedReadingSession(receipt)).rejects.toThrow(
      'account changed',
    )
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('rejects a response owned by another account or with unexpected data', async () => {
    client.rpc.mockResolvedValue({
      data: [{ ...row, created_by: 'another-user' }],
      error: null,
      status: 200,
    })
    await expect(confirmCreatedReadingSession(receipt)).rejects.toThrow(
      'unexpected details',
    )
  })
  it('does not loop forever if a cursor page repeats', async () => {
    client.rpc.mockResolvedValue({
      data: Array.from({ length: 50 }, () => ({
        id: 'same',
        created_at: row.created_at,
      })),
      error: null,
      status: 200,
    })
    await expect(confirmCreatedReadingSession(receipt)).rejects.toThrow(
      'repeated a page',
    )
    expect(client.rpc).toHaveBeenCalledTimes(2)
  })
})

describe('public discovery and authenticated membership operations', () => {
  const publicRow = {
    ...row,
    id: '10000000-0000-4000-8000-000000000001',
    visibility: 'public',
    creator_name: 'Reader',
    participant_count: '1',
    is_joined: false,
    completed_chapters: null,
    comment_count: null,
  }
  it('preserves nonmember null progress and counts without revealing member data', async () => {
    client.rpc.mockResolvedValue({
      data: [publicRow],
      error: null,
      status: 200,
    })
    expect(await listPublicReadingSessions(receipt.userId)).toMatchObject({
      sessions: [
        { completed_chapters: null, is_joined: false, participant_count: 1 },
      ],
      next: null,
    })
  })
  it('uses the timestamp and UUID cursor with the public scope', async () => {
    const page = Array.from({ length: 12 }, (_, i) => ({
      ...publicRow,
      id: `session-${i}`,
    }))
    client.rpc.mockResolvedValue({ data: page, error: null, status: 200 })
    const result = await listPublicReadingSessions(receipt.userId)
    expect(result.next).toEqual({
      p_before_created_at: row.created_at,
      p_before_id: 'session-11',
    })
    client.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
    await listPublicReadingSessions(receipt.userId, result.next!)
    expect(client.rpc).toHaveBeenLastCalledWith('list_reading_sessions', {
      p_scope: 'public',
      p_limit: 12,
      ...result.next,
    })
  })
  it('rejects repeated cursor pages', async () => {
    client.rpc.mockResolvedValue({
      data: Array(12).fill(publicRow),
      error: null,
      status: 200,
    })
    await expect(
      listPublicReadingSessions(receipt.userId, {
        p_before_id: publicRow.id,
        p_before_created_at: publicRow.created_at,
      }),
    ).rejects.toThrow('repeated a page')
  })
  it.each([
    { ...publicRow, visibility: 'private' },
    { ...publicRow, completed_chapters: 3 },
    { ...publicRow, is_joined: true, completed_chapters: null },
  ])('rejects unexpected discovery data', async (record) => {
    client.rpc.mockResolvedValue({ data: [record], error: null, status: 200 })
    await expect(listPublicReadingSessions(receipt.userId)).rejects.toThrow(
      'unexpected',
    )
  })
  it.each(['join', 'leave'] as const)(
    'sends only session ID to %s, using the existing account',
    async (action) => {
      client.rpc.mockResolvedValue({
        data: action === 'join' ? publicRow.id : null,
        error: null,
        status: action === 'join' ? 200 : 204,
      })
      await (
        action === 'join' ? joinPublicReadingSession : leaveReadingSession
      )(publicRow.id, receipt.userId)
      expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
        `${action}_reading_session`,
        { p_session_id: publicRow.id },
      )
    },
  )
  it.each(['join', 'leave'] as const)(
    'prevents %s with a mismatched or expired account',
    async (action) => {
      const mutate =
        action === 'join' ? joinPublicReadingSession : leaveReadingSession
      await expect(mutate(publicRow.id, 'other')).rejects.toThrow(
        'account changed',
      )
      client.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: null,
      })
      await expect(mutate(publicRow.id, receipt.userId)).rejects.toThrow(
        'Sign in',
      )
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('handles unavailable private/missing joins without reporting success', async () => {
    client.rpc.mockResolvedValue({ data: null, error: null, status: 200 })
    await expect(
      joinPublicReadingSession(publicRow.id, receipt.userId),
    ).rejects.toThrow('unavailable or requires an invitation')
  })
  it.each(['join', 'leave'] as const)(
    'surfaces %s permission errors and never automatically retries a lost response',
    async (action) => {
      const mutate =
        action === 'join' ? joinPublicReadingSession : leaveReadingSession
      client.rpc.mockResolvedValue({
        data: null,
        error: { message: 'permission denied' },
        status: 403,
      })
      await expect(mutate(publicRow.id, receipt.userId)).rejects.toThrow(
        'permission denied',
      )
      client.rpc.mockClear().mockRejectedValue(new TypeError('Failed to fetch'))
      await expect(mutate(publicRow.id, receipt.userId)).rejects.toThrow(
        'Refresh to check your membership',
      )
      expect(client.rpc).toHaveBeenCalledOnce()
    },
  )
})
