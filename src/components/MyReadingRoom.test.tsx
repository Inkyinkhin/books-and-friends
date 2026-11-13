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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { COVER_STYLES, parseWorkspace, STORAGE_KEY } from '../lib/model'

const client = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn() },
  rpc: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
const reader = {
  id: 'reader-a',
  email: 'reader@example.com',
  user_metadata: { display_name: 'Reader A' },
}
const atomic = {
  id: 'atomic-real',
  book_title: 'Atomic Habits',
  book_author: 'James Clear',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'olive',
  created_by: reader.id,
  creator_name: 'Reader A',
  created_at: '2026-11-12T10:00:00Z',
  is_joined: true,
  completed_chapters: 5,
  participant_count: 1,
  comment_count: 0,
}
const prince = {
  ...atomic,
  id: 'prince-real',
  book_title: 'The Little Prince',
  book_author: 'Antoine de Saint-Exupéry',
  total_chapters: 27,
  completed_chapters: 27,
  visibility: 'public',
  cover_style: 'blue',
  created_by: 'another-creator',
  creator_name: 'Another reader',
  participant_count: 2,
  comment_count: 3,
}
const success = (rows: unknown[]) => ({ data: rows, error: null, status: 200 })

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
  client.rpc.mockResolvedValue(success([atomic, prince]))
})
afterEach(cleanup)

