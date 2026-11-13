import { supabase } from './supabase'

export interface ReadingComment {
  id: string
  authorId: string | null
  authorName: string
  body: string
  createdAt: string
  updatedAt: string
}
export interface CommentCursor {
  createdAt: string
  id: string
}
export interface CommentPage {
  comments: ReadingComment[]
  older: CommentCursor | null
}
const PAGE_SIZE = 20
const uuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const timestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(
    value,
  ) &&
  Number.isFinite(Date.parse(value))
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
export class DiscussionAccessError extends Error {
  constructor() {
    super(
      'This discussion is unavailable. Only active session members can read or change comments.',
    )
    this.name = 'DiscussionAccessError'
  }
}
export class CommentWriteError extends Error {
  constructor(
    message: string,
    readonly outcomeUnknown = false,
  ) {
    super(message)
    this.name = 'CommentWriteError'
  }
}
export function validateCommentBody(body: string) {
  const text = body.trim()
  if (!text || [...text].length > 5000)
    throw new Error('Write a comment between 1 and 5,000 characters.')
  return text
}
export async function authenticated(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.auth.getUser()
  if (error) {
    if (
      error.status === 401 ||
      error.status === 403 ||
      error.name === 'AuthSessionMissingError'
    )
      throw new DiscussionAccessError()
    throw new Error(
      'Could not verify your sign-in. Check your connection and try again.',
    )
  }
  if (!data.user || data.user.id !== userId) throw new DiscussionAccessError()
  return supabase
}
export function checkRead(result: {
  status: number
  error: { code?: string } | null
}) {
  if (
    result.status === 401 ||
    result.status === 403 ||
    result.error?.code === '42501'
  )
    throw new DiscussionAccessError()
  if (result.error || result.status < 200 || result.status >= 300)
    throw new Error(
      'Could not load the discussion. Check your connection and try again.',
    )
}
function commentOf(value: unknown, sessionId: string): ReadingComment {
  if (
    !object(value) ||
    typeof value.id !== 'string' ||
    !uuid(value.id) ||
    value.session_id !== sessionId ||
    (value.author_id !== null &&
      (typeof value.author_id !== 'string' || !uuid(value.author_id))) ||
    typeof value.body !== 'string' ||
    !value.body.trim() ||
    [...value.body].length > 5000 ||
    !timestamp(value.created_at) ||
    !timestamp(value.updated_at)
  )
    throw new Error('The discussion returned unexpected comment details.')
  const profile = value.author
  const name =
    object(profile) && typeof profile.display_name === 'string'
      ? profile.display_name.trim()
      : ''
  return {
    id: value.id,
    authorId: value.author_id as string | null,
    authorName: name || (value.author_id === null ? 'Former reader' : 'Reader'),
    body: value.body,
    createdAt: value.created_at,
    updatedAt: value.updated_at,
  }
}

/** RLS is authoritative; the membership read distinguishes no access from an empty thread. */
export async function fetchCommentPage(
  sessionId: string,
  userId: string,
  cursor?: CommentCursor,
): Promise<CommentPage> {
  if (!uuid(sessionId)) throw new DiscussionAccessError()
  if (cursor && (!uuid(cursor.id) || !timestamp(cursor.createdAt)))
    throw new Error('The comment cursor is invalid. Refresh the discussion.')
  const client = await authenticated(userId)
  const member = await client
    .from('session_memberships')
    .select('user_id')
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .is('left_at', null)
    .maybeSingle()
  checkRead(member)
  if (!member.data || member.data.user_id !== userId)
    throw new DiscussionAccessError()
  let request = client
    .from('comments')
    .select(
      'id,session_id,author_id,body,created_at,updated_at,author:profiles!comments_author_id_fkey(display_name)',
    )
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE + 1)
  // Validate and preserve the server's microseconds; converting to Date would
  // truncate cursor precision and skip records at timestamp boundaries.
  if (cursor)
    request = request.or(
      `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
    )
  const response = await request
  checkRead(response)
  if (!Array.isArray(response.data))
    throw new Error('The discussion could not be read. Please try again.')
  const rows = response.data.map((row: unknown) => commentOf(row, sessionId))
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error(
      'The discussion returned repeated comments. Refresh and try again.',
    )
  const page = rows.slice(0, PAGE_SIZE)
  const last = page.at(-1)
  if (cursor && page.some((row) => row.id === cursor.id))
    throw new Error('The discussion repeated a page. Refresh and try again.')
  return {
    comments: page.reverse(),
    older:
      rows.length > PAGE_SIZE && last
        ? { id: last.id, createdAt: last.createdAt }
        : null,
  }
}

/** Only checked RPCs write comments; the caller cannot choose an acting user. */
export async function writeReadingComment(
  input:
    | {
        action: 'post'
        sessionId: string
        userId: string
        body: string
        requestId: string
      }
    | {
        action: 'edit'
        sessionId: string
        userId: string
        body: string
        commentId: string
      }
    | {
        action: 'delete'
        sessionId: string
        userId: string
        commentId: string
      },
): Promise<string | void> {
  if (!uuid(input.sessionId)) throw new DiscussionAccessError()
  const body =
    input.action === 'delete' ? undefined : validateCommentBody(input.body)
  if (input.action === 'post' ? !uuid(input.requestId) : !uuid(input.commentId))
    throw new Error('The comment request is invalid. Refresh and try again.')
  const client = await authenticated(input.userId)
  if (input.action !== 'post') {
    // UI ownership is only a convenience. Recheck before the write, and let
    // each RPC enforce membership/ownership again inside the transaction.
    const own = await client
      .from('comments')
      .select('author_id')
      .eq('session_id', input.sessionId)
      .eq('id', input.commentId)
      .maybeSingle()
    checkRead(own)
    if (!own.data || own.data.author_id !== input.userId)
      throw new DiscussionAccessError()
  }
  let response
  try {
    response =
      input.action === 'post'
        ? await client.rpc('post_comment', {
            p_session_id: input.sessionId,
            p_body: body,
            p_client_request_id: input.requestId,
          })
        : input.action === 'edit'
          ? await client.rpc('edit_comment', {
              p_comment_id: input.commentId,
              p_body: body,
            })
          : await client.rpc('delete_comment', {
              p_comment_id: input.commentId,
            })
  } catch {
    throw new CommentWriteError(
      input.action === 'post'
        ? 'The response was lost. The comment may be saved. Retry the unchanged text in this tab, or refresh to check before posting again.'
        : input.action === 'edit'
          ? 'The response was lost. Your edit may be saved. Retry the same edit, or cancel and refresh to check.'
          : 'The response was lost. The comment may already be deleted. Close this dialog and refresh the discussion to check.',
      true,
    )
  }
  if (
    response.status === 401 ||
    response.status === 403 ||
    response.error?.code === '42501'
  )
    throw new DiscussionAccessError()
  if (response.status === 0 || response.status >= 500)
    throw new CommentWriteError(
      'Could not confirm the change. It may have been saved. Refresh to check before posting different text.',
      true,
    )
  if (response.error || response.status < 200 || response.status >= 300)
    throw new CommentWriteError(
      response.error?.code === 'P0001'
        ? 'Too many comment requests. Please wait a moment and try again.'
        : 'Could not save the comment. Check your sign-in and try again.',
    )
  if (input.action === 'post') {
    if (typeof response.data !== 'string' || !uuid(response.data))
      throw new CommentWriteError(
        'The server did not confirm the new comment. Refresh to check or retry the same text.',
        true,
      )
    return response.data
  }
}
