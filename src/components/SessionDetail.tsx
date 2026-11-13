import { useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  Share2,
  SmilePlus,
  Trash2,
  Users,
} from 'lucide-react'
import {
  addComment,
  deleteComment,
  editComment,
  EMOJI,
  percentage,
  SELF,
  toggleReaction,
  type Comment,
  type ReadingSession,
} from '../lib/model'
import {
  Avatar,
  Cover,
  EmptyState,
  Modal,
  ProgressBar,
  VisibilityBadge,
} from './ui'

function CommentItem({
  comment,
  onChange,
}: {
  comment: Comment
  onChange: (
    action: 'edit' | 'delete' | 'reaction',
    id: string,
    value?: string,
  ) => void
}) {
  const [picker, setPicker] = useState(false)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(comment.body)
  const [confirmDelete, setConfirmDelete] = useState(false)
  return (
    <article className="comment">
      <Avatar name={comment.author} color={comment.color} />
      <div className="comment-main">
        <div className="comment-heading">
          <strong>{comment.author}</strong>
          <time dateTime={comment.createdAt}>
            {new Date(comment.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
          </time>
          {comment.edited && <span className="edited-label">edited</span>}
          {comment.authorId === SELF && (
            <div className="comment-actions">
              <button
                className="icon-button"
                aria-label="Edit your comment"
                onClick={() => {
                  setText(comment.body)
                  setEditing(!editing)
                }}
              >
                <Pencil size={13} />
              </button>
              <button
                className="icon-button"
                aria-label="Delete your comment"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>
        {editing ? (
          <form
            className="edit-form"
            onSubmit={(event) => {
              event.preventDefault()
              onChange('edit', comment.id, text)
              setEditing(false)
            }}
          >
            <label className="sr-only" htmlFor={`edit-${comment.id}`}>
              Edit comment
            </label>
            <textarea
              id={`edit-${comment.id}`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={5000}
              required
            />
            <div>
              <button
                type="button"
                className="text-button"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button primary small"
                disabled={!text.trim()}
              >
                Save changes
              </button>
            </div>
          </form>
        ) : (
          <p className="comment-body">{comment.body}</p>
        )}
        <div className="reactions">
          {EMOJI.filter((emoji) => comment.reactions[emoji.value]?.length).map(
            (emoji) => (
              <button
                key={emoji.value}
                className={`reaction ${comment.reactions[emoji.value].includes(SELF) ? 'reacted' : ''}`}
                aria-label={`${emoji.label}, ${comment.reactions[emoji.value].length} reactions`}
                aria-pressed={comment.reactions[emoji.value].includes(SELF)}
                onClick={() => onChange('reaction', comment.id, emoji.value)}
              >
                <span>{emoji.value}</span>
                {comment.reactions[emoji.value].length}
              </button>
            ),
          )}
          <button
            className="add-reaction"
            aria-label={`Add reaction to ${comment.author}’s comment`}
            aria-expanded={picker}
            onClick={() => setPicker(!picker)}
          >
            <SmilePlus size={16} />
          </button>
        </div>
        {picker && (
          <div
            className="emoji-picker"
            role="group"
            aria-label="Choose reactions"
          >
            {EMOJI.map((emoji) => (
              <button
                key={emoji.value}
                aria-label={emoji.label}
                aria-pressed={
                  comment.reactions[emoji.value]?.includes(SELF) ?? false
                }
                onClick={() => onChange('reaction', comment.id, emoji.value)}
              >
                {emoji.value}
              </button>
            ))}
            <button
              className="picker-done text-button"
              onClick={() => setPicker(false)}
            >
              Done
            </button>
          </div>
        )}
      </div>
      {confirmDelete && (
        <Modal
          title="Remove this comment?"
          subtitle="Your comment and its reactions will be deleted from this preview."
          onClose={() => setConfirmDelete(false)}
        >
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() => setConfirmDelete(false)}
            >
              Keep comment
            </button>
            <button
              className="button danger"
              onClick={() => {
                onChange('delete', comment.id)
                setConfirmDelete(false)
              }}
            >
              Delete comment
            </button>
          </div>
        </Modal>
      )}
    </article>
  )
}

export default function SessionDetail({
  session,
  invitation,
  onBack,
  onProgress,
  onInvite,
  onLeave,
  onJoin,
  onUpdate,
  onFeedback,
}: {
  session: ReadingSession
  invitation?: string
  onBack: () => void
  onProgress: () => void
  onInvite: () => void
  onLeave: () => void
  onJoin: () => void
  onUpdate: (mutate: (session: ReadingSession) => ReadingSession) => void
  onFeedback: (text: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [visibleCount, setVisibleCount] = useState(20)
  const [error, setError] = useState('')
  const requestId = useRef(crypto.randomUUID())
  function submit(event: FormEvent) {
    event.preventDefault()
    try {
      onUpdate((current) => addComment(current, draft, requestId.current))
      setDraft('')
      requestId.current = crypto.randomUUID()
      setError('')
      onFeedback('Your thought has been added to the conversation.')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Your comment could not be saved. Please try again.',
      )
    }
  }
  function changeComment(
    action: 'edit' | 'delete' | 'reaction',
    id: string,
    value = '',
  ) {
    try {
      onUpdate((current) =>
        action === 'edit'
          ? editComment(current, id, value)
          : action === 'delete'
            ? deleteComment(current, id)
            : toggleReaction(current, id, value),
      )
      setError('')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'This change could not be saved.',
      )
    }
  }
  if (!session.joined)
    return (
      <div className="session-preview">
        <button className="text-button back-button" onClick={onBack}>
          <ArrowLeft size={15} />
          Back to demo library
        </button>
        <div className="preview-panel">
          <div className={`preview-cover stage-${session.cover}`}>
            <Cover session={session} large />
          </div>
          <div className="preview-description">
            <VisibilityBadge visibility={session.visibility} />
            <h1>{session.title}</h1>
            <p className="book-byline">by {session.author}</p>
            <p>
              A new story, shared with good company. Join this session to share
              your progress and become part of the conversation.
            </p>
            <div className="preview-facts">
              <span>
                <BookOpen size={17} />
                {session.chapters} chapters
              </span>
              <span>
                <Users size={17} />
                {session.readers.length} readers
              </span>
            </div>
            <p className="helper">
              Started by {session.createdBy} ·{' '}
              {new Date(session.createdAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })}
            </p>
            <button className="button primary" onClick={onJoin}>
              Join reading session
              <ArrowRight size={16} />
            </button>
            {invitation && (
              <p className="helper">
                You’re joining through a preview invitation.
              </p>
            )}
          </div>
        </div>
      </div>
    )
  const readers = [
    { id: SELF, name: 'You', color: 'green', completed: session.completed },
    ...session.readers,
  ]
  return (
    <div className="session-detail">
      <button className="text-button back-button" onClick={onBack}>
        <ArrowLeft size={15} />
        Back to demo library
      </button>
      <div className="detail-book-header">
        <Cover session={session} />
        <div>
          <div className="detail-eyebrow">
            <VisibilityBadge visibility={session.visibility} />
            <span>{session.chapters} chapters</span>
          </div>
          <h1>{session.title}</h1>
          <p className="book-byline">by {session.author}</p>
          <div className="detail-started">
            Started by {session.createdBy} · A little reading, together.
          </div>
        </div>
        <button className="button secondary share-button" onClick={onInvite}>
          <Share2 size={15} />
          Invite a friend
        </button>
      </div>
      <div className="room-columns">
        <section className="discussion-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">BETWEEN THE LINES</span>
              <h2>
                The conversation{' '}
                <span className="count-pill">{session.comments.length}</span>
              </h2>
            </div>
            <MessageCircle size={21} strokeWidth={1.4} />
          </div>
          <div className="spoiler-note">
            <BookOpen size={14} />
            Read at your pace. The conversation may contain spoilers.
          </div>
          <form className="comment-composer" onSubmit={submit}>
            <div>
              <Avatar name="You" small />
              <label className="sr-only" htmlFor="new-comment">
                Share a thought
              </label>
              <textarea
                id="new-comment"
                placeholder="A thought, a favorite moment, a question…"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={5000}
                required
                rows={3}
              />
            </div>
            <footer>
              <span>
                {draft.length
                  ? `${draft.length.toLocaleString()} / 5,000`
                  : 'Every perspective belongs here.'}
              </span>
              <button
                className="button primary small"
                disabled={!draft.trim()}
                type="submit"
              >
                Share thought
                <Send size={13} />
              </button>
            </footer>
          </form>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {session.comments.length > visibleCount && (
            <button
              className="text-button older-comments"
              onClick={() => setVisibleCount((count) => count + 20)}
            >
              <Plus size={14} />
              Load older comments
            </button>
          )}
          <div className="comment-list">
            {session.comments.slice(-visibleCount).map((comment) => (
              <CommentItem
                key={comment.id}
                comment={comment}
                onChange={changeComment}
              />
            ))}
          </div>
          {session.comments.length === 0 && (
            <EmptyState title="The first word is yours.">
              Share a thought and make this reading room feel like home.
            </EmptyState>
          )}
        </section>
        <aside className="room-sidebar">
          <section className="side-panel your-progress">
            <div className="side-heading">
              <span className="eyebrow">YOUR BOOKMARK</span>
              <BookOpen size={17} />
            </div>
            <h2>
              {percentage(session.completed, session.chapters)}
              <span>%</span>
            </h2>
            <p>
              {session.completed} of {session.chapters} chapters completed
            </p>
            <ProgressBar
              completed={session.completed}
              total={session.chapters}
            />
            <button
              className="button secondary full-width"
              onClick={onProgress}
            >
              {session.completed === session.chapters ? (
                <Check size={14} />
              ) : (
                <Pencil size={14} />
              )}
              Update progress
            </button>
            <span className="progress-encouragement">
              {session.completed === session.chapters
                ? 'A story well finished. On to the next?'
                : 'No rush. Good stories take their time.'}
            </span>
          </section>
          <section className="side-panel">
            <div className="side-heading">
              <h3>Reading together</h3>
              <span className="count-pill">{readers.length}</span>
            </div>
            <ReaderList readers={readers} total={session.chapters} />
          </section>
          <div className="room-note">
            <span>“</span>
            <p>
              A book is a conversation.
              <br />
              Let’s keep it going.
            </p>
          </div>
          <button className="leave-session text-button" onClick={onLeave}>
            <LogOut size={14} />
            Leave this session
          </button>
        </aside>
      </div>
    </div>
  )
}

function ReaderList({
  readers,
  total,
}: {
  readers: ReadingSession['readers']
  total: number
}) {
  const [count, setCount] = useState(10)
  return (
    <>
      <div className="reader-list">
        {readers.slice(0, count).map((reader) => (
          <div className="reader" key={reader.id}>
            <Avatar name={reader.name} color={reader.color} small />
            <div>
              <div>
                <strong>{reader.name}</strong>
                <span>{percentage(reader.completed, total)}%</span>
              </div>
              <ProgressBar
                completed={reader.completed}
                total={total}
                name={`${reader.name} progress`}
              />
            </div>
          </div>
        ))}
      </div>
      {readers.length > count && (
        <button className="text-button" onClick={() => setCount(count + 10)}>
          More readers
          <Plus size={13} />
        </button>
      )}
    </>
  )
}
