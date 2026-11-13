// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMyReadingSessions } from './useMyReadingSessions'

const list = vi.hoisted(() => vi.fn())
vi.mock('./readingSessions', () => ({ listMyReadingSessions: list }))
const row = { id: 'private-book-a' }
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

describe('account-scoped reading-room state', () => {
  it('drops a late response from the previous account after switching users', async () => {
    let resolveA!: (value: unknown) => void
    list.mockImplementation((id: string) =>
      id === 'a'
        ? new Promise((resolve) => {
            resolveA = resolve
          })
        : Promise.resolve([]),
    )
    const { result, rerender } = renderHook(
      ({ id }) => useMyReadingSessions(id),
      { initialProps: { id: 'a' } },
    )
    expect(result.current.status).toBe('loading')
    rerender({ id: 'b' })
    await waitFor(() => expect(result.current.status).toBe('success'))
    await act(async () => resolveA([row]))
    expect(result.current.userId).toBe('b')
    expect(result.current.sessions).toEqual([])
  })
  it('clears loaded sessions immediately when signed out', async () => {
    list.mockResolvedValue([row])
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => useMyReadingSessions(id),
      { initialProps: { id: 'a' as string | null } },
    )
    await waitFor(() => expect(result.current.sessions).toHaveLength(1))
    rerender({ id: null })
    expect(result.current.sessions).toEqual([])
    expect(result.current.status).toBe('idle')
  })
  it('does not let a stale failed request overwrite a newer refresh', async () => {
    let rejectOld!: (error: unknown) => void
    list
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectOld = reject
          }),
      )
      .mockResolvedValue([])
    const { result } = renderHook(() => useMyReadingSessions('a'))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.status).toBe('success'))
    await act(async () => rejectOld(new Error('old error')))
    expect(result.current.status).toBe('success')
    expect(result.current.error).toBe('')
  })
})
