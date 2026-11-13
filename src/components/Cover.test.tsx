// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Cover } from './ui'
import { bookCoverFor, bookCoverLookup } from '../lib/bookCovers'

beforeEach(() => {
  vi.spyOn(bookCoverLookup, 'imageAvailable').mockReturnValue(true)
  vi.spyOn(bookCoverLookup, 'imageFailed').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const atomic = {
  title: 'Atomic Habits',
  author: 'James Clear',
  cover: 'olive' as const,
}
function load(img: HTMLImageElement, width = 180, height = 276) {
  Object.defineProperties(img, {
    naturalWidth: { configurable: true, value: width },
    naturalHeight: { configurable: true, value: height },
  })
  fireEvent.load(img)
}

describe('verified edition covers and generated fallbacks', () => {
  it.each([
    ['Atomic Habits', 'James Clear', 12886417],
    ['The Little Prince', 'Antoine de Saint-Exupéry', 115508],
    ["Harry Potter and the Philosopher's Stone", 'J. K. Rowling', 7355968],
  ])('selects the verified cover for %s', (title, author, id) => {
    expect(bookCoverFor(title, author)?.imageUrl).toBe(
      `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`,
    )
  })
  it('accepts common punctuation, accents, whitespace, and case variations without guessing other books', () => {
    expect(
      bookCoverFor(' the little prince ', 'Antoine de Saint-Exupery')?.edition,
    ).toBe('OL48619M')
    expect(
      bookCoverFor('Harry Potter and the Philosopher’s Stone', 'J.K. Rowling')
        ?.edition,
    ).toBe('OL25726767M')
    expect(bookCoverFor('Atomic Habits', 'Another Author')).toBeNull()
    expect(
      bookCoverFor("Harry Potter and the Sorcerer's Stone", 'J. K. Rowling'),
    ).toBeNull()
  })
  it('keeps the original footprint and generated cover until the real image loads', () => {
    const { container } = render(<Cover session={atomic} />)
    const img = container.querySelector('img')!
    expect(container.querySelector('.book-cover.cover-olive')).toBeTruthy()
    expect(container.querySelector('.cover-title')?.textContent).toBe(
      atomic.title,
    )
    expect(img.style.visibility).toBe('hidden')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(img.alt).toBe('') // Parent cover is decorative; adjacent book text is accessible.
    load(img)
    expect(img.style.visibility).toBe('visible')
  })
  it('removes a failed image and preserves the selected generated design', () => {
    const { container } = render(
      <Cover session={{ ...atomic, cover: 'rose' }} />,
    )
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(
      container.querySelector('.book-cover.cover-rose .cover-title')
        ?.textContent,
    ).toBe(atomic.title)
  })
  it('rejects blank placeholder images as unavailable', () => {
    const { container } = render(<Cover session={atomic} />)
    load(container.querySelector('img')!, 1, 1)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.cover-art')).toBeTruthy()
  })
  it('resets a failed image when a different book uses the same component', () => {
    const { container, rerender } = render(<Cover session={atomic} />)
    fireEvent.error(container.querySelector('img')!)
    rerender(
      <Cover
        session={{
          ...atomic,
          title: 'The Little Prince',
          author: 'Antoine de Saint-Exupéry',
        }}
        large
      />,
    )
    expect(container.querySelector('.cover-large')).toBeTruthy()
    expect(container.querySelector('img')?.src).toContain('/115508-M.jpg')
    load(container.querySelector('img')!)
    expect(container.querySelector('img')?.style.visibility).toBe('visible')
  })
  it('keeps generated artwork while an unmapped book has no lookup result', () => {
    const { container } = render(
      <Cover session={{ ...atomic, title: 'Some Other Book' }} />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.cover-title')?.textContent).toBe(
      'Some Other Book',
    )
  })
})
