import { useEffect, useRef, useState } from 'react'
import { leaveReadingSession } from '../lib/readingSessions'
import { Modal } from './ui'

export default function LeaveSavedSessionDialog({
  sessionId,
  userId,
  isPrivate,
  onClose,
  onLeft,
}: {
  sessionId: string
  userId: string
  isPrivate: boolean
  onClose: () => void
  onLeft: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function leave() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await leaveReadingSession(sessionId, userId)
      if (mounted.current) onLeft()
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not leave this session.',
        )
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <Modal
      title="Close this chapter for now?"
      subtitle="Your comments and reactions will stay. Your progress will be here if you rejoin."
      onClose={onClose}
      closeDisabled={busy}
    >
      <p className="helper">
        {isPrivate
          ? 'Keep your invitation link before leaving: you’ll need it to rejoin this private session.'
          : 'You can find this public session again in Explore.'}
      </p>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {busy && <p role="status">Leaving this reading circle…</p>}
      <div className="modal-actions">
        <button className="button secondary" disabled={busy} onClick={onClose}>
          Stay a little longer
        </button>
        <button className="button danger" disabled={busy} onClick={leave}>
          {busy ? 'Leaving…' : 'Leave session'}
        </button>
      </div>
    </Modal>
  )
}
