import { COVER_STYLES, type CoverStyle, type Visibility } from './model'
import { supabase } from './supabase'

export interface RoomParticipant {
  userId: string
  displayName: string | null
  completed: number
}
export interface SavedReadingRoom {
  book: {
    id: string
    title: string
    author: string
    chapters: number
    cover: CoverStyle
    visibility: Visibility
    createdAt: string
    creatorId: string | null
    creatorName: string | null
  }
  currentUserId: string
  completed: number
  participants: RoomParticipant[]
}

export class ReadingRoomAccessError extends Error {
  constructor() {
    super('This reading room is unavailable or you don’t have access.')
    this.name = 'ReadingRoomAccessError'
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
function nameOf(profile: unknown): string | null {
  return isObject(profile) &&
    typeof profile.display_name === 'string' &&
    profile.display_name.trim()
    ? profile.display_name.trim()
    : null
}
function checkResponse(result: {
  error: { code?: string; message?: string } | null
  status: number
}) {
  if (
    result.status === 401 ||
    result.status === 403 ||
    result.error?.code === '42501'
  )
    throw new ReadingRoomAccessError()
  if (result.error || result.status < 200 || result.status >= 300)
    throw new Error(
      `Could not load this reading room: ${result.error?.message || 'Please try again.'}`,
    )
}

function normalizedSessionId(sessionId: string): string {
  const normalized = sessionId.toLowerCase()
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      normalized,
    )
  )
    throw new ReadingRoomAccessError()
  return normalized
}

async function authenticatedRoomUser(expectedUserId: string): Promise<string> {
  if (!supabase)
    throw new Error(
      'Supabase is not configured. Check the environment settings.',
    )
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) {
    if (
      authError.name === 'AuthSessionMissingError' ||
      authError.status === 401 ||
      authError.status === 403
    )
      throw new ReadingRoomAccessError()
    throw new Error(`Could not verify your sign-in: ${authError.message}`)
  }
  if (!authData.user || authData.user.id !== expectedUserId)
    throw new ReadingRoomAccessError()
  return authData.user.id
}

