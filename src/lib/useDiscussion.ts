import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DiscussionAccessError,
  fetchCommentPage,
  type CommentCursor,
  type ReadingComment,
} from './discussion'

/** Mounted by an account/room-keyed discussion; no private content is persisted. */
export function useDiscussion(sessionId: string, userId: string) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({
    comments: [] as ReadingComment[],
    older: null as CommentCursor | null,
    status: 'loading',
    error: '',
    loadingOlder: false,
    olderError: '',
  })
  const generation = useRef(0)
  const lock = useRef(false)
  const refresh = useCallback(() => {
    generation.current++
    setRevision((v) => v + 1)
  }, [])
  const denyAccess = useCallback(() => {
    generation.current++
    setState({
      comments: [],
      older: null,
      status: 'unauthorized',
      error: new DiscussionAccessError().message,
      loadingOlder: false,
      olderError: '',
    })
  }, [])
  useEffect(() => {
    const version = ++generation.current
    lock.current = false
    setState({
      comments: [],
      older: null,
      status: 'loading',
      error: '',
      loadingOlder: false,
      olderError: '',
    })
    fetchCommentPage(sessionId, userId)
      .then((page) => {
        if (version === generation.current)
          setState({
            ...page,
            status: 'success',
            error: '',
            loadingOlder: false,
            olderError: '',
          })
      })
      .catch((error: unknown) => {
        if (version === generation.current)
          setState((s) => ({
            ...s,
            status:
              error instanceof DiscussionAccessError ? 'unauthorized' : 'error',
            error:
              error instanceof Error
                ? error.message
                : 'Could not load the discussion.',
          }))
      })
    return () => {
      generation.current++
    }
  }, [sessionId, userId, revision])
  async function loadOlder() {
    if (!state.older || lock.current || state.status !== 'success') return
    lock.current = true
    const version = generation.current
    setState((s) => ({ ...s, loadingOlder: true, olderError: '' }))
    try {
      const page = await fetchCommentPage(sessionId, userId, state.older)
      if (version === generation.current)
        setState((s) => ({
          ...s,
          comments: [
            ...page.comments.filter(
              (row) => !s.comments.some((old) => old.id === row.id),
            ),
            ...s.comments,
          ],
          older: page.older,
          loadingOlder: false,
        }))
    } catch (error) {
      if (version === generation.current) {
        if (error instanceof DiscussionAccessError) denyAccess()
        else
          setState((s) => ({
            ...s,
            loadingOlder: false,
            olderError:
              error instanceof Error
                ? error.message
                : 'Could not load older comments.',
          }))
      }
    } finally {
      if (version === generation.current) lock.current = false
    }
  }
  return { ...state, refresh, loadOlder, denyAccess }
}
