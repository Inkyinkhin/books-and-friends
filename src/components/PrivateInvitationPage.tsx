import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, LoaderCircle } from 'lucide-react'
import {
  previewPrivateInvitation,
  InvitationUnavailableError,
  type InvitationPreview,
} from '../lib/invitations'
import { joinInvitedReadingSession } from '../lib/readingSessions'
import { Cover, EmptyState, VisibilityBadge } from './ui'

export default function PrivateInvitationPage({
  token,
  userId,
  authReady,
  onSignIn,
  onJoined,
  onBack,
}: {
  token: string
  userId: string | null
  authReady: boolean
  onSignIn: () => void
  onJoined: (id: string) => void
  onBack: () => void
}) {
  const [revision, setRevision] = useState(0)
  const [preview, setPreview] = useState<InvitationPreview | null>(null)
  const [status, setStatus] = useState<
    'loading' | 'success' | 'error' | 'unavailable'
  >('loading')
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)
  const lock = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    let active = true
    mounted.current = true
    setPreview(null)
    setStatus('loading')
    setError('')
    if (userId && authReady)
      previewPrivateInvitation(token, userId)
        .then((book) => {
          if (active) {
            setPreview(book)
            setStatus('success')
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            setPreview(null)
            setStatus(
              cause instanceof InvitationUnavailableError
                ? 'unavailable'
                : 'error',
            )
            setError(
              cause instanceof Error
                ? cause.message
                : 'This invitation could not be checked.',
            )
          }
        })
    return () => {
      active = false
      mounted.current = false
    }
  }, [token, userId, authReady, revision])
  async function join() {
    if (!userId || !preview || lock.current) return
    lock.current = true
    setJoining(true)
    try {
      await joinInvitedReadingSession(preview.id, userId, token)
      if (mounted.current) onJoined(preview.id)
    } catch (cause) {
      if (mounted.current) {
        setPreview(null)
        setStatus('error')
        setError(
          cause instanceof Error
            ? cause.message
            : 'The invitation could not be used.',
        )
      }
    } finally {
      lock.current = false
      if (mounted.current) setJoining(false)
    }
  }
  return (
    <section className="session-detail" aria-label="Private session invitation">
      <button className="text-button back-button" onClick={onBack}>
        <ArrowLeft size={15} />
        Back to my reading room
      </button>
      {!authReady ? (
        <div className="empty-state" role="status">
          Connecting…
        </div>
      ) : !userId ? (
        <EmptyState
          title="A reading circle is waiting for you."
          action={
            <button className="button primary" onClick={onSignIn}>
              Sign in to view invitation
            </button>
          }
        >
          Sign in or create an account to check this private invitation. The
          link stays here while you sign in. If email verification opens another
          tab, return to this invitation afterward.
        </EmptyState>
      ) : status === 'loading' ? (
        <div className="empty-state" role="status">
          <LoaderCircle className="spin" />
          Checking your invitation…
        </div>
      ) : status === 'error' || status === 'unavailable' ? (
        <div className="empty-state" role="alert">
          <h1>This invitation isn’t available.</h1>
          <p>{error}</p>
          <button
            className="button secondary"
            onClick={() => setRevision((v) => v + 1)}
          >
            Check invitation again
          </button>
        </div>
      ) : (
        preview && (
          <div className="invitation-preview-panel">
            <span className="eyebrow">A STORY TO SHARE</span>
            <h1>You’re invited to read together.</h1>
            <div className="public-preview">
              <Cover session={preview} />
              <div>
                <VisibilityBadge visibility="private" />
                <h2>{preview.title}</h2>
                <p>by {preview.author}</p>
                <p>
                  {preview.chapters} chapters · {preview.participantCount}{' '}
                  readers
                </p>
                <p>
                  Started by {preview.creatorName} ·{' '}
                  {new Date(preview.createdAt).toLocaleDateString()}
                </p>
              </div>
            </div>
            <p className="helper">
              Join to open the private reading room and see participant
              progress. If you’ve joined before, your saved progress will be
              restored.
            </p>
            {joining && <p role="status">Joining your reading circle…</p>}
            <button
              className="button primary"
              disabled={joining}
              onClick={join}
            >
              {joining ? 'Joining…' : 'Join private session'}
              <ArrowRight size={16} />
            </button>
          </div>
        )
      )}
    </section>
  )
}
