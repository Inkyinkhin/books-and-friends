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
import {
  ReadingRoomAccessError,
  type SavedReadingRoom,
} from '../lib/readingRoom'
import { STORAGE_KEY } from '../lib/model'

const client = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn() },
  rpc: vi.fn(),
}))
const detail = vi.hoisted(() => vi.fn())
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: vi.fn(async () => ({ comments: [], older: null })),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
vi.mock('../lib/readingRoom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/readingRoom')>()),
  fetchReadingRoom: detail,
}))
const sessionId = '10000000-0000-4000-8000-000000000001'
const secondId = '10000000-0000-4000-8000-000000000002'
const reader = {
  id: 'reader-a',
  user_metadata: { display_name: 'Alex Reader' },
  email: 'alex@example.com',
}
const room: SavedReadingRoom = {
  book: {
    id: sessionId,
    title: 'Atomic Habits',
    author: 'James Clear',
    chapters: 20,
    cover: 'peach',
    visibility: 'private',
    createdAt: '2026-11-13T10:00:00Z',
    creatorId: reader.id,
    creatorName: 'Alex Reader',
  },
  currentUserId: reader.id,
  completed: 5,
  participants: [
    { userId: reader.id, displayName: 'Alex Reader', completed: 5 },
    { userId: 'reader-b', displayName: 'Sam Reader', completed: 9 },
  ],
}
const secondRoom: SavedReadingRoom = {
  ...room,
  book: {
    ...room.book,
    id: secondId,
    title: 'The Little Prince',
    author: 'Antoine de Saint-Exupéry',
    chapters: 27,
    cover: 'blue',
  },
  completed: 0,
}
const summary = (value: SavedReadingRoom) => ({
  id: value.book.id,
  book_title: value.book.title,
  book_author: value.book.author,
  total_chapters: value.book.chapters,
  cover_style: value.book.cover,
  visibility: value.book.visibility,
  created_by: reader.id,
  created_at: value.book.createdAt,
  creator_name: 'Alex Reader',
  is_joined: true,
  completed_chapters: value.completed,
  participant_count: value.participants.length,
  comment_count: 3,
})
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  window.history.replaceState({}, '', '/')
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
  client.rpc.mockResolvedValue({
    data: [summary(room), summary(secondRoom)],
    error: null,
    status: 200,
  })
  detail.mockImplementation(async (id: string) =>
    id === sessionId ? room : secondRoom,
  )
})
afterEach(cleanup)

