import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { Avatar, Modal } from './ui'
import {
  fetchOwnProfile,
  saveOwnDisplayName,
  validateDisplayName,
  type OwnProfile,
} from '../lib/profile'
import { supabase } from '../lib/supabase'

/** Parent keys by user UUID: never retain a previous account's form/draft. */
export default function EditProfileDialog({
  user,
  onClose,
  onFeedback,
  onSaved,
  onResetPassword,
}: {
  user: User
  onClose: () => void
  onFeedback: (message: string) => void
  onSaved?: (user: User, profile: OwnProfile) => void
  onResetPassword?: () => void
}) {
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<{ user: User; name: string } | null>(
    null,
  )
  const mounted = useRef(false)
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    mounted.current = true
    setLoading(true)
    setLoaded(false)
    setError('')
    setName('')
    setReceipt(null)
    fetchOwnProfile(user.id)
      .then((profile) => {
        if (active) {
          setName(profile.displayName)
          setLoaded(true)
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'Could not load your profile.',
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      mounted.current = false
    }
  }, [user.id, revision])
  async function save(event: FormEvent) {
    event.preventDefault()
    if (lock.current || loading || !loaded) return
    setError('')
    lock.current = true
    setBusy(true)
    try {
      const displayName = validateDisplayName(name)
      let confirmedUser = receipt?.user
      if (!confirmedUser) {
        confirmedUser = await saveOwnDisplayName(user.id, displayName)
        if (!mounted.current) return
        setReceipt({ user: confirmedUser, name: displayName })
      }
      const profile = await fetchOwnProfile(user.id)
      if (!mounted.current) return
      if (profile.displayName !== displayName)
        throw new Error(
          'Your name update was accepted, but the saved profile has not been confirmed. Retry confirmation or reload your profile.',
        )
      onSaved?.(confirmedUser, profile)
      onFeedback('Your display name has been saved.')
      onClose()
    } catch (cause) {
      if (mounted.current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not save your profile.',
        )
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <Modal
      title="Edit profile"
      subtitle="Your name around the reading room."
      onClose={onClose}
      closeDisabled={busy}
    >
      <div className="profile-identity">
        <Avatar name={name || 'Reader'} />
        <div>
          <strong>{user.email || 'Your signed-in account'}</strong>
          <p className="helper">
            Display names can repeat. Your reading history stays with your
            account.
          </p>
        </div>
      </div>
      {loading ? (
        <p role="status">Loading your saved profile…</p>
      ) : (
        <form
          className="stack-form"
          onSubmit={save}
          noValidate
          aria-busy={busy}
        >
          <label>
            Display name
            <input
              name="displayName"
              autoComplete="nickname"
              value={name}
              disabled={busy || !!receipt || !loaded}
              onChange={(event) => {
                setName(event.target.value)
                setError('')
              }}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {!loaded ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => setRevision((v) => v + 1)}
            >
              Reload profile
            </button>
          ) : (
            <button
              className="button primary full-width"
              disabled={busy}
              type="submit"
            >
              {busy
                ? 'Saving profile…'
                : receipt
                  ? 'Retry profile confirmation'
                  : 'Save profile'}
            </button>
          )}
          {receipt && !busy && (
            <button
              type="button"
              className="text-button centered"
              onClick={() => setRevision((v) => v + 1)}
            >
              Reload saved profile
            </button>
          )}
        </form>
      )}
      <div className="profile-account-actions">
        {onResetPassword && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={onResetPassword}
          >
            Reset password
          </button>
        )}
        <button
          className="button secondary"
          disabled={busy}
          onClick={async () => {
            if (!supabase || lock.current) return
            lock.current = true
            setBusy(true)
            setError('')
            try {
              const { error } = await supabase.auth.signOut()
              if (error) throw error
              if (mounted.current) {
                onFeedback('You’ve signed out.')
                onClose()
              }
            } catch (cause) {
              if (mounted.current)
                setError(
                  cause instanceof Error
                    ? cause.message
                    : 'Could not sign out.',
                )
            } finally {
              lock.current = false
              if (mounted.current) setBusy(false)
            }
          }}
        >
          Sign out
        </button>
      </div>
    </Modal>
  )
}
