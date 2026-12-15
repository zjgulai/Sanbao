import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { createOidcAdapter } from '../src/main/authority/oidc-adapter.js'
import { OIDC_CLIENT_ID, OIDC_ISSUER, OIDC_RESOURCE, TEST_OIDC_CONFIG } from './fixtures/oidc-config.js'

const NOW = 1_800_000_000
const b64u = (b: Buffer) => b.toString('base64url')

interface Idp {
  readonly jwks: unknown
  idToken(claims: Record<string, unknown>, key?: KeyObject): string
}

function fakeIdp(): Idp {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' })
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>
  const kid = 'mock-es384'
  return {
    jwks: { keys: [{ ...jwk, kid, use: 'sig' }] },
    accessToken(claims) {
      const header = b64u(Buffer.from(JSON.stringify({ alg: 'ES384', kid })))
      const payload = b64u(Buffer.from(JSON.stringify({ aud: OIDC_RESOURCE, iss: OIDC_ISSUER, exp: NOW + 3600, iat: NOW, ...claims })))
      const sig = createSign('SHA384').update(Buffer.from(`${header}.${payload}`)).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
      return `${header}.${payload}.${b64u(sig)}`
    },
    idToken(claims, key = privateKey) {
      const header = b64u(Buffer.from(JSON.stringify({ alg: 'ES384', kid })))
      const payload = b64u(Buffer.from(JSON.stringify({ aud: OIDC_CLIENT_ID, iss: OIDC_ISSUER, exp: NOW + 3600, iat: NOW, ...claims })))
      const sig = createSign('SHA384').update(Buffer.from(`${header}.${payload}`)).sign({ key, dsaEncoding: 'ieee-p1363' })
      return `${header}.${payload}.${b64u(sig)}`
    },
  }
}

const PREVIOUS = {
  subject: 'subject-1',
  audience: [OIDC_CLIENT_ID],
  authenticatedAt: NOW - 1000,
  nonce: 'nonce-1',
} as const

function makeAdapter(idp: Idp, token: (body: URLSearchParams) => Response, config = TEST_OIDC_CONFIG) {
  const requests: Array<{ url: string, body: URLSearchParams }> = []
  const adapter = createOidcAdapter({
    config,
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url)
      if (u.includes('.well-known/openid-configuration')) {
        return Response.json({
          issuer: OIDC_ISSUER,
          authorization_endpoint: `${OIDC_ISSUER}/auth`,
          token_endpoint: `${OIDC_ISSUER}/token`,
          jwks_uri: `${OIDC_ISSUER}/jwks`,
        })
      }
      if (u.includes('/jwks')) return Response.json(idp.jwks)
      if (u.includes('/token')) {
        const body = new URLSearchParams(String(init?.body ?? ''))
        requests.push({ url: u, body })
        return token(body)
      }
      return new Response(null, { status: 404 })
    }) as typeof fetch,
    openExternal: async () => undefined,
    now: () => NOW,
    listen: async () => undefined,
    closeListen: async () => undefined,
    randomBytes: (n: number) => Buffer.alloc(n, 7),
    resolveIdentity: ({ subject }) => ({ identityHandle: `handle:${subject}` }),
  })
  return { adapter, requests }
}

const material = (overrides: Record<string, unknown> = {}) => ({
  accessToken: 'old-at',
  idToken: 'old-it',
  refreshToken: 'rt-1',
  verifiedClaims: PREVIOUS,
  expiresAt: new Date((NOW - 1) * 1000).toISOString(),
  ...overrides,
})

