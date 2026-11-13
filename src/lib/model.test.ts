import { describe, expect, it } from 'vitest'
import {
  addComment,
  createSession,
  deleteComment,
  editComment,
  joinSession,
  leaveSession,
  parseWorkspace,
  percentage,
  seedWorkspace,
  SELF,
  toggleReaction,
  updateProgress,
} from './model'

const book = () =>
  createSession({
    title: 'A Good Book',
    author: 'A. Reader',
    chapters: 20,
    visibility: 'public',
  })

describe('reading session rules', () => {
  it('creates one book with the creator joined at zero progress', () => {
    const session = createSession({
      title: '  A Good Book  ',
      author: ' A. Reader ',
      chapters: 20,
      visibility: 'private',
    })
    expect(session).toMatchObject({
      title: 'A Good Book',
      author: 'A. Reader',
      chapters: 20,
      visibility: 'private',
      joined: true,
      completed: 0,
      comments: [],
    })
    expect(session.invitation).not.toBe(
      createSession({
        title: 'Other',
        author: 'Author',
        chapters: 1,
        visibility: 'private',
      }).invitation,
    )
  })
  it.each([0, -1, 2.5, 1001, NaN])(
    'rejects an invalid total chapter count: %s',
    (chapters) => {
      expect(() =>
        createSession({
          title: 'Book',
          author: 'Author',
          chapters,
          visibility: 'public',
        }),
      ).toThrow()
    },
  )
  it('rejects empty book information', () => {
    expect(() =>
      createSession({
        title: ' ',
        author: 'Author',
        chapters: 2,
        visibility: 'public',
      }),
    ).toThrow()
    expect(() =>
      createSession({
        title: 'Book',
        author: ' ',
        chapters: 2,
        visibility: 'public',
      }),
    ).toThrow()
  })
  it('computes chapter-based progress, including completion and downward corrections', () => {
    expect(percentage(5, 20)).toBe(25)
    const completed = updateProgress(book(), 20)
    expect(percentage(completed.completed, completed.chapters)).toBe(100)
    expect(updateProgress(completed, 0).completed).toBe(0)
  })
  it.each([-1, 21, 1.5, NaN])(
    'rejects an invalid completed count: %s',
    (count) => {
      expect(() => updateProgress(book(), count)).toThrow()
    },
  )
  it('removes participation after leaving and restores progress on rejoining', () => {
    const session = addComment(updateProgress(book(), 7), 'A thought')
    const left = leaveSession(session)
    expect(() => updateProgress(left, 8)).toThrow()
    expect(() => addComment(left, 'Another thought')).toThrow()
    expect(() => toggleReaction(left, left.comments[0].id, '❤️')).toThrow()
    expect(joinSession(left)).toMatchObject({
      joined: true,
      completed: 7,
      comments: session.comments,
    })
  })
  it('requires the matching invitation to rejoin a private session', () => {
    const session = leaveSession({ ...book(), visibility: 'private' })
    expect(() => joinSession(session)).toThrow()
    expect(() => joinSession(session, 'wrong')).toThrow()
    expect(joinSession(session, session.invitation).joined).toBe(true)
  })
  it('makes repeated joins idempotent', () => {
    const session = book()
    expect(joinSession(session)).toBe(session)
  })
})

describe('flat conversation and multiple emoji', () => {
  it('trims comments and deduplicates a submission retry', () => {
    const session = addComment(book(), '  Hello, readers!  ', 'request-1')
    expect(session.comments[0].body).toBe('Hello, readers!')
    expect(
      addComment(session, 'Hello, readers!', 'request-1').comments,
    ).toHaveLength(1)
    expect(() => addComment(session, ' ')).toThrow()
    expect(() => addComment(session, 'a'.repeat(5001))).toThrow()
  })
  it('allows several distinct emoji and toggles only the selected reaction', () => {
    let session = addComment(book(), 'Hello!', 'comment-1')
    session = toggleReaction(
      toggleReaction(session, 'comment-1', '👍'),
      'comment-1',
      '❤️',
    )
    expect(session.comments[0].reactions).toEqual({
      '👍': [SELF],
      '❤️': [SELF],
    })
    session.comments[0].reactions['👍'].push('other-reader')
    session = toggleReaction(session, 'comment-1', '👍')
    expect(session.comments[0].reactions).toEqual({
      '👍': ['other-reader'],
      '❤️': [SELF],
    })
    expect(() => toggleReaction(session, 'comment-1', '🚀')).toThrow()
  })
  it('keeps creation time and reactions when editing an owned comment', () => {
    const session = toggleReaction(
      addComment(book(), 'Original', 'c1'),
      'c1',
      '📚',
    )
    const edited = editComment(session, 'c1', 'Updated')
    expect(edited.comments[0]).toMatchObject({
      body: 'Updated',
      edited: true,
      createdAt: session.comments[0].createdAt,
      reactions: { '📚': [SELF] },
    })
    expect(deleteComment(edited, 'c1').comments).toHaveLength(0)
  })
  it('does not grant the creator controls over another member’s comments', () => {
    const session = seedWorkspace().sessions[0]
    expect(() =>
      editComment(session, session.comments[0].id, 'Changed'),
    ).toThrow()
    expect(() => deleteComment(session, session.comments[0].id)).toThrow()
  })
})

describe('local preview persistence', () => {
  it('round-trips sessions with progress, comments, and reactions', () => {
    const workspace = seedWorkspace()
    workspace.sessions[0] = toggleReaction(
      addComment(
        updateProgress(workspace.sessions[0], 9),
        'Saved',
        'saved-comment',
      ),
      'saved-comment',
      '❤️',
    )
    expect(parseWorkspace(JSON.stringify(workspace))).toEqual(workspace)
  })
  it.each([
    'not json',
    '{}',
    '{"version":2,"sessions":[]}',
    '{"version":1,"sessions":[{}]}',
  ])('rejects corrupt or incompatible saved data', (raw) => {
    expect(() => parseWorkspace(raw)).toThrow()
  })
  it('rejects nested corrupt data rather than crashing when rendering it', () => {
    const workspace = seedWorkspace()
    const corrupt = JSON.parse(JSON.stringify(workspace))
    corrupt.sessions[0].comments[0].reactions['❤️'] = 2
    expect(() => parseWorkspace(JSON.stringify(corrupt))).toThrow()
    corrupt.sessions[0] = { ...workspace.sessions[0], completed: 99999 }
    expect(() => parseWorkspace(JSON.stringify(corrupt))).toThrow()
  })
})
