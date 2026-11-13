// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
const api = vi.hoisted(() => ({
  preview: vi.fn(),
  join: vi.fn(),
  list: vi.fn(),
}))
const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
}))
vi.mock('./lib/supabase', () => ({ supabase: { auth } }))
vi.mock('./lib/useOwnProfile', () => ({
  useOwnProfile: () => ({ profile: null }),
}))
vi.mock('./components/SavedSessionDetail', () => ({
  default: ({ userId }: { userId: string | null }) =>
    userId ? <p>Private room for {userId}</p> : <p>Sign in to open room</p>,
}))
vi.mock('./lib/invitations', async (original) => ({
  ...(await original<typeof import('./lib/invitations')>()),
  previewPrivateInvitation: api.preview,
}))
vi.mock('./lib/readingSessions', async (original) => ({
  ...(await original<typeof import('./lib/readingSessions')>()),
  joinInvitedReadingSession: api.join,
  listMyReadingSessions: api.list,
}))
const iney: User = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id: '10000000-0000-4000-8000-000000000001',
  user_metadata: { display_name: 'Iney' },
}
const jules: User = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id: '10000000-0000-4000-8000-000000000002',
  user_metadata: { display_name: 'Jules' },
}
const room = '20000000-0000-4000-8000-000000000001'
const invitationPath = `#/invitation/${'a'.repeat(64)}`
let listener: (event: AuthChangeEvent, session: Session | null) => void
function emit(event: AuthChangeEvent, user: User | null) {
  act(() => listener(event, user ? ({ user } as Session) : null))
}
async function login() {
  const user = userEvent.setup()
  await user.click(
    within(screen.getByRole('banner')).getByRole('button', { name: /Sign in/ }),
  )
  const dialog = within(screen.getByRole('dialog'))
  await user.type(
    dialog.getByLabelText('Email address'),
    'jules-fixture@example.com',
  )
  await user.type(dialog.getByLabelText('Password'), 'fixture-password')
  await user.click(dialog.getByRole('button', { name: 'Sign in' }))
}
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  window.history.replaceState({}, '', `/#/reading-room/${room}`)
  window.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
  auth.onAuthStateChange.mockImplementation((callback) => {
    listener = callback
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
  auth.signInWithPassword.mockImplementation(async () => {
    listener('SIGNED_IN', { user: jules } as Session)
    return { error: null }
  })
  api.preview.mockResolvedValue({
    id: room,
    title: 'Atomic Habits',
    author: 'James Clear',
    chapters: 20,
    cover: 'olive',
    visibility: 'private',
    creatorName: 'Iney',
    createdAt: '2026-11-13T10:00:00Z',
    participantCount: 1,
  })
  api.join.mockResolvedValue(room)
  api.list.mockResolvedValue([])
})
afterEach(cleanup)
it('takes ordinary successful sign-in from an old room URL to Home', async () => {
  render(<App />)
  await screen.findByText('Sign in to open room')
  await login()
  await waitFor(() => expect(location.hash).toBe('#/home'))
  expect(
    await screen.findByRole('heading', { name: /My reading room/ }),
  ).toBeTruthy()
  expect(screen.queryByText(`Private room for ${jules.id}`)).toBeNull()
})
it('clears the old route on sign-out and shows the next account’s Home', async () => {
  auth.getSession.mockResolvedValue({
    data: { session: { user: iney } },
    error: null,
  })
  render(<App />)
  await screen.findByText(`Private room for ${iney.id}`)
  emit('SIGNED_OUT', null)
  await waitFor(() => expect(location.hash).toBe('#/home'))
  expect(screen.queryByText(`Private room for ${iney.id}`)).toBeNull()
  await login()
  expect(
    (
      await screen.findByText('Jules', { selector: '.account-button > span' })
    ).closest('button'),
  ).toBeTruthy()
  expect(location.hash).toBe('#/home')
  expect(api.list).toHaveBeenLastCalledWith(jules.id)
  expect(screen.queryByText(/Private room for/)).toBeNull()
})
it('returns Home when another account signs in through an auth event', async () => {
  auth.getSession.mockResolvedValue({
    data: { session: { user: iney } },
    error: null,
  })
  render(<App />)
  await screen.findByText(`Private room for ${iney.id}`)
  emit('SIGNED_IN', jules)
  await waitFor(() => expect(location.hash).toBe('#/home'))
  expect(screen.queryByText(/Private room for/)).toBeNull()
})
it('preserves a restored deep link and repeated same-user auth events', async () => {
  auth.getSession.mockResolvedValue({
    data: { session: { user: iney } },
    error: null,
  })
  render(<App />)
  await screen.findByText(`Private room for ${iney.id}`)
  emit('SIGNED_IN', iney)
  emit('TOKEN_REFRESHED', iney)
  emit('USER_UPDATED', iney)
  expect(location.hash).toBe(`#/reading-room/${room}`)
})
it('preserves invitation login, verifies the new account, and continues through joining', async () => {
  window.history.replaceState({}, '', `/${invitationPath}`)
  render(<App />)
  await screen.findByRole('button', { name: 'Sign in to view invitation' })
  expect(api.preview).not.toHaveBeenCalled()
  await login()
  await screen.findByRole('heading', {
    name: 'You’re invited to read together.',
  })
  expect(location.hash).toBe(invitationPath)
  expect(api.preview).toHaveBeenCalledWith('a'.repeat(64), jules.id)
  await userEvent.click(
    screen.getByRole('button', { name: 'Join private session' }),
  )
  await waitFor(() => expect(location.hash).toBe(`#/reading-room/${room}`))
  expect(api.join).toHaveBeenCalledWith(room, jules.id, 'a'.repeat(64))
})
it('does not navigate after a failed sign-in', async () => {
  auth.signInWithPassword.mockResolvedValue({
    error: new Error('Invalid login credentials'),
  })
  render(<App />)
  await screen.findByText('Sign in to open room')
  await login()
  await screen.findByText('Invalid login credentials')
  expect(location.hash).toBe(`#/reading-room/${room}`)
})
