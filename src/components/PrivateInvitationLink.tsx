import { useEffect, useRef, useState } from 'react'
import { Check, Copy, LoaderCircle } from 'lucide-react'
import { getPrivateInvitation, privateInvitationUrl } from '../lib/invitations'

/** Mount only inside the intentional creation/share UI; discard on close. */
export default function PrivateInvitationLink({
  sessionId,
  userId,
}: {
  sessionId: string
  userId: string
}) {
  const [revision, setRevision] = useState(0)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const alive = useRef(false)
  useEffect(() => {
    let active = true
    alive.current = true
    setLink('')
    setError('')
    setCopyError('')
    setCopied(false)
    setBusy(true)
    getPrivateInvitation(sessionId, userId)
      .then((token) => {
        if (active) setLink(privateInvitationUrl(token))
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'The invitation is unavailable.',
          )
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
      alive.current = false
    }
  }, [sessionId, userId, revision])
  return (
    <div className="stack-form private-invitation-link">
      <p className="helper">
        Anyone with this reusable link can sign in and join. Share it only with
        people you want in this private reading circle.
      </p>
      {busy ? (
        <p role="status">
          <LoaderCircle className="spin" size={16} />
          Loading your invitation link…
        </p>
      ) : error ? (
        <div role="alert">
          <p className="form-error">{error}</p>
          <button
            className="button secondary"
            onClick={() => setRevision((v) => v + 1)}
          >
            Retry invitation
          </button>
        </div>
      ) : (
        <>
          <label>
            Private invitation link
            <input
              value={link}
              readOnly
              autoComplete="off"
              spellCheck={false}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <button
            className="button primary full-width"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                if (alive.current) {
                  setCopied(true)
                  setCopyError('')
                }
              } catch {
                if (alive.current)
                  setCopyError(
                    'Copy isn’t available here. Select and copy the link above.',
                  )
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}{' '}
            {copied ? 'Copied invitation' : 'Copy invitation link'}
          </button>
          {copied && <p role="status">Invitation link copied.</p>}
          {copyError && (
            <p className="form-error" role="alert">
              {copyError}
            </p>
          )}
        </>
      )}
    </div>
  )
}
