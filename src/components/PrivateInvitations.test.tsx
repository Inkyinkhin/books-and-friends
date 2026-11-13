// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ReadingRoomAccessError } from '../lib/readingRoom'

const client = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
  },
  rpc: vi.fn(),
}))
const detail = vi.hoisted(() => vi.fn())
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: vi.fn(async () => ({ comments: [], older: null })),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
vi.mock('../lib/readingRoom', async (original) => ({
  ...(await original<typeof import('../lib/readingRoom')>()),
  fetchReadingRoom: detail,
}))
const token = 'a'.repeat(64) // Local fixtures only.
const id = '10000000-0000-4000-8000-000000000001'
const reader = {
  id: 'test-reader',
  user_metadata: { display_name: 'Test Reader' },
}
const row = {
  id,
  book_title: 'Our Private Book',
  book_author: 'Private Author',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'rose',
  created_by: 'other-reader',
  creator_name: 'Another Reader',
  created_at: '2026-11-13T09:00:00Z',
  participant_count: 2,
}
let joined = false
let progress = 0
const summary = () => ({
  ...row,
  created_by: reader.id,
  is_joined: true,
  completed_chapters: progress,
  comment_count: 0,
})
const room = () => ({
  book: {
    id,
    title: row.book_title,
    author: row.book_author,
    chapters: row.total_chapters,
    visibility: 'private',
    cover: 'rose',
    createdAt: row.created_at,
    creatorId: row.created_by,
    creatorName: row.creator_name,
  },
  currentUserId: reader.id,
  completed: progress,
  participants: [
    { userId: reader.id, displayName: 'Test Reader', completed: progress },
  ],
})
function response(data: unknown, status = 200) {
  return { data, error: null, status }
}
function setupRpc() {
  client.rpc.mockImplementation(async (name, args) => {
    if (name === 'preview_invitation')
      return response(args.p_token === token ? [row] : [])
    if (name === 'get_session_invitation')
      return joined
        ? response(token)
        : { data: null, error: { code: '42501' }, status: 403 }
    if (name === 'join_reading_session') {
      if (args.p_invitation_token !== token) return response(null)
      joined = true
      return response(id)
    }
    if (name === 'create_reading_session') {
      joined = true
      return response(id)
    }
    if (name === 'update_reading_progress') {
      progress = args.p_completed_chapters
      return response(progress)
    }
    if (name === 'leave_reading_session') {
      joined = false
      return response(null, 204)
    }
    return response(args.p_scope === 'mine' && joined ? [summary()] : [])
  })
}
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  joined = false
  progress = 0
  window.history.replaceState({}, '', `/#/invitation/${token}`)
  window.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  client.auth.getSession.mockResolvedValue({
    data: { session: { user: reader } },
    error: null,
  })
  client.auth.getUser.mockResolvedValue({ data: { user: reader }, error: null })
  client.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
  setupRpc()
  detail.mockImplementation(async () => {
    if (!joined) throw new ReadingRoomAccessError()
    return room()
  })
})
afterEach(cleanup)
async function join() {
  await userEvent.click(
    await screen.findByRole('button', { name: 'Join private session' }),
  )
  await screen.findByRole('button', { name: 'Update progress' })
}
describe('private invitation workflows', () => {
  it('previews only limited metadata, joins with token, updates progress, and persists through a fresh app render', async () => {
    const view = render(<App />)
    await screen.findByRole('heading', { name: row.book_title })
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(detail).not.toHaveBeenCalled()
    await join()
    expect(client.rpc).toHaveBeenCalledWith('join_reading_session', {
      p_session_id: id,
      p_invitation_token: token,
    })
    expect(window.location.hash).toBe(`#/reading-room/${id}`)
    expect(window.location.href).not.toContain(token)
    await userEvent.click(
      screen.getByRole('button', { name: 'Update progress' }),
    )
    fireEvent.change(
      screen.getByRole('spinbutton', { name: 'Last chapter completed' }),
      { target: { value: '5' } },
    )
    await userEvent.click(screen.getByRole('button', { name: 'Save progress' }))
    await screen.findByText('5 of 20 chapters completed')
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to my reading room' }),
    )
    await screen.findByRole('link', { name: row.book_title })
    view.unmount()
    render(<App />)
    await userEvent.click(
      await screen.findByRole('link', { name: row.book_title }),
    )
    expect(await screen.findByText('5 of 20 chapters completed')).toBeTruthy()
    expect(JSON.stringify(localStorage)).not.toContain(token)
    expect(JSON.stringify(sessionStorage)).not.toContain(token)
  })
  it('retains the invitation during real sign-in without fetching private metadata for a visitor', async () => {
    client.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })
    client.auth.signInWithPassword.mockImplementation(async () => {
      client.auth.onAuthStateChange.mock.calls[0][0]('SIGNED_IN', {
        user: reader,
      })
      return { error: null }
    })
    render(<App />)
    await screen.findByRole('button', { name: 'Sign in to view invitation' })
    expect(client.rpc).not.toHaveBeenCalled()
    expect(screen.queryByText(row.book_title)).toBeNull()
    await userEvent.click(
      screen.getByRole('button', { name: 'Sign in to view invitation' }),
    )
    await userEvent.type(
      screen.getByLabelText('Email address'),
      'existing@example.com',
    )
    await userEvent.type(screen.getByLabelText('Password'), 'fixture-password')
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Sign in',
      }),
    )
    await screen.findByRole('heading', { name: row.book_title })
    expect(window.location.hash).toBe(`#/invitation/${token}`)
    await join()
  })
  it('copies a protected invitation for a joined noncreator, and discards it when closed', async () => {
    joined = true
    window.history.replaceState({}, '', `/#/reading-room/${id}`)
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Invite a friend' }),
    )
    const input = await screen.findByRole('textbox', {
      name: 'Private invitation link',
    })
    expect((input as HTMLInputElement).value).toBe(
      `${location.origin}/#/invitation/${token}`,
    )
    expect(client.rpc).toHaveBeenCalledWith('get_session_invitation', {
      p_session_id: id,
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Copy invitation link' }),
    )
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      `${location.origin}/#/invitation/${token}`,
    )
    await screen.findByText('Invitation link copied.')
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(document.body.textContent).not.toContain(token)
    expect(
      screen.queryByRole('textbox', { name: 'Private invitation link' }),
    ).toBeNull()
  })
  it('allows manual copying when clipboard access fails', async () => {
    joined = true
    window.history.replaceState({}, '', `/#/reading-room/${id}`)
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Invite a friend' }),
    )
    await screen.findByRole('textbox', { name: 'Private invitation link' })
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(
      new Error('denied'),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Copy invitation link' }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Select and copy',
    )
    expect(
      screen.getByRole('textbox', { name: 'Private invitation link' }),
    ).toBeTruthy()
  })
  it('creates a private session and offers the protected sharing link without inserting demo data', async () => {
    window.history.replaceState({}, '', '/#/home')
    render(<App />)
    await screen.findByText('Your next chapter is waiting.')
    await userEvent.click(
      screen.getByRole('button', { name: 'Create session' }),
    )
    await userEvent.type(screen.getByLabelText('Book title'), row.book_title)
    await userEvent.type(screen.getByLabelText('Author'), row.book_author)
    await userEvent.type(screen.getByLabelText('Total chapters'), '20')
    await userEvent.click(screen.getByRole('radio', { name: /Private/ }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Review session' }),
    )
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Create session',
      }),
    )
    await screen.findByRole('textbox', { name: 'Private invitation link' })
    expect(client.rpc).toHaveBeenCalledWith(
      'create_reading_session',
      expect.objectContaining({ p_visibility: 'private' }),
    )
    expect(window.location.hash).toBe(`#/reading-room/${id}`)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    await screen.findByRole('button', { name: 'Update progress' })
    await userEvent.click(
      screen.getByRole('button', { name: 'Explore sessions' }),
    )
    await screen.findByText('A new reading circle is waiting.')
    expect(screen.queryByText(row.book_title)).toBeNull()
    expect(document.body.textContent).not.toContain(token)
    expect(JSON.stringify(localStorage)).not.toContain(token)
  })
  it.each(['bad-token', 'b'.repeat(64)])(
    'shows no private data for an invalid invitation',
    async (value) => {
      window.history.replaceState({}, '', `/#/invitation/${value}`)
      render(<App />)
      await screen.findByRole('heading', {
        name: 'This invitation isn’t available.',
      })
      expect(screen.queryByText(row.book_title)).toBeNull()
      expect(
        screen.queryByRole('button', { name: 'Join private session' }),
      ).toBeNull()
      expect(detail).not.toHaveBeenCalled()
    },
  )
  it('denies direct UUID access before joining and never fetches a share token', async () => {
    window.history.replaceState({}, '', `/#/reading-room/${id}`)
    render(<App />)
    await screen.findByRole('heading', {
      name: 'This reading room isn’t available.',
    })
    expect(screen.queryByText(row.book_title)).toBeNull()
    expect(
      client.rpc.mock.calls.some(([name]) => name === 'get_session_invitation'),
    ).toBe(false)
  })
  it('locks duplicate submissions, clears private metadata on rejection, and supports revalidation', async () => {
    const base = client.rpc.getMockImplementation()!
    let resolve!: (result: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'join_reading_session'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    const button = await screen.findByRole('button', {
      name: 'Join private session',
    })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() =>
      expect(
        client.rpc.mock.calls.filter(
          ([name]) => name === 'join_reading_session',
        ),
      ).toHaveLength(1),
    )
    expect(
      (screen.getByRole('button', { name: 'Joining…' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await act(async () => resolve(response(null)))
    await screen.findByRole('heading', {
      name: 'This invitation isn’t available.',
    })
    expect(screen.queryByText(row.book_title)).toBeNull()
    setupRpc()
    await userEvent.click(
      screen.getByRole('button', { name: 'Check invitation again' }),
    )
    await join()
  })
  it('revalidates the invitation when the preview URL is loaded in a fresh app render', async () => {
    const view = render(<App />)
    await screen.findByRole('button', { name: 'Join private session' })
    view.unmount()
    render(<App />)
    await screen.findByRole('button', { name: 'Join private session' })
    expect(
      client.rpc.mock.calls.filter(([name]) => name === 'preview_invitation'),
    ).toHaveLength(2)
    expect(detail).not.toHaveBeenCalled()
    expect(JSON.stringify(localStorage)).not.toContain(token)
  })
  it('discards a late share response when the signed-in account changes', async () => {
    joined = true
    window.history.replaceState({}, '', `/#/reading-room/${id}`)
    const base = client.rpc.getMockImplementation()!
    let resolve!: (result: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'get_session_invitation'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Invite a friend' }),
    )
    await screen.findByText('Loading your invitation link…')
    act(() =>
      client.auth.onAuthStateChange.mock.calls[0][0]('SIGNED_OUT', null),
    )
    await screen.findByText('Sign in to open this reading room.')
    await act(async () => resolve(response(token)))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.textContent).not.toContain(token)
  })
  it('allows repeated invitation joins without losing progress', async () => {
    joined = true
    progress = 7
    render(<App />)
    await join()
    expect(screen.getByText('7 of 20 chapters completed')).toBeTruthy()
  })
  it('drops a late preview after navigation and removes the token from the current history entry', async () => {
    const base = client.rpc.getMockImplementation()!
    let resolve!: (result: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'preview_invitation'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    await screen.findByText('Checking your invitation…')
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to my reading room' }),
    )
    await screen.findByText('Your next chapter is waiting.')
    await act(async () => resolve(response([row])))
    expect(window.location.href).not.toContain(token)
    expect(screen.queryByText(row.book_title)).toBeNull()
  })
  it('handles an unavailable share RPC without showing a token, and retries', async () => {
    joined = true
    window.history.replaceState({}, '', `/#/reading-room/${id}`)
    const base = client.rpc.getMockImplementation()!
    client.rpc.mockImplementation((name, args) =>
      name === 'get_session_invitation'
        ? Promise.resolve({
            data: null,
            error: { message: token, code: '42501' },
            status: 403,
          })
        : base(name, args),
    )
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Invite a friend' }),
    )
    await screen.findByRole('button', { name: 'Retry invitation' })
    expect(
      screen.queryByRole('textbox', { name: 'Private invitation link' }),
    ).toBeNull()
    expect(document.body.textContent).not.toContain(token)
    setupRpc()
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry invitation' }),
    )
    expect(
      await screen.findByRole('textbox', { name: 'Private invitation link' }),
    ).toBeTruthy()
  })
  it('ignores a late join after sign-out without reopening private content', async () => {
    const base = client.rpc.getMockImplementation()!
    let resolve!: (result: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'join_reading_session'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Join private session' }),
    )
    act(() =>
      client.auth.onAuthStateChange.mock.calls[0][0]('SIGNED_OUT', null),
    )
    await screen.findByRole('button', { name: 'Sign in to view invitation' })
    await act(async () => resolve(response(id)))
    expect(window.location.hash).toBe(`#/invitation/${token}`)
    expect(screen.queryByText(row.book_title)).toBeNull()
    expect(detail).not.toHaveBeenCalled()
  })
})
