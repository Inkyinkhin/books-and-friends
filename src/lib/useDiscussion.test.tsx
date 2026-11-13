// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useDiscussion } from './useDiscussion'
const read = vi.hoisted(() => vi.fn())
vi.mock('./discussion', async (original) => ({
  ...(await original<typeof import('./discussion')>()),
  fetchCommentPage: read,
}))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)
it('ignores old pagination after a refresh', async () => {
  let resolve!: (value: unknown) => void
  read
    .mockResolvedValueOnce({
      comments: [{ id: 'current' }],
      older: { id: 'cursor', createdAt: 'time' },
    })
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    .mockResolvedValueOnce({ comments: [{ id: 'fresh' }], older: null })
  const { result } = renderHook(() => useDiscussion('room', 'reader'))
  await waitFor(() => expect(result.current.status).toBe('success'))
  let pending!: Promise<void>
  act(() => {
    pending = result.current.loadOlder()
    void result.current.loadOlder()
  })
  expect(read).toHaveBeenCalledTimes(2)
  act(() => result.current.refresh())
  await waitFor(() =>
    expect(result.current.comments).toEqual([{ id: 'fresh' }]),
  )
  await act(async () => {
    resolve({ comments: [{ id: 'stale' }], older: null })
    await pending
  })
  expect(result.current.comments).toEqual([{ id: 'fresh' }])
})
it('does not allow a late read to restore content after access is denied', async () => {
  let resolve!: (value: unknown) => void
  read.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const { result } = renderHook(() => useDiscussion('room', 'reader'))
  act(() => result.current.denyAccess())
  await act(async () => resolve({ comments: [{ id: 'private' }], older: null }))
  expect(result.current.status).toBe('unauthorized')
  expect(result.current.comments).toEqual([])
})
