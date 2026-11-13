import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  LoaderCircle,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
} from 'lucide-react'
import { percentage } from '../lib/model'
import {
  updateSavedReadingProgress,
  type SavedReadingRoom,
} from '../lib/readingRoom'
import { useReadingRoom } from '../lib/useReadingRoom'
import { ProgressDialog } from './SessionDialogs'
import LeaveSavedSessionDialog from './LeaveSavedSessionDialog'
import PrivateInvitationLink from './PrivateInvitationLink'
import SavedDiscussion from './SavedDiscussion'
import type { OwnProfile } from '../lib/profile'
import {
  Avatar,
  Cover,
  EmptyState,
  ProgressBar,
  VisibilityBadge,
  Modal,
} from './ui'

export default function SavedSessionDetail({
  sessionId,
  userId,
  authReady,
  onBack,
  onSignIn,
  onProgressSaved,
  onDiscussionChanged,
  currentProfile,
  onLeft,
}: {
  sessionId: string
  userId: string | null
  authReady: boolean
  onBack: () => void
  onSignIn: () => void
  onLeft: () => void
  currentProfile?: OwnProfile | null
  onDiscussionChanged?: () => void
  onProgressSaved?: () => void
}) {
  const state = useReadingRoom(sessionId, userId)
  useEffect(() => {
    document.getElementById('main-content')?.focus()
  }, [sessionId])
  return (
    <div className="session-detail">
      <button className="text-button back-button" onClick={onBack}>
        <ArrowLeft size={15} />
        Back to my reading room
      </button>
      {!authReady || state.status === 'loading' ? (
        <div className="empty-state" role="status">
          <LoaderCircle size={25} className="spin" />
          <p>Loading your reading room…</p>
        </div>
      ) : !userId ? (
        <EmptyState
          title="Sign in to open this reading room."
          action={
            <button className="button primary" onClick={onSignIn}>
              Sign in
            </button>
          }
        >
          Use an account that is participating in this session.
        </EmptyState>
      ) : state.status === 'unauthorized' ? (
        <div className="empty-state" role="alert">
          <LockKeyhole size={25} />
          <h3>This reading room isn’t available.</h3>
          <p>
            {state.error} Only active participants can open a saved reading
            room.
          </p>
          <button className="button secondary" onClick={state.refresh}>
            Check access again
            <RefreshCw size={14} />
          </button>
        </div>
      ) : state.status === 'error' ? (
        <div className="empty-state" role="alert">
          <h3>We couldn’t load this reading room.</h3>
          <p>{state.error}</p>
          <button className="button secondary" onClick={state.refresh}>
            Try again
            <RefreshCw size={14} />
          </button>
        </div>
      ) : (
        state.room && (
          <RoomContent
            key={`${sessionId}:${userId}`}
            room={
              currentProfile && currentProfile.id === userId
                ? {
                    ...state.room,
                    book:
                      state.room.book.creatorId === userId
                        ? {
                            ...state.room.book,
                            creatorName: currentProfile.displayName,
                          }
                        : state.room.book,
                    participants: state.room.participants.map((reader) =>
                      reader.userId === userId
                        ? { ...reader, displayName: currentProfile.displayName }
                        : reader,
                    ),
                  }
                : state.room
            }
            onRefresh={state.refresh}
            onDiscussionChanged={onDiscussionChanged}
            onLeft={onLeft}
            onProgressSaved={(completed) => {
              state.recordSavedProgress(completed)
              onProgressSaved?.()
            }}
          />
        )
      )}
    </div>
  )
}