/** SELECT-only detail reads. An active membership is required even for public books. */
export async function fetchReadingRoom(
  sessionId: string,
  expectedUserId: string,
): Promise<SavedReadingRoom> {
  sessionId = normalizedSessionId(sessionId)
  const userId = await authenticatedRoomUser(expectedUserId)
  if (!supabase) throw new Error('Supabase is not configured.')

  // RLS returns no row for an inaccessible/missing session. Do not use public
  // book metadata as a substitute for permission to enter its reading room.
  const membership = await supabase
    .from('session_memberships')
    .select('user_id')
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .is('left_at', null)
    .maybeSingle()
  checkResponse(membership)
  if (!membership.data || membership.data.user_id !== userId)
    throw new ReadingRoomAccessError()

  // Select the creator FK explicitly, not an inferred profile/member path.
  const response = await supabase
    .from('reading_sessions')
    .select(
      'id,book_title,book_author,total_chapters,visibility,cover_style,created_by,created_at,creator:profiles!reading_sessions_created_by_fkey(display_name)',
    )
    .eq('id', sessionId)
    .maybeSingle()
  checkResponse(response)
  if (!response.data) throw new ReadingRoomAccessError()
  const row: unknown = response.data
  if (
    !isObject(row) ||
    row.id !== sessionId ||
    !['book_title', 'book_author', 'created_at'].every(
      (key) => typeof row[key] === 'string',
    ) ||
    !Number.isInteger(row.total_chapters) ||
    Number(row.total_chapters) < 1 ||
    Number(row.total_chapters) > 1000 ||
    (row.visibility !== 'public' && row.visibility !== 'private') ||
    !(COVER_STYLES as readonly unknown[]).includes(row.cover_style) ||
    (row.created_by !== null && typeof row.created_by !== 'string')
  )
    throw new Error('This reading room returned unexpected book details.')
  const chapters = Number(row.total_chapters)
  const participants: RoomParticipant[] = []
  const ids = new Set<string>()
  const cursors = new Set<string>()
  let cursor: string | undefined
  while (true) {
    // Keep the participant's own user_id -> profiles.id relationship explicit.
    let request = supabase
      .from('session_memberships')
      .select(
        'user_id,completed_chapters,profile:profiles!session_memberships_user_id_fkey(display_name)',
      )
      .eq('session_id', sessionId)
      .is('left_at', null)
      .order('user_id', { ascending: true })
      .limit(100)
    if (cursor) request = request.gt('user_id', cursor)
    const page = await request
    checkResponse(page)
    if (!Array.isArray(page.data))
      throw new Error(
        'The participant list could not be read. Please try again.',
      )
    for (const item of page.data as unknown[]) {
      if (
        !isObject(item) ||
        typeof item.user_id !== 'string' ||
        !Number.isInteger(item.completed_chapters) ||
        Number(item.completed_chapters) < 0 ||
        Number(item.completed_chapters) > chapters
      )
        throw new Error(
          'This reading room returned unexpected participant progress.',
        )
      if (!ids.has(item.user_id)) {
        ids.add(item.user_id)
        participants.push({
          userId: item.user_id,
          completed: Number(item.completed_chapters),
          displayName: nameOf(item.profile),
        })
      }
    }
    if (page.data.length < 100) break
    const last = page.data[page.data.length - 1].user_id as string
    if (cursors.has(last))
      throw new Error('The participant list repeated a page. Please try again.')
    cursors.add(last)
    cursor = last
  }
  const ownMembership = participants.find(
    (participant) => participant.userId === userId,
  )
  if (!ownMembership) throw new ReadingRoomAccessError()
  return {
    book: {
      id: sessionId,
      title: String(row.book_title),
      author: String(row.book_author),
      chapters,
      visibility: row.visibility,
      cover: row.cover_style as CoverStyle,
      createdAt: String(row.created_at),
      creatorId: row.created_by as string | null,
      creatorName: nameOf(row.creator),
    },
    currentUserId: userId,
    completed: ownMembership.completed,
    participants,
  }
}

/** Saves only the authenticated member; the RPC never accepts a target user ID. */
export async function updateSavedReadingProgress(
  sessionId: string,
  expectedUserId: string,
  completed: number,
  totalChapters: number,
): Promise<number> {
  if (
    !Number.isInteger(totalChapters) ||
    totalChapters < 1 ||
    totalChapters > 1000 ||
    !Number.isInteger(completed) ||
    completed < 0 ||
    completed > totalChapters
  ) {
    throw new Error(
      `Choose a whole chapter count between 0 and ${totalChapters}.`,
    )
  }
  sessionId = normalizedSessionId(sessionId)
  try {
    await authenticatedRoomUser(expectedUserId)
  } catch (cause) {
    if (cause instanceof ReadingRoomAccessError)
      throw new Error(
        'Your sign-in changed or expired. Sign in with the account that opened this room before saving progress.',
      )
    throw cause
  }
  if (!supabase) throw new Error('Supabase is not configured.')
  let result
  try {
    result = await supabase.rpc('update_reading_progress', {
      p_session_id: sessionId,
      p_completed_chapters: completed,
    })
  } catch {
    throw new Error(
      'Could not confirm the progress save. Check your connection and retry, or refresh the reading room to check the saved value.',
    )
  }
  if (
    result.status === 401 ||
    result.status === 403 ||
    result.error?.code === '42501'
  ) {
    throw new Error(
      'You no longer have permission to update this session. Sign in with a participating account and refresh the reading room.',
    )
  }
  if (result.error)
    throw new Error(`Could not save progress: ${result.error.message}`)
  if (
    result.status < 200 ||
    result.status >= 300 ||
    !Number.isInteger(result.data) ||
    result.data !== completed
  ) {
    throw new Error(
      'The server did not confirm the requested progress. Refresh the reading room to check the saved value, or retry this chapter count.',
    )
  }
  return result.data
}
