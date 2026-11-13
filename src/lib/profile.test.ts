import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchOwnProfile,
  saveOwnDisplayName,
  validateDisplayName,
} from './profile'
const client = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), getSession: vi.fn(), updateUser: vi.fn() },
  from: vi.fn(),
}))
vi.mock('./supabase', () => ({
  supabase: client,
  supabaseUrl: 'https://bookclub-test.supabase.co',
  supabasePublishableKey: 'test-publishable-key',
}))
const id = '10000000-0000-4000-8000-000000000001'
const second = '10000000-0000-4000-8000-000000000002'
const user = { id, user_metadata: { display_name: 'Iney Fixture' } }
const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }
const fetcher = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetcher)
  client.auth.getUser.mockResolvedValue({ data: { user }, error: null })
  client.auth.getSession.mockResolvedValue({
    data: { session: { user, access_token: 'synthetic-token-A' } },
    error: null,
  })
  client.from.mockReturnValue(query)
  query.select.mockReturnValue(query)
  query.eq.mockReturnValue(query)
  query.maybeSingle.mockResolvedValue({
    data: { id, display_name: user.user_metadata.display_name },
    error: null,
    status: 200,
  })
  fetcher.mockResolvedValue(
    new Response(
      JSON.stringify({ ...user, user_metadata: { display_name: 'Iney New' } }),
      { status: 200 },
    ),
  )
})
describe('own-account profile isolation', () => {
  it('loads only the verified account UUID and canonical profile fields', async () => {
    expect(await fetchOwnProfile(id)).toEqual({
      id,
      displayName: 'Iney Fixture',
    })
    expect(client.from).toHaveBeenCalledExactlyOnceWith('profiles')
    expect(query.select).toHaveBeenCalledExactlyOnceWith('id,display_name')
    expect(query.eq).toHaveBeenCalledExactlyOnceWith('id', id)
  })
  it('rejects another requested account before any profile read/write', async () => {
    await expect(fetchOwnProfile(second)).rejects.toThrow('account changed')
    await expect(saveOwnDisplayName(second, 'Forged')).rejects.toThrow(
      'account changed',
    )
    expect(client.from).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('sends only display_name metadata using the verified captured identity token', async () => {
    expect((await saveOwnDisplayName(id, '  Iney New  ')).id).toBe(id)
    expect(client.auth.getUser).toHaveBeenCalledWith('synthetic-token-A')
    const [url, options] = fetcher.mock.calls[0]
    expect(url).toBe('https://bookclub-test.supabase.co/auth/v1/user')
    expect(options).toMatchObject({
      method: 'PUT',
      credentials: 'omit',
      headers: { Authorization: 'Bearer synthetic-token-A' },
    })
    expect(JSON.parse(String(options?.body))).toEqual({
      data: { display_name: 'Iney New' },
    })
    expect(client.from).not.toHaveBeenCalled()
    expect(client.auth.updateUser).not.toHaveBeenCalled()
  })
  it('never retargets the update when the shared session switches during identity verification', async () => {
    client.auth.getUser.mockImplementationOnce(async () => {
      client.auth.getSession.mockResolvedValue({
        data: {
          session: { user: { id: second }, access_token: 'synthetic-token-B' },
        },
        error: null,
      })
      return { data: { user }, error: null }
    })
    await saveOwnDisplayName(id, 'Iney New')
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: 'Bearer synthetic-token-A',
    })
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain(
      'synthetic-token-B',
    )
  })
  it.each(['', ' \n\t ', 'x'.repeat(51)])(
    'rejects invalid display names without any write',
    async (value) => {
      await expect(saveOwnDisplayName(id, value)).rejects.toThrow('1 and 50')
      expect(fetcher).not.toHaveBeenCalled()
    },
  )
  it('counts Unicode characters consistently with the profile trigger', () => {
    expect(validateDisplayName('📚'.repeat(50))).toHaveLength(100)
    expect(() => validateDisplayName('📚'.repeat(51))).toThrow()
  })
  it('rejects expired or mismatched server identities before sending an update', async () => {
    client.auth.getUser.mockResolvedValue({
      data: { user: { id: second } },
      error: null,
    })
    await expect(saveOwnDisplayName(id, 'Iney New')).rejects.toThrow(
      'account changed',
    )
    client.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    })
    await expect(saveOwnDisplayName(id, 'Iney New')).rejects.toThrow('expired')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('rejects a profile row belonging to another UUID instead of displaying it', async () => {
    query.maybeSingle.mockResolvedValue({
      data: { id: second, display_name: 'Someone else' },
      error: null,
      status: 200,
    })
    await expect(fetchOwnProfile(id)).rejects.toThrow('Could not load')
  })
  it('reports network, permission, and uncertain-response failures without logging tokens', async () => {
    fetcher.mockRejectedValueOnce(new TypeError('Network'))
    await expect(saveOwnDisplayName(id, 'Iney New')).rejects.toThrow(
      'may have been saved',
    )
    fetcher.mockResolvedValueOnce(new Response('{}', { status: 403 }))
    await expect(saveOwnDisplayName(id, 'Iney New')).rejects.toThrow(
      'sign-in expired',
    )
    fetcher.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: second,
          user_metadata: { display_name: 'Iney New' },
        }),
        { status: 200 },
      ),
    )
    await expect(saveOwnDisplayName(id, 'Iney New')).rejects.toThrow(
      'did not confirm',
    )
  })
})
