import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchReadingRoom,
  ReadingRoomAccessError,
  type SavedReadingRoom,
} from './readingRoom'

interface RoomState {
  sessionId: string
  userId: string | null
  status: 'idle' | 'loading' | 'success' | 'error' | 'unauthorized'
  room: SavedReadingRoom | null
  error: string
}
export function useReadingRoom(sessionId: string, userId: string | null) {
  const [revision, setRevision] = useState(0)
  const requestVersion = useRef(0)
  const [state, setState] = useState<RoomState>({
    sessionId,
    userId: null,
    status: 'idle',
    room: null,
    error: '',
  })
  const currentContext = useRef({ sessionId, userId, state })
  currentContext.current = { sessionId, userId, state }
  const refresh = useCallback(() => {
    requestVersion.current += 1
    setRevision((value) => value + 1)
  }, [])
  const recordSavedProgress = useCallback(
    (completed: number) => {
      const context = currentContext.current
      if (
        context.sessionId !== sessionId ||
        context.userId !== userId ||
        context.state.sessionId !== sessionId ||
        context.state.userId !== userId ||
        !context.state.room ||
        !Number.isInteger(completed) ||
        completed < 0 ||
        completed > context.state.room.book.chapters
      )
        return
      requestVersion.current += 1
      setState((current) => {
        if (
          current.sessionId !== sessionId ||
          current.userId !== userId ||
          !current.room ||
          !Number.isInteger(completed) ||
          completed < 0 ||
          completed > current.room.book.chapters
        )
          return current
        return {
          ...current,
          room: {
            ...current.room,
            completed,
            participants: current.room.participants.map((participant) =>
              participant.userId === userId
                ? { ...participant, completed }
                : participant,
            ),
          },
        }
      })
    },
    [sessionId, userId],
  )
  useEffect(() => {
    let active = true
    const version = ++requestVersion.current
    if (!userId) {
      setState({
        sessionId,
        userId: null,
        status: 'idle',
        room: null,
        error: '',
      })
      return () => {
        active = false
      }
    }
    setState({ sessionId, userId, status: 'loading', room: null, error: '' })
    fetchReadingRoom(sessionId, userId)
      .then((room) => {
        if (active && version === requestVersion.current)
          setState({ sessionId, userId, status: 'success', room, error: '' })
      })
      .catch((cause) => {
        if (active && version === requestVersion.current)
          setState({
            sessionId,
            userId,
            status:
              cause instanceof ReadingRoomAccessError
                ? 'unauthorized'
                : 'error',
            room: null,
            error:
              cause instanceof Error
                ? cause.message
                : 'This reading room could not be loaded. Please try again.',
          })
      })
    return () => {
      active = false
    }
  }, [sessionId, userId, revision])
  const visible: RoomState = !userId
    ? { sessionId, userId: null, status: 'idle', room: null, error: '' }
    : state.sessionId === sessionId && state.userId === userId
      ? state
      : { sessionId, userId, status: 'loading', room: null, error: '' }
  return { ...visible, refresh, recordSavedProgress }
}
