import { useEffect, useRef, useState, type ReactNode } from 'react'
import { bookCoverLookup } from '../lib/bookCovers'
import { useBookCover } from '../lib/useBookCover'
import { BookOpen, Globe2, LockKeyhole, X } from 'lucide-react'
import { percentage, type ReadingSession, type Reader } from '../lib/model'

export function Logo() {
  return (
    <span className="brand">
      <span className="brand-symbol">
        <BookOpen size={23} strokeWidth={1.6} />
      </span>
      <span>
        books <em>&</em> friends
        <span className="brand-caption">
          A LITTLE READING. A LITTLE CONNECTION.
        </span>
      </span>
    </span>
  )
}

export function Avatar({
  name,
  color = 'green',
  small = false,
}: {
  name: string
  color?: string
  small?: boolean
}) {
  return (
    <span
      className={`avatar avatar-${color} ${small ? 'avatar-small' : ''}`}
      title={name}
    >
      {name
        .trim()
        .split(/\s+/u)
        .filter(Boolean)
        .map((word) => Array.from(word)[0].toLocaleUpperCase())
        .slice(0, 2)
        .join('')}
    </span>
  )
}

export function AvatarGroup({
  readers,
  joined,
}: {
  readers: Reader[]
  joined: boolean
}) {
  return (
    <div
      className="avatar-group"
      aria-label={`${readers.length + Number(joined)} readers`}
    >
      {readers.slice(0, 3).map((reader) => (
        <Avatar key={reader.id} name={reader.name} color={reader.color} small />
      ))}
      {readers.length + Number(joined) > 3 && (
        <span className="avatar avatar-small avatar-more">
          +{readers.length + Number(joined) - 3}
        </span>
      )}
    </div>
  )
}

export function VisibilityBadge({
  visibility,
}: Pick<ReadingSession, 'visibility'>) {
  const Icon = visibility === 'public' ? Globe2 : LockKeyhole
  return (
    <span className="visibility">
      <Icon size={12} />
      {visibility === 'public' ? 'Public' : 'Private'}
    </span>
  )
}

export function ProgressBar({
  completed,
  total,
  name = 'Reading progress',
}: {
  completed: number
  total: number
  name?: string
}) {
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-label={name}
      aria-valuenow={completed}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuetext={`${completed} of ${total} chapters, ${percentage(completed, total)} percent`}
    >
      <span style={{ width: `${percentage(completed, total)}%` }} />
    </div>
  )
}

export function Cover({
  session,
  large = false,
}: {
  session: Pick<ReadingSession, 'title' | 'author' | 'cover'>
  large?: boolean
}) {
  const realCover = useBookCover(session.title, session.author)
  return (
    <div
      className={`book-cover cover-${session.cover} ${large ? 'cover-large' : ''}`}
      aria-hidden="true"
    >
      <div className="cover-border" />
      <span className="cover-kicker">THE READING COLLECTION</span>
      <span className="cover-title">{session.title}</span>
      <span className="cover-art">
        <span />
        <span />
        <span />
      </span>
      <span className="cover-author">{session.author}</span>
      {realCover && (
        <CoverImage key={realCover.imageUrl} src={realCover.imageUrl} />
      )}
    </div>
  )
}

/** Keep the original generated artwork visible until a usable image loads. */
function CoverImage({ src }: { src: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>(
    'loading',
  )
  if (status === 'failed' || !bookCoverLookup.imageAvailable(src)) return null
  return (
    <img
      className="real-book-cover"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      style={{ visibility: status === 'loaded' ? 'visible' : 'hidden' }}
      onLoad={(event) => {
        if (
          event.currentTarget.naturalWidth > 1 &&
          event.currentTarget.naturalHeight > 1
        )
          setStatus('loaded')
        else {
          bookCoverLookup.imageFailed(src)
          setStatus('failed')
        }
      }}
      onError={() => {
        bookCoverLookup.imageFailed(src)
        setStatus('failed')
      }}
    />
  )
}

export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
  closeDisabled = false,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
  closeDisabled?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement as HTMLElement | null
    dialog.showModal()
    return () => {
      dialog.close()
      previous?.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'modal-wide' : ''}`}
      onCancel={(event) => {
        event.preventDefault()
        if (!closeDisabled) onClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) {
          const rect = ref.current.getBoundingClientRect()
          if (
            !closeDisabled &&
            (event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom)
          )
            onClose()
        }
      }}
      aria-labelledby="modal-title"
    >
      <div className="modal-header">
        <div>
          <span className="eyebrow">BOOKS & FRIENDS</span>
          <h2 id="modal-title">{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          className="icon-button"
          aria-label="Close dialog"
          disabled={closeDisabled}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <BookOpen size={29} strokeWidth={1.4} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  )
}

export function ReadingIllustration() {
  return (
    <svg
      className="reading-illustration"
      viewBox="0 0 380 270"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="206" cy="132" r="112" fill="#e5e7d8" />
      <path d="M49 231h278" stroke="#b9c2ac" strokeWidth="1.5" />
      <g transform="rotate(-11 210 150)">
        <rect x="144" y="59" width="112" height="159" rx="4" fill="#d18d6b" />
        <path d="M155 60v157" stroke="#af7053" strokeWidth="2" />
        <rect
          x="164"
          y="77"
          width="72"
          height="111"
          rx="35"
          stroke="#f5dfc7"
          strokeWidth="1.4"
        />
        <path
          d="M180 159c5-28 23-40 38-51m-24 35-9-20m17 9 18 1"
          stroke="#f5dfc7"
          strokeWidth="2"
        />
        <path d="M176 195h49" stroke="#f5dfc7" />
      </g>
      <g transform="rotate(8 126 174)">
        <rect x="76" y="109" width="99" height="118" rx="3" fill="#45634d" />
        <path d="M85 109v118" stroke="#294832" strokeWidth="2" />
        <path d="M103 131h48m-43 8h38" stroke="#e6e7cf" strokeWidth="2" />
        <circle cx="128" cy="176" r="21" stroke="#cbd4af" />
        <path d="m111 184 12-20 10 15 8-9 7 14" stroke="#cbd4af" />
        <path d="M111 209h35" stroke="#cbd4af" />
      </g>
      <rect x="156" y="219" width="119" height="12" rx="3" fill="#e7be76" />
      <path d="M163 223h103m-103 4h103" stroke="#f9eed7" />
      <path
        d="M283 231v-53m0 31c-23-2-27-18-25-26 18 0 26 12 25 26Zm0-12c1-24 13-32 22-32 3 20-11 31-22 32Z"
        fill="#8eaa7e"
      />
      <path
        d="m64 91 3-8 3 8 8 3-8 3-3 8-3-8-8-3 8-3Zm218-23 2-6 3 6 6 2-6 2-3 6-2-6-6-2 6-2Z"
        fill="#c69859"
      />
      <path
        d="M277 123c9-8 17-7 20-3m-237 59c-7-2-10-7-9-12"
        stroke="#9caa8e"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="95" cy="60" r="3" fill="#bbc5a7" />
      <circle cx="318" cy="142" r="2" fill="#c69859" />
    </svg>
  )
}
