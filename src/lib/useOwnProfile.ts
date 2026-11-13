import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchOwnProfile, type OwnProfile } from './profile'

export function useOwnProfile(userId: string | null) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{
    userId: string | null
    profile: OwnProfile | null
    status: 'loading' | 'success' | 'error'
    error: string
  }>({ userId: null, profile: null, status: 'loading', error: '' })
  const generation = useRef(0)
  const currentAccount = useRef(userId)
  currentAccount.current = userId
  const refresh = useCallback(() => {
    generation.current++
    setRevision((v) => v + 1)
  }, [])
  const recordConfirmed = useCallback(
    (profile: OwnProfile) => {
      if (profile.id === userId && currentAccount.current === userId) {
        generation.current++
        setState({ userId, profile, status: 'success', error: '' })
      }
    },
    [userId],
  )
  useEffect(() => {
    let active = true
    const version = ++generation.current
    setState({ userId, profile: null, status: 'loading', error: '' })
    if (userId)
      fetchOwnProfile(userId)
        .then((profile) => {
          if (active && version === generation.current)
            setState({ userId, profile, status: 'success', error: '' })
        })
        .catch((cause: unknown) => {
          if (active && version === generation.current)
            setState({
              userId,
              profile: null,
              status: 'error',
              error:
                cause instanceof Error
                  ? cause.message
                  : 'Could not load your profile.',
            })
        })
    return () => {
      active = false
    }
  }, [userId, revision])
  const visible =
    state.userId === userId
      ? state
      : { userId, profile: null, status: 'loading' as const, error: '' }
  return { ...visible, refresh, recordConfirmed }
}
