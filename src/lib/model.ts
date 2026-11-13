export const EMOJI = [
  { value: '👍', label: 'Thumbs up' },
  { value: '❤️', label: 'Love' },
  { value: '😂', label: 'Laugh' },
  { value: '🎉', label: 'Celebrate' },
  { value: '🤔', label: 'Thinking' },
  { value: '📚', label: 'Books' },
] as const

export type Visibility = 'public' | 'private'
export const COVER_STYLES = [
  'olive',
  'peach',
  'blue',
  'rose',
  'lavender',
  'sand',
] as const
export type CoverStyle = (typeof COVER_STYLES)[number]
export interface Reader {
  id: string
  name: string
  color: string
  completed: number
}
export interface Comment {
  id: string
  authorId: string
  author: string
  color: string
  body: string
  createdAt: string
  edited: boolean
  reactions: Record<string, string[]>
}
export interface ReadingSession {
  id: string
  title: string
  author: string
  chapters: number
  visibility: Visibility
  cover: CoverStyle
  createdBy: string
  createdAt: string
  invitation: string
  joined: boolean
  completed: number
  readers: Reader[]
  comments: Comment[]
}
export interface Workspace {
  version: 1
  sessions: ReadingSession[]
}
export interface NewSession {
  title: string
  author: string
  chapters: number
  visibility: Visibility
  cover?: CoverStyle
}
export const SELF = 'demo-reader'
export const STORAGE_KEY = 'books-and-friends:preview:v1'

export function percentage(completed: number, total: number) {
  return total > 0 ? Math.round((completed / total) * 100) : 0
}

export function validateNewSession(input: NewSession): NewSession {
  const title = input.title.trim(),
    author = input.author.trim()
  if (!title || title.length > 200)
    throw new Error('Enter a book title of 1–200 characters.')
  if (!author || author.length > 200)
    throw new Error('Enter an author of 1–200 characters.')
  if (
    !Number.isInteger(input.chapters) ||
    input.chapters < 1 ||
    input.chapters > 1000
  )
    throw new Error('Enter a whole number of chapters between 1 and 1,000.')
  if (input.visibility !== 'public' && input.visibility !== 'private')
    throw new Error('Choose a session visibility.')
  const cover = input.cover ?? 'olive'
  if (!COVER_STYLES.includes(cover))
    throw new Error('Choose one of the six supported cover colors.')
  return {
    title,
    author,
    chapters: input.chapters,
    visibility: input.visibility,
    cover,
  }
}

export function createSession(input: NewSession): ReadingSession {
  const validated = validateNewSession(input)
  return {
    ...validated,
    id: crypto.randomUUID(),
    createdBy: 'You',
    createdAt: new Date().toISOString(),
    invitation: crypto.randomUUID(),
    cover: validated.cover ?? 'olive',
    joined: true,
    completed: 0,
    readers: [],
    comments: [],
  }
}

export function updateProgress(
  session: ReadingSession,
  completed: number,
): ReadingSession {
  if (!session.joined)
    throw new Error('Join this session before updating progress.')
  if (
    !Number.isInteger(completed) ||
    completed < 0 ||
    completed > session.chapters
  )
    throw new Error(
      'Choose a chapter between zero and the total chapter count.',
    )
  return { ...session, completed }
}

export function addComment(
  session: ReadingSession,
  body: string,
  requestId: string = crypto.randomUUID(),
): ReadingSession {
  if (!session.joined) throw new Error('Join this session before commenting.')
  const text = body.trim()
  if (!text || text.length > 5000)
    throw new Error('Write a comment between 1 and 5,000 characters.')
  if (session.comments.some((comment) => comment.id === requestId))
    return session
  return {
    ...session,
    comments: [
      ...session.comments,
      {
        id: requestId,
        body: text,
        author: 'You',
        authorId: SELF,
        color: 'green',
        createdAt: new Date().toISOString(),
        edited: false,
        reactions: {},
      },
    ],
  }
}

export function editComment(
  session: ReadingSession,
  id: string,
  body: string,
): ReadingSession {
  if (!session.joined)
    throw new Error('Join this session before editing comments.')
  const target = session.comments.find((comment) => comment.id === id)
  if (!target || target.authorId !== SELF)
    throw new Error('You can only edit your own comments.')
  const text = body.trim()
  if (!text || text.length > 5000)
    throw new Error('Write a comment between 1 and 5,000 characters.')
  return {
    ...session,
    comments: session.comments.map((comment) =>
      comment.id === id ? { ...comment, body: text, edited: true } : comment,
    ),
  }
}

export function deleteComment(
  session: ReadingSession,
  id: string,
): ReadingSession {
  if (!session.joined)
    throw new Error('Join this session before deleting comments.')
  const target = session.comments.find((comment) => comment.id === id)
  if (!target || target.authorId !== SELF)
    throw new Error('You can only delete your own comments.')
  return {
    ...session,
    comments: session.comments.filter((comment) => comment.id !== id),
  }
}

export function toggleReaction(
  session: ReadingSession,
  id: string,
  emoji: string,
): ReadingSession {
  if (!session.joined) throw new Error('Join this session before reacting.')
  if (!EMOJI.some((item) => item.value === emoji))
    throw new Error('Choose a supported emoji.')
  return {
    ...session,
    comments: session.comments.map((comment) => {
      if (comment.id !== id) return comment
      const people = comment.reactions[emoji] ?? []
      return {
        ...comment,
        reactions: {
          ...comment.reactions,
          [emoji]: people.includes(SELF)
            ? people.filter((person) => person !== SELF)
            : [...people, SELF],
        },
      }
    }),
  }
}

