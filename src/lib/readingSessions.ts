import {
  validateNewSession,
  COVER_STYLES,
  type CoverStyle,
  type NewSession,
  type Visibility,
} from './model'
import { supabase } from './supabase'

export interface CreatedSessionReceipt {
  id: string
  userId: string
}
export interface SavedSession {
  id: string
  book_title: string
  book_author: string
  total_chapters: number
  visibility: Visibility
  cover_style: CoverStyle
  created_by: string
  created_at: string
  is_joined: boolean
  completed_chapters: number
}

export interface ReadingSessionSummary extends Omit<
  SavedSession,
  'created_by'
> {
  created_by: string | null
  creator_name: string
  cover_style: CoverStyle
  participant_count: number
  comment_count: number | null
}

function countOf(value: unknown): number | null {
  const number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : NaN
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

export interface PublicSessionSummary extends Omit<
  ReadingSessionSummary,
  'completed_chapters'
> {
  completed_chapters: number | null
}

function summaryOf(
  value: unknown,
  scope?: 'public',
): ReadingSessionSummary | PublicSessionSummary {
  if (!value || typeof value !== 'object')
    throw new Error('Your reading sessions returned an unexpected response.')
  const row = value as Record<string, unknown>
  const participantCount = countOf(row.participant_count)
  const commentCount =
    row.comment_count === null ? null : countOf(row.comment_count)
  if (
    !['id', 'book_title', 'book_author', 'created_at', 'creator_name'].every(
      (key) => typeof row[key] === 'string',
    ) ||
    (row.created_by !== null && typeof row.created_by !== 'string') ||
    !Number.isInteger(row.total_chapters) ||
    Number(row.total_chapters) < 1 ||
    Number(row.total_chapters) > 1000 ||
    (row.visibility !== 'public' && row.visibility !== 'private') ||
    !(COVER_STYLES as readonly string[]).includes(String(row.cover_style)) ||
    (scope === 'public'
      ? row.visibility !== 'public' || typeof row.is_joined !== 'boolean'
      : row.is_joined !== true) ||
    (scope === 'public' && row.is_joined === false
      ? row.completed_chapters !== null || row.comment_count !== null
      : !Number.isInteger(row.completed_chapters) ||
        Number(row.completed_chapters) < 0 ||
        Number(row.completed_chapters) > Number(row.total_chapters)) ||
    participantCount === null ||
    (row.comment_count !== null && commentCount === null)
  ) {
    throw new Error(
      'Your reading sessions returned unexpected book or progress details.',
    )
  }
  return {
    ...row,
    participant_count: participantCount,
    comment_count: commentCount,
  } as unknown as ReadingSessionSummary
}

/** Loads only the current account's memberships; demo storage is never consulted. */
export async function listMyReadingSessions(
  expectedUserId: string,
): Promise<ReadingSessionSummary[]> {
  const user = await verifiedUser('reading-room')
  if (user.id !== expectedUserId)
    throw new Error(
      'The signed-in account changed. Please refresh your reading room.',
    )
  if (!supabase) throw new Error('Reading sessions are not configured.')
  const sessions: ReadingSessionSummary[] = []
  const ids = new Set<string>()
  const cursors = new Set<string>()
  let cursor: { p_before_created_at: string; p_before_id: string } | undefined
  while (true) {
    const { data, error, status } = await supabase.rpc(
      'list_reading_sessions',
      {
        p_scope: 'mine',
        p_limit: 50,
        ...cursor,
      },
    )
    if (error)
      throw new Error(
        `Could not load your reading sessions: ${messageOf(error, 'Please try again.')}`,
      )
    if (status < 200 || status >= 300 || !Array.isArray(data))
      throw new Error(
        'Your reading sessions could not be loaded. Please try again.',
      )
    const page = data.map((row) => summaryOf(row) as ReadingSessionSummary)
    for (const row of page) {
      if (!ids.has(row.id)) {
        sessions.push(row)
        ids.add(row.id)
      }
    }
    if (page.length < 50) return sessions
    const last = page[page.length - 1]
    const key = `${last.created_at}/${last.id}`
    if (cursors.has(key))
      throw new Error('Your session list repeated a page. Please try again.')
    cursors.add(key)
    cursor = { p_before_created_at: last.created_at, p_before_id: last.id }
  }
}

export class SessionCreationError extends Error {
  constructor(
    message: string,
    readonly outcomeUnknown = false,
  ) {
    super(message)
    this.name = 'SessionCreationError'
  }
}

function messageOf(error: unknown, fallback: string) {
  return error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
    ? error.message
    : fallback
}

async function verifiedUser(purpose: 'creation' | 'reading-room' = 'creation') {
  if (!supabase)
    throw new Error(
      'Supabase is not configured. Check the Supabase environment settings.',
    )
  const { data, error } = await supabase.auth.getUser()
  if (error && error.name !== 'AuthSessionMissingError' && error.status !== 401)
    throw new Error(
      `Could not verify your sign-in: ${messageOf(error, 'Check your connection and try again.')}`,
    )
  if (error || !data.user)
    throw new Error(
      purpose === 'reading-room'
        ? 'Sign in to load your reading sessions.'
        : 'Sign in before saving a reading session. Your book details are still here.',
    )
  return data.user
}

/** Check the account that initiated an account-scoped operation. */
export async function verifyReadingSessionUser(expectedUserId: string) {
  const user = await verifiedUser('reading-room')
  if (user.id !== expectedUserId)
    throw new Error(
      'The signed-in account changed. Sign in again before continuing.',
    )
  return user.id
}

/** Creates only. No retries: this RPC does not have an idempotency argument. */
export async function createReadingSession(
  input: NewSession,
): Promise<CreatedSessionReceipt> {
  const validated = validateNewSession(input)
  const user = await verifiedUser()
  if (!supabase) throw new Error('Session creation is not configured.')
  let response
  try {
    response = await supabase.rpc('create_reading_session', {
      p_book_title: validated.title,
      p_book_author: validated.author,
      p_total_chapters: validated.chapters,
      p_visibility: validated.visibility,
      p_cover_style: validated.cover ?? 'olive',
    })
  } catch {
    throw new SessionCreationError(
      'The connection was interrupted before creation could be confirmed. The session may have been saved. Check your Supabase sessions before creating it again.',
      true,
    )
  }
  const { data, error, status } = response
  if (status === 0 || status >= 500) {
    throw new SessionCreationError(
      'The server response could not confirm creation. The session may have been saved. Check your Supabase sessions before creating it again.',
      true,
    )
  }
  if (error)
    throw new SessionCreationError(
      `The session was not created: ${messageOf(error, 'Please try again.')}`,
    )
  if (typeof data !== 'string' || !data || status < 200 || status >= 300) {
    throw new SessionCreationError(
      'The server did not return the new session ID. Check your Supabase sessions before creating it again.',
      true,
    )
  }
  return { id: data, userId: user.id }
}

function isSavedSession(value: unknown): value is SavedSession {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return (
    ['id', 'book_title', 'book_author', 'created_by', 'created_at'].every(
      (key) => typeof row[key] === 'string',
    ) &&
    Number.isInteger(row.total_chapters) &&
    Number(row.total_chapters) >= 1 &&
    (row.visibility === 'public' || row.visibility === 'private') &&
    (COVER_STYLES as readonly unknown[]).includes(row.cover_style) &&
    row.is_joined === true &&
    Number.isInteger(row.completed_chapters) &&
    Number(row.completed_chapters) >= 0 &&
    Number(row.completed_chapters) <= Number(row.total_chapters)
  )
}

/** Confirms by finding the exact server-generated ID in this user's list. */
export async function confirmCreatedReadingSession(
  receipt: CreatedSessionReceipt,
): Promise<SavedSession> {
  const user = await verifiedUser()
  if (user.id !== receipt.userId)
    throw new Error(
      'The signed-in account changed. Sign in to the account that created this session to confirm it.',
    )
  if (!supabase) throw new Error('Session confirmation is not configured.')
  let cursor: { p_before_created_at: string; p_before_id: string } | undefined
  const visited = new Set<string>()
  while (true) {
    const { data, error, status } = await supabase.rpc(
      'list_reading_sessions',
      {
        p_scope: 'mine',
        p_limit: 50,
        ...cursor,
      },
    )
    if (error)
      throw new Error(
        `Could not confirm your saved session: ${messageOf(error, 'Please retry confirmation.')}`,
      )
    if (status < 200 || status >= 300 || !Array.isArray(data))
      throw new Error(
        'Your sessions could not be confirmed. Please retry confirmation.',
      )
    const saved = data.find(
      (row: unknown) =>
        row && typeof row === 'object' && 'id' in row && row.id === receipt.id,
    )
    if (saved) {
      if (!isSavedSession(saved) || saved.created_by !== receipt.userId)
        throw new Error(
          'The saved session returned unexpected details. Please retry confirmation.',
        )
      return saved
    }
    if (data.length < 50)
      throw new Error(
        'The create request succeeded, but the new session is not in your session list yet. Retry confirmation without creating it again.',
      )
    const last = data[data.length - 1]
    if (
      !last ||
      typeof last.id !== 'string' ||
      typeof last.created_at !== 'string'
    )
      throw new Error(
        'Your session list returned an invalid pagination cursor. Retry confirmation.',
      )
    const key = `${last.created_at}/${last.id}`
    if (visited.has(key))
      throw new Error(
        'Your session list repeated a page. Please retry confirmation.',
      )
    visited.add(key)
    cursor = { p_before_created_at: last.created_at, p_before_id: last.id }
  }
}

export interface PublicSessionCursor {
  p_before_created_at: string
  p_before_id: string
}

export async function listPublicReadingSessions(
  expectedUserId: string,
  cursor?: PublicSessionCursor,
) {
  const user = await verifiedUser('reading-room')
  if (user.id !== expectedUserId)
    throw new Error('The signed-in account changed. Refresh Explore sessions.')
  if (!supabase) throw new Error('Reading sessions are not configured.')
  const { data, error, status } = await supabase.rpc('list_reading_sessions', {
    p_scope: 'public',
    p_limit: 12,
    ...cursor,
  })
  if (error)
    throw new Error(
      `Could not load public sessions: ${messageOf(error, 'Please try again.')}`,
    )
  if (status < 200 || status >= 300 || !Array.isArray(data))
    throw new Error('Public sessions could not be loaded. Please try again.')
  const sessions = data.map(
    (row) => summaryOf(row, 'public') as PublicSessionSummary,
  )
  const last = sessions.at(-1)
  const next =
    sessions.length === 12 && last
      ? {
          p_before_created_at: last.created_at,
          p_before_id: last.id,
        }
      : null
  if (
    next &&
    cursor &&
    next.p_before_id === cursor.p_before_id &&
    next.p_before_created_at === cursor.p_before_created_at
  )
    throw new Error('The public list repeated a page. Refresh and try again.')
  return { sessions, next }
}

/** The database derives the member from Auth. No target user or direct table writes. */
async function changeMembership(
  action: 'join' | 'leave',
  sessionId: string,
  expectedUserId: string,
  invitationToken?: string,
) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      sessionId,
    )
  )
    throw new Error('This reading session is unavailable.')
  const user = await verifiedUser('reading-room')
  if (user.id !== expectedUserId)
    throw new Error(
      'The signed-in account changed. Sign in again before changing membership.',
    )
  if (!supabase) throw new Error('Reading sessions are not configured.')
  let result
  try {
    result = await supabase.rpc(
      action === 'join' ? 'join_reading_session' : 'leave_reading_session',
      {
        p_session_id: sessionId,
        ...(invitationToken ? { p_invitation_token: invitationToken } : {}),
      },
    )
  } catch {
    throw new Error(
      'The connection was interrupted. Refresh to check your membership, then retry if needed.',
    )
  }
  if (result.error)
    throw new Error(
      invitationToken
        ? 'This invitation could not be used. Check your sign-in and try again, or ask a participant for a valid link.'
        : `Could not ${action} this session: ${messageOf(result.error, 'Please try again.')}`,
    )
  if (result.status < 200 || result.status >= 300)
    throw new Error(
      'Membership could not be confirmed. Refresh to check your sessions before retrying.',
    )
  if (action === 'join' && result.data !== sessionId)
    throw new Error('This session is unavailable or requires an invitation.')
}
export const joinPublicReadingSession = (sessionId: string, userId: string) =>
  changeMembership('join', sessionId, userId)
export const leaveReadingSession = (sessionId: string, userId: string) =>
  changeMembership('leave', sessionId, userId)

export const joinInvitedReadingSession = (
  sessionId: string,
  userId: string,
  token: string,
) => {
  if (!/^[0-9a-f]{64}$/.test(token))
    throw new Error(
      'This invitation is unavailable. Ask a participant for a valid link.',
    )
  return changeMembership('join', sessionId, userId, token)
}
