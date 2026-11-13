import { ArrowUpRight, Check, MessageCircle, Users } from 'lucide-react'
import { percentage, type ReadingSession } from '../lib/model'
import { AvatarGroup, Cover, ProgressBar, VisibilityBadge } from './ui'

type AccountCard = Pick<
  ReadingSession,
  'title' | 'author' | 'chapters' | 'cover' | 'visibility' | 'completed'
> & {
  id: string
  participantCount: number
  commentCount: number | null
}
type Props =
  | {
      session: ReadingSession
      onOpen: () => void
      discover?: boolean
      source?: 'demo'
    }
  | { session: AccountCard; source: 'supabase' }

export default function SessionCard(props: Props) {
  const { session } = props
  const discover = props.source !== 'supabase' && props.discover === true
  const finished = session.completed === session.chapters
  return (
    <article
      className={`session-card ${discover ? 'discovery-card' : ''} ${props.source === 'supabase' ? 'account-session-card' : ''}`}
    >
      <div className={`card-book-stage stage-${session.cover}`}>
        <span className="stage-lines" />
        <Cover session={session} />
        <VisibilityBadge visibility={session.visibility} />
        {!discover && finished && (
          <span className="finished-stamp">
            <Check size={12} />
            FINISHED
          </span>
        )}
      </div>
      <div className="card-content">
        <div className="card-heading">
          <h3>
            {props.source === 'supabase' ? (
              <a
                className="session-card-link"
                href={`#/reading-room/${encodeURIComponent(props.session.id)}`}
                title={`Open reading room for ${session.title}`}
              >
                {session.title}
              </a>
            ) : (
              <button onClick={props.onOpen}>{session.title}</button>
            )}
          </h3>
          <p>{session.author}</p>
        </div>
        {discover ? (
          <div className="discover-meta">
            <span>{session.chapters} chapters</span>
            <span>Hosted by {props.session.createdBy.split(' ')[0]}</span>
          </div>
        ) : (
          <div className="card-progress">
            <div>
              <span>
                {finished
                  ? 'A story well finished'
                  : session.completed === 0
                    ? 'Your first chapter awaits'
                    : 'Your reading progress'}
              </span>
              <strong>
                {percentage(session.completed, session.chapters)}%
              </strong>
            </div>
            <ProgressBar
              completed={session.completed}
              total={session.chapters}
              name={`${session.title} progress`}
            />
            <span className="chapter-caption">
              {session.completed} of {session.chapters} chapters
            </span>
          </div>
        )}
        <div className="card-community">
          <div className="readers-inline">
            {props.source === 'supabase' ? (
              <Users size={16} />
            ) : (
              <AvatarGroup
                readers={props.session.readers}
                joined={props.session.joined}
              />
            )}
            <span>
              {props.source === 'supabase'
                ? props.session.participantCount
                : props.session.readers.length +
                  Number(props.session.joined)}{' '}
              readers
            </span>
          </div>
          {!discover &&
            (props.source !== 'supabase' ||
              props.session.commentCount !== null) && (
              <span
                className="comment-count"
                aria-label={`${props.source === 'supabase' ? props.session.commentCount : props.session.comments.length} comments`}
              >
                <MessageCircle size={14} />
                {props.source === 'supabase'
                  ? props.session.commentCount
                  : props.session.comments.length}
              </span>
            )}
        </div>
        {props.source === 'supabase' ? (
          <div className="card-open">
            <span>Open reading room</span>
            <ArrowUpRight size={17} />
          </div>
        ) : (
          <button className="card-open" onClick={props.onOpen}>
            {discover
              ? props.session.joined
                ? 'Visit reading room'
                : 'Meet your next read'
              : 'Open reading room'}
            <ArrowUpRight size={17} />
          </button>
        )}
      </div>
    </article>
  )
}
