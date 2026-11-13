import { useState, type FormEvent } from 'react'
import { ArrowRight, LoaderCircle, Mail } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { Modal } from './ui'
import EditProfileDialog from './EditProfileDialog'
import type { OwnProfile } from '../lib/profile'

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'recovery' | 'account'
type FormMode = Exclude<AuthMode, 'account'>
const titles: Record<FormMode, string> = {
  signin: 'A familiar place to return.',
  signup: 'Your next chapter starts here.',
  forgot: 'Let’s get you back in.',
  recovery: 'A fresh start.',
}

interface AuthDialogProps {
  mode: AuthMode
  user: User | null
  onClose: () => void
  onFeedback: (text: string) => void
  onAuthenticated?: () => void
  onProfileSaved?: (user: User, profile: OwnProfile) => void
  onResetPassword?: () => void
}
export default function AuthDialog(props: AuthDialogProps) {
  if (props.mode === 'account' && props.user)
    return (
      <EditProfileDialog
        key={props.user.id}
        user={props.user}
        onClose={props.onClose}
        onFeedback={props.onFeedback}
        onSaved={props.onProfileSaved}
        onResetPassword={props.onResetPassword}
      />
    )
  return (
    <AuthenticationForm
      {...props}
      mode={props.mode === 'account' ? 'signin' : props.mode}
    />
  )
}

function AuthenticationForm({
  mode: initialMode,
  user,
  onClose,
  onFeedback,
  onAuthenticated,
}: {
  mode: FormMode
  user: User | null
  onClose: () => void
  onFeedback: (text: string) => void
  onAuthenticated?: () => void
}) {
  const [mode, setMode] = useState(initialMode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [name, setName] = useState(
    String(user?.user_metadata.display_name ?? ''),
  )
  function switchMode(next: FormMode) {
    setMode(next)
    setError('')
    setSuccess('')
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) {
      setError(
        'Account access is not configured. Add the Supabase environment variables and restart the app.',
      )
      return
    }
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') ?? '').trim()
    const password = String(data.get('password') ?? '')
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        })
        if (error) throw error
        onAuthenticated?.()
        onFeedback('Welcome back. Your account is signed in.')
        onClose()
      } else if (mode === 'signup') {
        const displayName = name.trim()
        if (!displayName || displayName.length > 50)
          throw new Error('Enter a display name between 1 and 50 characters.')
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName },
            emailRedirectTo: `${location.origin}${location.pathname}`,
          },
        })
        if (error) throw error
        if (data.session) {
          onAuthenticated?.()
          onFeedback('Your account is ready. Welcome to Books & Friends.')
          onClose()
        } else
          setSuccess(
            'Check your inbox for a confirmation link. Once confirmed, come back and sign in. If you already have an account, use Sign in.',
          )
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}${location.pathname}`,
        })
        if (error) throw error
        setSuccess(
          'If an account exists for that email, a password reset link is on its way. Please check your inbox.',
        )
      } else if (mode === 'recovery') {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        onFeedback('Your password has been updated.')
        onClose()
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={titles[mode]}
      subtitle="Good books are even better with friends."
      onClose={onClose}
    >
      {!supabase && (
        <p className="form-error" role="alert">
          Supabase account access is not configured in this environment.
        </p>
      )}
      <form className="stack-form" onSubmit={submit}>
        {mode === 'signup' && (
          <label>
            Display name
            <input
              name="displayName"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={50}
              required
              autoComplete="nickname"
              placeholder="What should we call you?"
            />
          </label>
        )}
        {mode !== 'recovery' && (
          <label>
            Email address
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
            />
          </label>
        )}
        {['signin', 'signup', 'recovery'].includes(mode) && (
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={
                mode === 'signin' ? 'current-password' : 'new-password'
              }
              minLength={mode === 'signin' ? 1 : 8}
              required
              placeholder={
                mode === 'signin' ? 'Your password' : 'At least 8 characters'
              }
            />
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <div className="form-success" role="status">
            <Mail size={20} />
            <p>{success}</p>
          </div>
        )}
        <button
          className="button primary full-width"
          disabled={busy || !supabase}
          type="submit"
        >
          {busy ? (
            <>
              <LoaderCircle className="spin" size={17} />
              One moment…
            </>
          ) : (
            <>
              {mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Update password'}
              <ArrowRight size={16} />
            </>
          )}
        </button>
        {mode === 'signin' && (
          <button
            type="button"
            className="text-button centered"
            onClick={() => switchMode('forgot')}
          >
            Forgot your password?
          </button>
        )}
      </form>
      {['signin', 'signup', 'forgot'].includes(mode) && (
        <p className="auth-switch">
          {mode === 'signin'
            ? 'New to the reading room?'
            : 'Already have an account?'}{' '}
          <button
            className="text-button"
            onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
          >
            {mode === 'signin' ? 'Join us' : 'Sign in'}
            <ArrowRight size={13} />
          </button>
        </p>
      )}
      <p className="auth-footnote">
        Account access, My reading room, and session creation use Supabase.
        Activities in the separate demo library stay on this device.
      </p>
    </Modal>
  )
}
