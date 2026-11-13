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
import SavedDiscussion from './SavedDiscussion'
import {
  DiscussionAccessError,
  CommentWriteError,
  type ReadingComment,
} from '../lib/discussion'
const api = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }))
vi.mock('../lib/reactions', async (original) => ({
  ...(await original<typeof import('../lib/reactions')>()),
  fetchReadingReactions: vi.fn(async (_room, _user, ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, {}])),
  ),
}))
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: api.read,
  writeReadingComment: api.write,
}))
const sessionId = '10000000-0000-4000-8000-000000000001'
const userId = '20000000-0000-4000-8000-000000000001'
const own: ReadingComment = {
  id: '30000000-0000-4000-8000-000000000001',
  authorId: userId,
  authorName: 'Iney Fixture',
  body: 'A sentence to remember.',
  createdAt: '2026-11-13T10:00:00Z',
  updatedAt: '2026-11-13T10:00:00Z',
}
const other: ReadingComment = {
  ...own,
  id: '30000000-0000-4000-8000-000000000002',
  authorId: '20000000-0000-4000-8000-000000000002',
  authorName: 'Mina Fixture',
  body: 'Another point of view.',
}
let rows: ReadingComment[]
beforeEach(() => {
  vi.resetAllMocks()
  rows = [own, other]
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  api.read.mockImplementation(async () => ({ comments: rows, older: null }))
  api.write.mockImplementation(async (input) => {
    if (input.action === 'post')
      rows = [
        ...rows,
        {
          ...own,
          id: '30000000-0000-4000-8000-000000000003',
          body: input.body,
        },
      ]
    if (input.action === 'edit')
      rows = rows.map((row) =>
        row.id === input.commentId
          ? { ...row, body: input.body, updatedAt: '2026-11-13T11:00:00Z' }
          : row,
      )
    if (input.action === 'delete')
      rows = rows.filter((row) => row.id !== input.commentId)
    return '30000000-0000-4000-8000-000000000003'
  })
})
afterEach(cleanup)
function view() {
  return render(<SavedDiscussion sessionId={sessionId} userId={userId} />)
}
async function ready() {
  await screen.findByText(own.body)
}
describe('saved session conversation', () => {
  it('loads real response text, authors and timestamps with six supported reaction controls per comment', async () => {
    api.read.mockReturnValueOnce(new Promise(() => {}))
    const first = view()
    expect(screen.getByText('Loading the conversation…')).toBeTruthy()
    first.unmount()
    view()
    await ready()
    expect(screen.getByText('Iney Fixture (you)')).toBeTruthy()
    expect(screen.getByText('Mina Fixture')).toBeTruthy()
    expect(document.querySelector('time')?.dateTime).toBe(own.createdAt)
    expect(
      screen.getAllByRole('article').map((node) => node.textContent),
    ).toEqual([
      expect.stringContaining(own.body),
      expect.stringContaining(other.body),
    ])
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /: 0 reactions/ }),
      ).toHaveLength(12),
    )
  })
  it('provides an empty state and read-error retry', async () => {
    api.read
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue({ comments: [], older: null })
    view()
    expect((await screen.findByRole('alert')).textContent).toContain('Offline')
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry discussion' }),
    )
    await screen.findByText('The first thought could be yours.')
  })
  it('posts a trimmed comment, refreshes the discussion, and retains it after a fresh render', async () => {
    const first = view()
    await ready()
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      '  A new thought.  ',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    await screen.findByText('A new thought.')
    expect(screen.getByText('Comment posted.')).toBeTruthy()
    expect(api.write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'post',
        sessionId,
        userId,
        body: 'A new thought.',
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      }),
    )
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Share a thought',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('')
    first.unmount()
    view()
    expect(await screen.findByText('A new thought.')).toBeTruthy()
  })
  it('rejects blank and too-long input without a request', async () => {
    view()
    await ready()
    const input = screen.getByRole('textbox', { name: 'Share a thought' })
    fireEvent.change(input, { target: { value: ' \n\t ' } })
    fireEvent.submit(input.closest('form')!)
    expect((await screen.findByRole('alert')).textContent).toContain(
      '1 and 5,000',
    )
    fireEvent.change(input, { target: { value: 'x'.repeat(5001) } })
    fireEvent.submit(input.closest('form')!)
    expect(api.write).not.toHaveBeenCalled()
  })
  it('blocks duplicate submissions while pending, preserves a failed draft, and reuses the request UUID for an unchanged retry', async () => {
    let resolve!: (value: unknown) => void
    api.write.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    view()
    await ready()
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'Keep this draft.',
    )
    const form = screen
      .getByRole('textbox', { name: 'Share a thought' })
      .closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(api.write).toHaveBeenCalledOnce())
    expect(
      (screen.getByRole('button', { name: 'Posting…' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    const requestId = api.write.mock.calls[0][0].requestId
    await act(async () =>
      resolve(
        Promise.reject(
          new CommentWriteError('Response lost; retry the same text.', true),
        ),
      ),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Response lost',
    )
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Share a thought',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('Keep this draft.')
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    await screen.findByText('Keep this draft.')
    expect(api.write.mock.calls[1][0].requestId).toBe(requestId)
  })
  it('does not repost a confirmed comment when the follow-up read fails', async () => {
    api.read
      .mockResolvedValueOnce({ comments: rows, older: null })
      .mockRejectedValueOnce(new Error('Read offline'))
      .mockImplementation(async () => ({ comments: rows, older: null }))
    view()
    await ready()
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'Saved once.',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    await screen.findByText('Read offline')
    expect(screen.getByText('Comment posted.')).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry discussion' }),
    )
    await screen.findByText('Saved once.')
    expect(api.write).toHaveBeenCalledOnce()
  })
  it('shows edit/delete only on your comment and preserves failed edits with Save/Cancel actions', async () => {
    view()
    await ready()
    const theirs = screen.getByRole('article', {
      name: 'Comment by Mina Fixture',
    })
    expect(
      within(theirs).queryByRole('button', { name: 'Edit your comment' }),
    ).toBeNull()
    expect(
      within(theirs).queryByRole('button', { name: 'Delete your comment' }),
    ).toBeNull()
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit your comment' }),
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: '   ' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      '1 and 5,000',
    )
    expect(api.write).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Revised thought.' },
    })
    api.write.mockRejectedValueOnce(new Error('Edit offline'))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Edit offline')
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Edit comment',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('Revised thought.')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Revised thought.')
    expect(screen.getByText('edited')).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit your comment' }),
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Discard me.' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Discard me.')).toBeNull()
    expect(screen.getByText('Revised thought.')).toBeTruthy()
  })
  it('confirms deletion, handles failure without losing the confirmation, and refreshes on success', async () => {
    view()
    await ready()
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete your comment' }),
    )
    expect(api.write).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Keep comment' }))
    expect(screen.getByText(own.body)).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete your comment' }),
    )
    api.write.mockRejectedValueOnce(new Error('Delete offline'))
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete comment' }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Delete offline',
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete comment' }),
    )
    await screen.findByText('Comment deleted.')
    await waitFor(() => expect(screen.queryByText(own.body)).toBeNull())
    expect(screen.getByText(other.body)).toBeTruthy()
  })
  it('hides discussion data and composer after access is denied', async () => {
    api.read.mockRejectedValue(new DiscussionAccessError())
    view()
    await screen.findByText('This discussion isn’t available.')
    expect(screen.queryByText(own.body)).toBeNull()
    expect(
      screen.queryByRole('textbox', { name: 'Share a thought' }),
    ).toBeNull()
  })
  it('clears previously loaded content if a write loses membership', async () => {
    view()
    await ready()
    api.write.mockRejectedValueOnce(new DiscussionAccessError())
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'May I post?',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    await screen.findByText('This discussion isn’t available.')
    expect(screen.queryByText(own.body)).toBeNull()
  })
  it('renders comment text literally and preserves line breaks', async () => {
    rows = [{ ...own, body: '<script>alert(1)</script>\nSecond line.' }]
    const { container } = view()
    await screen.findByText(/<script>alert\(1\)<\/script>/)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('.comment-body')?.textContent).toBe(
      rows[0].body,
    )
  })
  it('loads older comments before the current page and supports a retry without losing current comments', async () => {
    const cursor = { id: own.id, createdAt: own.createdAt }
    api.read
      .mockResolvedValueOnce({ comments: [other], older: cursor })
      .mockRejectedValueOnce(new Error('Older offline'))
      .mockResolvedValueOnce({ comments: [own], older: null })
    view()
    await screen.findByText(other.body)
    await userEvent.click(
      screen.getByRole('button', { name: 'Load older comments' }),
    )
    await screen.findByText('Older offline')
    expect(screen.getByText(other.body)).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Load older comments' }),
    )
    await ready()
    expect(screen.getAllByRole('article')[0].textContent).toContain(own.body)
  })
  it('prevents duplicate edit/delete submissions while their request is pending', async () => {
    view()
    await ready()
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit your comment' }),
    )
    let resolve!: (value: unknown) => void
    api.write.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const form = screen
      .getByRole('textbox', { name: 'Edit comment' })
      .closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(api.write).toHaveBeenCalledOnce())
    expect(
      (screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await act(async () => resolve(undefined))
    await screen.findByText('Comment updated.')
    await userEvent.click(
      await screen.findByRole('button', { name: 'Delete your comment' }),
    )
    api.write.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const button = screen.getByRole('button', { name: 'Delete comment' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2))
    expect(
      (
        screen.getByRole('button', {
          name: 'Close dialog',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    await act(async () => resolve(undefined))
    await screen.findByText('Comment deleted.')
  })
  it('ignores a late write after the keyed account view changes', async () => {
    let resolve!: (value: unknown) => void
    api.write.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const changed = vi.fn()
    const view = render(
      <SavedDiscussion
        key="old"
        sessionId={sessionId}
        userId={userId}
        onChanged={changed}
      />,
    )
    await ready()
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'Pending thought.',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    api.read.mockResolvedValue({ comments: [], older: null })
    view.rerender(
      <SavedDiscussion
        key="new"
        sessionId={sessionId}
        userId="new-reader"
        onChanged={changed}
      />,
    )
    await screen.findByText('The first thought could be yours.')
    await act(async () => resolve('saved-id'))
    expect(changed).not.toHaveBeenCalled()
    expect(screen.queryByText('Comment posted.')).toBeNull()
  })
  it('ignores late responses after the keyed account/room changes', async () => {
    let resolve!: (value: unknown) => void
    api.read
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve = r
          }),
      )
      .mockResolvedValue({ comments: [], older: null })
    const view = render(
      <SavedDiscussion key="old" sessionId={sessionId} userId={userId} />,
    )
    view.rerender(
      <SavedDiscussion
        key="new"
        sessionId={sessionId}
        userId="another-reader"
      />,
    )
    await screen.findByText('The first thought could be yours.')
    await act(async () => resolve({ comments: [own], older: null }))
    expect(screen.queryByText(own.body)).toBeNull()
  })
})
