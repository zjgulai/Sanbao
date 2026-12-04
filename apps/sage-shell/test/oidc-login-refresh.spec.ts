import { createSign, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createIdentitySessionManager } from '../src/main/authority/identity-session-manager.js'
import { createOidcAdapter, type OidcAdapterDeps } from '../src/main/authority/oidc-adapter.js'
import { OIDC_CLIENT_ID, OIDC_ISSUER, OIDC_RESOURCE, TEST_OIDC_CONFIG } from './fixtures/oidc-config.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'

const NOW = 1_800_000_000
const STATE = Buffer.alloc(32, 7).toString('base64url')
const NONCE = Buffer.alloc(32, 8).toString('base64url')
const b64u = (b: Buffer) => b.toString('base64url')

function makeIdp() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' })
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>
  const kid = 'mock-es384'
  return {
    discovery: {
      issuer: OIDC_ISSUER,
      authorization_endpoint: `${OIDC_ISSUER}/auth`,
      token_endpoint: `${OIDC_ISSUER}/token`,
      jwks_uri: `${OIDC_ISSUER}/jwks`,
    },
    jwks: { keys: [{ ...jwk, kid, use: 'sig' }] },
    accessToken(claims: Record<string, unknown>): string {
      const header = b64u(Buffer.from(JSON.stringify({ alg: 'ES384', kid })))
      const payload = b64u(Buffer.from(JSON.stringify({ aud: OIDC_RESOURCE, iss: OIDC_ISSUER, exp: NOW + 3600, iat: NOW, ...claims })))
      const sig = createSign('SHA384').update(Buffer.from(`${header}.${payload}`)).sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
      return `${header}.${payload}.${b64u(sig)}`
    },
    idToken(claims: Record<string, unknown>): string {
      const header = b64u(Buffer.from(JSON.stringify({ alg: 'ES384', kid })))
      const payload = b64u(
        Buffer.from(
          JSON.stringify({
            aud: OIDC_CLIENT_ID,
            iss: OIDC_ISSUER,
            nonce: NONCE,
            exp: NOW + 3600,
            iat: NOW,
            ...claims,
          }),
        ),
      )
      const sig = createSign('SHA384')
        .update(Buffer.from(`${header}.${payload}`))
        .sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
      return `${header}.${payload}.${b64u(sig)}`
    },
  }
}

describe('OIDC login -> expiry -> ensureFresh end-to-end (B3-7 / B3-8)', () => {
  it('persists refreshToken and verifiedClaims on login (without iat) and refreshes end-to-end when now passes exp', async () => {
    const idp = makeIdp()
    let currentNow = NOW
    let refs = 0
    let drawn = 0
    let pendingCallback: (() => void) | undefined
    let refreshedAccessToken = ''
    const grants: Array<{ grantType: string | null; refreshToken: string | null }> = []

    const vault = createTokenVault({ mintSessionRef: () => `session-ref-${String(++refs)}` })
    const deps: OidcAdapterDeps = {
      config: TEST_OIDC_CONFIG,
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('.well-known/openid-configuration')) return Response.json(idp.discovery)
        if (u.includes('/jwks')) return Response.json(idp.jwks)
        if (u.includes('/token')) {
          const body = new URLSearchParams(String(init?.body ?? ''))
          const grantType = body.get('grant_type')
          grants.push({ grantType, refreshToken: body.get('refresh_token') })
          if (grantType === 'authorization_code') {
            return Response.json({
              access_token: idp.accessToken({ sub: 'user-e2e-1', iat: currentNow, exp: currentNow + 3600 }),
              refresh_token: 'rt-1',
              id_token: idp.idToken({
                sub: 'user-e2e-1',
                name: 'Alice',
                auth_time: NOW - 100,
              }),
            })
          }
          if (grantType === 'refresh_token') {
            refreshedAccessToken = idp.accessToken({ sub: 'user-e2e-1', iat: currentNow, exp: currentNow + 3600 })
            return Response.json({
              access_token: refreshedAccessToken,
              refresh_token: 'rt-2',
              expires_in: 3600,
              id_token: idp.idToken({
                sub: 'user-e2e-1',
                name: 'Alice',
                auth_time: NOW - 100,
                iat: currentNow,
                exp: currentNow + 3600,
              }),
            })
          }
        }
        return new Response(null, { status: 404 })
      }) as typeof fetch,
      openExternal: async () => undefined,
      now: () => currentNow,
      listen: (async (port: number, handler: (req: import('node:http').IncomingMessage) => void) => {
        pendingCallback = () => {
          const req = {
            url: `/callback?${new URLSearchParams({ state: STATE, code: 'auth-code-1' }).toString()}`,
          } as import('node:http').IncomingMessage
          void port
          handler(req)
        }
      }) as OidcAdapterDeps['listen'],
      closeListen: async () => undefined,
      resolveIdentity: ({ subject }) => ({ identityHandle: `handle:${subject}` }),
      randomBytes: ((n: number) => {
        if (n === 32) {
          drawn += 1
          return Buffer.alloc(32, drawn === 1 ? 7 : 8)
        }
        if (n === 48) return Buffer.alloc(48, 9)
        return Buffer.alloc(n, 7)
      }) as (n: number) => Buffer,
      loginTimeoutMs: 60_000,
    }

    const adapter = createOidcAdapter(deps)
    const loginPromise = adapter.startLogin(vault)
    for (let i = 0; i < 200 && pendingCallback === undefined; i += 1) {
      await new Promise((r) => { setTimeout(r, 1) })
    }
    pendingCallback?.()
    const loginOutcome = await loginPromise
    expect(loginOutcome).toEqual({ ok: true, displayName: 'Alice' })

    const initialMaterial = vault.refreshMaterial()
    expect(initialMaterial?.refreshToken).toBe('rt-1')
    expect(initialMaterial?.verifiedClaims).toEqual({
      issuer: OIDC_ISSUER,
      subject: 'user-e2e-1',
      audience: [OIDC_CLIENT_ID],
      authenticatedAt: NOW - 100,
      nonce: NONCE,
    })
    expect(initialMaterial?.verifiedClaims).not.toHaveProperty('iat')
    expect(JSON.stringify(vault.snapshot())).not.toContain('rt-1')

    const invalidate = vi.fn()
    const manager = createIdentitySessionManager({
      vault,
      refresh: (m) => adapter.refreshSession(m),
      now: () => currentNow,
      invalidate,
    })

    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(grants).toEqual([{ grantType: 'authorization_code', refreshToken: null }])

    currentNow = NOW + 7200
    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(grants).toEqual([
      { grantType: 'authorization_code', refreshToken: null },
      { grantType: 'refresh_token', refreshToken: 'rt-1' },
    ])
    expect(vault.refreshMaterial()).toMatchObject({
      accessToken: refreshedAccessToken,
      refreshToken: 'rt-2',
    })
    expect(vault.sessionLease()?.sessionRef).toBe('session-ref-2')
    expect(invalidate).toHaveBeenCalledTimes(1)
  })
})
