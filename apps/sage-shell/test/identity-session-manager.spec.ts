import { describe, expect, it, vi } from 'vitest'

import { createIdentitySessionManager } from '../src/main/authority/identity-session-manager.js'
import { createTokenVault, type TokenVault, type VaultSession } from '../src/main/authority/token-vault.js'

const NOW = 1_800_000_000
const iso = (seconds: number) => new Date(seconds * 1000).toISOString()
const SESSION: VaultSession = {
  accessToken: 'at-1',
  idToken: 'it-1',
  displayName: 'Alice',
  identityHandle: 'handle-1',
  issuer: 'https://issuer.example/oidc',
  authenticatedAt: iso(NOW - 100),
  expiresAt: iso(NOW + 3600),
  refreshToken: 'rt-1',
  verifiedClaims: { issuer: 'https://issuer.example/oidc', subject: 'subject-1', audience: ['client-1'], nonce: 'nonce-1' },
}

function signedIn(overrides: Partial<VaultSession> = {}): { vault: TokenVault; minted: () => number } {
  let refs = 0
  const vault = createTokenVault({ mintSessionRef: () => `session-ref-${String(++refs)}` })
  const flow = vault.beginPending()
  expect(vault.signIn(flow!, { ...SESSION, ...overrides })).toBe(true)
  return { vault, minted: () => refs }
}

function harness(options: { readonly session?: Partial<VaultSession>, readonly now?: () => number } = {}) {
  const { vault } = signedIn(options.session)
  const refresh = vi.fn()
  const invalidate = vi.fn()
  const manager = createIdentitySessionManager({
    vault,
    refresh,
    now: options.now ?? (() => NOW),
    invalidate,
  })
  return { vault, refresh, invalidate, manager }
}

describe('IdentitySessionManager (A3)', () => {
  it('does not refresh a session that is still inside its authorization window', async () => {
    const { refresh, manager } = harness()
    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes an expired session exactly once for concurrent callers and advances the sessionRef', async () => {
    let release!: (value: unknown) => void
    const pending = new Promise((resolve) => { release = resolve })
    const { vault, refresh, invalidate, manager } = harness({ now: () => NOW + 7200 })
    refresh.mockReturnValue(pending)
    const calls = Array.from({ length: 20 }, () => manager.ensureFresh())
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ refreshToken: 'rt-1' }))
    release({ ok: true, accessToken: 'at-2', expiresIn: 600, refreshToken: 'rt-2', idToken: 'it-2' })
    const outcomes = await Promise.all(calls)
    expect(outcomes).toEqual(Array.from({ length: 20 }, () => ({ state: 'fresh' })))
    expect(vault.sessionLease()?.sessionRef).toBe('session-ref-2')
    expect(vault.refreshMaterial()).toMatchObject({ refreshToken: 'rt-2', idToken: 'it-2', expiresAt: iso(NOW + 7800) })
    expect(invalidate).toHaveBeenCalledTimes(1)

    // The next call is inside the new window: no second refresh.
    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('clears the session and names the failure when no refresh token exists', async () => {
    const { vault, refresh, invalidate, manager } = harness({ session: { refreshToken: undefined }, now: () => NOW + 7200 })
    expect(await manager.ensureFresh()).toEqual({ state: 'signed-out', code: 'identity-refresh-unavailable' })
    expect(refresh).not.toHaveBeenCalled()
    expect(vault.status()).toBe('signed-out')
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(manager.lastFailure('matter-any')).toBe('identity-refresh-unavailable')
  })

  it('clears on a rejected grant and keeps the sticky failure until a new sign-in', async () => {
    const { vault, refresh, manager } = harness({ now: () => NOW + 7200 })
    refresh.mockResolvedValue({ ok: false, code: 'identity-refresh-rejected' })
    expect(await manager.ensureFresh()).toEqual({ state: 'signed-out', code: 'identity-refresh-rejected' })
    expect(vault.status()).toBe('signed-out')
    expect(manager.lastFailure('matter-any')).toBe('identity-refresh-rejected')
    expect(manager.lastFailure('another-matter')).toBe('identity-refresh-rejected')

    // A fresh sign-in clears the notice and serves the new window without a refresh.
    const flow = vault.beginPending()
    expect(vault.signIn(flow!, { ...SESSION, expiresAt: iso(NOW + 7200 + 3600) })).toBe(true)
    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(manager.lastFailure('matter-any')).toBeNull()
  })

  it('treats a logout during the refresh as superseded without a sticky failure', async () => {
    let release!: (value: unknown) => void
    const pending = new Promise((resolve) => { release = resolve })
    const { vault, refresh, invalidate, manager } = harness({ now: () => NOW + 7200 })
    refresh.mockReturnValue(pending)
    const call = manager.ensureFresh()
    vault.signOut()
    release({ ok: true, accessToken: 'at-2', expiresIn: 600 })
    expect(await call).toEqual({ state: 'signed-out', code: 'identity-refresh-superseded' })
    expect(vault.status()).toBe('signed-out')
    expect(manager.lastFailure('matter-any')).toBeNull()
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('rejects a refresh that resolves a different identity handle', async () => {
    const { vault, refresh, manager } = harness({ now: () => NOW + 7200 })
    refresh.mockResolvedValue({ ok: true, accessToken: 'at-2', expiresIn: 600, idToken: 'it-2', identityHandle: 'handle-other' })
    expect(await manager.ensureFresh()).toEqual({ state: 'signed-out', code: 'identity-refresh-rejected' })
    expect(vault.status()).toBe('signed-out')
    expect(manager.lastFailure('matter-any')).toBe('identity-refresh-rejected')
  })

  it('keeps the original id token when the refresh response omits one', async () => {
    const { vault, refresh, manager } = harness({ now: () => NOW + 7200 })
    refresh.mockResolvedValue({ ok: true, accessToken: 'at-2', expiresIn: 600 })
    expect(await manager.ensureFresh()).toEqual({ state: 'fresh' })
    expect(vault.refreshMaterial()).toMatchObject({ idToken: 'it-1', refreshToken: 'rt-1' })
    expect(vault.refreshMaterial()?.expiresAt).toBe(iso(NOW + 7800))
  })
})