describe('My reading room uses account sessions only', () => {
  it('renders all six saved cover styles using the existing book cover and stage classes', async () => {
    client.rpc.mockResolvedValue(
      success(
        COVER_STYLES.map((cover_style) => ({
          ...atomic,
          id: `book-${cover_style}`,
          book_title: `Book ${cover_style}`,
          cover_style,
        })),
      ),
    )
    render(<App />)
    await screen.findByRole('heading', { name: 'Book olive' })
    for (const style of COVER_STYLES) {
      const card = screen
        .getByRole('heading', { name: `Book ${style}` })
        .closest('article')!
      expect(
        card.querySelector('.book-cover')?.classList.contains(`cover-${style}`),
      ).toBe(true)
      expect(card.querySelector(`.stage-${style}`)).toBeTruthy()
    }
  })
  it('does not restore a stale initial session after a newer sign-out event', async () => {
    let resolveInitial!: (value: unknown) => void
    client.auth.getSession.mockReturnValue(
      new Promise((resolve) => {
        resolveInitial = resolve
      }),
    )
    render(<App />)
    const callback = client.auth.onAuthStateChange.mock.calls[0][0]
    act(() => callback('SIGNED_OUT', null))
    await screen.findByRole('heading', {
      name: 'Your reading room is waiting.',
    })
    await act(async () =>
      resolveInitial({ data: { session: { user: reader } }, error: null }),
    )
    expect(
      screen.getByRole('heading', { name: 'Your reading room is waiting.' }),
    ).toBeTruthy()
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('shows real records with chapter progress, visibility, and counts using the existing cards', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Atomic Habits' })
    const card = screen
      .getByRole('heading', { name: 'Atomic Habits' })
      .closest('article')!
    expect(
      within(card).getByText('James Clear', { selector: 'p' }),
    ).toBeTruthy()
    expect(within(card).getByText('Private')).toBeTruthy()
    expect(within(card).getByText('5 of 20 chapters')).toBeTruthy()
    expect(within(card).getByText('25%')).toBeTruthy()
    expect(
      within(card).getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBe('5')
    expect(
      within(card).getByRole('progressbar').getAttribute('aria-valuemax'),
    ).toBe('20')
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(screen.queryByText('The Midnight Library')).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Open reading room' }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Update progress' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Invite a friend' })).toBeNull()
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith(
      'list_reading_sessions',
      { p_scope: 'mine', p_limit: 50 },
    )
    await user.click(screen.getByRole('button', { name: 'Finished 1' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(
      screen.getByRole('heading', { name: 'The Little Prince' }),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'In progress 1' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Atomic Habits' })).toBeTruthy()
  })

  it('shows loading while the RPC is pending and never fills the gap with demo books', async () => {
    let resolve!: (value: unknown) => void
    client.rpc.mockReturnValue(
      new Promise((done) => {
        resolve = done
      }),
    )
    render(<App />)
    await screen.findByText('Loading your reading sessions…')
    await waitFor(() => expect(client.rpc).toHaveBeenCalledOnce())
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    expect(screen.queryByText('The Midnight Library')).toBeNull()
    await act(async () => resolve(success([atomic])))
    await screen.findByRole('heading', { name: 'Atomic Habits' })
  })

  it('treats an empty response as an empty reading room, with demo books only on their own route', async () => {
    const user = userEvent.setup()
    client.rpc.mockResolvedValue(success([]))
    render(<App />)
    await screen.findByRole('heading', {
      name: 'Your next chapter is waiting.',
    })
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Demo library' }))
    await screen.findByRole('heading', { name: /Demo reading room/ })
    expect(
      screen.getByRole('button', { name: 'The Midnight Library' }),
    ).toBeTruthy()
    expect(
      screen.getByText('Demo reading room · Changes saved on this device'),
    ).toBeTruthy()
    expect(
      client.rpc.mock.calls.every(
        (call) => call[0] === 'list_reading_sessions',
      ),
    ).toBe(true)
    await user.click(
      within(
        screen.getByRole('navigation', { name: 'Main navigation' }),
      ).getByRole('button', { name: /My reading room/ }),
    )
    await screen.findByRole('heading', {
      name: 'Your next chapter is waiting.',
    })
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('shows a database error and recovers on retry without a demo fallback', async () => {
    const user = userEvent.setup()
    client.rpc
      .mockResolvedValueOnce({
        data: null,
        error: { code: '42501', message: 'permission denied' },
        status: 403,
      })
      .mockResolvedValue(success([atomic]))
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'permission denied',
    )
    expect(screen.queryAllByRole('article')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { name: 'Atomic Habits' })
    expect(client.rpc).toHaveBeenCalledTimes(2)
  })

  it('requires authentication and does not call the list RPC while signed out', async () => {
    client.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })
    render(<App />)
    await screen.findByRole('heading', {
      name: 'Your reading room is waiting.',
    })
    expect(client.rpc).not.toHaveBeenCalled()
    expect(client.auth.getUser).not.toHaveBeenCalled()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('clears account A’s books on sign-out and loads account B without reusing private rows', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Atomic Habits' })
    const callback = client.auth.onAuthStateChange.mock.calls[0][0]
    act(() => callback('SIGNED_OUT', null))
    expect(screen.queryByRole('heading', { name: 'Atomic Habits' })).toBeNull()
    await screen.findByRole('heading', {
      name: 'Your reading room is waiting.',
    })
    const nextUser = { ...reader, id: 'reader-b' }
    client.auth.getUser.mockResolvedValue({
      data: { user: nextUser },
      error: null,
    })
    client.rpc.mockResolvedValue(success([]))
    act(() => callback('SIGNED_IN', { user: nextUser }))
    await screen.findByRole('heading', {
      name: 'Your next chapter is waiting.',
    })
    expect(screen.queryByRole('heading', { name: 'Atomic Habits' })).toBeNull()
  })

  it('refreshes the actual list after creation and leaves local demo storage unchanged', async () => {
    const user = userEvent.setup()
    let rows = [atomic, prince]
    const added = {
      ...atomic,
      id: 'new-deep-work',
      visibility: 'public',
      book_title: 'Deep Work',
      book_author: 'Cal Newport',
      completed_chapters: 0,
      total_chapters: 15,
      cover_style: 'peach',
    }
    client.rpc.mockImplementation(async (name: string) => {
      if (name === 'create_reading_session') {
        rows = [added, ...rows]
        return { data: added.id, error: null, status: 200 }
      }
      return success(rows)
    })
    render(<App />)
    await screen.findByRole('heading', { name: 'Atomic Habits' })
    const demoBefore = localStorage.getItem(STORAGE_KEY)
    await user.click(screen.getByRole('button', { name: 'Finished 1' }))
    await user.click(screen.getByRole('button', { name: 'Create session' }))
    await user.type(screen.getByLabelText('Book title'), 'Deep Work')
    await user.type(screen.getByLabelText('Author'), 'Cal Newport')
    await user.type(screen.getByLabelText('Total chapters'), '15')
    await user.click(screen.getByRole('radio', { name: 'Peach' }))
    await user.click(screen.getByRole('button', { name: 'Review session' }))
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Create session',
      }),
    )
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await screen.findByRole('heading', { name: 'Deep Work' })
    expect(
      screen
        .getByRole('heading', { name: 'Deep Work' })
        .closest('article')
        ?.querySelector('.book-cover')
        ?.classList.contains('cover-peach'),
    ).toBe(true)
    expect(client.rpc).toHaveBeenCalledWith(
      'create_reading_session',
      expect.objectContaining({ p_cover_style: 'peach' }),
    )
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(localStorage.getItem(STORAGE_KEY)).toBe(demoBefore)
    expect(
      parseWorkspace(localStorage.getItem(STORAGE_KEY)!).sessions.some(
        (session) => session.id === added.id,
      ),
    ).toBe(false)
    expect(
      client.rpc.mock.calls.filter(
        (call) => call[0] === 'create_reading_session',
      ),
    ).toHaveLength(1)
    expect(
      client.rpc.mock.calls.filter(
        (call) => call[0] === 'list_reading_sessions',
      ),
    ).toHaveLength(3)
  })

  it('uses the refresh control to fetch a fresh list', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('heading', { name: 'Atomic Habits' })
    client.rpc.mockResolvedValue(success([prince]))
    await user.click(screen.getByRole('button', { name: 'Refresh sessions' }))
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Atomic Habits' }),
      ).toBeNull(),
    )
    await screen.findByRole('heading', { name: 'The Little Prince' })
    expect(client.rpc).toHaveBeenCalledTimes(2)
  })
})
