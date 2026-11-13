import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listPublicReadingSessions,
  type PublicSessionCursor,
  type PublicSessionSummary,
} from './readingSessions'

export function usePublicReadingSessions(userId: string | null) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({
    sessions: [] as PublicSessionSummary[],
    next: null as PublicSessionCursor | null,
    status: 'loading',
    error: '',
    moreError: '',
    loadingMore: false,
  })
  const generation = useRef(0)
  const activeUser = useRef(userId)
  activeUser.current = userId
  const moreLock = useRef(false)
  const refresh = useCallback(() => {
    generation.current++
    setRevision((v) => v + 1)
  }, [])
  useEffect(() => {
    const version = ++generation.current
    moreLock.current = false
    setState({
      sessions: [],
      next: null,
      status: 'loading',
      error: '',
      moreError: '',
      loadingMore: false,
    })
    if (userId)
      listPublicReadingSessions(userId)
        .then((page) => {
          if (version === generation.current)
            setState({
              ...page,
              status: 'success',
              error: '',
              moreError: '',
              loadingMore: false,
            })
        })
        .catch((error: unknown) => {
          if (version === generation.current)
            setState((s) => ({
              ...s,
              status: 'error',
              error:
                error instanceof Error
                  ? error.message
                  : 'Public sessions could not be loaded.',
            }))
        })
    return () => {
      generation.current++
    }
  }, [userId, revision])
  async function loadMore() {
    if (!userId || !state.next || moreLock.current) return
    moreLock.current = true
    const version = generation.current
    setState((s) => ({ ...s, loadingMore: true, moreError: '' }))
    try {
      const page = await listPublicReadingSessions(userId, state.next)
      if (version === generation.current && activeUser.current === userId)
        setState((s) => ({
          ...s,
          sessions: [
            ...s.sessions,
            ...page.sessions.filter(
              (row) => !s.sessions.some((old) => old.id === row.id),
            ),
          ],
          next: page.next,
          loadingMore: false,
        }))
    } catch (error) {
      if (version === generation.current && activeUser.current === userId)
        setState((s) => ({
          ...s,
          loadingMore: false,
          moreError:
            error instanceof Error
              ? error.message
              : 'Could not load more sessions.',
        }))
    } finally {
      if (version === generation.current) moreLock.current = false
    }
  }
  return { ...state, refresh, loadMore }
}
