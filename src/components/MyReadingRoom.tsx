import { useEffect, useState } from 'react'
import { BookOpen, LoaderCircle, Plus, RefreshCw } from 'lucide-react'
import type { MyReadingSessionsState } from '../lib/useMyReadingSessions'
import SessionCard from './SessionCard'
import { EmptyState } from './ui'

type Filter = 'all' | 'reading' | 'finished'
export default function MyReadingRoom({
  state,
  authReady,
  onRefresh,
  onCreate,
  onSignIn,
  resetVersion = 0,
}: {
  state: MyReadingSessionsState
  authReady: boolean
  onRefresh: () => void
  onCreate: () => void
  onSignIn: () => void
  resetVersion?: number
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [visibleCount, setVisibleCount] = useState(6)
  useEffect(() => {
    setFilter('all')
    setVisibleCount(6)
  }, [resetVersion])
  const loading = !authReady || state.status === 'loading'
  const finished = state.sessions.filter(
    (session) => session.completed_chapters === session.total_chapters,
  )
  const reading = state.sessions.filter(
    (session) => session.completed_chapters < session.total_chapters,
  )
  const filtered =
    filter === 'finished'
      ? finished
      : filter === 'reading'
        ? reading
        : state.sessions
  return (
    <section className="library-section" aria-labelledby="library-heading">
      <div className="section-heading">
        <div>
          <span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span>
          <h2 id="library-heading">
            My reading room
            <span className="section-count">
              {loading ? '…' : state.sessions.length}
            </span>
          </h2>
        </div>
        <button className="button primary" onClick={onCreate}>
          <Plus size={17} />
          Create session
        </button>
      </div>
      <div className="library-toolbar">
        <div
          className="filter-tabs"
          role="group"
          aria-label="Filter my sessions"
        >
          {(
            [
              ['all', 'All books', state.sessions.length],
              ['reading', 'In progress', reading.length],
              ['finished', 'Finished', finished.length],
            ] as const
          ).map(([value, name, count]) => (
            <button
              key={value}
              className={filter === value ? 'selected' : ''}
              aria-pressed={filter === value}
              disabled={state.status !== 'success' || loading}
              onClick={() => {
                setFilter(value)
                setVisibleCount(6)
              }}
            >
              {name}
              <span>{loading ? '…' : count}</span>
            </button>
          ))}
        </div>
        <div className="reading-room-actions">
          <span className="reading-note">
            <BookOpen size={14} />
            Every chapter counts.
          </span>
          {state.userId && (
            <button
              className="icon-button"
              aria-label="Refresh sessions"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={14} />
            </button>
          )}
        </div>
      </div>
      {loading ? (
        <div className="empty-state" role="status">
          <LoaderCircle size={25} className="spin" />
          <p>Loading your reading sessions…</p>
        </div>
      ) : !state.userId ? (
        <EmptyState
          title="Your reading room is waiting."
          action={
            <button className="button primary" onClick={onSignIn}>
              Sign in
            </button>
          }
        >
          Sign in to see the reading sessions saved to your account.
        </EmptyState>
      ) : state.status === 'error' ? (
        <div className="empty-state" role="alert">
          <h3>We couldn’t load your books.</h3>
          <p>{state.error}</p>
          <button className="button secondary" onClick={onRefresh}>
            Try again
            <RefreshCw size={14} />
          </button>
        </div>
      ) : filtered.length ? (
        <>
          <div className="session-grid">
            {filtered.slice(0, visibleCount).map((session) => (
              <SessionCard
                key={session.id}
                source="supabase"
                session={{
                  id: session.id,
                  title: session.book_title,
                  author: session.book_author,
                  chapters: session.total_chapters,
                  visibility: session.visibility,
                  cover: session.cover_style,
                  completed: session.completed_chapters,
                  participantCount: session.participant_count,
                  commentCount: session.comment_count,
                }}
              />
            ))}
          </div>
          {filtered.length > visibleCount && (
            <button
              className="button secondary load-more"
              onClick={() => setVisibleCount((count) => count + 6)}
            >
              Show more sessions
              <Plus size={15} />
            </button>
          )}
        </>
      ) : (
        <EmptyState
          title={
            state.sessions.length === 0
              ? 'Your next chapter is waiting.'
              : filter === 'finished'
                ? 'The last page is still ahead.'
                : 'A little room for your next read.'
          }
          action={
            <button className="button secondary" onClick={onCreate}>
              Create a reading session
              <Plus size={15} />
            </button>
          }
        >
          {state.sessions.length === 0
            ? 'You haven’t joined or created any reading sessions yet. Start with a book you love.'
            : 'No books match this filter. Your other reading sessions are still here.'}
        </EmptyState>
      )}
    </section>
  )
}
