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
import SavedDiscussion from './SavedDiscussion'
import { DiscussionAccessError, type ReadingComment } from '../lib/discussion'
import type { ReactionEmoji, ReadingReactionCounts } from '../lib/reactions'
import { EMOJI } from '../lib/model'
const api = vi.hoisted(() => ({
  comments: vi.fn(),
  writeComment: vi.fn(),
  read: vi.fn(),
  set: vi.fn(),
}))
vi.mock('../lib/discussion', async (original) => ({
  ...(await original<typeof import('../lib/discussion')>()),
  fetchCommentPage: api.comments,
  writeReadingComment: api.writeComment,
}))
vi.mock('../lib/reactions', async (original) => ({
  ...(await original<typeof import('../lib/reactions')>()),
  fetchReadingReactions: api.read,
  setReadingReaction: api.set,
}))
const room = '10000000-0000-4000-8000-000000000001',
  iney = '20000000-0000-4000-8000-000000000001',
  mia = '20000000-0000-4000-8000-000000000002',
  cid = '30000000-0000-4000-8000-000000000001'
let comments: ReadingComment[], stored: Set<string>
function change(
  _room: string,
  user: string,
  comment: string,
  emoji: ReactionEmoji,
  active: boolean,
) {
  const key = `${comment}/${user}/${emoji}`
  if (active) stored.add(key)
  else stored.delete(key)
  return active
}
function counts(
  _room: string,
  user: string,
  ids: string[],
): ReadingReactionCounts {
  return Object.fromEntries(
    ids.map((id) => [
      id,
      Object.fromEntries(
        EMOJI.map(({ value }) => [
          value,
          {
            count: [...stored].filter(
              (key) => key.startsWith(`${id}/`) && key.endsWith(`/${value}`),
            ).length,
            selected: stored.has(`${id}/${user}/${value}`),
          },
        ]),
      ),
    ]),
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  comments = [
    {
      id: cid,
      authorId: iney,
      authorName: 'Iney Fixture',
      body: 'A real discussion fixture.',
      createdAt: '2026-11-13T10:00:00Z',
      updatedAt: '2026-11-13T10:00:00Z',
    },
  ]
  stored = new Set([
    `${cid}/${iney}/👍`,
    `${cid}/${mia}/👍`,
    `${cid}/${mia}/❤️`,
  ])
  api.comments.mockImplementation(async () => ({ comments, older: null }))
  api.read.mockImplementation(async (...args: Parameters<typeof counts>) =>
    counts(...args),
  )
  api.set.mockImplementation(async (...args: Parameters<typeof change>) =>
    change(...args),
  )
  api.writeComment.mockImplementation(async (input) => {
    if (input.action === 'post')
      comments = [
        ...comments,
        {
          ...comments[0],
          id: '30000000-0000-4000-8000-000000000002',
          body: input.body,
        },
      ]
    if (input.action === 'edit')
      comments = comments.map((c) =>
        c.id === input.commentId
          ? { ...c, body: input.body, updatedAt: '2026-11-13T11:00:00Z' }
          : c,
      )
    if (input.action === 'delete')
      comments = comments.filter((c) => c.id !== input.commentId)
    return '30000000-0000-4000-8000-000000000002'
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
function view(user = iney) {
  return render(<SavedDiscussion key={user} sessionId={room} userId={user} />)
}
const button = (label: string, count: number) =>
  screen.getByRole('button', {
    name: `${label}: ${count} ${count === 1 ? 'reaction' : 'reactions'}`,
  })
async function ready() {
  await screen.findByRole('button', { name: 'Thumbs up: 2 reactions' })
}
describe('real-comment reaction interactions', () => {
  it('reloads other members’ changes when refreshing the discussion', async () => {
    view()
    await ready()
    change(room, mia, cid, '📚', true)
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh discussion' }),
    )
    await waitFor(() =>
      expect(button('Books', 1).getAttribute('aria-pressed')).toBe('false'),
    )
    expect(api.set).not.toHaveBeenCalled()
  })
  it('loads multi-user counts and highlights the caller selections with accessible pressed states', async () => {
    view()
    await ready()
    expect(button('Thumbs up', 2).getAttribute('aria-pressed')).toBe('true')
    expect(button('Love', 1).getAttribute('aria-pressed')).toBe('false')
    expect(
      screen.getAllByRole('group', { name: 'Comment reactions' }),
    ).toHaveLength(1)
    expect(
      screen.getAllByRole('button', { name: /: \d+ reactions?/ }),
    ).toHaveLength(6)
  })
  it('adds and removes only your selected emoji while preserving other members and multiple selections', async () => {
    view()
    await ready()
    await userEvent.click(button('Love', 1))
    await waitFor(() =>
      expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(button('Thumbs up', 2).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(button('Thumbs up', 2))
    await waitFor(() =>
      expect(button('Thumbs up', 1).getAttribute('aria-pressed')).toBe('false'),
    )
    expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true')
    expect(stored.has(`${cid}/${mia}/👍`)).toBe(true)
    expect(api.set.mock.calls.map((args) => args.slice(2))).toEqual([
      [cid, '❤️', true],
      [cid, '👍', false],
    ])
  })
  it('persists after fresh render and shows the same counts with another member’s own selections', async () => {
    const first = view()
    await ready()
    await userEvent.click(button('Books', 0))
    await waitFor(() =>
      expect(button('Books', 1).getAttribute('aria-pressed')).toBe('true'),
    )
    first.unmount()
    const second = view()
    await ready()
    expect(button('Books', 1).getAttribute('aria-pressed')).toBe('true')
    second.unmount()
    view(mia)
    await ready()
    expect(button('Books', 1).getAttribute('aria-pressed')).toBe('false')
    expect(button('Love', 1).getAttribute('aria-pressed')).toBe('true')
  })
  it('displays loading without inventing zero counts, and prevents duplicate pending clicks without losing a comment draft', async () => {
    let resolveRead!: (value: unknown) => void
    api.read.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveRead = r
        }),
    )
    view()
    await screen.findByText('Loading reactions…')
    expect(
      screen.queryByRole('group', { name: 'Comment reactions' }),
    ).toBeNull()
    await act(async () => resolveRead(counts(room, iney, [cid])))
    let resolve!: (value: unknown) => void
    api.set.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'Keep this draft.',
    )
    const love = button('Love', 1)
    fireEvent.click(love)
    fireEvent.click(love)
    await waitFor(() => expect(api.set).toHaveBeenCalledOnce())
    expect((button('Love', 1) as HTMLButtonElement).disabled).toBe(true)
    expect(button('Love', 1).getAttribute('aria-pressed')).toBe('false')
    change(room, iney, cid, '❤️', true)
    await act(async () => resolve(true))
    await waitFor(() =>
      expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Share a thought',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('Keep this draft.')
    expect(api.comments).toHaveBeenCalledOnce()
  })
  it('keeps counts unchanged on a lost response and retries the same desired state after a possible commit', async () => {
    view()
    await ready()
    api.set.mockImplementationOnce(
      async (...args: Parameters<typeof change>) => {
        change(...args)
        throw new Error('Response lost')
      },
    )
    await userEvent.click(button('Love', 1))
    await screen.findByText('Response lost')
    expect(button('Love', 1).getAttribute('aria-pressed')).toBe('false')
    expect((button('Love', 1) as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry reaction' }),
    )
    await waitFor(() =>
      expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(api.set.mock.calls.map((args) => args.slice(2))).toEqual([
      [cid, '❤️', true],
      [cid, '❤️', true],
    ])
    expect(
      [...stored].filter((key) => key === `${cid}/${iney}/❤️`),
    ).toHaveLength(1)
  })
  it('can refresh an uncertain state instead of repeating a write', async () => {
    view()
    await ready()
    api.set.mockImplementationOnce(
      async (...args: Parameters<typeof change>) => {
        change(...args)
        throw new Error('Response lost')
      },
    )
    await userEvent.click(button('Thumbs up', 2))
    await screen.findByText('Response lost')
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh reactions' }),
    )
    await waitFor(() =>
      expect(button('Thumbs up', 1).getAttribute('aria-pressed')).toBe('false'),
    )
    expect(api.set).toHaveBeenCalledOnce()
  })
  it('keeps a confirmed selection when count refresh fails and retries only the read', async () => {
    view()
    await ready()
    api.read.mockRejectedValueOnce(new Error('Counts offline'))
    await userEvent.click(button('Love', 1))
    await screen.findByText(/Reaction saved, but counts could not be refreshed/)
    expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Retry reaction' })).toBeNull()
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh reactions' }),
    )
    await waitFor(() =>
      expect(button('Love', 2).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(api.set).toHaveBeenCalledOnce()
  })
  it('shows reaction read errors without hiding comments and supports retry', async () => {
    api.read.mockRejectedValueOnce(new Error('Counts offline'))
    view()
    await screen.findByText('Counts offline')
    expect(screen.getByText(comments[0].body)).toBeTruthy()
    expect(
      screen.getByRole('textbox', { name: 'Share a thought' }),
    ).toBeTruthy()
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh reactions' }),
    )
    await ready()
  })
  it.each(['read', 'write'] as const)(
    'hides private discussion on an unauthorized reaction %s',
    async (action) => {
      if (action === 'read')
        api.read.mockRejectedValueOnce(new DiscussionAccessError())
      view()
      if (action === 'write') {
        await ready()
        api.set.mockRejectedValueOnce(new DiscussionAccessError())
        await userEvent.click(button('Love', 1))
      }
      await screen.findByText('This discussion isn’t available.')
      expect(screen.queryByText(comments[0].body)).toBeNull()
      expect(
        screen.queryByRole('group', { name: 'Comment reactions' }),
      ).toBeNull()
    },
  )
  it('preserves comment posting, editing, and confirmed deletion with reaction controls enabled', async () => {
    view()
    await ready()
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Share a thought' }),
      'A new comment.',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Share thought' }))
    await screen.findByText('A new comment.')
    await waitFor(() =>
      expect(
        screen.getAllByRole('group', { name: 'Comment reactions' }),
      ).toHaveLength(2),
    )
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Edit your comment' })[0],
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Edited original.' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Edited original.')
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Delete your comment' })[0],
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete comment' }),
    )
    await waitFor(() =>
      expect(screen.queryByText('Edited original.')).toBeNull(),
    )
    expect(screen.getByText('A new comment.')).toBeTruthy()
    expect(api.writeComment.mock.calls.map(([input]) => input.action)).toEqual([
      'post',
      'edit',
      'delete',
    ])
  })
  it('ignores a late mutation after the account changes', async () => {
    const ui = view()
    await ready()
    let resolve!: (value: unknown) => void
    api.set.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    await userEvent.click(button('Thinking', 0))
    ui.rerender(<SavedDiscussion key={mia} sessionId={room} userId={mia} />)
    await ready()
    await act(async () => resolve(true))
    expect(button('Thinking', 0).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('Reaction saved.')).toBeNull()
  })
})
