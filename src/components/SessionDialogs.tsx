import { useEffect, useRef, useState, type FormEvent } from 'react'
import PrivateInvitationLink from './PrivateInvitationLink'
import {
  ArrowRight,
  Check,
  Copy,
  Globe2,
  LoaderCircle,
  LockKeyhole,
} from 'lucide-react'
import {
  validateNewSession,
  percentage,
  COVER_STYLES,
  type CoverStyle,
  type ReadingSession,
  type Visibility,
  type NewSession,
} from '../lib/model'
import {
  createReadingSession,
  confirmCreatedReadingSession,
  SessionCreationError,
  type CreatedSessionReceipt,
  type SavedSession,
} from '../lib/readingSessions'
import { Cover, Modal, ProgressBar } from './ui'

export function CreateDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved?: (session: SavedSession) => void
}) {
  const [visibility, setVisibility] = useState<Visibility>('public')
  const [cover, setCover] = useState<CoverStyle>('olive')
  const [error, setError] = useState('')
  const [review, setReview] = useState<NewSession | null>(null)
  const [draft, setDraft] = useState({ title: '', author: '', chapters: '' })
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<'creating' | 'confirming'>('creating')
  const [created, setCreated] = useState<CreatedSessionReceipt | null>(null)
  const [saved, setSaved] = useState<SavedSession | null>(null)
  const [outcomeUnknown, setOutcomeUnknown] = useState(false)
  const inFlight = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    try {
      const session = validateNewSession({
        title: String(data.get('title') ?? ''),
        author: String(data.get('author') ?? ''),
        chapters: Number(data.get('chapters')),
        visibility,
        cover,
      })
      setReview(session)
      setError('')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Please check the book details.',
      )
    }
  }
  async function save() {
    if (inFlight.current || !review || saved || outcomeUnknown) return
    inFlight.current = true
    setBusy(true)
    setError('')
    let receipt = created
    try {
      if (!receipt) {
        setPhase('creating')
        receipt = await createReadingSession(review)
        if (!mounted.current) return
        setCreated(receipt)
      }
      setPhase('confirming')
      const confirmed = await confirmCreatedReadingSession(receipt)
      if (!mounted.current) return
      setSaved(confirmed)
      onSaved?.(confirmed)
    } catch (cause) {
      if (!mounted.current) return
      setError(
        cause instanceof Error
          ? cause.message
          : 'This request could not be completed. Please try again.',
      )
      if (cause instanceof SessionCreationError && cause.outcomeUnknown)
        setOutcomeUnknown(true)
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <Modal
      title={
        saved
          ? 'Your next chapter is saved.'
          : review
            ? 'Ready for the first chapter?'
            : 'Make room for a good book.'
      }
      subtitle="One book. A few friends. A conversation worth having."
      onClose={onClose}
      closeDisabled={busy}
    >
      {saved ? (
        <div className="stack-form">
          <div className="form-success" role="status">
            <Check size={20} />
            <p>
              Session saved to your account and confirmed in your reading
              sessions.
            </p>
          </div>
          <div className="review-book">
            <span className="eyebrow">YOUR SAVED READING SESSION</span>
            <div className="saved-cover-preview">
              <Cover
                session={{
                  title: saved.book_title,
                  author: saved.book_author,
                  cover: saved.cover_style,
                }}
              />
            </div>
            <h3>{saved.book_title}</h3>
            <p>by {saved.book_author}</p>
            <p className="cover-choice-summary">
              <span
                className={`cover-color-swatch cover-${saved.cover_style}`}
                aria-hidden="true"
              />
              Cover:{' '}
              {saved.cover_style[0].toUpperCase() + saved.cover_style.slice(1)}
            </p>
            <p>
              {saved.total_chapters} chapters ·{' '}
              {saved.visibility === 'public'
                ? 'Public session'
                : 'Private session'}
            </p>
            <p>
              {saved.completed_chapters} of {saved.total_chapters} chapters
              completed
            </p>
          </div>
          <p className="helper">
            Your session is saved in Supabase. My reading room is refreshing
            your saved books. You can open the room and update your bookmark.
          </p>
          {saved.visibility === 'private' && created && (
            <PrivateInvitationLink
              key={`${saved.id}:${created.userId}`}
              sessionId={saved.id}
              userId={created.userId}
            />
          )}
          <button className="button primary full-width" onClick={onClose}>
            Done
            <Check size={16} />
          </button>
        </div>
      ) : review ? (
        <div className="stack-form" aria-busy={busy}>
          <div className="review-book">
            <span className="eyebrow">YOUR NEW READING SESSION</span>
            <h3>{review.title}</h3>
            <p>by {review.author}</p>
            <p className="cover-choice-summary">
              <span
                className={`cover-color-swatch cover-${review.cover ?? 'olive'}`}
                aria-hidden="true"
              />
              Cover:{' '}
              {(review.cover ?? 'olive')[0].toUpperCase() +
                (review.cover ?? 'olive').slice(1)}
            </p>
            <p>
              {review.chapters} chapters ·{' '}
              {review.visibility === 'public'
                ? 'Public session'
                : 'Private session'}
            </p>
          </div>
          <p className="helper">
            Book details and visibility are fixed after creation. You’ll join
            automatically, with no extra host permissions.
          </p>
          <p className="preview-inline">
            This session will be saved to your signed-in account.
          </p>
          {created && error && (
            <p className="form-success" role="status">
              The session was created. Confirmation is pending; retrying below
              will only check your saved sessions.
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <p className="helper" role="status">
              {phase === 'creating'
                ? 'Saving your reading session…'
                : 'Fetching your sessions to confirm it was saved…'}
            </p>
          )}
          {!outcomeUnknown && (
            <button
              className="button primary full-width"
              onClick={save}
              disabled={busy}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={16} />
                  {phase === 'creating'
                    ? 'Saving session…'
                    : 'Confirming session…'}
                </>
              ) : (
                <>
                  {created ? 'Retry confirmation' : 'Create session'}
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          )}
          {outcomeUnknown && (
            <button className="button secondary full-width" onClick={onClose}>
              Close
            </button>
          )}
          {!created && !outcomeUnknown && (
            <button
              className="text-button centered"
              disabled={busy}
              onClick={() => {
                setReview(null)
                setError('')
              }}
            >
              Back to book details
            </button>
          )}
        </div>
      ) : (
        <form className="stack-form" onSubmit={submit}>
          <label>
            Book title
            <input
              name="title"
              maxLength={200}
              value={draft.title}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
              required
              placeholder="Every great read starts with a title"
            />
          </label>
          <div className="form-columns">
            <label>
              Author
              <input
                name="author"
                maxLength={200}
                value={draft.author}
                onChange={(event) =>
                  setDraft({ ...draft, author: event.target.value })
                }
                required
                placeholder="Author’s name"
              />
            </label>
            <label className="chapter-input">
              Total chapters
              <input
                name="chapters"
                type="number"
                min={1}
                max={1000}
                step={1}
                value={draft.chapters}
                onChange={(event) =>
                  setDraft({ ...draft, chapters: event.target.value })
                }
                required
                placeholder="e.g. 24"
              />
            </label>
          </div>
          <fieldset>
            <legend>Cover color</legend>
            <div className="cover-color-options">
              {COVER_STYLES.map((style) => (
                <label
                  key={style}
                  className={`cover-color-option ${cover === style ? 'selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="cover"
                    value={style}
                    checked={cover === style}
                    onChange={() => setCover(style)}
                  />
                  <span
                    className={`cover-color-swatch cover-${style}`}
                    aria-hidden="true"
                  />
                  <span>{style[0].toUpperCase() + style.slice(1)}</span>
                  {cover === style && (
                    <Check
                      className="cover-color-check"
                      size={12}
                      aria-hidden="true"
                    />
                  )}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Who can join?</legend>
            <div className="visibility-options">
              {(['public', 'private'] as const).map((value) => (
                <label
                  className={`visibility-option ${visibility === value ? 'selected' : ''}`}
                  key={value}
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={value}
                    checked={visibility === value}
                    onChange={() => setVisibility(value)}
                  />
                  {value === 'public' ? (
                    <Globe2 size={20} />
                  ) : (
                    <LockKeyhole size={20} />
                  )}
                  <strong>{value === 'public' ? 'Public' : 'Private'}</strong>
                  <span>
                    {value === 'public'
                      ? 'Open to every reader'
                      : 'For invited readers'}
                  </span>
                  {visibility === value && (
                    <Check className="option-check" size={15} />
                  )}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="helper">
            {visibility === 'public'
              ? 'Public sessions are open to all registered readers.'
              : 'Private sessions are unlisted and require an invitation to join.'}
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full-width" type="submit">
            Review session
            <ArrowRight size={16} />
          </button>
        </form>
      )}
    </Modal>
  )
}

export function ProgressDialog({
  session,
  onClose,
  onSave,
}: {
  session: Pick<ReadingSession, 'title' | 'chapters' | 'completed'>
  onClose: () => void
  onSave: (completed: number) => void | Promise<void>
}) {
  const [completed, setCompleted] = useState(session.completed)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saveLock = useRef(false)
  const valid =
    Number.isInteger(completed) &&
    completed >= 0 &&
    completed <= session.chapters
  return (
    <Modal
      title="One chapter at a time."
      subtitle={session.title}
      onClose={onClose}
      closeDisabled={busy}
    >
      <form
        className="stack-form"
        aria-busy={busy}
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          if (saveLock.current) return
          if (!valid) {
            setError(
              `Choose a whole chapter count between 0 and ${session.chapters}.`,
            )
            return
          }
          saveLock.current = true
          setBusy(true)
          setError('')
          try {
            await onSave(completed)
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : 'Your progress could not be saved. Please try again.',
            )
          } finally {
            saveLock.current = false
            setBusy(false)
          }
        }}
      >
        <div className="progress-display">
          <span>{Number.isFinite(completed) ? completed : '–'}</span>
          <span>of {session.chapters} chapters completed</span>
        </div>
        <ProgressBar
          completed={
            Number.isFinite(completed)
              ? Math.max(0, Math.min(completed, session.chapters))
              : 0
          }
          total={session.chapters}
        />
        <label className="sr-only" htmlFor="chapter-slider">
          Chapters completed slider
        </label>
        <input
          id="chapter-slider"
          type="range"
          min={0}
          max={session.chapters}
          disabled={busy}
          value={Number.isFinite(completed) ? completed : 0}
          onChange={(event) => {
            setCompleted(Number(event.target.value))
            setError('')
          }}
        />
        <div className="chapter-number">
          <label htmlFor="chapter-number">Last chapter completed</label>
          <input
            id="chapter-number"
            type="number"
            min={0}
            max={session.chapters}
            step={1}
            disabled={busy}
            aria-invalid={error && !valid ? true : undefined}
            aria-describedby={error ? 'progress-error' : undefined}
            value={Number.isFinite(completed) ? completed : ''}
            onChange={(event) => {
              setCompleted(
                event.target.value === '' ? NaN : Number(event.target.value),
              )
              setError('')
            }}
            required
          />
        </div>
        <p className="helper">
          {completed === session.chapters
            ? 'The last page! What a lovely thing to finish together.'
            : Number.isFinite(completed)
              ? `${percentage(completed, session.chapters)}% of your journey. You can always adjust this later.`
              : 'Enter your completed chapter count.'}
        </p>
        {error && (
          <p id="progress-error" className="form-error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <p className="helper" role="status">
            Saving your reading progress…
          </p>
        )}
        <button
          className="button primary full-width"
          type="submit"
          disabled={busy}
        >
          {busy ? (
            <>
              <LoaderCircle className="spin" size={16} />
              Saving progress…
            </>
          ) : (
            <>
              Save progress
              <Check size={16} />
            </>
          )}
        </button>
      </form>
    </Modal>
  )
}

export function InviteDialog({
  session,
  onClose,
}: {
  session: ReadingSession
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const link = `${location.origin}${location.pathname}#/invite/${session.invitation}`
  return (
    <Modal
      title="A book is better together."
      subtitle="Bring a friend to the reading room."
      onClose={onClose}
    >
      <div className="stack-form">
        <p className="preview-inline">
          Preview only: this link works in this browser’s saved demo.
          Invitations across devices will work after shared session storage is
          connected.
        </p>
        <label>
          Preview invitation link
          <input
            value={link}
            readOnly
            onFocus={(event) => event.target.select()}
          />
        </label>
        <button
          className="button primary full-width"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setCopied(true)
              setError('')
            } catch {
              setError(
                'Copy isn’t available here. Select and copy the link above.',
              )
            }
          }}
        >
          {copied ? (
            <>
              <Check size={16} />
              Copied
            </>
          ) : (
            <>
              <Copy size={16} />
              Copy preview link
            </>
          )}
        </button>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <p className="helper">
          {session.visibility === 'private'
            ? 'Private sessions are unlisted. All participants will be able to share the invitation, with no host-only controls.'
            : 'This is a public session. Anyone in the reading room can join.'}
        </p>
      </div>
    </Modal>
  )
}
