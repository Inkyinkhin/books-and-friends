// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePublicReadingSessions } from './usePublicReadingSessions'
const list = vi.hoisted(() => vi.fn())
vi.mock('./readingSessions', () => ({ listPublicReadingSessions: list }))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)
const cursor = {
  p_before_id: 'one',
  p_before_created_at: '2026-11-13T00:00:00Z',
}
it('retains cards after a pagination error, retries the same cursor, and deduplicates overlapping records', async () => {
  list
    .mockResolvedValueOnce({ sessions: [{ id: 'one' }], next: cursor })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      sessions: [{ id: 'one' }, { id: 'two' }],
      next: null,
    })
  const { result } = renderHook(() => usePublicReadingSessions('reader'))
  await waitFor(() => expect(result.current.status).toBe('success'))
  await act(async () => result.current.loadMore())
  expect(result.current.sessions).toEqual([{ id: 'one' }])
  expect(result.current.moreError).toBe('offline')
  await act(async () => result.current.loadMore())
  expect(result.current.sessions).toEqual([{ id: 'one' }, { id: 'two' }])
  expect(result.current.moreError).toBe('')
  expect(list).toHaveBeenLastCalledWith('reader', cursor)
})
it('ignores pagination returning after a refresh and prevents duplicate pending page requests', async () => {
  let resolve!: (page: unknown) => void
  list
    .mockResolvedValueOnce({ sessions: [{ id: 'old' }], next: cursor })
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    .mockResolvedValueOnce({ sessions: [{ id: 'new' }], next: null })
  const { result } = renderHook(() => usePublicReadingSessions('reader'))
  await waitFor(() => expect(result.current.status).toBe('success'))
  let pending!: Promise<void>
  act(() => {
    pending = result.current.loadMore()
    void result.current.loadMore()
  })
  expect(list).toHaveBeenCalledTimes(2)
  act(() => result.current.refresh())
  await waitFor(() => expect(result.current.sessions).toEqual([{ id: 'new' }]))
  await act(async () => {
    resolve({ sessions: [{ id: 'stale' }], next: null })
    await pending
  })
  expect(result.current.sessions).toEqual([{ id: 'new' }])
})
it('ignores a previous account response after the account changes', async () => {
  let resolve!: (page: unknown) => void
  list
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    .mockResolvedValueOnce({ sessions: [{ id: 'current' }], next: null })
  const { result, rerender } = renderHook(
    ({ userId }) => usePublicReadingSessions(userId),
    { initialProps: { userId: 'old' } },
  )
  rerender({ userId: 'current' })
  await waitFor(() => expect(result.current.status).toBe('success'))
  await act(async () => resolve({ sessions: [{ id: 'old' }], next: null }))
  expect(result.current.sessions).toEqual([{ id: 'current' }])
})