describe('saved-card links and real detail routes', () => {
  it('saves real progress, updates only the current participant, refreshes cards, and survives a fresh page render', async () => {
    const user = userEvent.setup()
    let persisted = 5
    const savedRoom = () => ({
      ...room,
      completed: persisted,
      participants: room.participants.map((member) =>
        member.userId === reader.id
          ? { ...member, completed: persisted }
          : member,
      ),
    })
    detail.mockImplementation(async () => savedRoom())
    client.rpc.mockImplementation(
      async (name: string, args: { p_completed_chapters?: number }) => {
        if (name === 'update_reading_progress') {
          persisted = args.p_completed_chapters!
          return { data: persisted, error: null, status: 200 }
        }
        return { data: [summary(savedRoom())], error: null, status: 200 }
      },
    )
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    const page = render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    await user.click(screen.getByRole('button', { name: 'Update progress' }))
    const input = screen.getByRole('spinbutton', {
      name: 'Last chapter completed',
    })
    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    await screen.findByText('Progress saved: 7 of 20 chapters (35%).')
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('7')
    expect(
      screen
        .getByRole('progressbar', { name: 'Alex Reader (you) saved progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('7')
    expect(
      screen
        .getByRole('progressbar', { name: 'Sam Reader saved progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('9')
    expect(client.rpc).toHaveBeenCalledWith('update_reading_progress', {
      p_session_id: sessionId,
      p_completed_chapters: 7,
    })
    expect(detail).toHaveBeenCalledOnce()
    await user.click(
      screen.getByRole('button', { name: 'Back to my reading room' }),
    )
    await screen.findByRole('link', { name: 'Atomic Habits' })
    expect(
      screen
        .getByRole('progressbar', { name: 'Atomic Habits progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('7')
    page.unmount()
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('7')
  })
  it.each([0, 20, 3])(
    'supports boundaries and downward correction to chapter %s',
    async (completed) => {
      const user = userEvent.setup()
      client.rpc.mockImplementation(async (name: string) =>
        name === 'update_reading_progress'
          ? { data: completed, error: null, status: 200 }
          : { data: [summary(room)], error: null, status: 200 },
      )
      window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
      render(<App />)
      await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
      await user.click(screen.getByRole('button', { name: 'Update progress' }))
      const input = screen.getByRole('spinbutton', {
        name: 'Last chapter completed',
      })
      await user.clear(input)
      await user.type(input, String(completed))
      await user.click(screen.getByRole('button', { name: 'Save progress' }))
      await screen.findByText(
        `Progress saved: ${completed} of 20 chapters (${Math.round((completed / 20) * 100)}%).`,
      )
      expect(
        screen
          .getByRole('progressbar', { name: 'Your saved reading progress' })
          .getAttribute('aria-valuenow'),
      ).toBe(String(completed))
      if (completed === 20)
        expect(
          screen.getByText('Completed. A story well finished.'),
        ).toBeTruthy()
    },
  )
  it.each(['-1', '21', '2.5', ''])(
    'validates invalid chapter input "%s" without sending a write',
    async (value) => {
      const user = userEvent.setup()
      window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
      render(<App />)
      await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
      await user.click(screen.getByRole('button', { name: 'Update progress' }))
      const input = screen.getByRole('spinbutton', {
        name: 'Last chapter completed',
      })
      await user.clear(input)
      if (value) await user.type(input, value)
      await user.click(screen.getByRole('button', { name: 'Save progress' }))
      expect((await screen.findByRole('alert')).textContent).toContain(
        'whole chapter count between 0 and 20',
      )
      expect(
        client.rpc.mock.calls.some(
          (call) => call[0] === 'update_reading_progress',
        ),
      ).toBe(false)
      expect(
        screen
          .getByRole('progressbar', { name: 'Your saved reading progress' })
          .getAttribute('aria-valuenow'),
      ).toBe('5')
      expect(input.getAttribute('aria-invalid')).toBe('true')
    },
  )
  it('shows saving, disables duplicate submits and dialog dismissal, then confirms the saved value', async () => {
    const user = userEvent.setup()
    let resolveSave!: (value: unknown) => void
    client.rpc.mockImplementation((name: string) =>
      name === 'update_reading_progress'
        ? new Promise((resolve) => {
            resolveSave = resolve
          })
        : Promise.resolve({ data: [summary(room)], error: null, status: 200 }),
    )
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    await user.click(screen.getByRole('button', { name: 'Update progress' }))
    const input = screen.getByRole('spinbutton', {
      name: 'Last chapter completed',
    })
    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    const saving = await screen.findByRole('button', {
      name: 'Saving progress…',
    })
    expect((saving as HTMLButtonElement).disabled).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: 'Close dialog',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect((input as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(saving)
    fireEvent.click(saving)
    expect(
      client.rpc.mock.calls.filter(
        (call) => call[0] === 'update_reading_progress',
      ),
    ).toHaveLength(1)
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('5')
    await act(async () => resolveSave({ data: 7, error: null, status: 200 }))
    await screen.findByText('Progress saved: 7 of 20 chapters (35%).')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('preserves the chosen count on permission failure and updates nothing until retry succeeds', async () => {
    const user = userEvent.setup()
    let attempts = 0
    client.rpc.mockImplementation(async (name: string) =>
      name !== 'update_reading_progress'
        ? { data: [summary(room)], error: null, status: 200 }
        : ++attempts === 1
          ? {
              data: null,
              error: { code: '42501', message: 'Resource unavailable.' },
              status: 403,
            }
          : { data: 7, error: null, status: 200 },
    )
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    await user.click(screen.getByRole('button', { name: 'Update progress' }))
    const input = screen.getByRole('spinbutton', {
      name: 'Last chapter completed',
    })
    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'no longer have permission',
    )
    expect((input as HTMLInputElement).value).toBe('7')
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('5')
    expect(screen.queryByText(/Progress saved:/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    await screen.findByText('Progress saved: 7 of 20 chapters (35%).')
  })
  it('does not apply an old save or show its success after the user signs out', async () => {
    const user = userEvent.setup()
    let resolveSave!: (value: unknown) => void
    client.rpc.mockImplementation((name: string) =>
      name === 'update_reading_progress'
        ? new Promise((resolve) => {
            resolveSave = resolve
          })
        : Promise.resolve({ data: [summary(room)], error: null, status: 200 }),
    )
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    await user.click(screen.getByRole('button', { name: 'Update progress' }))
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    await screen.findByRole('button', { name: 'Saving progress…' })
    const callback = client.auth.onAuthStateChange.mock.calls[0][0]
    act(() => callback('SIGNED_OUT', null))
    await screen.findByRole('heading', {
      name: 'Sign in to open this reading room.',
    })
    await act(async () => resolveSave({ data: 5, error: null, status: 200 }))
    expect(screen.queryByText(/Progress saved:/)).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
  it('opens the correct UUID with keyboard Enter and shows only real progress and participants', async () => {
    const user = userEvent.setup()
    render(<App />)
    const link = await screen.findByRole('link', {
      name: 'Atomic Habits',
    })
    expect(link.getAttribute('href')).toBe(`#/reading-room/${sessionId}`)
    const demoBefore = localStorage.getItem(STORAGE_KEY)
    link.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    expect(window.location.hash).toBe(`#/reading-room/${sessionId}`)
    expect(detail).toHaveBeenCalledWith(sessionId, reader.id)
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('5')
    expect(screen.getByText('5 of 20 chapters completed')).toBeTruthy()
    expect(screen.getByText('Alex Reader (you)')).toBeTruthy()
    expect(screen.getByText('Sam Reader')).toBeTruthy()
    expect(
      screen
        .getByRole('progressbar', { name: 'Sam Reader saved progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('9')
    expect(
      screen.getByText(
        'A gentle heads-up: this conversation may contain spoilers.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/Made a cup of tea/)).toBeNull()
    expect(
      (
        screen.getByRole('button', {
          name: 'Update progress',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false)
    expect(
      (
        screen.getByRole('button', {
          name: 'Share thought',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    await screen.findByText('The first thought could be yours.')
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Share a thought',
        }) as HTMLTextAreaElement
      ).disabled,
    ).toBe(false)
    expect(
      (
        screen.getByRole('button', {
          name: 'Invite a friend',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('main'))
    expect(localStorage.getItem(STORAGE_KEY)).toBe(demoBefore)
    await user.click(
      screen.getByRole('button', { name: 'Back to my reading room' }),
    )
    await screen.findByRole('link', {
      name: 'Atomic Habits',
    })
  })
  it('opens the second book by mouse with its distinct UUID and can refresh it', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(
      await screen.findByRole('link', {
        name: 'The Little Prince',
      }),
    )
    await screen.findByRole('heading', { level: 1, name: 'The Little Prince' })
    expect(detail).toHaveBeenCalledWith(secondId, reader.id)
    expect(
      screen
        .getByRole('progressbar', { name: 'Your saved reading progress' })
        .getAttribute('aria-valuemax'),
    ).toBe('27')
    await user.click(
      screen.getByRole('button', { name: 'Refresh reading room' }),
    )
    await screen.findByRole('heading', { level: 1, name: 'The Little Prince' })
    expect(detail).toHaveBeenCalledTimes(2)
    act(() => window.history.back())
    await screen.findByRole('link', { name: 'The Little Prince' })
  })
  it('loads a direct detail URL without relying on a previously rendered list card', async () => {
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    client.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    expect(detail).toHaveBeenCalledWith(sessionId, reader.id)
  })
  it('shows loading while detail data is pending, without a demo fallback', async () => {
    let resolve!: (value: SavedReadingRoom) => void
    detail.mockReturnValue(
      new Promise((done) => {
        resolve = done
      }),
    )
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByText('Loading your reading room…')
    await waitFor(() => expect(detail).toHaveBeenCalledOnce())
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Atomic Habits' }),
    ).toBeNull()
    expect(screen.queryByText('The Midnight Library')).toBeNull()
    await act(async () => resolve(room))
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
  })
  it('shows unauthorized access without exposing a book or progress', async () => {
    detail.mockRejectedValue(new ReadingRoomAccessError())
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'unavailable or you don’t have access',
    )
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Atomic Habits' }),
    ).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
  it('shows a request error and recovers through a read-only retry', async () => {
    const user = userEvent.setup()
    detail
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValue(room)
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Network unavailable',
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    expect(
      client.rpc.mock.calls.every(
        (call) => call[0] === 'list_reading_sessions',
      ),
    ).toBe(true)
  })
  it('asks signed-out users to sign in without querying a protected detail', async () => {
    client.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })
    window.history.replaceState({}, '', `/#/reading-room/${sessionId}`)
    render(<App />)
    await screen.findByRole('heading', {
      name: 'Sign in to open this reading room.',
    })
    expect(detail).not.toHaveBeenCalled()
  })
  it('removes private details on sign-out', async () => {
    render(<App />)
    await screen.findByRole('link', {
      name: 'Atomic Habits',
    })
    act(() => {
      window.location.hash = `/reading-room/${sessionId}`
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await screen.findByRole('heading', { level: 1, name: 'Atomic Habits' })
    const callback = client.auth.onAuthStateChange.mock.calls[0][0]
    act(() => callback('SIGNED_OUT', null))
    await screen.findByRole('heading', {
      name: 'Sign in to open this reading room.',
    })
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
