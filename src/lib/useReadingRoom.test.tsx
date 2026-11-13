// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useReadingRoom } from './useReadingRoom'

const fetchRoom = vi.hoisted(() => vi.fn())
vi.mock('./readingRoom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./readingRoom')>()),
  fetchReadingRoom: fetchRoom,
}))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

describe('saved reading-room request isolation', () => {
  it('applies confirmed progress only to the current participant', async () => {
    fetchRoom.mockResolvedValue({
      book: { id: 'id', chapters: 20 },
      completed: 5,
      participants: [
        { userId: 'reader', completed: 5 },
        { userId: 'other', completed: 9 },
      ],
    })
    const { result } = renderHook(() => useReadingRoom('id', 'reader'))
    await waitFor(() => expect(result.current.status).toBe('success'))
    act(() => result.current.recordSavedProgress(7))
    expect(result.current.room?.completed).toBe(7)
    expect(result.current.room?.participants.map((p) => p.completed)).toEqual([
      7, 9,
    ])
    act(() => result.current.recordSavedProgress(21))
    expect(result.current.room?.completed).toBe(7)
  })
  it('ignores a previous account save without interrupting the new account load', async () => {
    let resolveNew!: (value: unknown) => void
    fetchRoom
      .mockResolvedValueOnce({
        book: { id: 'id', chapters: 20 },
        completed: 5,
        participants: [],
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNew = resolve
          }),
      )
    const { result, rerender } = renderHook(
      ({ userId }) => useReadingRoom('id', userId),
      { initialProps: { userId: 'old' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    const oldSave = result.current.recordSavedProgress
    rerender({ userId: 'new' })
    act(() => oldSave(7))
    await act(async () =>
      resolveNew({
        book: { id: 'id', chapters: 20 },
        completed: 2,
        participants: [],
      }),
    )
    expect(result.current.status).toBe('success')
    expect(result.current.room?.completed).toBe(2)
  })
  it('ignores a late response for a previously selected UUID', async () => {
    let resolveOld!: (value: unknown) => void
    fetchRoom.mockImplementation((id: string) =>
      id === 'old'
        ? new Promise((resolve) => {
            resolveOld = resolve
          })
        : Promise.resolve({ book: { id: 'current' } }),
    )
    const { result, rerender } = renderHook(
      ({ id }) => useReadingRoom(id, 'reader'),
      { initialProps: { id: 'old' } },
    )
    rerender({ id: 'current' })
    await waitFor(() => expect(result.current.status).toBe('success'))
    await act(async () => resolveOld({ book: { id: 'old' } }))
    expect(result.current.room?.book.id).toBe('current')
  })
  it('clears old account data while another account is loading the same UUID', async () => {
    fetchRoom
      .mockResolvedValueOnce({ book: { id: 'private-a' } })
      .mockReturnValue(new Promise(() => {}))
    const { result, rerender } = renderHook(
      ({ userId }) => useReadingRoom('same-id', userId),
      { initialProps: { userId: 'a' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    rerender({ userId: 'b' })
    expect(result.current.room).toBeNull()
    expect(result.current.status).toBe('loading')
  })
  it('does not let an old failed request overwrite a successful refresh', async () => {
    let rejectOld!: (error: unknown) => void
    fetchRoom
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectOld = reject
          }),
      )
      .mockResolvedValue({ book: { id: 'current' } })
    const { result } = renderHook(() => useReadingRoom('id', 'reader'))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.status).toBe('success'))
    await act(async () => rejectOld(new Error('stale failure')))
    expect(result.current.status).toBe('success')
    expect(result.current.error).toBe('')
  })
})
