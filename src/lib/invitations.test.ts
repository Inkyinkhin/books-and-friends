import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getPrivateInvitation,
  previewPrivateInvitation,
  privateInvitationUrl,
  InvitationUnavailableError,
} from './invitations'
import { joinInvitedReadingSession } from './readingSessions'
const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: client }))
const id = '10000000-0000-4000-8000-000000000001'
const token = 'a'.repeat(64) // Synthetic fixture, never a hosted invitation.
const user = 'synthetic-reader'
const row = {
  id,
  book_title: 'Private Book',
  book_author: 'A. Reader',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'rose',
  creator_name: 'Reader',
  created_at: '2026-11-13T09:00:00Z',
  participant_count: '2',
}
beforeEach(() => {
  vi.resetAllMocks()
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: user } },
    error: null,
  })
})
describe('protected private invitation operations', () => {
  it('retrieves only the active participant invitation through the existing RPC', async () => {
    client.rpc.mockResolvedValue({ data: token, error: null, status: 200 })
    expect(await getPrivateInvitation(id, user)).toBe(token)
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
      'get_session_invitation',
      { p_session_id: id },
    )
  })
  it('whitelists limited preview metadata without storing extra fields or fetching memberships', async () => {
    client.rpc.mockResolvedValue({
      data: [
        { ...row, token, email: 'private@example.com', completed_chapters: 7 },
      ],
      error: null,
      status: 200,
    })
    expect(await previewPrivateInvitation(token, user)).toEqual({
      id,
      title: 'Private Book',
      author: 'A. Reader',
      chapters: 20,
      visibility: 'private',
      cover: 'rose',
      creatorName: 'Reader',
      createdAt: row.created_at,
      participantCount: 2,
    })
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith('preview_invitation', {
      p_token: token,
    })
  })
  it('joins with the exact session ID and token, leaving actor identity to Auth', async () => {
    client.rpc.mockResolvedValue({ data: id, error: null, status: 200 })
    await joinInvitedReadingSession(id, user, token)
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith('join_reading_session', {
      p_session_id: id,
      p_invitation_token: token,
    })
  })
  it.each(['', 'not-an-invitation', 'a'.repeat(63), 'b'.repeat(65)])(
    'rejects malformed tokens locally without issuing RPCs',
    async (value) => {
      await expect(
        previewPrivateInvitation(value, user),
      ).rejects.toBeInstanceOf(InvitationUnavailableError)
      expect(() => joinInvitedReadingSession(id, user, value)).toThrow(
        'unavailable',
      )
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it.each(
    [
      [],
      [null],
      [{ ...row, visibility: 'public' }],
      [{ ...row, participant_count: -1 }],
      [{ ...row, id: 'invalid' }],
      [{ ...row, total_chapters: 0 }],
    ].map((data) => ({ data })),
  )('rejects unavailable or unexpected previews', async ({ data }) => {
    client.rpc.mockResolvedValue({ data, error: null, status: 200 })
    await expect(previewPrivateInvitation(token, user)).rejects.toThrow(
      'invitation is unavailable',
    )
  })
  it('does not reveal raw errors containing tokens or private metadata', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { message: `${token} private details`, code: '42501' },
      status: 403,
    })
    for (const operation of [
      () => getPrivateInvitation(id, user),
      () => previewPrivateInvitation(token, user),
      () => joinInvitedReadingSession(id, user, token),
    ]) {
      await expect(operation()).rejects.not.toThrow(token)
      await expect(operation()).rejects.not.toThrow('private details')
    }
  })
  it.each(['share', 'preview', 'join'])(
    'rejects %s after account changes or expiry before issuing requests',
    async (action) => {
      const operation = () =>
        action === 'share'
          ? getPrivateInvitation(id, 'old')
          : action === 'preview'
            ? previewPrivateInvitation(token, 'old')
            : joinInvitedReadingSession(id, 'old', token)
      await expect(operation()).rejects.toThrow('account changed')
      client.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: null,
      })
      await expect(operation()).rejects.toThrow('Sign in')
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('rejects null/malformed share results, including public sessions with no invitation', async () => {
    for (const data of [null, '', 'invalid']) {
      client.rpc.mockResolvedValue({ data, error: null, status: 200 })
      await expect(getPrivateInvitation(id, user)).rejects.toThrow(
        'unavailable',
      )
    }
  })
  it('does not report success for a failed join or automatically retry a lost response', async () => {
    client.rpc.mockResolvedValue({ data: null, error: null, status: 200 })
    await expect(joinInvitedReadingSession(id, user, token)).rejects.toThrow(
      'unavailable',
    )
    client.rpc
      .mockClear()
      .mockRejectedValue(new TypeError('network unavailable'))
    await expect(joinInvitedReadingSession(id, user, token)).rejects.toThrow(
      'Refresh to check your membership',
    )
    expect(client.rpc).toHaveBeenCalledOnce()
  })
  it('replaces transport exceptions with a safe error', async () => {
    client.rpc.mockRejectedValue(new Error(token))
    await expect(previewPrivateInvitation(token, user)).rejects.not.toThrow(
      token,
    )
    await expect(getPrivateInvitation(id, user)).rejects.not.toThrow(token)
  })
  it('does not construct a link from unvalidated credentials', () => {
    expect(() => privateInvitationUrl('not-a-token')).toThrow('unavailable')
  })
})
