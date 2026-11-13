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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Cover } from './ui'
import SessionCard from './SessionCard'
import SavedSessionDetail from './SavedSessionDetail'
import PublicSessions from './PublicSessions'
import { CreateDialog } from './SessionDialogs'
const runtime = vi.hoisted(() => ({
  lookup: vi.fn(),
  imageAvailable: vi.fn(),
  imageFailed: vi.fn(),
}))
const list = vi.hoisted(() => vi.fn())
const detail = vi.hoisted(() => vi.fn())
const client = vi.hoisted(() => ({ auth: { getUser: vi.fn() }, rpc: vi.fn() }))
vi.mock('../lib/bookCovers', async (original) => ({
  ...(await original<typeof import('../lib/bookCovers')>()),
  bookCoverLookup: runtime,
}))
vi.mock('../lib/readingSessions', async (original) => ({
  ...(await original<typeof import('../lib/readingSessions')>()),
  listPublicReadingSessions: list,
}))
vi.mock('../lib/readingRoom', async (original) => ({
  ...(await original<typeof import('../lib/readingRoom')>()),
  fetchReadingRoom: detail,
}))
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: vi.fn(async () => ({ comments: [], older: null })),
}))
vi.mock('../lib/supabase', () => ({ supabase: client }))
const id = '10000000-0000-4000-8000-000000000001'
const book = {
  id,
  title: 'Deep Work',
  author: 'Cal Newport',
  chapters: 20,
  cover: 'sand' as const,
  completed: 5,
}
const cover = {
  imageUrl: 'https://covers.openlibrary.org/b/id/7988607-M.jpg?default=false',
  sourceUrl: 'https://openlibrary.org/works/OL17713267W',
}
const summary = {
  id,
  book_title: book.title,
  book_author: book.author,
  total_chapters: book.chapters,
  cover_style: book.cover,
  visibility: 'private',
  created_by: 'reader',
  creator_name: 'Reader',
  created_at: '2026-11-13T00:00:00Z',
  participant_count: 1,
  is_joined: true,
  completed_chapters: 0,
  comment_count: 0,
}
beforeEach(() => {
  vi.resetAllMocks()
  runtime.lookup.mockResolvedValue(cover)
  runtime.imageAvailable.mockReturnValue(true)
  client.auth.getUser.mockResolvedValue({
    data: { user: { id: 'reader' } },
    error: null,
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
async function expectImage(container: HTMLElement) {
  await waitFor(() =>
    expect(container.querySelector('img')?.src).toBe(cover.imageUrl),
  )
  const image = container.querySelector('img')!
  Object.defineProperties(image, {
    naturalWidth: { value: 180 },
    naturalHeight: { value: 276 },
  })
  fireEvent.load(image)
  expect(image.style.visibility).toBe('visible')
}
describe('automatic covers across session screens', () => {
  it.each(['public', 'private'] as const)(
    'looks up covers for existing %s My reading room cards without changing their data',
    async (visibility) => {
      const session = {
        ...book,
        visibility,
        participantCount: 1,
        commentCount: 0,
      }
      const { container } = render(
        <SessionCard source="supabase" session={session} />,
      )
      await expectImage(container)
      expect(runtime.lookup).toHaveBeenCalledWith(book.title, book.author)
      expect(screen.getByRole('link', { name: book.title })).toBeTruthy()
      expect(session.completed).toBe(5)
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )
  it('uses the same shared image on public discovery cards', async () => {
    list.mockResolvedValue({
      sessions: [
        {
          ...summary,
          visibility: 'public',
          is_joined: false,
          completed_chapters: null,
          comment_count: null,
        },
      ],
      next: null,
    })
    const { container } = render(
      <PublicSessions
        userId="reader"
        authReady
        onSignIn={vi.fn()}
        onCreate={vi.fn()}
        onJoined={vi.fn()}
      />,
    )
    await expectImage(container)
    expect(screen.getByRole('button', { name: book.title })).toBeTruthy()
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('uses the same image in an authorized private reading room', async () => {
    detail.mockResolvedValue({
      book: {
        ...book,
        visibility: 'private',
        createdAt: summary.created_at,
        creatorName: 'Reader',
        creatorId: 'reader',
      },
      currentUserId: 'reader',
      completed: 5,
      participants: [{ userId: 'reader', completed: 5, displayName: 'Reader' }],
    })
    const { container } = render(
      <SavedSessionDetail
        sessionId={id}
        userId="reader"
        authReady
        onBack={vi.fn()}
        onSignIn={vi.fn()}
        onLeft={vi.fn()}
      />,
    )
    await expectImage(container)
    expect(screen.getByText('5 of 20 chapters completed')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Invite a friend' })).toBeTruthy()
    expect(client.rpc).not.toHaveBeenCalled()
  })
  it('confirms new session creation even when the cover lookup never completes', async () => {
    runtime.lookup.mockReturnValue(new Promise(() => {}))
    client.rpc.mockImplementation(async (name) => ({
      data:
        name === 'create_reading_session'
          ? id
          : [{ ...summary, visibility: 'public' }],
      error: null,
      status: 200,
    }))
    const saved = vi.fn()
    const { container } = render(
      <CreateDialog onClose={vi.fn()} onSaved={saved} />,
    )
    await userEvent.type(screen.getByLabelText('Book title'), book.title)
    await userEvent.type(screen.getByLabelText('Author'), book.author)
    await userEvent.type(screen.getByLabelText('Total chapters'), '20')
    expect(runtime.lookup).not.toHaveBeenCalled() // No requests while typing/reviewing.
    await userEvent.click(
      screen.getByRole('button', { name: 'Review session' }),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Create session' }),
    )
    await screen.findByText(
      'Session saved to your account and confirmed in your reading sessions.',
    )
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy()
    expect(saved).toHaveBeenCalledOnce()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.cover-title')?.textContent).toBe(
      book.title,
    )
    expect(runtime.lookup).toHaveBeenCalledWith(book.title, book.author)
    expect(
      client.rpc.mock.calls.filter(
        ([name]) => name === 'create_reading_session',
      ),
    ).toHaveLength(1)
  })
  it('keeps the generated cover for a lookup miss or API failure', async () => {
    runtime.lookup.mockResolvedValue(null)
    const { container } = render(<Cover session={book} />)
    await waitFor(() => expect(runtime.lookup).toHaveBeenCalled())
    expect(container.querySelector('img')).toBeNull()
    expect(
      container.querySelector('.cover-sand .cover-title')?.textContent,
    ).toBe(book.title)
  })
  it('handles a dynamically found image failure with the original fallback and records a cooldown', async () => {
    const { container } = render(<Cover session={book} />)
    await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.cover-title')?.textContent).toBe(
      book.title,
    )
    expect(runtime.imageFailed).toHaveBeenCalledWith(cover.imageUrl)
  })
  it('ignores a late lookup for a previously displayed book', async () => {
    let resolve!: (value: unknown) => void
    runtime.lookup
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve = r
          }),
      )
      .mockResolvedValueOnce(null)
    const { container, rerender } = render(<Cover session={book} />)
    rerender(
      <Cover
        session={{
          ...book,
          title: 'Different Book',
          author: 'Different Author',
        }}
      />,
    )
    await act(async () => resolve(cover))
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.cover-title')?.textContent).toBe(
      'Different Book',
    )
  })
})
