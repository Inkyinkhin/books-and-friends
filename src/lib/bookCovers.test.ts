import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBookCoverLookup } from './bookCovers'
import anne from './fixtures/openLibrary-anne.json'
import women from './fixtures/openLibrary-women.json'
import alice from './fixtures/openLibrary-alice.json'
const book = { title: 'Deep Work', author: 'Cal Newport' }
const doc = {
  key: '/works/OL17394618W',
  title: book.title,
  author_name: [book.author],
  cover_i: 100,
}
const response = (docs: unknown[]) =>
  ({ ok: true, status: 200, json: async () => ({ docs }) }) as Response
function setup() {
  let time = 0
  const starts: number[] = []
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
    starts.push(time)
    return response([doc])
  })
  const service = createBookCoverLookup({
    fetcher,
    now: () => time,
    sleep: async (ms) => {
      time += ms
    },
  })
  return {
    service,
    fetcher,
    starts,
    advance: (ms: number) => {
      time += ms
    },
  }
}
afterEach(() => vi.useRealTimers())
describe('automatic Open Library cover lookup', () => {
  it('prefers verified editions and makes no search request for them', async () => {
    const { service, fetcher } = setup()
    expect(
      (await service.lookup('Atomic Habits', 'James Clear'))?.imageUrl,
    ).toContain('/12886417-M.jpg')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('requires both title and author and requests only limited public metadata', async () => {
    const { service, fetcher } = setup()
    expect(await service.lookup(book.title, book.author)).toEqual({
      imageUrl: 'https://covers.openlibrary.org/b/id/100-M.jpg?default=false',
      sourceUrl: `https://openlibrary.org${doc.key}`,
    })
    const [url, options] = fetcher.mock.calls[0]
    const params = new URL(String(url)).searchParams
    expect(params.get('title')).toBe(book.title)
    expect(params.get('author')).toBe(book.author)
    expect(params.get('fields')).toBe(
      'key,title,author_name,author_key,cover_i,cover_edition_key',
    )
    expect(params.get('limit')).toBe('10')
    expect(options).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
  })
  it('deduplicates concurrent requests and caches normalized title/author pairs for one day', async () => {
    const { service, fetcher, advance } = setup()
    const [a, b] = await Promise.all([
      service.lookup(book.title, book.author),
      service.lookup(' deep work ', 'CAL NEWPORT'),
    ])
    expect(a).toEqual(b)
    expect(fetcher).toHaveBeenCalledOnce()
    advance(23 * 60 * 60 * 1000)
    expect(await service.lookup(book.title, book.author)).toEqual(a)
    expect(fetcher).toHaveBeenCalledOnce()
    advance(2 * 60 * 60 * 1000)
    await service.lookup(book.title, book.author)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it.each([
    { name: 'no result', docs: [] },
    {
      name: 'wrong author',
      docs: [{ ...doc, author_name: ['Different Writer'] }],
    },
    { name: 'wrong title', docs: [{ ...doc, title: 'Deep Work Workbook' }] },
    {
      name: 'substring author',
      docs: [{ ...doc, author_name: ['Cal Newport Jr.'] }],
    },
    { name: 'ambiguous works', docs: [doc, { ...doc, key: '/works/OL200W' }] },
    {
      name: 'adaptation/coauthor ambiguity',
      docs: [{ ...doc, author_name: [book.author, 'Adapter'] }],
    },
    { name: 'no cover', docs: [{ ...doc, cover_i: null }] },
    { name: 'invalid cover', docs: [{ ...doc, cover_i: -1 }] },
    {
      name: 'untrusted key',
      docs: [{ ...doc, key: 'https://other.example/book' }],
    },
  ])(
    'falls back for $name and caches the miss for one hour',
    async ({ docs }) => {
      const { service, fetcher, advance } = setup()
      fetcher.mockResolvedValue(response(docs))
      expect(await service.lookup(book.title, book.author)).toBeNull()
      expect(await service.lookup(book.title, book.author)).toBeNull()
      expect(fetcher).toHaveBeenCalledOnce()
      advance(60 * 60 * 1000 + 1)
      await service.lookup(book.title, book.author)
      expect(fetcher).toHaveBeenCalledTimes(2)
    },
  )
  it.each([
    {
      name: 'unambiguous Anne work with documented initials',
      title: 'Anne of Green Gables',
      author: 'L. M. Montgomery',
      data: { docs: [anne.docs[0]] },
      image: 14641084,
      source: 'works/OL77746W',
    },
    {
      name: 'unambiguous Anne work with full author name',
      title: 'Anne of Green Gables',
      author: 'Lucy Maud Montgomery',
      data: { docs: [anne.docs[0]] },
      image: 14641084,
      source: 'works/OL77746W',
    },
    {
      name: 'unambiguous Little Women work with repeated hits',
      title: 'Little Women',
      author: 'Louisa May Alcott',
      data: { docs: [women.docs[0], women.docs[0]] },
      image: 8775559,
      source: 'books/OL27300715M',
    },
    {
      name: 'Alice with collections and adaptations excluded',
      title: "Alice's Adventures in Wonderland",
      author: 'Lewis Carroll',
      data: alice,
      image: 10527843,
      source: 'books/OL31754751M',
    },
  ])(
    'matches the captured live response for $name without a hardcoded book cover',
    async ({ title, author, data, image, source }) => {
      const { service, fetcher } = setup()
      fetcher.mockResolvedValue(response(data.docs))
      expect(await service.lookup(title, author)).toEqual({
        imageUrl: `https://covers.openlibrary.org/b/id/${image}-M.jpg?default=false`,
        sourceUrl: `https://openlibrary.org/${source}`,
      })
      expect(fetcher).toHaveBeenCalledOnce()
    },
  )
  it.each([
    {
      name: 'Anne',
      data: anne,
      title: 'Anne of Green Gables',
      author: 'L. M. Montgomery',
    },
    {
      name: 'Little Women',
      data: women,
      title: 'Little Women',
      author: 'Louisa May Alcott',
    },
  ])(
    'retains the fallback for the actual $name response because different work IDs remain unresolved',
    async ({ data, title, author }) => {
      const { service, fetcher } = setup()
      fetcher.mockResolvedValue(response(data.docs))
      expect(await service.lookup(title, author)).toBeNull()
      const second = setup()
      second.fetcher.mockResolvedValue(response([...data.docs].reverse()))
      expect(await second.service.lookup(title, author)).toBeNull()
    },
  )
  it('deduplicates the same work with or without its path prefix', async () => {
    const { service, fetcher } = setup()
    fetcher.mockResolvedValue(
      response([doc, { ...doc, key: doc.key.replace('/works/', '') }]),
    )
    expect((await service.lookup(book.title, book.author))?.imageUrl).toContain(
      '/100-M.jpg',
    )
  })
  it.each([
    { name: 'conflicting covers', records: [doc, { ...doc, cover_i: 101 }] },
    {
      name: 'conflicting editions',
      records: [
        { ...doc, cover_edition_key: 'OL1M' },
        { ...doc, cover_edition_key: 'OL2M' },
      ],
    },
    {
      name: 'conflicting author authorities',
      records: [
        { ...doc, author_key: ['OL1A'] },
        { ...doc, author_key: ['OL2A'] },
      ],
    },
  ])('rejects repeated work rows with $name', async ({ records }) => {
    const { service, fetcher } = setup()
    fetcher.mockResolvedValue(response(records))
    expect(await service.lookup(book.title, book.author)).toBeNull()
  })
  it.each([
    {
      name: 'no clear margin',
      counts: [100, 90],
      authorities: ['OL1A', 'OL1A'],
    },
    {
      name: 'small catalog only',
      counts: [20, 1],
      authorities: ['OL1A', 'OL1A'],
    },
    {
      name: 'different author identities',
      counts: [1000, 1],
      authorities: ['OL1A', 'OL2A'],
    },
    {
      name: 'missing author identity',
      counts: [1000, 1],
      authorities: ['OL1A', null],
    },
    {
      name: 'missing edition count',
      counts: [1000, null],
      authorities: ['OL1A', 'OL1A'],
    },
  ])(
    'keeps the fallback for ambiguous works with $name',
    async ({ counts, authorities }) => {
      const { service, fetcher } = setup()
      fetcher.mockResolvedValue(
        response(
          counts.map((count, i) => ({
            ...doc,
            key: `/works/OL${i + 1}W`,
            edition_count: count,
            author_key: authorities[i] ? [authorities[i]] : undefined,
          })),
        ),
      )
      expect(await service.lookup(book.title, book.author)).toBeNull()
    },
  )
  it('does not choose a less-confident secondary work because its image is available', async () => {
    const { service, fetcher } = setup()
    fetcher.mockResolvedValue(
      response([
        { ...doc, author_key: ['OL1A'], edition_count: 1000, cover_i: null },
        { ...doc, key: '/works/OL2W', author_key: ['OL1A'], edition_count: 1 },
      ]),
    )
    expect(await service.lookup(book.title, book.author)).toBeNull()
  })
  it('requires the verified author authority for the Montgomery alias and never expands other initials', async () => {
    const { service, fetcher } = setup()
    fetcher.mockResolvedValue(
      response([
        {
          title: 'Anne of Green Gables',
          author_name: ['Lucy Maud Montgomery'],
          author_key: ['OL999A'],
          key: '/works/OL77746W',
          cover_i: 14641084,
        },
      ]),
    )
    expect(
      await service.lookup('Anne of Green Gables', 'L.M. Montgomery'),
    ).toBeNull()
    fetcher.mockResolvedValue(response([doc]))
    expect(await service.lookup(book.title, 'C. Newport')).toBeNull()
  })
  it('rechecks an expired negative cache entry and accepts a subsequently valid match', async () => {
    const { service, fetcher, advance } = setup()
    fetcher
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([women.docs[0]]))
    expect(await service.lookup('Little Women', 'Louisa May Alcott')).toBeNull()
    expect(await service.lookup('Little Women', 'Louisa May Alcott')).toBeNull()
    expect(fetcher).toHaveBeenCalledOnce()
    advance(59 * 60 * 1000)
    expect(await service.lookup('Little Women', 'Louisa May Alcott')).toBeNull()
    expect(fetcher).toHaveBeenCalledOnce()
    advance(60 * 1000 + 1)
    expect(
      (await service.lookup('Little Women', 'Louisa May Alcott'))?.imageUrl,
    ).toContain('/8775559-M.jpg')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('preserves non-Latin text instead of treating unrelated books as identical', async () => {
    const { service, fetcher } = setup()
    fetcher.mockResolvedValue(
      response([{ ...doc, title: '物語', author_name: ['作家'] }]),
    )
    expect(await service.lookup('物語', '作家')).not.toBeNull()
    expect(await service.lookup('別の物語', '別の作家')).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it.each(['network', 'http', 'malformed'] as const)(
    'keeps the fallback on %s errors and suppresses rapid retries',
    async (failure) => {
      const { service, fetcher, advance } = setup()
      if (failure === 'network')
        fetcher.mockRejectedValue(new TypeError('Failed to fetch'))
      if (failure === 'http')
        fetcher.mockResolvedValue({ ok: false, status: 500 } as Response)
      if (failure === 'malformed')
        fetcher.mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ unexpected: true }),
        } as Response)
      expect(await service.lookup(book.title, book.author)).toBeNull()
      expect(await service.lookup(book.title, book.author)).toBeNull()
      expect(fetcher).toHaveBeenCalledOnce()
      advance(5 * 60 * 1000 + 1)
      await service.lookup(book.title, book.author)
      expect(fetcher).toHaveBeenCalledTimes(2)
    },
  )
  it('serializes unique lookups with at least 1.1 seconds between request starts', async () => {
    const { service, starts } = setup()
    await Promise.all([
      service.lookup('One', 'Author'),
      service.lookup('Two', 'Author'),
      service.lookup('Three', 'Author'),
    ])
    expect(starts).toEqual([0, 1100, 2200])
  })
  it.each([429, 503])(
    'backs off globally on HTTP %s rather than draining the queue into repeated failures',
    async (status) => {
      const { service, fetcher } = setup()
      fetcher.mockResolvedValue({ ok: false, status } as Response)
      await Promise.all([
        service.lookup('One', 'Author'),
        service.lookup('Two', 'Author'),
      ])
      expect(fetcher).toHaveBeenCalledOnce()
    },
  )
  it('aborts slow requests after eight seconds without surfacing an error', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>().mockImplementation(
      (_, options) =>
        new Promise((_, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(new Error('Aborted')),
          )
        }),
    )
    const service = createBookCoverLookup({ fetcher, sleep: async () => {} })
    const pending = service.lookup(book.title, book.author)
    await vi.advanceTimersByTimeAsync(8000)
    expect(await pending).toBeNull()
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('caches image failures for five minutes without changing book metadata', () => {
    const { service, advance } = setup()
    const url = 'https://covers.openlibrary.org/b/id/100-M.jpg?default=false'
    service.imageFailed(url)
    expect(service.imageAvailable(url)).toBe(false)
    advance(5 * 60 * 1000 + 1)
    expect(service.imageAvailable(url)).toBe(true)
  })
  it('bounds the cache instead of accumulating unlimited book metadata', async () => {
    const { service, fetcher } = setup()
    for (let index = 0; index < 257; index++)
      await service.lookup(`Book ${index}`, 'Author')
    const calls = fetcher.mock.calls.length
    await service.lookup('Book 0', 'Author')
    expect(fetcher).toHaveBeenCalledTimes(calls + 1)
  })
})
