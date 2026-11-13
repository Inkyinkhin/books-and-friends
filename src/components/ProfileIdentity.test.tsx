// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { User } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
const api = vi.hoisted(() => ({
  read: vi.fn(),
  save: vi.fn(),
  room: vi.fn(),
  comments: vi.fn(),
}))
const client = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn() },
  rpc: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
vi.mock('../lib/profile', async (original) => ({
  ...(await original<typeof import('../lib/profile')>()),
  fetchOwnProfile: api.read,
  saveOwnDisplayName: api.save,
}))
vi.mock('../lib/readingRoom', async (original) => ({
  ...(await original<typeof import('../lib/readingRoom')>()),
  fetchReadingRoom: api.room,
}))
vi.mock('../lib/reactions', async (original) => ({
  ...(await original<typeof import('../lib/reactions')>()),
  fetchReadingReactions: vi.fn(async (_room, _user, ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, {}])),
  ),
}))
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: api.comments,
}))
const id = '10000000-0000-4000-8000-000000000001',
  roomId = '20000000-0000-4000-8000-000000000001'
const a = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id,
  email: 'iney-fixture@example.com',
  user_metadata: { display_name: 'Old Iney' },
} as User
const b = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id: '10000000-0000-4000-8000-000000000002',
  email: 'mina-fixture@example.com',
  user_metadata: { display_name: 'Mina South' },
} as User
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  window.history.replaceState({}, '', `/#/reading-room/${roomId}`)
  window.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  client.auth.getSession.mockResolvedValue({
    data: { session: { user: a } },
    error: null,
  })
  client.auth.getUser.mockResolvedValue({ data: { user: a }, error: null })
  client.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  })
  client.rpc.mockResolvedValue({ data: [], status: 200, error: null })
  let name = 'Iney North'
  api.read.mockImplementation(async (userId) => ({
    id: userId,
    displayName: userId === id ? name : 'Mina South',
  }))
  api.save.mockImplementation(async (userId, newName) => {
    name = newName
    return { ...a, id: userId, user_metadata: { display_name: newName } }
  })
  api.room.mockResolvedValue({
    book: {
      id: roomId,
      title: 'Fixture Book',
      author: 'Fixture Writer',
      chapters: 20,
      cover: 'olive',
      visibility: 'private',
      creatorId: id,
      creatorName: 'Old Iney',
      createdAt: '2026-11-13T10:00:00Z',
    },
    currentUserId: id,
    completed: 5,
    participants: [
      { userId: id, displayName: 'Old Iney', completed: 5 },
      { userId: b.id, displayName: 'Mina South', completed: 7 },
    ],
  })
  api.comments.mockResolvedValue({
    comments: [
      {
        id: '30000000-0000-4000-8000-000000000001',
        authorId: id,
        authorName: 'Old Iney',
        body: 'Keep this saved comment.',
        createdAt: '2026-11-13T10:00:00Z',
        updatedAt: '2026-11-13T10:00:00Z',
      },
    ],
    older: null,
  })
})
afterEach(cleanup)
it('updates navigation, current participant, comment author, and initials without remounting discussion or changing IDs', async () => {
  const ui = render(<App />)
  await screen.findByText('Keep this saved comment.')
  await screen.findAllByText('Iney North (you)')
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Share a thought' }),
    'Keep my unsaved discussion draft.',
  )
  await userEvent.click(screen.getByRole('button', { name: /Iney North/ }))
  await waitFor(() =>
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Display name',
        }) as HTMLInputElement
      ).value,
    ).toBe('Iney North'),
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
    target: { value: 'Iney West' },
  })
  await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
  await screen.findByText('Your display name has been saved.')
  expect(screen.getAllByText('Iney West (you)')).toHaveLength(2)
  expect(screen.getByRole('button', { name: /Iney West/ })).toBeTruthy()
  expect(
    ui.container.querySelector('.account-button .avatar')?.textContent,
  ).toBe('IW')
  expect(
    ui.container.querySelector('.comment-composer .avatar')?.textContent,
  ).toBe('IW')
  expect(
    (
      screen.getByRole('textbox', {
        name: 'Share a thought',
      }) as HTMLTextAreaElement
    ).value,
  ).toBe('Keep my unsaved discussion draft.')
  expect(screen.getByText('5 of 20 chapters completed')).toBeTruthy()
  expect(screen.getByText('Mina South')).toBeTruthy()
  expect(api.room).toHaveBeenCalledOnce()
  expect(api.comments).toHaveBeenCalledOnce()
  expect(api.save).toHaveBeenCalledExactlyOnceWith(id, 'Iney West')
  expect(
    client.rpc.mock.calls.every(([name]) => name === 'list_reading_sessions'),
  ).toBe(true)
  ui.unmount()
  render(<App />)
  await screen.findByText('Keep this saved comment.')
  await screen.findByRole('button', { name: /Iney West/ })
  expect(screen.getAllByText('Iney West (you)')).toHaveLength(2)
})
it('switches an open account dialog to the new account rather than retaining the old profile', async () => {
  render(<App />)
  await screen.findByText('Keep this saved comment.')
  await userEvent.click(
    await screen.findByRole('button', { name: /Iney North/ }),
  )
  await waitFor(() =>
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Display name',
        }) as HTMLInputElement
      ).value,
    ).toBe('Iney North'),
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
    target: { value: 'Old account draft' },
  })
  api.room.mockResolvedValue({
    book: {
      id: roomId,
      title: 'Fixture Book',
      author: 'Fixture Writer',
      chapters: 20,
      cover: 'olive',
      visibility: 'private',
      creatorId: id,
      creatorName: 'Iney North',
      createdAt: '2026-11-13T10:00:00Z',
    },
    currentUserId: b.id,
    completed: 7,
    participants: [{ userId: b.id, displayName: 'Mina South', completed: 7 }],
  })
  api.comments.mockResolvedValue({ comments: [], older: null })
  act(() =>
    client.auth.onAuthStateChange.mock.calls[0][0]('SIGNED_IN', { user: b }),
  )
  await waitFor(() =>
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Display name',
        }) as HTMLInputElement
      ).value,
    ).toBe('Mina South'),
  )
  expect(screen.queryByText(a.email!)).toBeNull()
  expect(screen.getByText(b.email!)).toBeTruthy()
  expect(api.save).not.toHaveBeenCalled()
})
