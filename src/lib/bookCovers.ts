/** Fixed display editions, verified against Open Library on 2026-11-13.
 * Sessions do not store ISBNs: these are representative covers, not a claim
 * about a member's particular edition. See BOOK_COVERS.md for provenance.
 */
const editions = [
  {
    title: 'Atomic Habits',
    author: 'James Clear',
    edition: 'OL32336498M',
    isbn: '9780735211292',
    coverId: 12886417,
  },
  {
    title: 'The Little Prince',
    author: 'Antoine de Saint-Exupéry',
    edition: 'OL48619M',
    isbn: '9780152023980',
    coverId: 115508,
  },
  {
    title: "Harry Potter and the Philosopher's Stone",
    author: 'J. K. Rowling',
    edition: 'OL25726767M',
    isbn: '9780747532699',
    coverId: 7355968,
  },
] as const

const normalize = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/** Match both title and author; no search requests or fuzzy guesses. */
export function bookCoverFor(title: string, author: string) {
  const edition = editions.find(
    (book) =>
      normalize(book.title) === normalize(title) &&
      normalize(book.author) === normalize(author),
  )
  return edition
    ? {
        ...edition,
        imageUrl: `https://covers.openlibrary.org/b/id/${edition.coverId}-M.jpg?default=false`,
        sourceUrl: `https://openlibrary.org/books/${edition.edition}`,
      }
    : null
}

export interface BookCover {
  imageUrl: string
  sourceUrl: string
}

export const bookCoverKey = (title: string, author: string) =>
  JSON.stringify([normalize(title), normalize(author)])
const imageUrl = (id: number) =>
  `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`
const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000
const FAILURE_TTL = 5 * 60 * 1000
const MAX_ENTRIES = 256

// Verified against Open Library author OL39485A's alternate_names. Never
// expand arbitrary initials: an alias also requires the returned authority ID.
const verifiedAuthorAliases = [
  {
    authority: 'OL39485A',
    names: ['L. M. Montgomery', 'Lucy Maud Montgomery'],
  },
]
function authorMatches(row: Record<string, unknown>, author: string) {
  if (
    !Array.isArray(row.author_name) ||
    row.author_name.length !== 1 ||
    typeof row.author_name[0] !== 'string'
  )
    return false
  const actual = normalize(row.author_name[0])
  const expected = normalize(author)
  if (actual === expected) return true
  return verifiedAuthorAliases.some(({ authority, names }) => {
    const aliases = names.map(normalize)
    return (
      aliases.includes(actual) &&
      aliases.includes(expected) &&
      Array.isArray(row.author_key) &&
      row.author_key.length === 1 &&
      row.author_key[0] === authority
    )
  })
}

/** Conservative work match: both names must agree, and ambiguous works fail closed. */
function matchedCover(
  data: unknown,
  title: string,
  author: string,
): BookCover | null {
  if (
    !data ||
    typeof data !== 'object' ||
    !('docs' in data) ||
    !Array.isArray(data.docs)
  )
    throw new Error('Invalid cover response')
  const candidates = data.docs.filter((doc: unknown) => {
    if (!doc || typeof doc !== 'object') return false
    const row = doc as Record<string, unknown>
    return (
      typeof row.title === 'string' &&
      normalize(row.title) === normalize(title) &&
      authorMatches(row, author) &&
      typeof row.key === 'string' &&
      /^(\/works\/)?OL[0-9]+W$/.test(row.key)
    )
  }) as Record<string, unknown>[]
  const groups = new Map<string, Record<string, unknown>[]>()
  for (const row of candidates) {
    const id = String(row.key).replace('/works/', '')
    groups.set(id, [...(groups.get(id) ?? []), row])
  }
  // Repeated hits for one explicit work identity are safe to deduplicate.
  // Popularity/edition counts cannot prove two different work IDs equivalent.
  if (groups.size !== 1) return null
  const [workId, rows] = [...groups.entries()][0]
  const authorities = new Set(
    rows.flatMap((row) =>
      Array.isArray(row.author_key) ? row.author_key : [],
    ),
  )
  if (authorities.size > 1) return null
  const covers = new Set(
    rows
      .map((row) => row.cover_i)
      .filter((id) => Number.isSafeInteger(id) && Number(id) > 0),
  )
  const editions = new Set(
    rows
      .map((row) => row.cover_edition_key)
      .filter(
        (id): id is string => typeof id === 'string' && /^OL[0-9]+M$/.test(id),
      ),
  )
  if (covers.size !== 1 || editions.size > 1) return null
  const edition = [...editions][0]
  return {
    imageUrl: imageUrl(Number([...covers][0])),
    sourceUrl: edition
      ? `https://openlibrary.org/books/${edition}`
      : `https://openlibrary.org/works/${workId}`,
  }
}

