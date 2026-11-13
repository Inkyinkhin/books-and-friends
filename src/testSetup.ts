import { beforeEach, vi } from 'vitest'

// No test should make an accidental real cover/API request. Lookup tests provide
// explicit responses; Supabase integration tests use their own mocked clients.
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
})