export function joinSession(
  session: ReadingSession,
  invitation?: string,
): ReadingSession {
  if (session.joined) return session
  if (session.visibility === 'private' && invitation !== session.invitation)
    throw new Error(
      'A valid invitation is needed to join this private session.',
    )
  return { ...session, joined: true }
}

export function leaveSession(session: ReadingSession): ReadingSession {
  return { ...session, joined: false }
}

// Local preview data is deliberately separate from Supabase user/application data.
export function seedWorkspace(): Workspace {
  const readers: Reader[] = [
    { id: 'maya', name: 'Maya Chen', color: 'peach', completed: 12 },
    { id: 'oliver', name: 'Oliver James', color: 'blue', completed: 8 },
    { id: 'jules', name: 'Jules Martin', color: 'lavender', completed: 10 },
    { id: 'ella', name: 'Ella Wilson', color: 'rose', completed: 6 },
  ]
  const comments: Comment[] = [
    {
      id: 'c-1',
      authorId: 'maya',
      author: 'Maya Chen',
      color: 'peach',
      body: 'There’s something so comforting about a story that makes ordinary moments feel extraordinary. What has stayed with you so far?',
      createdAt: '2026-11-10T16:30:00Z',
      edited: false,
      reactions: { '❤️': ['oliver', 'jules'], '📚': ['ella'] },
    },
    {
      id: 'c-2',
      authorId: 'oliver',
      author: 'Oliver James',
      color: 'blue',
      body: 'The little details, for me. I keep finding myself slowing down instead of racing to the next chapter. This is exactly why I love reading with a group.',
      createdAt: '2026-11-10T18:15:00Z',
      edited: false,
      reactions: { '👍': ['maya'], '❤️': ['ella'] },
    },
    {
      id: 'c-3',
      authorId: 'jules',
      author: 'Jules Martin',
      color: 'lavender',
      body: 'Made a cup of tea and read two more chapters this morning. A very good start to the day. ☕',
      createdAt: '2026-11-11T08:10:00Z',
      edited: false,
      reactions: { '🎉': ['maya', 'ella'] },
    },
  ]
  const books: Array<
    [string, string, string, number, CoverStyle, boolean, number, Visibility]
  > = [
    [
      'midnight-library',
      'The Midnight Library',
      'Matt Haig',
      32,
      'olive',
      true,
      12,
      'public',
    ],
    [
      'creative-act',
      'The Creative Act',
      'Rick Rubin',
      78,
      'sand',
      true,
      24,
      'private',
    ],
    [
      'little-prince',
      'The Little Prince',
      'Antoine de Saint-Exupéry',
      27,
      'blue',
      true,
      27,
      'public',
    ],
    [
      'before-coffee',
      'Before the Coffee Gets Cold',
      'Toshikazu Kawaguchi',
      4,
      'peach',
      false,
      0,
      'public',
    ],
    [
      'days-morisaki',
      'Days at the Morisaki Bookshop',
      'Satoshi Yagisawa',
      12,
      'rose',
      false,
      0,
      'public',
    ],
    [
      'small-things',
      'Small Things Like These',
      'Claire Keegan',
      7,
      'lavender',
      false,
      0,
      'public',
    ],
  ]
  return {
    version: 1,
    sessions: books.map(
      (
        [id, title, author, chapters, cover, joined, completed, visibility],
        index,
      ) => ({
        id,
        title,
        author,
        chapters,
        cover,
        joined,
        completed,
        visibility,
        createdBy: readers[index % readers.length].name,
        createdAt: new Date(Date.UTC(2026, 10, 10 - index)).toISOString(),
        invitation: `demo-${id}-invitation`,
        readers: readers.slice(0, index === 1 ? 3 : 4).map((reader) => ({
          ...reader,
          completed: Math.min(reader.completed, chapters),
        })),
        comments: comments.map((comment) => ({
          ...comment,
          id: `${id}-${comment.id}`,
        })),
      }),
    ),
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 0
function isComment(value: unknown): value is Comment {
  return (
    isObject(value) &&
    ['id', 'authorId', 'author', 'color', 'body', 'createdAt'].every((key) =>
      isText(value[key]),
    ) &&
    typeof value.edited === 'boolean' &&
    isObject(value.reactions) &&
    Object.entries(value.reactions).every(
      ([emoji, people]) =>
        EMOJI.some((item) => item.value === emoji) &&
        Array.isArray(people) &&
        people.every(isText),
    )
  )
}
function isSession(value: unknown): value is ReadingSession {
  if (!isObject(value)) return false
  return (
    ['id', 'title', 'author', 'createdBy', 'createdAt', 'invitation'].every(
      (key) => isText(value[key]),
    ) &&
    ['olive', 'peach', 'blue', 'rose', 'lavender', 'sand'].includes(
      String(value.cover),
    ) &&
    (value.visibility === 'public' || value.visibility === 'private') &&
    typeof value.joined === 'boolean' &&
    isCount(value.chapters) &&
    value.chapters >= 1 &&
    value.chapters <= 1000 &&
    isCount(value.completed) &&
    value.completed <= value.chapters &&
    Array.isArray(value.comments) &&
    value.comments.every(isComment) &&
    Array.isArray(value.readers) &&
    value.readers.every(
      (reader) =>
        isObject(reader) &&
        ['id', 'name', 'color'].every((key) => isText(reader[key])) &&
        isCount(reader.completed) &&
        reader.completed <= Number(value.chapters),
    )
  )
}

export function parseWorkspace(raw: string): Workspace {
  const value: unknown = JSON.parse(raw)
  if (
    !isObject(value) ||
    value.version !== 1 ||
    !Array.isArray(value.sessions) ||
    !value.sessions.every(isSession)
  )
    throw new Error('The saved preview could not be read.')
  return value as unknown as Workspace
}
