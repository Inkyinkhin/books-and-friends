// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CreateDialog } from './SessionDialogs'
import { STORAGE_KEY } from '../lib/model'

const client = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn() },
  rpc: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
const userData = {
  id: 'user-alex',
  email: 'alex@example.com',
  user_metadata: { display_name: 'Alex' },
}
const savedRow = {
  id: 'real-saved-id',
  book_title: 'Our Lovely Book',
  book_author: 'A. Reader',
  total_chapters: 20,
  visibility: 'private',
  cover_style: 'olive',
  created_by: userData.id,
  created_at: '2026-11-12T09:00:00Z',
  is_joined: true,
  completed_chapters: 0,
}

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
    data: { session: { user: userData } },
    error: null,
  })
  client.auth.getUser.mockResolvedValue({
    data: { user: userData },
    error: null,
  })
  client.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  client.rpc.mockImplementation(async (name: string) =>
    name === 'create_reading_session'
      ? { data: savedRow.id, error: null, status: 200 }
      : { data: [savedRow], error: null, status: 200 },
  )
})
afterEach(cleanup)

async function reviewSession(cover = 'Olive') {
  const user = userEvent.setup()
  const onClose = vi.fn()
  const onSaved = vi.fn()
  render(<CreateDialog onClose={onClose} onSaved={onSaved} />)
  await user.type(screen.getByLabelText('Book title'), savedRow.book_title)
  await user.type(screen.getByLabelText('Author'), savedRow.book_author)
  await user.type(screen.getByLabelText('Total chapters'), '20')
  await user.click(screen.getByRole('radio', { name: cover }))
  await user.click(screen.getByRole('radio', { name: /Private/ }))
  await user.click(screen.getByRole('button', { name: 'Review session' }))
  return {
    user,
    onClose,
    onSaved,
    create: within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Create session',
    }),
  }
}

describe('Create Reading Session UI connected to Supabase', () => {
  it('preserves the selected color through review/back and confirms the saved color', async () => {
    client.rpc.mockImplementation(async (name: string) =>
      name === 'create_reading_session'
        ? { data: savedRow.id, error: null, status: 200 }
        : {
            data: [{ ...savedRow, cover_style: 'lavender' }],
            error: null,
            status: 200,
          },
    )
    const { user, onSaved } = await reviewSession('Lavender')
    expect(screen.getByText('Cover: Lavender')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: 'Back to book details' }),
    )
    expect(
      (screen.getByRole('radio', { name: 'Lavender' }) as HTMLInputElement)
        .checked,
    ).toBe(true)
    expect(
      within(screen.getByRole('group', { name: 'Cover color' })).getAllByRole(
        'radio',
      ),
    ).toHaveLength(6)
    await user.click(screen.getByRole('button', { name: 'Review session' }))
    await user.click(screen.getByRole('button', { name: 'Create session' }))
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
    expect(client.rpc).toHaveBeenCalledWith(
      'create_reading_session',
      expect.objectContaining({ p_cover_style: 'lavender' }),
    )
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ cover_style: 'lavender' }),
    )
    expect(screen.getByText('Cover: Lavender')).toBeTruthy()
  })
  it('creates and confirms a real session, without adding it to the demo library', async () => {
    const { user, create, onClose, onSaved } = await reviewSession()
    const demoBefore = localStorage.getItem(STORAGE_KEY)
    await user.click(create)
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
    expect(client.rpc.mock.calls).toEqual([
      [
        'create_reading_session',
        {
          p_book_title: savedRow.book_title,
          p_book_author: savedRow.book_author,
          p_total_chapters: 20,
          p_visibility: 'private',
          p_cover_style: 'olive',
        },
      ],
      ['list_reading_sessions', { p_scope: 'mine', p_limit: 50 }],
    ])
    expect(localStorage.getItem(STORAGE_KEY)).toBe(demoBefore)
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(savedRow)
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(window.location.hash).toBe('')
  })

  it('shows saving and confirming states, blocks duplicate submits and cannot close mid-request', async () => {
    let resolveCreate!: (value: unknown) => void,
      resolveList!: (value: unknown) => void
    client.rpc.mockImplementation(
      (name: string) =>
        new Promise((resolve) => {
          if (name === 'create_reading_session') resolveCreate = resolve
          else resolveList = resolve
        }),
    )
    const { user, create } = await reviewSession()
    await user.click(create)
    const saving = await screen.findByRole('button', {
      name: 'Saving session…',
    })
    expect((saving as HTMLButtonElement).disabled).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: 'Close dialog',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    fireEvent.click(saving)
    fireEvent.click(saving)
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { bubbles: true, cancelable: true }),
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(client.rpc).toHaveBeenCalledTimes(1)
    await act(async () => {
      resolveCreate({ data: savedRow.id, error: null, status: 200 })
    })
    await screen.findByRole('button', { name: 'Confirming session…' })
    expect(
      screen.queryByText(/Session saved to your account and confirmed/),
    ).toBeNull()
    await act(async () => {
      resolveList({ data: [savedRow], error: null, status: 200 })
    })
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
  })

  it('keeps book details and displays a server error without reporting success', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied' },
      status: 403,
    })
    const { user, create } = await reviewSession()
    await user.click(create)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'permission denied',
    )
    expect(
      screen.queryByText(/Session saved to your account and confirmed/),
    ).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Back to book details' }),
    )
    expect(
      (screen.getByLabelText('Book title') as HTMLInputElement).value,
    ).toBe(savedRow.book_title)
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('retries only confirmation after a saved row could not be fetched', async () => {
    client.rpc
      .mockResolvedValueOnce({ data: savedRow.id, error: null, status: 200 })
      .mockResolvedValueOnce({
        data: null,
        error: { message: 'Temporary list error' },
        status: 503,
      })
      .mockResolvedValueOnce({ data: [savedRow], error: null, status: 200 })
    const { user, create } = await reviewSession()
    await user.click(create)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Temporary list error',
    )
    expect(
      screen.queryByRole('button', { name: 'Back to book details' }),
    ).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Retry confirmation' }))
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
    expect(client.rpc.mock.calls.map((call) => call[0])).toEqual([
      'create_reading_session',
      'list_reading_sessions',
      'list_reading_sessions',
    ])
  })

  it('does not call create again when a network failure leaves the write outcome unknown', async () => {
    client.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Failed to fetch' },
      status: 0,
    })
    const { user, create } = await reviewSession()
    await user.click(create)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'may have been saved',
    )
    expect(
      within(screen.getByRole('dialog')).queryByRole('button', {
        name: 'Create session',
      }),
    ).toBeNull()
    expect(client.rpc).toHaveBeenCalledOnce()
  })

  it('requires the current authenticated user without saving a demo fallback', async () => {
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
    const { user, create } = await reviewSession()
    const demoBefore = localStorage.getItem(STORAGE_KEY)
    await user.click(create)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Sign in before saving',
    )
    expect(client.rpc).not.toHaveBeenCalled()
    expect(localStorage.getItem(STORAGE_KEY)).toBe(demoBefore)
  })
})
