import { useCallback, useEffect, useRef, useState } from 'react'
import { DiscussionAccessError } from './discussion'
import {
  fetchReadingReactions,
  setReadingReaction,
  type ReadingReactionCounts,
  type ReactionEmoji,
} from './reactions'
interface Intent {
  commentId: string
  emoji: ReactionEmoji
  active: boolean
}

/** Scoped to the keyed discussion and its currently displayed comment snapshot. */
export function useCommentReactions(
  sessionId: string,
  userId: string,
  comments: readonly { id: string }[],
  enabled: boolean,
  onAccessDenied: () => void,
) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({
    counts: {} as ReadingReactionCounts,
    status: 'loading',
    error: '',
    failed: null as Intent | null,
    saving: false,
    notice: '',
  })
  const generation = useRef(0)
  const lock = useRef(false)
  const refresh = useCallback(() => {
    generation.current++
    setRevision((v) => v + 1)
  }, [])
  useEffect(() => {
    const version = ++generation.current
    lock.current = false
    setState({
      counts: {},
      status: 'loading',
      error: '',
      failed: null,
      saving: false,
      notice: '',
    })
    if (enabled && comments.length)
      fetchReadingReactions(
        sessionId,
        userId,
        comments.map((comment) => comment.id),
      )
        .then((counts) => {
          if (version === generation.current)
            setState({
              counts,
              status: 'success',
              error: '',
              failed: null,
              saving: false,
              notice: '',
            })
        })
        .catch((cause: unknown) => {
          if (version !== generation.current) return
          if (cause instanceof DiscussionAccessError) onAccessDenied()
          else
            setState((s) => ({
              ...s,
              status: 'error',
              error:
                cause instanceof Error
                  ? cause.message
                  : 'Could not load reactions.',
            }))
        })
    return () => {
      generation.current++
    }
  }, [sessionId, userId, comments, enabled, revision, onAccessDenied])
  async function apply(intent: Intent) {
    if (
      lock.current ||
      !enabled ||
      !comments.some((comment) => comment.id === intent.commentId)
    )
      return
    lock.current = true
    // Invalidate an older read before applying a confirmed mutation.
    const version = ++generation.current
    setState((s) => ({ ...s, saving: true, error: '', notice: '' }))
    try {
      await setReadingReaction(
        sessionId,
        userId,
        intent.commentId,
        intent.emoji,
        intent.active,
      )
      if (version !== generation.current) return
      setState((s) => {
        const current = s.counts[intent.commentId]?.[intent.emoji] ?? {
          count: 0,
          selected: false,
        }
        return {
          ...s,
          failed: null,
          notice: 'Reaction saved.',
          counts: {
            ...s.counts,
            [intent.commentId]: {
              ...s.counts[intent.commentId],
              [intent.emoji]: {
                count: Math.max(
                  0,
                  current.count +
                    (current.selected === intent.active
                      ? 0
                      : intent.active
                        ? 1
                        : -1),
                ),
                selected: intent.active,
              },
            },
          },
        }
      })
      // Acknowledged state is kept if this subsequent read fails. Retrying the
      // read must not send a reverse toggle or repeat another member's action.
      try {
        const counts = await fetchReadingReactions(
          sessionId,
          userId,
          comments.map((comment) => comment.id),
        )
        if (version === generation.current)
          setState((s) => ({ ...s, counts, status: 'success', error: '' }))
      } catch (cause) {
        if (version === generation.current) {
          if (cause instanceof DiscussionAccessError) onAccessDenied()
          else
            setState((s) => ({
              ...s,
              error:
                'Reaction saved, but counts could not be refreshed. Refresh reactions to try again.',
            }))
        }
      }
    } catch (cause) {
      if (version === generation.current) {
        if (cause instanceof DiscussionAccessError) onAccessDenied()
        else
          setState((s) => ({
            ...s,
            failed: intent,
            error:
              cause instanceof Error
                ? cause.message
                : 'Could not save the reaction.',
          }))
      }
    } finally {
      if (version === generation.current) {
        lock.current = false
        setState((s) => ({ ...s, saving: false }))
      }
    }
  }
  return {
    ...state,
    refresh,
    retry: () => state.failed && apply(state.failed),
    toggle: (commentId: string, emoji: ReactionEmoji) =>
      apply({
        commentId,
        emoji,
        active: !state.counts[commentId]?.[emoji]?.selected,
      }),
  }
}
