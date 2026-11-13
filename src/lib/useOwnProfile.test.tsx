// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useOwnProfile } from './useOwnProfile'
const read = vi.hoisted(() => vi.fn())
vi.mock('./profile', () => ({ fetchOwnProfile: read }))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)
it('hides previous-account data and ignores its late response during account switching', async () => {
  let resolve!: (value: unknown) => void
  read
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    .mockResolvedValueOnce({ id: 'B', displayName: 'Mina' })
  const { result, rerender } = renderHook(({ id }) => useOwnProfile(id), {
    initialProps: { id: 'A' as string | null },
  })
  rerender({ id: 'B' })
  expect(result.current.profile?.id).not.toBe('A')
  await waitFor(() => expect(result.current.profile?.displayName).toBe('Mina'))
  await act(async () => resolve({ id: 'A', displayName: 'Iney' }))
  expect(result.current.profile?.displayName).toBe('Mina')
  rerender({ id: null })
  expect(result.current.profile).toBeNull()
})
it('does not let an old read overwrite a newly confirmed name', async () => {
  let resolve!: (value: unknown) => void
  read.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const { result } = renderHook(() => useOwnProfile('A'))
  act(() =>
    result.current.recordConfirmed({ id: 'A', displayName: 'New Iney' }),
  )
  await act(async () => resolve({ id: 'A', displayName: 'Old Iney' }))
  expect(result.current.profile?.displayName).toBe('New Iney')
})
it('rejects a stale confirmation callback from another account', async () => {
  read.mockResolvedValue({ id: 'A', displayName: 'Iney' })
  const { result, rerender } = renderHook(({ id }) => useOwnProfile(id), {
    initialProps: { id: 'A' },
  })
  await waitFor(() => expect(result.current.status).toBe('success'))
  const previous = result.current.recordConfirmed
  read.mockResolvedValue({ id: 'B', displayName: 'Mina' })
  rerender({ id: 'B' })
  act(() => previous({ id: 'A', displayName: 'Wrong account' }))
  await waitFor(() => expect(result.current.profile?.id).toBe('B'))
})
