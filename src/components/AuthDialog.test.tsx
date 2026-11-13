// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthDialog from './AuthDialog'

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ supabase: { auth } }))
beforeEach(() => {
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)

describe('Supabase account forms', () => {
  it('submits email/password sign-in to Supabase and closes on success', async () => {
    const user = userEvent.setup(),
      close = vi.fn(),
      feedback = vi.fn(),
      authenticated = vi.fn()
    auth.signInWithPassword.mockResolvedValue({ error: null })
    render(
      <AuthDialog
        mode="signin"
        user={null}
        onClose={close}
        onFeedback={feedback}
        onAuthenticated={authenticated}
      />,
    )
    await user.type(
      screen.getByLabelText('Email address'),
      'reader@example.com',
    )
    await user.type(screen.getByLabelText('Password'), 'reader-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'reader@example.com',
      password: 'reader-password',
    })
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(authenticated).toHaveBeenCalledOnce()
  })
  it('keeps sign-in open and displays a Supabase error', async () => {
    const user = userEvent.setup(),
      close = vi.fn()
    auth.signInWithPassword.mockResolvedValue({
      error: new Error('Invalid login credentials'),
    })
    render(
      <AuthDialog
        mode="signin"
        user={null}
        onClose={close}
        onFeedback={vi.fn()}
      />,
    )
    await user.type(
      screen.getByLabelText('Email address'),
      'reader@example.com',
    )
    await user.type(screen.getByLabelText('Password'), 'incorrect')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Invalid login credentials',
    )
    expect(close).not.toHaveBeenCalled()
  })
  it('shows email confirmation after signup without a session', async () => {
    const user = userEvent.setup(),
      close = vi.fn()
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null })
    render(
      <AuthDialog
        mode="signup"
        user={null}
        onClose={close}
        onFeedback={vi.fn()}
      />,
    )
    await user.type(screen.getByLabelText('Display name'), 'A Reader')
    await user.type(
      screen.getByLabelText('Email address'),
      'reader@example.com',
    )
    await user.type(screen.getByLabelText('Password'), 'reader-password')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('status')).textContent).toContain(
      'Check your inbox',
    )
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: { display_name: 'A Reader' },
        }),
      }),
    )
    expect(close).not.toHaveBeenCalled()
  })
  it('sends a reset link and shows a neutral confirmation', async () => {
    const user = userEvent.setup()
    auth.resetPasswordForEmail.mockResolvedValue({ error: null })
    render(
      <AuthDialog
        mode="forgot"
        user={null}
        onClose={vi.fn()}
        onFeedback={vi.fn()}
      />,
    )
    await user.type(
      screen.getByLabelText('Email address'),
      'reader@example.com',
    )
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect((await screen.findByRole('status')).textContent).toContain(
      'If an account exists',
    )
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(
      'reader@example.com',
      expect.objectContaining({ redirectTo: expect.any(String) }),
    )
  })
  it('updates a recovered password through Supabase', async () => {
    const user = userEvent.setup(),
      close = vi.fn()
    auth.updateUser.mockResolvedValue({ error: null })
    render(
      <AuthDialog
        mode="recovery"
        user={null}
        onClose={close}
        onFeedback={vi.fn()}
      />,
    )
    await user.type(screen.getByLabelText('Password'), 'new-password')
    await user.click(screen.getByRole('button', { name: 'Update password' }))
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'new-password' })
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
  })
})
