import { COVER_STYLES, type CoverStyle } from './model'
import { verifyReadingSessionUser } from './readingSessions'
import { supabase } from './supabase'

export const isInvitationToken = (value: string) => /^[0-9a-f]{64}$/.test(value)
const isSessionId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const unavailable =
  'This invitation is unavailable. Ask a participant for a valid link.'
export class InvitationUnavailableError extends Error {
  constructor() {
    super(unavailable)
    this.name = 'InvitationUnavailableError'
  }
}
export interface InvitationPreview {
  id: string
  title: string
  author: string
  chapters: number
  cover: CoverStyle
  visibility: 'private'
  creatorName: string
  createdAt: string
  participantCount: number
}

/** Tokens are sent only to the protected RPC; never echo raw server errors. */
export async function previewPrivateInvitation(
  token: string,
  userId: string,
): Promise<InvitationPreview> {
  if (!isInvitationToken(token)) throw new InvitationUnavailableError()
  await verifyReadingSessionUser(userId)
  if (!supabase) throw new Error('Supabase is not configured.')
  let result
  try {
    result = await supabase.rpc('preview_invitation', { p_token: token })
  } catch {
    throw new Error(
      'Could not check this invitation. Check your connection and try again.',
    )
  }
  if (
    result.status === 401 ||
    result.status === 403 ||
    result.error?.code === '42501'
  )
    throw new InvitationUnavailableError()
  if (result.error || result.status < 200 || result.status >= 300)
    throw new Error(
      'Could not check this invitation. Check your sign-in or connection and try again.',
    )
  if (!Array.isArray(result.data) || result.data.length !== 1)
    throw new InvitationUnavailableError()
  const row = result.data[0]
  if (!row || typeof row !== 'object' || Array.isArray(row))
    throw new InvitationUnavailableError()
  const count =
    typeof row.participant_count === 'string' &&
    /^\d+$/.test(row.participant_count)
      ? Number(row.participant_count)
      : row.participant_count
  if (
    !isSessionId(row.id ?? '') ||
    row.visibility !== 'private' ||
    !['book_title', 'book_author', 'creator_name', 'created_at'].every(
      (key) => typeof row[key] === 'string',
    ) ||
    !Number.isFinite(Date.parse(row.created_at)) ||
    !Number.isInteger(row.total_chapters) ||
    row.total_chapters < 1 ||
    row.total_chapters > 1000 ||
    !(COVER_STYLES as readonly unknown[]).includes(row.cover_style) ||
    !Number.isSafeInteger(count) ||
    count < 0
  )
    throw new InvitationUnavailableError()
  return {
    id: row.id,
    title: row.book_title,
    author: row.book_author,
    chapters: row.total_chapters,
    cover: row.cover_style,
    visibility: 'private',
    creatorName: row.creator_name,
    createdAt: row.created_at,
    participantCount: count,
  }
}

export async function getPrivateInvitation(
  sessionId: string,
  userId: string,
): Promise<string> {
  if (!isSessionId(sessionId)) throw new InvitationUnavailableError()
  await verifyReadingSessionUser(userId)
  if (!supabase) throw new Error('Supabase is not configured.')
  let result
  try {
    result = await supabase.rpc('get_session_invitation', {
      p_session_id: sessionId,
    })
  } catch {
    throw new Error(
      'Could not load the invitation link. Check your connection and try again.',
    )
  }
  if (
    result.error ||
    result.status < 200 ||
    result.status >= 300 ||
    typeof result.data !== 'string' ||
    !isInvitationToken(result.data)
  )
    throw new Error(
      'This invitation link is unavailable. Only active private-session participants can share it. Check your sign-in and try again.',
    )
  return result.data
}

export function privateInvitationUrl(token: string) {
  if (!isInvitationToken(token)) throw new InvitationUnavailableError()
  return `${window.location.origin}${window.location.pathname}#/invitation/${token}`
}
