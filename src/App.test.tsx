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
import App from './App'
import { parseWorkspace, STORAGE_KEY } from './lib/model'

vi.mock('./lib/supabase', () => ({ supabase: null }))

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState({}, '', '/#/demo')
  window.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)

describe('reading room frontend', () => {
  it('contains keyboard focus in the open mobile navigation and restores it on Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    const open = screen.getByRole('button', { name: 'Open navigation' })
    await user.click(open)
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Close navigation' }),
    )
    const first = screen.getByRole('button', { name: 'Books and Friends home' })
    first.focus()
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'A place for book people' }),
    )
    await user.keyboard('{Escape}')
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(open)
  })
  it('shows the demo library and filters completed books without adding search', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(
      screen.getByText('Demo reading room · Changes saved on this device'),
    ).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Finished 1' }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(
      screen.getByRole('button', { name: 'The Little Prince' }),
    ).toBeTruthy()
  })

  it('keeps the draft and does not create a local fallback when Supabase is unavailable', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Create session' }))
    await user.type(screen.getByLabelText('Book title'), 'Our Lovely Book')
    await user.type(screen.getByLabelText('Author'), 'A. Reader')
    await user.type(screen.getByLabelText('Total chapters'), '20')
    await user.click(screen.getByRole('radio', { name: /Private/ }))
    await user.click(screen.getByRole('button', { name: 'Review session' }))
    await user.click(
      screen.getByRole('button', { name: 'Back to book details' }),
    )
    expect(
      (screen.getByLabelText('Book title') as HTMLInputElement).value,
    ).toBe('Our Lovely Book')
    await user.click(screen.getByRole('button', { name: 'Review session' }))
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Create session',
      }),
    )
    expect((await screen.findByRole('alert')).textContent).toContain(
      'not configured',
    )
    expect(
      parseWorkspace(localStorage.getItem(STORAGE_KEY)!).sessions,
    ).toHaveLength(6)
    expect(
      parseWorkspace(localStorage.getItem(STORAGE_KEY)!).sessions.some(
        (session) => session.title === 'Our Lovely Book',
      ),
    ).toBe(false)
  })

  it('preserves device-local progress updates for existing demo sessions', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(
      screen.getByRole('button', { name: 'The Midnight Library' }),
    )
    await screen.findByRole('heading', {
      level: 1,
      name: 'The Midnight Library',
    })
    await user.click(screen.getByRole('button', { name: 'Update progress' }))
    const input = screen.getByRole('spinbutton', {
      name: 'Last chapter completed',
    })
    await user.clear(input)
    await user.type(input, '5')
    await user.click(screen.getByRole('button', { name: 'Save progress' }))
    expect(
      screen
        .getByRole('progressbar', { name: 'Reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('5')
    await waitFor(() =>
      expect(
        parseWorkspace(localStorage.getItem(STORAGE_KEY)!).sessions[0],
      ).toMatchObject({
        title: 'The Midnight Library',
        chapters: 32,
        completed: 5,
      }),
    )
  })

  it('keeps nonparticipants out of discussion, then allows joining and posting', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(
      screen.getByRole('button', { name: 'Explore demo sessions' }),
    )
    await screen.findByRole('heading', { name: /Explore demo sessions/ })
    expect(
      screen.queryByRole('button', { name: 'The Creative Act' }),
    ).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Before the Coffee Gets Cold' }),
    )
    await screen.findByRole('button', { name: 'Join reading session' })
    expect(
      screen.queryByRole('textbox', { name: 'Share a thought' }),
    ).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Join reading session' }),
    )
    await user.type(
      await screen.findByRole('textbox', { name: 'Share a thought' }),
      'A lovely beginning.',
    )
    await user.click(screen.getByRole('button', { name: 'Share thought' }))
    expect(await screen.findByText('A lovely beginning.')).toBeTruthy()
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Share a thought',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('')
  })

  it('supports multiple emoji and lets members edit and delete their own comment', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(
      screen.getByRole('button', { name: 'The Midnight Library' }),
    )
    await user.type(
      await screen.findByRole('textbox', { name: 'Share a thought' }),
      'My first thought.',
    )
    await user.click(screen.getByRole('button', { name: 'Share thought' }))
    const article = screen.getByText('My first thought.').closest('article')!
    await user.click(
      within(article).getByRole('button', { name: /Add reaction/ }),
    )
    const picker = within(article).getByRole('group', {
      name: 'Choose reactions',
    })
    await user.click(within(picker).getByRole('button', { name: 'Thumbs up' }))
    await user.click(within(picker).getByRole('button', { name: 'Love' }))
    expect(
      within(article)
        .getByRole('button', { name: 'Thumbs up, 1 reactions' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(
      within(article)
        .getByRole('button', { name: 'Love, 1 reactions' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    await user.click(
      within(article).getByRole('button', { name: 'Edit your comment' }),
    )
    const edit = within(article).getByRole('textbox', { name: 'Edit comment' })
    await user.clear(edit)
    await user.type(edit, 'My revised thought.')
    await user.click(
      within(article).getByRole('button', { name: 'Save changes' }),
    )
    expect(screen.getByText('My revised thought.')).toBeTruthy()
    await user.click(
      within(article).getByRole('button', { name: 'Delete your comment' }),
    )
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Delete comment',
      }),
    )
    expect(screen.queryByText('My revised thought.')).toBeNull()
  })

  it('removes private room access on leaving and permits rejoining with the invitation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'The Creative Act' }))
    await user.click(
      await screen.findByRole('button', { name: 'Leave this session' }),
    )
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Leave session',
      }),
    )
    await screen.findByRole('heading', { name: /Demo reading room/ })
    expect(
      screen.queryByRole('button', { name: 'The Creative Act' }),
    ).toBeNull()
    act(() => {
      window.location.hash = '/room/creative-act'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await screen.findByRole('heading', {
      name: 'This reading room isn’t available.',
    })
    act(() => {
      window.location.hash = '/invite/demo-creative-act-invitation'
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await user.click(
      await screen.findByRole('button', { name: 'Join reading session' }),
    )
    await screen.findByRole('button', { name: 'Update progress' })
    expect(
      screen
        .getByRole('progressbar', { name: 'Reading progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('24')
  })

  it('handles unavailable storage and corrupted saved data with a usable fallback', () => {
    localStorage.setItem(STORAGE_KEY, '{broken')
    render(<App />)
    expect(screen.getByRole('alert').textContent).toContain(
      'saved preview was unavailable',
    )
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  it('keeps the skip link on the current session and focuses the main content', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(
      screen.getByRole('button', { name: 'The Midnight Library' }),
    )
    await screen.findByRole('heading', {
      level: 1,
      name: 'The Midnight Library',
    })
    fireEvent.click(screen.getByRole('link', { name: 'Skip to content' }))
    expect(window.location.hash).toBe('#/room/midnight-library')
    expect(document.activeElement).toBe(screen.getByRole('main'))
  })
})