function RoomContent({
  room,
  onRefresh,
  onLeft,
  onDiscussionChanged,
  onProgressSaved,
}: {
  room: SavedReadingRoom
  onLeft: () => void
  onDiscussionChanged?: () => void
  onRefresh: () => void
  onProgressSaved: (completed: number) => void
}) {
  const { book } = room
  const [readerCount, setReaderCount] = useState(10)
  const [progressOpen, setProgressOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const readers = [...room.participants].sort(
    (a, b) =>
      Number(b.userId === room.currentUserId) -
      Number(a.userId === room.currentUserId),
  )
  return (
    <>
      <div className="detail-book-header">
        <Cover session={book} />
        <div>
          <div className="detail-eyebrow">
            <VisibilityBadge visibility={book.visibility} />
            <span>{book.chapters} chapters</span>
          </div>
          <h1>{book.title}</h1>
          <p className="book-byline">by {book.author}</p>
          <div className="detail-started">
            Started by{' '}
            {book.creatorName ??
              (book.creatorId === null ? 'Former reader' : 'Reader')}{' '}
            ·{' '}
            {new Date(book.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
        </div>
        <button
          className="button secondary share-button"
          disabled={book.visibility !== 'private'}
          title={
            book.visibility === 'private'
              ? 'Share a private invitation'
              : 'Friends can join this public session from Explore'
          }
          onClick={() => setInviteOpen(true)}
        >
          <Share2 size={15} />
          Invite a friend
        </button>
      </div>
      <div className="room-columns">
        <SavedDiscussion
          onChanged={onDiscussionChanged}
          userName={
            room.participants.find(
              (reader) => reader.userId === room.currentUserId,
            )?.displayName ?? undefined
          }
          key={`${book.id}:${room.currentUserId}`}
          sessionId={book.id}
          userId={room.currentUserId}
        />
        <aside
          className="room-sidebar"
          aria-label="Saved reading progress and participants"
        >
          <section className="side-panel your-progress">
            <div className="side-heading">
              <span className="eyebrow">YOUR BOOKMARK</span>
              <BookOpen size={17} />
            </div>
            <h2>
              {percentage(room.completed, book.chapters)}
              <span>%</span>
            </h2>
            <p>
              {room.completed} of {book.chapters} chapters completed
            </p>
            <ProgressBar
              completed={room.completed}
              total={book.chapters}
              name="Your saved reading progress"
            />
            <button
              className="button secondary full-width"
              onClick={() => {
                setConfirmation('')
                setProgressOpen(true)
              }}
            >
              <Pencil size={14} />
              Update progress
            </button>
            <span className="progress-encouragement">
              {room.completed === book.chapters
                ? 'Completed. A story well finished.'
                : 'Your saved place, one chapter at a time.'}
            </span>
            {confirmation && (
              <p className="progress-save-confirmation" role="status">
                {confirmation}
              </p>
            )}
          </section>
          <section className="side-panel">
            <div className="side-heading">
              <h3>Reading together</h3>
              <span className="count-pill">{readers.length}</span>
            </div>
            <div className="reader-list">
              {readers.slice(0, readerCount).map((reader, index) => {
                const name = reader.displayName ?? 'Reader'
                const own = reader.userId === room.currentUserId
                return (
                  <div className="reader" key={reader.userId}>
                    <Avatar
                      name={name}
                      color={
                        own
                          ? 'green'
                          : ['peach', 'blue', 'lavender', 'rose'][index % 4]
                      }
                      small
                    />
                    <div>
                      <div>
                        <strong
                          title={
                            reader.displayName ?? 'Display name unavailable'
                          }
                        >
                          {name}
                          {own ? ' (you)' : ''}
                        </strong>
                        <span>
                          {percentage(reader.completed, book.chapters)}%
                        </span>
                      </div>
                      <ProgressBar
                        completed={reader.completed}
                        total={book.chapters}
                        name={`${name}${own ? ' (you)' : ''} saved progress`}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
            {readers.length > readerCount && (
              <button
                className="text-button"
                onClick={() => setReaderCount((count) => count + 10)}
              >
                More readers
                <Plus size={13} />
              </button>
            )}
          </section>
          <button className="button secondary full-width" onClick={onRefresh}>
            <RefreshCw size={14} />
            Refresh reading room
          </button>
        </aside>
      </div>
      <button
        className="text-button leave-saved-session"
        onClick={() => setLeaveOpen(true)}
      >
        Leave session
      </button>
      {inviteOpen && book.visibility === 'private' && (
        <Modal
          title="A book is better together."
          subtitle="Invite someone to your private reading circle."
          onClose={() => setInviteOpen(false)}
        >
          <PrivateInvitationLink
            key={`${book.id}:${room.currentUserId}`}
            sessionId={book.id}
            userId={room.currentUserId}
          />
        </Modal>
      )}
      {leaveOpen && (
        <LeaveSavedSessionDialog
          sessionId={book.id}
          userId={room.currentUserId}
          isPrivate={book.visibility === 'private'}
          onClose={() => setLeaveOpen(false)}
          onLeft={onLeft}
        />
      )}
      {progressOpen && (
        <ProgressDialog
          session={{
            title: book.title,
            chapters: book.chapters,
            completed: room.completed,
          }}
          onClose={() => setProgressOpen(false)}
          onSave={async (completed) => {
            const saved = await updateSavedReadingProgress(
              book.id,
              room.currentUserId,
              completed,
              book.chapters,
            )
            if (!mounted.current) return
            onProgressSaved(saved)
            setProgressOpen(false)
            setConfirmation(
              `Progress saved: ${saved} of ${book.chapters} chapters (${percentage(saved, book.chapters)}%).`,
            )
          }}
        />
      )}
    </>
  )
}
