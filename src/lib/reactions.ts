import { EMOJI } from './model'
import { authenticated, checkRead, DiscussionAccessError } from './discussion'

export type ReactionEmoji = (typeof EMOJI)[number]['value']
export interface ReactionCount {
  count: number
  selected: boolean
}
export type CommentReactionCounts = Partial<
  Record<ReactionEmoji, ReactionCount>
>
export type ReadingReactionCounts = Record<string, CommentReactionCounts>
const uuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const emojiSupported = (value: unknown): value is ReactionEmoji =>
  EMOJI.some((emoji) => emoji.value === value)
const PAGE_SIZE = 200

/** Paginate all reactors, not just the API's default row limit. Bound ID lists
 * to one comment page per request, and keep both session and comment filters. */
export async function fetchReadingReactions(
  sessionId: string,
  userId: string,
  commentIds: readonly string[],
): Promise<ReadingReactionCounts> {
  if (!uuid(sessionId) || commentIds.some((id) => !uuid(id)))
    throw new DiscussionAccessError()
  const ids = [...new Set(commentIds)]
  if (!ids.length) return {}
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
  const counts: ReadingReactionCounts = Object.fromEntries(
    ids.map((id) => [id, {}]),
  )
  const seen = new Set<string>()
  for (let offset = 0; offset < ids.length; offset += 20) {
    const chunk = ids.slice(offset, offset + 20)
    let cursor: {
      comment_id: string
      user_id: string
      emoji: ReactionEmoji
    } | null = null
    const cursors = new Set<string>()
    while (true) {
      let query = client
        .from('comment_reactions')
        .select(
          'comment_id,user_id,emoji,comment:comments!comment_reactions_comment_id_fkey!inner(session_id)',
        )
        .eq('comment.session_id', sessionId)
        .in('comment_id', chunk)
        .order('comment_id', { ascending: true })
        .order('user_id', { ascending: true })
        .order('emoji', { ascending: true })
        .limit(PAGE_SIZE)
      if (cursor)
        query = query.or(
          `comment_id.gt.${cursor.comment_id},and(comment_id.eq.${cursor.comment_id},user_id.gt.${cursor.user_id}),and(comment_id.eq.${cursor.comment_id},user_id.eq.${cursor.user_id},emoji.gt.${cursor.emoji})`,
        )
      const result = await query
      checkRead(result)
      if (!Array.isArray(result.data))
        throw new Error(
          'Reaction counts could not be loaded. Please try again.',
        )
      for (const raw of result.data as unknown[]) {
        if (!raw || typeof raw !== 'object')
          throw new Error('The discussion returned unexpected reactions.')
        const row = raw as Record<string, unknown>
        if (
          !uuid(row.comment_id) ||
          !chunk.includes(row.comment_id) ||
          !uuid(row.user_id) ||
          !emojiSupported(row.emoji) ||
          !row.comment ||
          typeof row.comment !== 'object' ||
          !('session_id' in row.comment) ||
          row.comment.session_id !== sessionId
        )
          throw new Error('The discussion returned unexpected reactions.')
        const key = `${row.comment_id}/${row.user_id}/${row.emoji}`
        if (!seen.has(key)) {
          seen.add(key)
          const current = counts[row.comment_id][row.emoji] ?? {
            count: 0,
            selected: false,
          }
          counts[row.comment_id][row.emoji] = {
            count: current.count + 1,
            selected: current.selected || row.user_id === userId,
          }
        }
      }
      if (result.data.length < PAGE_SIZE) break
      const last = result.data.at(-1)!
      const key = `${last.comment_id}/${last.user_id}/${last.emoji}`
      if (cursors.has(key))
        throw new Error('The reaction list repeated a page. Please refresh.')
      cursors.add(key)
      cursor = {
        comment_id: last.comment_id,
        user_id: last.user_id,
        emoji: last.emoji,
      }
    }
  }
  return counts
}

/** Explicit desired state makes retries safe, unlike repeating a toggle. */
export async function setReadingReaction(
  sessionId: string,
  userId: string,
  commentId: string,
  emoji: ReactionEmoji,
  active: boolean,
): Promise<boolean> {
  if (
    !uuid(sessionId) ||
    !uuid(commentId) ||
    !emojiSupported(emoji) ||
    typeof active !== 'boolean'
  )
    throw new Error('Choose a supported comment reaction.')
  const client = await authenticated(userId)
  const { data: sessionData, error: sessionError } =
    await client.auth.getSession()
  const session = sessionData.session
  if (
    sessionError ||
    !session ||
    session.user.id !== userId ||
    !session.access_token
  )
    throw new DiscussionAccessError()
  const { data: verified, error: authError } = await client.auth.getUser(
    session.access_token,
  )
  if (authError || verified.user?.id !== userId)
    throw new DiscussionAccessError()
  const authorization = `Bearer ${session.access_token}`
  const comment = await client
    .from('comments')
    .select('id')
    .eq('session_id', sessionId)
    .eq('id', commentId)
    .setHeader('Authorization', authorization)
    .maybeSingle()
  checkRead(comment)
  if (!comment.data || comment.data.id !== commentId)
    throw new DiscussionAccessError()
  let result
  try {
    result = await client
      .rpc('set_comment_reaction', {
        p_comment_id: commentId,
        p_emoji: emoji,
        p_active: active,
      })
      .setHeader('Authorization', authorization)
  } catch {
    throw new Error(
      'The reaction response was lost. Retry the same reaction or refresh its counts to check the saved state.',
    )
  }
  if (
    result.status === 401 ||
    result.status === 403 ||
    result.error?.code === '42501'
  )
    throw new DiscussionAccessError()
  if (
    result.error ||
    result.status < 200 ||
    result.status >= 300 ||
    result.data !== active
  )
    throw new Error(
      result.error?.code === 'P0001'
        ? 'Too many reaction requests. Wait a moment and retry.'
        : 'The reaction could not be confirmed. Retry the same change or refresh reaction counts.',
    )
  return result.data
}
