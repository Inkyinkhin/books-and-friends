import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  LoaderCircle,
  MessageCircle,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react'
import {
  DiscussionAccessError,
  validateCommentBody,
  writeReadingComment,
  type ReadingComment,
} from '../lib/discussion'
import { useDiscussion } from '../lib/useDiscussion'
import { useCommentReactions } from '../lib/useCommentReactions'
import CommentReactions from './CommentReactions'
import { Avatar, EmptyState, Modal } from './ui'

export default function SavedDiscussion({
  sessionId,
  userId,
  onChanged,
  userName,
}: {
  sessionId: string
  userId: string
  userName?: string
  onChanged?: () => void
}) {
  const feed = useDiscussion(sessionId, userId)
  const reactions = useCommentReactions(
    sessionId,
    userId,
    feed.comments,
    feed.status === 'success',
    feed.denyAccess,
  )
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(
    null,
  )
  const [deleting, setDeleting] = useState<ReadingComment | null>(null)
  const [busy, setBusy] = useState<'post' | 'edit' | 'delete' | null>(null)
  const [error, setError] = useState<{ target: string; text: string } | null>(
    null,
  )
  const [notice, setNotice] = useState('')
  const request = useRef<{ id: string; body: string } | null>(null)
  const lock = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (feed.status === 'unauthorized') {
      setEditing(null)
      setDeleting(null)
    }
  }, [feed.status])
  const formOpen = !!editing || !!deleting
  const disabled = !!busy || feed.status !== 'success'
  async function save(action: 'post' | 'edit' | 'delete', event?: FormEvent) {
    event?.preventDefault()
    if (lock.current) return
    setError(null)
    setNotice('')
    let body = ''
    try {
      if (action !== 'delete')
        body = validateCommentBody(
          action === 'post' ? draft : (editing?.text ?? ''),
        )
    } catch (cause) {
      setError({
        target: action,
        text:
          cause instanceof Error ? cause.message : 'Check the comment text.',
      })
      return
    }
    lock.current = true
    setBusy(action)
    try {
      if (action === 'post') {
        if (!request.current || request.current.body !== body)
          request.current = { id: crypto.randomUUID(), body }
        await writeReadingComment({
          action,
          sessionId,
          userId,
          body,
          requestId: request.current.id,
        })
      } else if (action === 'edit' && editing)
        await writeReadingComment({
          action,
          sessionId,
          userId,
          body,
          commentId: editing.id,
        })
      else if (action === 'delete' && deleting)
        await writeReadingComment({
          action,
          sessionId,
          userId,
          commentId: deleting.id,
        })
      else return
      if (!mounted.current) return
      if (action === 'post') {
        setDraft('')
        request.current = null
      }
      setEditing(null)
      setDeleting(null)
      setNotice(
        action === 'post'
          ? 'Comment posted.'
          : action === 'edit'
            ? 'Comment updated.'
            : 'Comment deleted.',
      )
      // Refresh is separate from the acknowledged write. A failed read must not
      // turn a confirmed post into another post on retry.
      feed.refresh()
      onChanged?.()
    } catch (cause) {
      if (!mounted.current) return
      if (cause instanceof DiscussionAccessError) {
        setEditing(null)
        setDeleting(null)
        feed.denyAccess()
      } else
        setError({
          target: action,
          text:
            cause instanceof Error
              ? cause.message
              : 'Could not save the comment. Please try again.',
        })
    } finally {
      lock.current = false
      if (mounted.current) setBusy(null)
    }
  }
  return (
    <section className="discussion-panel" aria-label="Session discussion">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">BETWEEN THE LINES</span>
          <h2>The conversation</h2>
        </div>
        <div className="discussion-heading-actions">
          <MessageCircle size={21} strokeWidth={1.4} />
          <button
            className="icon-button"
            aria-label="Refresh discussion"
            disabled={
              !!busy ||
              formOpen ||
              feed.status === 'loading' ||
              feed.loadingOlder
            }
            onClick={feed.refresh}
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>
      <div className="spoiler-note">
        A gentle heads-up: this conversation may contain spoilers.
      </div>
      {notice && (
        <p className="discussion-notice" role="status">
          {notice}
        </p>
      )}
      {feed.status === 'unauthorized' ? (
        <div className="empty-state" role="alert">
          <h3>This discussion isn’t available.</h3>
          <p>{feed.error}</p>
          <button className="button secondary" onClick={feed.refresh}>
            Check discussion access
          </button>
        </div>
      ) : (
        <>
          <form
            className="comment-composer"
            onSubmit={(event) => void save('post', event)}
            aria-busy={busy === 'post'}
            noValidate
          >
            <div>
              <Avatar name={userName || 'Reader'} small />
              <label className="sr-only" htmlFor="saved-comment">
                Share a thought
              </label>
              <textarea
                id="saved-comment"
                placeholder="What stayed with you in this chapter?"
                rows={3}
                value={draft}
                disabled={disabled || formOpen}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (error?.target === 'post') setError(null)
                }}
              />
            </div>
            <footer>
              <span>
                {[...draft.trim()].length.toLocaleString()} / 5,000 characters
              </span>
              <button
                className="button primary small"
                type="submit"
                disabled={disabled || formOpen || !draft.trim()}
              >
                {busy === 'post' ? 'Posting…' : 'Share thought'}
                {busy === 'post' ? (
                  <LoaderCircle size={13} className="spin" />
                ) : (
                  <Send size={13} />
                )}
              </button>
            </footer>
            {error?.target === 'post' && (
              <p className="form-error" role="alert">
                {error.text}
              </p>
            )}
          </form>
          {feed.status === 'loading' ? (
            <div className="empty-state" role="status">
              <LoaderCircle className="spin" size={20} />
              Loading the conversation…
            </div>
          ) : feed.status === 'error' ? (
            <div className="empty-state" role="alert">
              <p>{feed.error}</p>
              <button className="button secondary" onClick={feed.refresh}>
                Retry discussion
              </button>
            </div>
          ) : (
            <>
              {feed.older && (
                <button
                  className="text-button older-comments"
                  disabled={!!busy || formOpen || feed.loadingOlder}
                  onClick={feed.loadOlder}
                >
                  {feed.loadingOlder
                    ? 'Loading older comments…'
                    : 'Load older comments'}
                </button>
              )}
              {feed.olderError && (
                <p className="form-error" role="alert">
                  {feed.olderError}
                </p>
              )}
              {feed.comments.length > 0 && (
                <div className="reaction-feedback">
                  {reactions.status === 'loading' && (
                    <p className="helper" role="status">
                      Loading reactions…
                    </p>
                  )}
                  {reactions.saving && (
                    <p className="helper" role="status">
                      Saving reaction…
                    </p>
                  )}
                  {reactions.notice && !reactions.saving && (
                    <p className="helper" role="status">
                      {reactions.notice}
                    </p>
                  )}
                  {reactions.error && (
                    <div className="form-error" role="alert">
                      <p>{reactions.error}</p>
                      <div className="reaction-retry-actions">
                        {reactions.failed && (
                          <button
                            className="text-button"
                            disabled={reactions.saving}
                            onClick={() => void reactions.retry()}
                          >
                            Retry reaction
                          </button>
                        )}
                        <button
                          className="text-button"
                          disabled={reactions.saving}
                          onClick={reactions.refresh}
                        >
                          Refresh reactions
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div className="comment-list">
                {feed.comments.map((comment) => (
                  <article
                    className="comment"
                    key={comment.id}
                    aria-label={`Comment by ${comment.authorId === userId && userName ? userName : comment.authorName}`}
                  >
                    <Avatar
                      name={
                        comment.authorId === userId && userName
                          ? userName
                          : comment.authorName
                      }
                    />
                    <div className="comment-main">
                      <div className="comment-heading">
                        <strong>
                          {comment.authorId === userId && userName
                            ? userName
                            : comment.authorName}
                          {comment.authorId === userId ? ' (you)' : ''}
                        </strong>
                        <time
                          dateTime={comment.createdAt}
                          title={new Date(comment.createdAt).toLocaleString()}
                        >
                          {new Date(comment.createdAt).toLocaleString(
                            undefined,
                            {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            },
                          )}
                        </time>
                        {comment.updatedAt !== comment.createdAt && (
                          <span className="edited-label">edited</span>
                        )}
                        {comment.authorId === userId && (
                          <div className="comment-actions">
                            <button
                              className="icon-button"
                              aria-label="Edit your comment"
                              disabled={!!busy || formOpen}
                              onClick={() => {
                                setEditing({
                                  id: comment.id,
                                  text: comment.body,
                                })
                                setError(null)
                                setNotice('')
                              }}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              className="icon-button"
                              aria-label="Delete your comment"
                              disabled={!!busy || formOpen}
                              onClick={() => {
                                setDeleting(comment)
                                setError(null)
                                setNotice('')
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                      {editing?.id === comment.id ? (
                        <form
                          className="edit-form"
                          noValidate
                          onSubmit={(event) => void save('edit', event)}
                          aria-busy={busy === 'edit'}
                        >
                          <label
                            className="sr-only"
                            htmlFor="edit-saved-comment"
                          >
                            Edit comment
                          </label>
                          <textarea
                            id="edit-saved-comment"
                            autoFocus
                            rows={3}
                            disabled={!!busy}
                            value={editing.text}
                            onChange={(event) => {
                              setEditing({
                                ...editing,
                                text: event.target.value,
                              })
                              setError(null)
                            }}
                          />
                          {error?.target === 'edit' && (
                            <p className="form-error" role="alert">
                              {error.text}
                            </p>
                          )}
                          <div>
                            <button
                              className="button primary small"
                              type="submit"
                              disabled={!!busy}
                            >
                              {busy === 'edit' ? 'Saving…' : 'Save changes'}
                            </button>
                            <button
                              className="text-button"
                              type="button"
                              disabled={!!busy}
                              onClick={() => {
                                setEditing(null)
                                setError(null)
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <p className="comment-body">{comment.body}</p>
                      )}
                      {reactions.counts[comment.id] && (
                        <CommentReactions
                          counts={reactions.counts[comment.id]}
                          disabled={
                            !!busy ||
                            formOpen ||
                            reactions.saving ||
                            !!reactions.failed ||
                            reactions.status !== 'success'
                          }
                          saving={reactions.saving}
                          onSelect={(emoji) =>
                            void reactions.toggle(comment.id, emoji)
                          }
                        />
                      )}
                    </div>
                  </article>
                ))}
              </div>
              {!feed.comments.length && (
                <EmptyState title="The first thought could be yours.">
                  Share a sentence, a question, or something this book made you
                  feel.
                </EmptyState>
              )}
            </>
          )}
        </>
      )}
      {deleting && (
        <Modal
          title="Remove this comment?"
          subtitle="This permanently deletes your comment. It cannot be undone."
          closeDisabled={!!busy}
          onClose={() => {
            setDeleting(null)
            setError(null)
          }}
        >
          {error?.target === 'delete' && (
            <p className="form-error" role="alert">
              {error.text}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() => {
                setDeleting(null)
                setError(null)
              }}
            >
              Keep comment
            </button>
            <button
              className="button danger"
              disabled={!!busy}
              onClick={() => void save('delete')}
            >
              {busy === 'delete' ? 'Deleting…' : 'Delete comment'}
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