describe('OIDC refresh (A3)', () => {
  it('posts grant_type, refresh_token, client_id and resource to the verified token endpoint', async () => {
    const idp = fakeIdp()
    const accessToken = idp.accessToken({ sub: 'subject-1' })
    const { adapter, requests } = makeAdapter(idp, () => Response.json({ access_token: accessToken, expires_in: 3600 }))
    const outcome = await adapter.refreshSession(material())
    expect(outcome).toMatchObject({ ok: true, accessToken, expiresIn: 3600 })
    expect(outcome).not.toHaveProperty('refreshToken')
    expect(outcome).not.toHaveProperty('idToken')
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe(`${OIDC_ISSUER}/token`)
    expect([...requests[0]!.body.entries()]).toEqual([
      ['grant_type', 'refresh_token'],
      ['refresh_token', 'rt-1'],
      ['client_id', OIDC_CLIENT_ID],
      ['resource', OIDC_RESOURCE],
    ])
  })

  it('rejects a refreshed access token missing the requested resource scope', async () => {
    const idp = fakeIdp()
    const config = { ...TEST_OIDC_CONFIG, scopes: 'openid profile offline_access desktop.commerce.read' }
    const missing = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1', scope: 'openid profile offline_access' }),
      expires_in: 3600,
    }), config)
    expect(await missing.adapter.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-rejected' })
    const granted = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1', scope: 'openid profile offline_access desktop.commerce.read' }),
      expires_in: 3600,
    }), config)
    expect(await granted.adapter.refreshSession(material())).toMatchObject({ ok: true })
  })

  it('keeps desktop.store optional during refresh', async () => {
    const idp = fakeIdp()
    const config = { ...TEST_OIDC_CONFIG, scopes: 'openid profile offline_access desktop.commerce.read desktop.store' }
    const commerceOnly = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1', scope: 'openid profile offline_access desktop.commerce.read' }),
      expires_in: 3600,
    }), config)
    expect(await commerceOnly.adapter.refreshSession(material())).toMatchObject({ ok: true })
    const storeGranted = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1', scope: 'openid profile offline_access desktop.commerce.read desktop.store' }),
      expires_in: 3600,
    }), config)
    expect(await storeGranted.adapter.refreshSession(material())).toMatchObject({ ok: true })
  })

  it('rotates the refresh token when returned and keeps it when omitted', async () => {
    const idp = fakeIdp()
    const rotated = makeAdapter(idp, () => Response.json({ access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600, refresh_token: 'rt-2' }))
    expect((await rotated.adapter.refreshSession(material())).ok).toBe(true)
    expect(await rotated.adapter.refreshSession(material())).toMatchObject({ ok: true, refreshToken: 'rt-2' })
    const kept = makeAdapter(idp, () => Response.json({ access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600 }))
    const keptOutcome = await kept.adapter.refreshSession(material())
    expect(keptOutcome).toMatchObject({ ok: true })
    expect(keptOutcome).not.toHaveProperty('refreshToken')
  })

  it('rejects a malformed rotation or response instead of half-applying it', async () => {
    const idp = fakeIdp()
    for (const response of [
      Response.json({ access_token: '', expires_in: 600 }),
      Response.json({ access_token: 'at-2', expires_in: 0 }),
      Response.json({ access_token: 'at-2', expires_in: 1.5 }),
      Response.json({ access_token: 'at-2', expires_in: 'soon' }),
      Response.json({ expires_in: 600 }),
      Response.json({ access_token: 'at-2', expires_in: 600, refresh_token: '' }),
      Response.json({ access_token: 'at-2', expires_in: 600, refresh_token: 7 }),
      new Response('not-json', { status: 200 }),
      new Response('nope', { status: 500 }),
    ]) {
      const { adapter } = makeAdapter(idp, () => response.clone())
      expect(await adapter.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-rejected' })
    }
  })

  it('accepts a refresh id_token only when it is continuous with the original authentication', async () => {
    const idp = fakeIdp()
    const good = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600,
      id_token: idp.idToken({ sub: 'subject-1', auth_time: NOW - 1000 }),
    }))
    expect(await good.adapter.refreshSession(material())).toMatchObject({ ok: true, idToken: expect.any(String) })

    // OIDC §12.2: nonce SHOULD NOT be present; absence is fine, a different value is not.
    const noNonce = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600,
      id_token: idp.idToken({ sub: 'subject-1', auth_time: NOW - 1000 }),
    }))
    expect((await noNonce.adapter.refreshSession(material())).ok).toBe(true)
    const wrongNonce = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600,
      id_token: idp.idToken({ sub: 'subject-1', auth_time: NOW - 1000, nonce: 'other' }),
    }))
    expect(await wrongNonce.adapter.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-rejected' })

    for (const claims of [
      { sub: 'subject-2', auth_time: NOW - 1000 },
      { sub: 'subject-1', auth_time: NOW - 999 },
      { sub: 'subject-1', auth_time: NOW - 1000, aud: 'other-client' },
      { sub: 'subject-1', auth_time: NOW - 1000, exp: NOW - 3600 },
    ]) {
      const { adapter } = makeAdapter(idp, () => Response.json({ access_token: idp.accessToken({ sub: 'subject-1' }), expires_in: 600, id_token: idp.idToken(claims) }))
      expect(await adapter.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-rejected' })
    }
  })

  it('rejects a refreshed access token with the wrong audience', async () => {
    const idp = fakeIdp()
    const { adapter } = makeAdapter(idp, () => Response.json({
      access_token: idp.accessToken({ sub: 'subject-1', aud: 'https://other.test' }),
      expires_in: 600,
    }))
    expect(await adapter.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-rejected' })
  })

  it('names an unreachable provider separately from a rejected grant', async () => {
    const idp = fakeIdp()
    const unreachable = createOidcAdapter({
      config: TEST_OIDC_CONFIG,
      fetchImpl: (async () => { throw new Error('offline') }) as typeof fetch,
      openExternal: async () => undefined,
      now: () => NOW,
      listen: async () => undefined,
      closeListen: async () => undefined,
      randomBytes: (n: number) => Buffer.alloc(n, 7),
      resolveIdentity: ({ subject }) => ({ identityHandle: `handle:${subject}` }),
    })
    expect(await unreachable.refreshSession(material())).toEqual({ ok: false, code: 'identity-refresh-unavailable' })
    expect(await unreachable.refreshSession(material({ refreshToken: null })))
      .toEqual({ ok: false, code: 'identity-refresh-unavailable' })
  })
})
