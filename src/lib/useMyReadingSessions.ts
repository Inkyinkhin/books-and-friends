import { useCallback, useEffect, useState } from 'react'
import {
  listMyReadingSessions,
  type ReadingSessionSummary,
} from './readingSessions'

export interface MyReadingSessionsState {
  userId: string | null
  sessions: ReadingSessionSummary[]
  status: 'idle' | 'loading' | 'success' | 'error'
  error: string
}

export function useMyReadingSessions(userId: string | null) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<MyReadingSessionsState>({
    userId: null,
    sessions: [],
    status: 'idle',
    error: '',
  })
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    let active = true
    if (!userId) {
      setState({ userId: null, sessions: [], status: 'idle', error: '' })
      return () => {
        active = false
      }
    }
    setState({ userId, sessions: [], status: 'loading', error: '' })
    listMyReadingSessions(userId)
      .then((sessions) => {
        if (active) setState({ userId, sessions, status: 'success', error: '' })
      })
      .catch((cause) => {
        if (active)
          setState({
            userId,
            sessions: [],
            status: 'error',
            error:
              cause instanceof Error
                ? cause.message
                : 'Your reading sessions could not be loaded. Please try again.',
          })
      })
    return () => {
      active = false
    }
  }, [userId, revision])
  // Never expose another account's cached rows, even before effect cleanup runs.
  const visible: MyReadingSessionsState = !userId
    ? { userId: null, sessions: [], status: 'idle', error: '' }
    : state.userId === userId
      ? state
      : { userId, sessions: [], status: 'loading', error: '' }
  return { ...visible, refresh }
}
