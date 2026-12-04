import { describe, expect, it } from 'vitest'
import { createOidcAdapter } from '../src/main/authority/oidc-adapter.js'
import { TEST_OIDC_CONFIG } from './fixtures/oidc-config.js'

function adapter(fetchImpl: typeof fetch) {
  return createOidcAdapter({
    config: TEST_OIDC_CONFIG,
    fetchImpl,
    openExternal: async () => undefined,
    now: () => 1_800_000_000,
    listen: async () => undefined,
    closeListen: async () => undefined,
    randomBytes: (n: number) => Buffer.alloc(n, 7),
    resolveIdentity: () => ({ identityHandle: 'h' }),
  })
}

describe('refresh-token revocation', () => {
  it('posts the refresh token, hint and public client id to the verified endpoint', async () => {
    const calls: Array<{ url: string; body: URLSearchParams }> = []
    const result = await adapter((async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: new URLSearchParams(String(init?.body ?? '')) })
      return new Response(null, { status: 204 })
    }) as typeof fetch).revokeRefreshToken('rt-1')
    expect(result).toEqual({ ok: true })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(TEST_OIDC_CONFIG.revocationEndpoint)
    expect([...calls[0]!.body.entries()]).toEqual([
      ['token', 'rt-1'],
      ['token_type_hint', 'refresh_token'],
      ['client_id', TEST_OIDC_CONFIG.clientId],
    ])
  })

  it('reports a refused grant without throwing', async () => {
    const result = await adapter((async () => new Response(null, { status: 400 })) as typeof fetch).revokeRefreshToken('rt-1')
    expect(result).toEqual({ ok: false, code: 'revocation-failed' })
  })

  it('reports an unreachable endpoint without throwing', async () => {
    const result = await adapter((async () => { throw new Error('offline') }) as typeof fetch).revokeRefreshToken('rt-1')
    expect(result).toEqual({ ok: false, code: 'revocation-unavailable' })
  })

  it('does not call the endpoint when there is no token', async () => {
    let called = false
    const result = await adapter((async () => { called = true; return new Response(null, { status: 204 }) }) as typeof fetch)
      .revokeRefreshToken('')
    expect(result).toEqual({ ok: true })
    expect(called).toBe(false)
  })
})