/** Browser-memory cache only: do not persist private book metadata or credentials. */
export function createBookCoverLookup({
  fetcher = (...args: Parameters<typeof fetch>) => fetch(...args),
  now = () => Date.now(),
  sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  fetcher?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
} = {}) {
  const cache = new Map<string, { value: BookCover | null; expires: number }>()
  const pending = new Map<string, Promise<BookCover | null>>()
  const failedImages = new Map<string, number>()
  let queue = Promise.resolve()
  let nextRequest = 0
  let blockedUntil = 0
  function remember(key: string, value: BookCover | null, ttl: number) {
    cache.delete(key)
    cache.set(key, { value, expires: now() + ttl })
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  }
  async function search(
    title: string,
    author: string,
  ): Promise<{ value: BookCover | null; ttl: number }> {
    await sleep(Math.max(0, nextRequest - now()))
    if (now() < blockedUntil) return { value: null, ttl: FAILURE_TTL }
    nextRequest = now() + 1100
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const url = new URL('https://openlibrary.org/search.json')
      url.search = new URLSearchParams({
        title: title.trim(),
        author: author.trim(),
        fields: 'key,title,author_name,author_key,cover_i,cover_edition_key',
        limit: '10',
      }).toString()
      const response = await fetcher(url.toString(), {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (response.status === 429 || response.status === 503)
        blockedUntil = now() + 60_000
      if (!response.ok) return { value: null, ttl: FAILURE_TTL }
      const value = matchedCover(await response.json(), title, author)
      return { value, ttl: value ? DAY : HOUR }
    } catch {
      return { value: null, ttl: FAILURE_TTL }
    } finally {
      clearTimeout(timeout)
    }
  }
  function lookup(title: string, author: string): Promise<BookCover | null> {
    const verified = bookCoverFor(title, author)
    if (verified) return Promise.resolve(verified)
    if (
      !normalize(title) ||
      !normalize(author) ||
      title.length > 200 ||
      author.length > 200
    )
      return Promise.resolve(null)
    const key = bookCoverKey(title, author)
    const hit = cache.get(key)
    if (hit && hit.expires > now()) {
      cache.delete(key)
      cache.set(key, hit)
      return Promise.resolve(hit.value)
    }
    const inFlight = pending.get(key)
    if (inFlight) return inFlight
    const task = queue.then(async () => {
      const { value, ttl } = await search(title, author)
      remember(key, value, ttl)
      return value
    })
    pending.set(key, task)
    queue = task.then(
      () => {
        pending.delete(key)
      },
      () => {
        pending.delete(key)
      },
    )
    return task
  }
  return {
    lookup,
    imageAvailable(url: string) {
      const expires = failedImages.get(url)
      if (!expires) return true
      if (expires <= now()) {
        failedImages.delete(url)
        return true
      }
      return false
    },
    imageFailed(url: string) {
      failedImages.delete(url)
      failedImages.set(url, now() + FAILURE_TTL)
      if (failedImages.size > MAX_ENTRIES)
        failedImages.delete(failedImages.keys().next().value!)
    },
  }
}

export const bookCoverLookup = createBookCoverLookup()
