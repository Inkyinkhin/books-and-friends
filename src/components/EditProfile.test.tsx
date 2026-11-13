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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthDialog from './AuthDialog'
const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }))
vi.mock('../lib/profile', async (original) => ({
  ...(await original<typeof import('../lib/profile')>()),
  fetchOwnProfile: api.read,
  saveOwnDisplayName: api.save,
}))
vi.mock('../lib/supabase', () => ({
  supabase: { auth: { signOut: vi.fn(async () => ({ error: null })) } },
}))
const a = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id: 'A',
  email: 'a@example.com',
  user_metadata: { display_name: 'Stale Auth name' },
} as User
const b = {
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-11-13T10:00:00Z',
  id: 'B',
  email: 'b@example.com',
  user_metadata: { display_name: 'Mina South' },
} as User
let names: Record<string, string>
beforeEach(() => {
  vi.resetAllMocks()
  names = { A: 'Iney North', B: 'Mina South' }
  api.read.mockImplementation(async (id) => ({ id, displayName: names[id] }))
  api.save.mockImplementation(async (id, name) => {
    names[id] = name
    return { ...(id === 'A' ? a : b), user_metadata: { display_name: name } }
  })
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)
function view(user = a) {
  const saved = vi.fn(),
    feedback = vi.fn(),
    close = vi.fn()
  return {
    ...render(
      <AuthDialog
        mode="account"
        user={user}
        onClose={close}
        onFeedback={feedback}
        onProfileSaved={saved}
      />,
    ),
    saved,
    feedback,
    close,
  }
}
async function ready(name = 'Iney North') {
  await waitFor(() =>
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Display name',
        }) as HTMLInputElement
      ).value,
    ).toBe(name),
  )
}
describe('Edit profile identity and pending state', () => {
  it('loads the saved profile by identity, renders its initials and privately identifies the account', async () => {
    const { container } = view()
    await ready()
    expect(screen.getByText(a.email!)).toBeTruthy()
    expect(
      container.querySelector('.profile-identity .avatar')?.textContent,
    ).toBe('IN')
    expect(screen.queryByRole('textbox', { name: /username/i })).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(container.querySelector('input[type="file"]')).toBeNull()
  })
  it('validates blank names and retains a failed draft for retry', async () => {
    const { saved } = view()
    await ready()
    const input = screen.getByRole('textbox', { name: 'Display name' })
    fireEvent.change(input, { target: { value: '  \n ' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    expect((await screen.findByRole('alert')).textContent).toContain('1 and 50')
    expect(api.save).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: 'Iney West' } })
    api.save.mockRejectedValueOnce(new Error('Save offline'))
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await screen.findByText('Save offline')
    expect((input as HTMLInputElement).value).toBe('Iney West')
    expect(saved).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: 'A' }), {
        id: 'A',
        displayName: 'Iney West',
      }),
    )
    expect(names.B).toBe('Mina South')
  })
  it('blocks duplicate saves and confirms the stored profile before success', async () => {
    let resolve!: (value: unknown) => void
    api.save.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const { saved } = view()
    await ready()
    const input = screen.getByRole('textbox', { name: 'Display name' })
    fireEvent.change(input, { target: { value: 'Iney West' } })
    fireEvent.submit(input.closest('form')!)
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => expect(api.save).toHaveBeenCalledOnce())
    expect(
      (
        screen.getByRole('button', {
          name: 'Close dialog',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect(saved).not.toHaveBeenCalled()
    names.A = 'Iney West'
    await act(async () =>
      resolve({ ...a, user_metadata: { display_name: 'Iney West' } }),
    )
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(api.read).toHaveBeenCalledTimes(2)
  })
  it('retries confirmation without repeating an accepted update', async () => {
    api.read
      .mockResolvedValueOnce({ id: 'A', displayName: 'Iney North' })
      .mockRejectedValueOnce(new Error('Read offline'))
      .mockResolvedValueOnce({ id: 'A', displayName: 'Iney West' })
    const { saved } = view()
    await ready()
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: 'Iney West' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await screen.findByText('Read offline')
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry profile confirmation' }),
    )
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(api.save).toHaveBeenCalledOnce()
  })
  it('recreates the account form on user switch and cannot retain the previous draft/email', async () => {
    const callbacks = {
      onClose: vi.fn(),
      onFeedback: vi.fn(),
      onProfileSaved: vi.fn(),
    }
    const ui = render(<AuthDialog mode="account" user={a} {...callbacks} />)
    await ready()
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: 'Old unsaved draft' },
    })
    ui.rerender(<AuthDialog mode="account" user={b} {...callbacks} />)
    await ready('Mina South')
    expect(screen.queryByText(a.email!)).toBeNull()
    expect(screen.getByText(b.email!)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledExactlyOnceWith('B', 'Mina South'),
    )
    expect(names.A).toBe('Iney North')
  })
  it('ignores a late save response after another account opens the editor', async () => {
    let resolve!: (value: unknown) => void
    api.save.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const callbacks = {
      onClose: vi.fn(),
      onFeedback: vi.fn(),
      onProfileSaved: vi.fn(),
    }
    const ui = render(<AuthDialog mode="account" user={a} {...callbacks} />)
    await ready()
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: 'Iney West' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    ui.rerender(<AuthDialog mode="account" user={b} {...callbacks} />)
    await ready('Mina South')
    await act(async () =>
      resolve({ ...a, user_metadata: { display_name: 'Iney West' } }),
    )
    expect(callbacks.onProfileSaved).not.toHaveBeenCalled()
    expect(callbacks.onClose).not.toHaveBeenCalled()
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Display name',
        }) as HTMLInputElement
      ).value,
    ).toBe('Mina South')
  })
  it('loads the persisted name in a new editor instead of trusting stale Auth cache metadata', async () => {
    const first = view()
    await ready()
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), {
      target: { value: 'Iney West' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => expect(first.saved).toHaveBeenCalledOnce())
    first.unmount()
    view()
    await ready('Iney West')
  })
})
