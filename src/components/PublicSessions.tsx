import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  LoaderCircle,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react'
import {
  joinPublicReadingSession,
  type PublicSessionSummary,
} from '../lib/readingSessions'
import { usePublicReadingSessions } from '../lib/usePublicReadingSessions'
import { Cover, EmptyState, Modal, VisibilityBadge } from './ui'

export default function PublicSessions({
  userId,
  authReady,
  onSignIn,
  onJoined,
  onCreate,
}: {
  userId: string | null
  authReady: boolean
  onSignIn: () => void
  onJoined: (id: string) => void
  onCreate: () => void
}) {
  const state = usePublicReadingSessions(userId)
  const [selected, setSelected] = useState<PublicSessionSummary | null>(null)
  return (
    <section className="library-section" aria-labelledby="public-heading">
      <div className="section-heading">
        <div>
          <span className="eyebrow">FIND YOUR NEXT CHAPTER</span>
          <h2 id="public-heading">Explore sessions</h2>
        </div>
        <button className="button primary" onClick={onCreate}>
          <Plus size={17} />
          Create session
        </button>
      </div>
      <div className="explore-toolbar">
        <span>
          <Users size={15} />
          Public reading circles · A place for everyone.
        </span>
        <span>
          Newest first{' '}
          {userId && (
            <button
              className="icon-button"
              aria-label="Refresh public sessions"
              disabled={state.status === 'loading'}
              onClick={state.refresh}
            >
              <RefreshCw size={15} />
            </button>
          )}
        </span>
      </div>
      {!authReady ? (
        <div className="empty-state" role="status">
          Connecting…
        </div>
      ) : !userId ? (
        <EmptyState
          title="Find your next reading circle."
          action={
            <button className="button primary" onClick={onSignIn}>
              Sign in
            </button>
          }
        >
          Sign in to browse and join public reading sessions.
        </EmptyState>
      ) : state.status === 'loading' ? (
        <div className="empty-state" role="status">
          <LoaderCircle className="spin" />
          Loading public sessions…
        </div>
      ) : state.status === 'error' ? (
        <div className="empty-state" role="alert">
          <p>{state.error}</p>
          <button className="button secondary" onClick={state.refresh}>
            Try again
          </button>
        </div>
      ) : !state.sessions.length ? (
        <EmptyState title="A new reading circle is waiting.">
          There are no public sessions yet. Start one with a book you love.
        </EmptyState>
      ) : (
        <>
          <div className="session-grid">
            {state.sessions.map((session) => (
              <article className="session-card discovery-card" key={session.id}>
                <div className={`card-book-stage stage-${session.cover_style}`}>
                  <span className="stage-lines" />
                  <Cover
                    session={{
                      title: session.book_title,
                      author: session.book_author,
                      cover: session.cover_style,
                    }}
                  />
                  <VisibilityBadge visibility="public" />
                </div>
                <div className="card-content">
                  <div className="card-heading">
                    <h3>
                      <button onClick={() => setSelected(session)}>
                        {session.book_title}
                      </button>
                    </h3>
                    <p>{session.book_author}</p>
                  </div>
                  <div className="discover-meta">
                    <span>{session.total_chapters} chapters</span>
                    <span>Started by {session.creator_name}</span>
                  </div>
                  <div className="card-community">
                    <span className="readers-inline">
                      <Users size={16} />
                      {session.participant_count}{' '}
                      {session.participant_count === 1 ? 'reader' : 'readers'}
                    </span>
                    <span className="membership-label">
                      {session.is_joined ? (
                        <>
                          <Check size={14} />
                          Joined
                        </>
                      ) : (
                        'Open to join'
                      )}
                    </span>
                  </div>
                  <button
                    className="card-open"
                    onClick={() => setSelected(session)}
                  >
                    {session.is_joined
                      ? 'Visit reading room'
                      : 'Meet your next read'}
                    <ArrowUpRight size={17} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {state.moreError && (
            <p className="form-error" role="alert">
              {state.moreError}
            </p>
          )}
          {state.next && (
            <button
              className="button secondary load-more"
              disabled={state.loadingMore}
              onClick={state.loadMore}
            >
              {state.loadingMore
                ? 'Loading more sessions…'
                : 'Show more sessions'}
              <Plus size={15} />
            </button>
          )}
        </>
      )}
      {selected && userId && (
        <PublicPreview
          key={selected.id}
          session={selected}
          userId={userId}
          onClose={() => setSelected(null)}
          onJoined={onJoined}
        />
      )}
    </section>
  )
}

function PublicPreview({
  session,
  userId,
  onClose,
  onJoined,
}: {
  session: PublicSessionSummary
  userId: string
  onClose: () => void
  onJoined: (id: string) => void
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
  async function join() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await joinPublicReadingSession(session.id, userId)
      if (mounted.current) onJoined(session.id)
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not join this session.',
        )
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <Modal
      title={session.book_title}
      subtitle={`by ${session.book_author}`}
      onClose={onClose}
      closeDisabled={busy}
    >
      <div className="public-preview">
        <Cover
          session={{
            title: session.book_title,
            author: session.book_author,
            cover: session.cover_style,
          }}
        />
        <div>
          <VisibilityBadge visibility="public" />
          <p>
            {session.total_chapters} chapters · {session.participant_count}{' '}
            readers
          </p>
          <p>Started by {session.creator_name}</p>
          <p>{new Date(session.created_at).toLocaleDateString()}</p>
          <p className="helper">
            {session.is_joined
              ? 'You’re already part of this reading circle.'
              : 'Join to see participant progress and enter the reading room. If you’ve read with this circle before, your saved progress will be restored.'}
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {busy && <p role="status">Joining your reading circle…</p>}
      <button
        className="button primary full-width"
        disabled={busy}
        onClick={session.is_joined ? () => onJoined(session.id) : join}
      >
        {busy
          ? 'Joining…'
          : session.is_joined
            ? 'Open reading room'
            : 'Join session'}
        <ArrowUpRight size={16} />
      </button>
    </Modal>
  )
}
