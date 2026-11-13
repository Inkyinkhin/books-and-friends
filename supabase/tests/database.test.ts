import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const alice = '00000000-0000-4000-8000-000000000001'
const bob = '00000000-0000-4000-8000-000000000002'
const chloe = '00000000-0000-4000-8000-000000000003'
let db: PGlite

// Only the Supabase-owned Auth boundary is stubbed. The migration, functions,
// privileges, triggers, constraints, and RLS all run in an actual PostgreSQL engine.
async function asUser<
  T extends Record<string, unknown> = Record<string, unknown>,
>(
  user: string | null,
  sql: string,
  params: unknown[] = [],
  role = 'authenticated',
) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    user ?? '',
  ])
  await db.exec(`set role ${role === 'anon' ? 'anon' : 'authenticated'}`)
  return db.query<T>(sql, params)
}

async function create(user = alice, visibility = 'public', chapters = 20) {
  const result = await asUser<{ id: string }>(
    user,
    "select public.create_reading_session('A Good Book', 'A. Reader', $1, $2) as id",
    [chapters, visibility],
  )
  return result.rows[0].id
}
async function join(id: string, user = bob, token: string | null = null) {
  return (
    await asUser<{ id: string | null }>(
      user,
      'select public.join_reading_session($1, $2) as id',
      [id, token],
    )
  ).rows[0].id
}
async function invitation(id: string, user = alice) {
  return (
    await asUser<{ token: string }>(
      user,
      'select public.get_session_invitation($1) as token',
      [id],
    )
  ).rows[0].token
}
async function comment(
  id: string,
  user = alice,
  body = 'A thoughtful observation.',
  request = crypto.randomUUID(),
) {
  return (
    await asUser<{ id: string }>(
      user,
      'select public.post_comment($1, $2, $3) as id',
      [id, body, request],
    )
  ).rows[0].id
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    insert into auth.users(id, raw_user_meta_data) values
      ('${alice}', '{"display_name":"Alice Reader"}'),
      ('${bob}', '{"display_name":"Bob Reader"}'),
      ('${chloe}', '{"display_name":"Chloe Reader"}');
  `)
  await db.exec(
    await readFile(
      new URL('../migrations/202611110001_initial_schema.sql', import.meta.url),
      'utf8',
    ),
  )
}, 30_000)

beforeEach(async () => {
  await db.exec(
    'reset role; truncate public.reading_sessions cascade; truncate bookclub_private.request_limits;',
  )
})
afterAll(async () => {
  await db?.close()
})

describe('Supabase migration and database access', () => {
  it('defines the exact creator and member profile foreign keys used by nested reads', async () => {
    const constraints = await db.query<{
      conname: string
      definition: string
    }>(`
      select conname, pg_get_constraintdef(oid) as definition
      from pg_constraint
      where contype = 'f' and (
        (conrelid = 'public.reading_sessions'::regclass and conname = 'reading_sessions_created_by_fkey')
        or (conrelid = 'public.session_memberships'::regclass and conname = 'session_memberships_user_id_fkey')
      ) and confrelid = 'public.profiles'::regclass
      order by conname
    `)
    expect(constraints.rows).toHaveLength(2)
    expect(constraints.rows[0].conname).toBe('reading_sessions_created_by_fkey')
    expect(constraints.rows[0].definition).toMatch(
      /FOREIGN KEY \(created_by\) REFERENCES (public\.)?profiles\(id\)/,
    )
    expect(constraints.rows[1].conname).toBe('session_memberships_user_id_fkey')
    expect(constraints.rows[1].definition).toMatch(
      /FOREIGN KEY \(user_id\) REFERENCES (public\.)?profiles\(id\)/,
    )
  })
  it('passes the setup verification query', async () => {
    const checks = await db.query<{ check_name: string; passed: boolean }>(
      await readFile(new URL('../verify_setup.sql', import.meta.url), 'utf8'),
    )
    expect(checks.rows).toHaveLength(10)
    expect(checks.rows.filter((check) => !check.passed)).toEqual([])
  })

  it('backfills existing profiles without exposing email or Auth records', async () => {
    const result = await asUser(alice, 'select * from public.profiles')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      id: alice,
      display_name: 'Alice Reader',
    })
    expect(result.rows[0]).not.toHaveProperty('email')
    await expect(
      asUser(alice, 'select * from auth.users'),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('creates profiles for new users and synchronizes display-name changes', async () => {
    const id = crypto.randomUUID()
    await db.query(
      'insert into auth.users(id, raw_user_meta_data) values ($1, \'{"display_name":"New Reader"}\')',
      [id],
    )
    expect(
      (
        await asUser(
          id,
          'select display_name from public.profiles where id = $1',
          [id],
        )
      ).rows[0].display_name,
    ).toBe('New Reader')
    await db.exec('reset role')
    await db.query(
      'update auth.users set raw_user_meta_data = \'{"display_name":"Updated Reader","role":"admin"}\' where id = $1',
      [id],
    )
    expect(
      (
        await asUser(
          id,
          'select display_name from public.profiles where id = $1',
          [id],
        )
      ).rows[0].display_name,
    ).toBe('Updated Reader')
    await expect(
      asUser(id, 'update public.profiles set display_name = $1 where id = $2', [
        'Forged',
        alice,
      ]),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('keeps identity and related records stable when only one account changes its display name', async () => {
    const owner = crypto.randomUUID(),
      member = crypto.randomUUID()
    await db.exec('reset role')
    await db.query(
      'insert into auth.users(id, raw_user_meta_data) values ($1, $2::jsonb), ($3, $4::jsonb)',
      [
        owner,
        JSON.stringify({ display_name: 'Profile A' }),
        member,
        JSON.stringify({ display_name: 'Profile B' }),
      ],
    )
    const id = await create(owner, 'private'),
      token = await invitation(id, owner)
    await join(id, member, token)
    const cid = await comment(id, owner, 'Authorship keeps its stable UUID')
    await asUser(owner, 'select public.update_reading_progress($1, 5)', [id])
    await db.exec('reset role')
    await db.query(
      'update auth.users set raw_user_meta_data = $2::jsonb where id = $1',
      [owner, JSON.stringify({ display_name: 'Profile A Updated' })],
    )
    expect(
      (
        await asUser(
          owner,
          'select id, display_name from public.profiles where id = $1',
          [owner],
        )
      ).rows,
    ).toEqual([{ id: owner, display_name: 'Profile A Updated' }])
    expect(
      (
        await asUser(
          member,
          'select id, display_name from public.profiles where id = $1',
          [member],
        )
      ).rows,
    ).toEqual([{ id: member, display_name: 'Profile B' }])
    expect(
      (
        await asUser(
          member,
          'select c.author_id, p.display_name from public.comments c join public.profiles p on p.id = c.author_id where c.id = $1',
          [cid],
        )
      ).rows,
    ).toEqual([{ author_id: owner, display_name: 'Profile A Updated' }])
    expect(
      (
        await asUser(
          owner,
          'select completed_chapters from public.session_memberships where session_id = $1 and user_id = $2',
          [id, owner],
        )
      ).rows[0].completed_chapters,
    ).toBe(5)
    expect(
      (
        await asUser(
          owner,
          'select created_by from public.reading_sessions where id = $1',
          [id],
        )
      ).rows[0].created_by,
    ).toBe(owner)
    await expect(
      asUser(
        owner,
        "update public.profiles set display_name = 'Forged' where id = $1",
        [member],
      ),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(
        owner,
        "update auth.users set raw_user_meta_data = '{}' where id = $1",
        [member],
      ),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('creates the book, creator membership, and private invitation together', async () => {
    const id = await create(alice, 'private')
    expect(
      (
        await asUser(
          alice,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows[0],
    ).toMatchObject({ user_id: alice, completed_chapters: 0 })
    expect(await invitation(id)).toMatch(/^[0-9a-f]{64}$/)
    await expect(
      asUser(alice, 'select * from bookclub_private.session_invitations'),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it.each([0, -1, 1001])(
    'rejects invalid chapter counts atomically: %s',
    async (chapters) => {
      await expect(create(alice, 'private', chapters)).rejects.toMatchObject({
        code: '22023',
      })
      await db.exec('reset role')
      expect(
        (await db.query('select * from public.reading_sessions')).rows,
      ).toHaveLength(0)
      expect(
        (await db.query('select * from public.session_memberships')).rows,
      ).toHaveLength(0)
      expect(
        (await db.query('select * from bookclub_private.session_invitations'))
          .rows,
      ).toHaveLength(0)
    },
  )

  it('does not expose data or application RPCs to anonymous users', async () => {
    await create()
    await expect(
      asUser(null, 'select * from public.reading_sessions', [], 'anon'),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(null, 'select public.list_reading_sessions()', [], 'anon'),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(null, 'select public.list_reading_sessions()'),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('exposes public metadata/counts while hiding participants, progress, comments, and reactions before joining', async () => {
    const id = await create(),
      cid = await comment(id)
    await asUser(alice, "select public.set_comment_reaction($1, '❤️', true)", [
      cid,
    ])
    expect(
      (
        await asUser(
          bob,
          'select * from public.reading_sessions where id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(1)
    const list = (
      await asUser(bob, 'select * from public.list_reading_sessions()')
    ).rows
    expect(list[0]).toMatchObject({
      id,
      creator_name: 'Alice Reader',
      participant_count: 1,
      is_joined: false,
      completed_chapters: null,
      comment_count: null,
    })
    for (const table of [
      'session_memberships',
      'comments',
      'comment_reactions',
    ]) {
      expect(
        (await asUser(bob, `select * from public.${table}`)).rows,
      ).toHaveLength(0)
    }
  })

  it('hides private metadata, creator profiles, and invitation credentials from outsiders', async () => {
    const id = await create(alice, 'private')
    expect(
      (
        await asUser(
          bob,
          'select * from public.reading_sessions where id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(0)
    expect(
      (
        await asUser(bob, 'select * from public.profiles where id = $1', [
          alice,
        ])
      ).rows,
    ).toHaveLength(0)
    expect(
      (await asUser(bob, 'select * from public.list_reading_sessions()')).rows,
    ).toHaveLength(0)
    await expect(invitation(id, bob)).rejects.toMatchObject({ code: '42501' })
    expect(await join(id, bob)).toBeNull()
    expect(await join(crypto.randomUUID(), bob)).toBeNull()
  })

  it('requires a valid invitation for private preview and joining, then permits any participant to share it', async () => {
    const id = await create(alice, 'private'),
      token = await invitation(id)
    expect(
      (await asUser(bob, "select * from public.preview_invitation('invalid')"))
        .rows,
    ).toHaveLength(0)
    expect(
      (
        await asUser(bob, 'select * from public.preview_invitation($1)', [
          token,
        ])
      ).rows[0],
    ).toMatchObject({ id, book_title: 'A Good Book', participant_count: 1 })
    expect(await join(id, bob, '0'.repeat(64))).toBeNull()
    expect(await join(id, bob, token)).toBe(id)
    expect(await invitation(id, bob)).toBe(token)
    expect(
      (
        await asUser(
          bob,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(2)
  })

  it('keeps invitation preview limited and permits sharing only while actively participating', async () => {
    const id = await create(alice, 'private')
    const token = await invitation(id)
    const preview = (
      await asUser(bob, 'select * from public.preview_invitation($1)', [token])
    ).rows[0]
    expect(Object.keys(preview).sort()).toEqual(
      [
        'id',
        'book_title',
        'book_author',
        'total_chapters',
        'visibility',
        'cover_style',
        'creator_name',
        'created_at',
        'participant_count',
      ].sort(),
    )
    expect(
      (
        await asUser(
          bob,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(0)
    expect(await join(id, bob, token)).toBe(id)
    expect(await join(id, bob, token)).toBe(id)
    expect(await invitation(id, bob)).toBe(token)
    await asUser(bob, 'select public.update_reading_progress($1, 7)', [id])
    await asUser(bob, 'select public.leave_reading_session($1)', [id])
    await expect(invitation(id, bob)).rejects.toMatchObject({ code: '42501' })
    expect(await join(id, bob)).toBeNull()
    expect(await join(id, bob, token)).toBe(id)
    expect(
      (await asUser(bob, "select * from public.list_reading_sessions('mine')"))
        .rows[0],
    ).toMatchObject({ id, completed_chapters: 7, participant_count: 2 })
    expect(
      (
        await asUser(
          bob,
          "select * from public.list_reading_sessions('public')",
        )
      ).rows,
    ).toHaveLength(0)
    await asUser(alice, 'select public.leave_reading_session($1)', [id])
    await expect(invitation(id, alice)).rejects.toMatchObject({ code: '42501' })
    expect(await invitation(id, bob)).toBe(token)
  })

  it('keeps public membership unique, hides content after leaving, and restores progress for creators and other members', async () => {
    const id = await create()
    for (const member of [alice, bob]) {
      await join(id, member)
      await join(id, member)
      await asUser(member, 'select public.update_reading_progress($1, 5)', [id])
      await asUser(member, 'select public.leave_reading_session($1)', [id])
      expect(
        (
          await asUser(
            member,
            "select * from public.list_reading_sessions('mine')",
          )
        ).rows,
      ).toHaveLength(0)
      expect(
        (await asUser(member, 'select * from public.list_reading_sessions()'))
          .rows[0],
      ).toMatchObject({ id, is_joined: false, completed_chapters: null })
      expect(
        (
          await asUser(
            member,
            'select * from public.session_memberships where session_id = $1',
            [id],
          )
        ).rows,
      ).toHaveLength(0)
      await expect(
        asUser(member, 'select public.update_reading_progress($1, 6)', [id]),
      ).rejects.toMatchObject({ code: '42501' })
      await join(id, member)
      await join(id, member)
      expect(
        (
          await asUser(
            member,
            "select * from public.list_reading_sessions('mine')",
          )
        ).rows[0],
      ).toMatchObject({ id, is_joined: true, completed_chapters: 5 })
    }
    expect(
      (
        await asUser(
          alice,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(2)
  })

  it('makes repeat joins safe and restores progress after leaving and rejoining', async () => {
    const id = await create(alice, 'private'),
      token = await invitation(id)
    await join(id, bob, token)
    await join(id, bob, token)
    await asUser(bob, 'select public.update_reading_progress($1, 5)', [id])
    await asUser(bob, 'select public.leave_reading_session($1)', [id])
    expect(
      (
        await asUser(
          bob,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(0)
    await expect(
      asUser(bob, 'select public.update_reading_progress($1, 6)', [id]),
    ).rejects.toMatchObject({ code: '42501' })
    expect(await join(id, bob)).toBeNull()
    await join(id, bob, token)
    expect(
      (
        await asUser(
          bob,
          'select * from public.session_memberships where session_id = $1 and user_id = $2',
          [id, bob],
        )
      ).rows[0].completed_chapters,
    ).toBe(5)
    expect(
      (
        await asUser(
          bob,
          'select * from public.session_memberships where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(2)
  })

  it('accepts bounds and downward corrections, rejects out-of-range progress, and changes only the caller', async () => {
    const id = await create()
    await join(id)
    for (const chapters of [5, 20, 0]) {
      await asUser(bob, 'select public.update_reading_progress($1, $2)', [
        id,
        chapters,
      ])
      expect(
        (
          await asUser(
            bob,
            'select completed_chapters from public.session_memberships where session_id = $1 and user_id = $2',
            [id, bob],
          )
        ).rows[0].completed_chapters,
      ).toBe(chapters)
    }
    for (const chapters of [-1, 21, null]) {
      await expect(
        asUser(bob, 'select public.update_reading_progress($1, $2)', [
          id,
          chapters,
        ]),
      ).rejects.toMatchObject({ code: '22023' })
    }
    expect(
      (
        await asUser(
          bob,
          'select completed_chapters from public.session_memberships where session_id = $1 and user_id = $2',
          [id, alice],
        )
      ).rows[0].completed_chapters,
    ).toBe(0)
    await expect(
      asUser(
        bob,
        'update public.session_memberships set completed_chapters = 5 where user_id = $1',
        [alice],
      ),
    ).rejects.toMatchObject({ code: '42501' })
    await db.exec('reset role')
    await expect(
      db.query(
        'update public.session_memberships set completed_chapters = 21 where session_id = $1',
        [id],
      ),
    ).rejects.toMatchObject({ code: '23514' })
  })

  it('enforces member-only discussion and deduplicates retries without silently accepting a different payload', async () => {
    const id = await create(),
      request = crypto.randomUUID()
    await expect(comment(id, bob)).rejects.toMatchObject({ code: '42501' })
    await join(id)
    const cid = await comment(id, bob, 'Hello readers', request)
    expect(await comment(id, bob, 'Hello readers', request)).toBe(cid)
    await expect(
      comment(id, bob, 'Different body', request),
    ).rejects.toMatchObject({ code: '22023' })
    expect(
      (
        await asUser(
          bob,
          'select * from public.comments where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(1)
    await expect(comment(id, bob, ' ')).rejects.toMatchObject({ code: '22023' })
    await expect(comment(id, bob, 'a'.repeat(5001))).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('reads and mutates a private flat discussion with own-only controls, stable timestamps, and member-only visibility', async () => {
    const id = await create(alice, 'private'),
      token = await invitation(id)
    const first = await comment(id, alice, 'A first thought')
    expect(
      (
        await asUser(
          bob,
          'select * from public.comments where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(0)
    await join(id, bob, token)
    const second = await comment(id, bob, 'Another thought')
    const original = (
      await asUser(bob, 'select * from public.comments where id = $1', [second])
    ).rows[0]
    await asUser(bob, 'select public.edit_comment($1, $2)', [
      second,
      'Revised thought',
    ])
    const edited = (
      await asUser(bob, 'select * from public.comments where id = $1', [second])
    ).rows[0]
    expect(edited.body).toBe('Revised thought')
    expect(edited.created_at).toEqual(original.created_at)
    expect(
      new Date(String(edited.updated_at)).getTime(),
    ).toBeGreaterThanOrEqual(new Date(String(original.updated_at)).getTime())
    await expect(
      asUser(alice, 'select public.edit_comment($1, $2)', [second, 'Not mine']),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(alice, 'select public.delete_comment($1)', [second]),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser(alice, 'select public.leave_reading_session($1)', [id])
    expect(
      (
        await asUser(
          alice,
          'select * from public.comments where session_id = $1',
          [id],
        )
      ).rows,
    ).toHaveLength(0)
    await expect(comment(id, alice)).rejects.toMatchObject({ code: '42501' })
    expect(
      (
        await asUser(
          bob,
          'select c.body, p.display_name from public.comments c left join public.profiles p on p.id = c.author_id where c.id = $1',
          [first],
        )
      ).rows[0],
    ).toMatchObject({ body: 'A first thought', display_name: 'Alice Reader' })
    await asUser(bob, 'select public.delete_comment($1)', [second])
    expect(
      (
        await asUser(
          bob,
          'select id from public.comments where session_id = $1 order by created_at, id',
          [id],
        )
      ).rows,
    ).toEqual([{ id: first }])
    expect(
      (
        await db.query(
          "select conname from pg_constraint where conrelid = 'public.comments'::regclass and confrelid = 'public.profiles'::regclass",
        )
      ).rows,
    ).toEqual([{ conname: 'comments_author_id_fkey' }])
  })

  it('gives the creator no power to edit settings, memberships, or another member’s comment', async () => {
    const id = await create()
    await join(id)
    const cid = await comment(id, bob)
    await expect(
      asUser(alice, 'select public.edit_comment($1, $2)', [
        cid,
        'Host overwrite',
      ]),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(alice, 'select public.delete_comment($1)', [cid]),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(
        alice,
        "update public.reading_sessions set visibility = 'private' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      asUser(
        alice,
        'delete from public.session_memberships where session_id = $1 and user_id = $2',
        [id, bob],
      ),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser(bob, "select public.edit_comment($1, 'My edited thought')", [
      cid,
    ])
    expect(
      (
        await asUser(bob, 'select body from public.comments where id = $1', [
          cid,
        ])
      ).rows[0].body,
    ).toBe('My edited thought')
  })

  it('supports distinct emoji, idempotent reaction state, and independent reactions from other readers', async () => {
    const id = await create(),
      cid = await comment(id)
    await join(id)
    for (const emoji of ['👍', '❤️', '👍'])
      await asUser(bob, 'select public.set_comment_reaction($1, $2, true)', [
        cid,
        emoji,
      ])
    await asUser(alice, "select public.set_comment_reaction($1, '👍', true)", [
      cid,
    ])
    await asUser(bob, "select public.set_comment_reaction($1, '👍', false)", [
      cid,
    ])
    const reactions = (
      await asUser(
        bob,
        'select user_id, emoji from public.comment_reactions where comment_id = $1 order by user_id',
        [cid],
      )
    ).rows
    expect(reactions).toEqual([
      { user_id: alice, emoji: '👍' },
      { user_id: bob, emoji: '❤️' },
    ])
    await expect(
      asUser(bob, "select public.set_comment_reaction($1, '🚀', true)", [cid]),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      asUser(chloe, "select public.set_comment_reaction($1, '❤️', true)", [
        cid,
      ]),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('restricts private reaction reads and writes to active members without changing comment content', async () => {
    const id = await create(alice, 'private'),
      cid = await comment(id)
    await join(id, bob, await invitation(id))
    const before = (
      await asUser(
        alice,
        'select body, updated_at from public.comments where id = $1',
        [cid],
      )
    ).rows
    await asUser(alice, "select public.set_comment_reaction($1, '👍', true)", [
      cid,
    ])
    await asUser(bob, "select public.set_comment_reaction($1, '👍', true)", [
      cid,
    ])
    const read = () =>
      'select user_id, emoji from public.comment_reactions where comment_id = $1 order by user_id'
    const saved = (await asUser(alice, read(), [cid])).rows
    expect(saved).toHaveLength(2)
    expect((await asUser(bob, read(), [cid])).rows).toEqual(saved)
    expect((await asUser(chloe, read(), [cid])).rows).toEqual([])
    await expect(
      asUser(chloe, "select public.set_comment_reaction($1, '❤️', true)", [
        cid,
      ]),
    ).rejects.toMatchObject({ code: '42501' })
    await asUser(bob, 'select public.leave_reading_session($1)', [id])
    expect((await asUser(bob, read(), [cid])).rows).toEqual([])
    await expect(
      asUser(bob, "select public.set_comment_reaction($1, '👍', false)", [cid]),
    ).rejects.toMatchObject({ code: '42501' })
    expect((await asUser(alice, read(), [cid])).rows).toEqual(saved)
    expect(
      (
        await asUser(
          alice,
          'select body, updated_at from public.comments where id = $1',
          [cid],
        )
      ).rows,
    ).toEqual(before)
  })

  it('preserves contributions after leaving, but removes their author’s session access', async () => {
    const id = await create()
    await join(id)
    const cid = await comment(id, bob)
    await asUser(bob, "select public.set_comment_reaction($1, '❤️', true)", [
      cid,
    ])
    await asUser(bob, 'select public.leave_reading_session($1)', [id])
    expect(
      (await asUser(bob, 'select * from public.comments')).rows,
    ).toHaveLength(0)
    expect(
      (
        await asUser(alice, 'select * from public.comments where id = $1', [
          cid,
        ])
      ).rows,
    ).toHaveLength(1)
    expect(
      (
        await asUser(
          alice,
          'select * from public.comment_reactions where comment_id = $1',
          [cid],
        )
      ).rows,
    ).toHaveLength(1)
    expect(
      (
        await asUser(alice, 'select * from public.profiles where id = $1', [
          bob,
        ])
      ).rows,
    ).toHaveLength(1)
  })

  it('deletes reactions when their comment is deleted', async () => {
    const id = await create(),
      cid = await comment(id)
    await asUser(alice, "select public.set_comment_reaction($1, '❤️', true)", [
      cid,
    ])
    await asUser(alice, 'select public.delete_comment($1)', [cid])
    expect(
      (await asUser(alice, 'select * from public.comment_reactions')).rows,
    ).toHaveLength(0)
  })

  it('paginates public sessions with a stable cursor and lists only active own sessions', async () => {
    const first = await create(),
      second = await create(),
      third = await create(alice, 'private')
    const page = (
      await asUser(
        alice,
        "select * from public.list_reading_sessions('public', 1)",
      )
    ).rows
    const next = (
      await asUser(
        alice,
        "select * from public.list_reading_sessions('public', 1, $1, $2)",
        [page[0].created_at, page[0].id],
      )
    ).rows
    expect(new Set([page[0].id, next[0].id])).toEqual(new Set([first, second]))
    expect(
      (
        await asUser(
          alice,
          "select * from public.list_reading_sessions('mine')",
        )
      ).rows,
    ).toHaveLength(3)
    await asUser(alice, 'select public.leave_reading_session($1)', [third])
    expect(
      (
        await asUser(
          alice,
          "select * from public.list_reading_sessions('mine')",
        )
      ).rows,
    ).toHaveLength(2)
    await expect(
      asUser(
        alice,
        "select * from public.list_reading_sessions('public', 1000)",
      ),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('limits invalid invitation attempts without exposing whether a private session exists', async () => {
    for (let index = 0; index < 60; index++) {
      expect(
        (
          await asUser(
            bob,
            "select * from public.preview_invitation('invalid')",
          )
        ).rows,
      ).toHaveLength(0)
    }
    await expect(
      asUser(bob, "select * from public.preview_invitation('invalid')"),
    ).rejects.toMatchObject({ code: 'P0001' })
  })
})
