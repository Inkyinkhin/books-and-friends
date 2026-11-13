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

const client = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn() },
  rpc: vi.fn(),
}))
const fetchRoom = vi.hoisted(() => vi.fn())
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: vi.fn(async () => ({ comments: [], older: null })),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
vi.mock('../lib/readingRoom', async (original) => ({
  ...(await original<typeof import('../lib/readingRoom')>()),
  fetchReadingRoom: fetchRoom,
}))
const id = '10000000-0000-4000-8000-000000000001'
const reader = { id: 'reader', user_metadata: { display_name: 'Reader' } }
const row = {
  id,
  book_title: 'A Real Public Book',
  book_author: 'Real Author',
  total_chapters: 20,
  visibility: 'public',
  cover_style: 'olive',
  created_by: 'creator',
  creator_name: 'Book Friend',
  created_at: '2026-11-13T09:00:00Z',
  participant_count: 1,
  is_joined: false,
  completed_chapters: null,
  comment_count: null,
}
let joined = false
let savedProgress = 5
function setupRpc() {
  client.rpc.mockImplementation(
    async (name: string, args: { p_scope?: string }) => {
      if (name === 'join_reading_session') {
        joined = true
        return { data: id, error: null, status: 200 }
      }
      if (name === 'leave_reading_session') {
        joined = false
        return { data: null, error: null, status: 204 }
      }
      const summary = {
        ...row,
        is_joined: joined,
        completed_chapters: joined ? savedProgress : null,
        comment_count: joined ? 0 : null,
        participant_count: joined ? 2 : 1,
      }
      return {
        data: args.p_scope === 'public' || joined ? [summary] : [],
        error: null,
        status: 200,
      }
    },
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  joined = false
  savedProgress = 5
  window.history.replaceState({}, '', '/#/explore')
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
  setupRpc()
  fetchRoom.mockImplementation(async () => ({
    book: {
      id,
      title: row.book_title,
      author: row.book_author,
      chapters: 20,
      visibility: 'public',
      cover: 'olive',
      createdAt: row.created_at,
      creatorId: row.created_by,
      creatorName: row.creator_name,
    },
    currentUserId: reader.id,
    completed: savedProgress,
    participants: [
      { userId: reader.id, displayName: 'Reader', completed: savedProgress },
    ],
  }))
})
afterEach(cleanup)
async function preview() {
  await userEvent.click(
    await screen.findByRole('button', { name: row.book_title }),
  )
  return screen.getByRole('dialog')
}
describe('real public discovery and membership', () => {
  it('lists only backend records with membership metadata and a limited preview', async () => {
    render(<App />)
    const card = (
      await screen.findByRole('button', { name: row.book_title })
    ).closest('article')!
    expect(
      within(card).getByText('Real Author', { selector: 'p' }),
    ).toBeTruthy()
    expect(within(card).getByText('Started by Book Friend')).toBeTruthy()
    expect(within(card).getByText('20 chapters')).toBeTruthy()
    expect(within(card).getByText('1 reader')).toBeTruthy()
    expect(within(card).getByText('Open to join')).toBeTruthy()
    expect(screen.queryByText('Atomic Habits')).toBeNull()
    const dialog = await preview()
    expect(
      within(dialog).getByRole('button', { name: 'Join session' }),
    ).toBeTruthy()
    expect(fetchRoom).not.toHaveBeenCalled()
    expect(client.rpc).toHaveBeenCalledWith('list_reading_sessions', {
      p_scope: 'public',
      p_limit: 12,
    })
  })
  it('joins, opens the UUID room, refreshes My reading room, leaves, and restores progress when rejoining', async () => {
    render(<App />)
    await preview()
    await userEvent.click(screen.getByRole('button', { name: 'Join session' }))
    await screen.findByRole('button', { name: 'Update progress' })
    expect(window.location.hash).toBe(`#/reading-room/${id}`)
    expect(screen.getByText('5 of 20 chapters completed')).toBeTruthy()
    expect(client.rpc).toHaveBeenCalledWith('join_reading_session', {
      p_session_id: id,
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to my reading room' }),
    )
    expect(
      await screen.findByRole('link', { name: row.book_title }),
    ).toHaveProperty('hash', `#/reading-room/${id}`)
    await userEvent.click(screen.getByRole('link', { name: row.book_title }))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Leave session' }),
    )
    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getByText(/Your comments and reactions will stay/),
    ).toBeTruthy()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Leave session' }),
    )
    await waitFor(() => expect(window.location.hash).toBe('#/home'))
    expect(screen.queryByRole('button', { name: 'Update progress' })).toBeNull()
    expect(screen.queryByRole('link', { name: row.book_title })).toBeNull()
    expect(client.rpc).toHaveBeenCalledWith('leave_reading_session', {
      p_session_id: id,
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Explore sessions' }),
    )
    await preview()
    await userEvent.click(screen.getByRole('button', { name: 'Join session' }))
    await screen.findByRole('button', { name: 'Update progress' })
    expect(screen.getByText('5 of 20 chapters completed')).toBeTruthy()
  })
  it('renders additional public pages on demand without repeating overlapping cards', async () => {
    const base = client.rpc.getMockImplementation()!
    client.rpc.mockImplementation((name, args) => {
      if (name !== 'list_reading_sessions' || args.p_scope !== 'public')
        return base(name, args)
      return Promise.resolve({
        data: args.p_before_id
          ? [{ ...row, id: 'last', book_title: 'Last Public Book' }]
          : Array.from({ length: 12 }, (_, i) => ({
              ...row,
              id: `public-${i}`,
              book_title: `Public Book ${i}`,
            })),
        error: null,
        status: 200,
      })
    })
    render(<App />)
    await screen.findByRole('button', { name: 'Public Book 0' })
    expect(screen.getAllByRole('article')).toHaveLength(12)
    await userEvent.click(
      screen.getByRole('button', { name: 'Show more sessions' }),
    )
    await screen.findByRole('button', { name: 'Last Public Book' })
    expect(screen.getAllByRole('article')).toHaveLength(13)
    expect(client.rpc).toHaveBeenCalledWith('list_reading_sessions', {
      p_scope: 'public',
      p_limit: 12,
      p_before_created_at: row.created_at,
      p_before_id: 'public-11',
    })
    expect(
      screen.queryByRole('button', { name: 'Show more sessions' }),
    ).toBeNull()
  })
  it('shows Joined and opens an existing membership without calling join', async () => {
    joined = true
    render(<App />)
    await screen.findByText('Joined')
    await preview()
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Open reading room',
      }),
    )
    await screen.findByRole('button', { name: 'Update progress' })
    expect(
      client.rpc.mock.calls.some(([name]) => name === 'join_reading_session'),
    ).toBe(false)
  })
  it('locks duplicate join submissions and preserves the preview on failure for retry', async () => {
    const base = client.rpc.getMockImplementation()!
    let resolve!: (value: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'join_reading_session'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    await preview()
    const button = screen.getByRole('button', { name: 'Join session' })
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
    await act(async () =>
      resolve({
        data: null,
        error: { message: 'permission denied' },
        status: 403,
      }),
    )
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('permission denied'),
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    setupRpc()
    await userEvent.click(screen.getByRole('button', { name: 'Join session' }))
    await screen.findByRole('button', { name: 'Update progress' })
  })
  it('keeps access on leave failure, supports retry, and locks repeated leave clicks', async () => {
    joined = true
    render(<App />)
    await preview()
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Open reading room',
      }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Leave session' }),
    )
    const base = client.rpc.getMockImplementation()!
    let resolve!: (value: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'leave_reading_session'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    const button = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Leave session',
    })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() =>
      expect(
        client.rpc.mock.calls.filter(
          ([name]) => name === 'leave_reading_session',
        ),
      ).toHaveLength(1),
    )
    expect(
      (screen.getByRole('button', { name: 'Leaving…' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await act(async () =>
      resolve({
        data: null,
        error: { message: 'permission denied' },
        status: 403,
      }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'permission denied',
    )
    expect(screen.getByRole('button', { name: 'Update progress' })).toBeTruthy()
    setupRpc()
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Leave session',
      }),
    )
    await waitFor(() => expect(window.location.hash).toBe('#/home'))
  })
  it('opens the public preview from a focused card title using the keyboard', async () => {
    render(<App />)
    const title = await screen.findByRole('button', { name: row.book_title })
    title.focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Join session' })).toBeTruthy()
  })
  it('shows empty and error states without sample books and supports retry', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { message: 'offline' },
      status: 503,
    })
    render(<App />)
    expect(
      await screen.findByText(/Could not load public sessions: offline/),
    ).toBeTruthy()
    client.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByText('A new reading circle is waiting.'),
    ).toBeTruthy()
    expect(screen.queryByText('Atomic Habits')).toBeNull()
  })
  it('does not request public data while signed out', async () => {
    client.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })
    render(<App />)
    await screen.findByText('Find your next reading circle.')
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('ignores a late join after sign-out', async () => {
    const base = client.rpc.getMockImplementation()!
    let resolve!: (value: unknown) => void
    client.rpc.mockImplementation((name, args) =>
      name === 'join_reading_session'
        ? new Promise((r) => {
            resolve = r
          })
        : base(name, args),
    )
    render(<App />)
    await preview()
    await userEvent.click(screen.getByRole('button', { name: 'Join session' }))
    const listener = client.auth.onAuthStateChange.mock.calls[0][0]
    act(() => listener('SIGNED_OUT', null))
    await screen.findByText('Find your next reading circle.')
    await act(async () => resolve({ data: id, error: null, status: 200 }))
    expect(window.location.hash).toBe('#/explore')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetchRoom).not.toHaveBeenCalled()
  })
})
