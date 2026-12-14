import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { createIdentitySessionManager } from '../src/main/authority/identity-session-manager.js'
import {
  enterOfflineSovereignSession,
  isOfflineSovereignSession,
  OFFLINE_SOVEREIGN_DISPLAY_NAME,
  OFFLINE_SOVEREIGN_ISSUER,
  offlineSovereignFacts,
} from '../src/main/authority/offline-sovereignty.js'
import { createTokenVault, type TokenVault, type VaultSession } from '../src/main/authority/token-vault.js'
import { authoritySessionVaultPath, createPersistentTokenVault } from '../src/main/authority/token-vault-persistence.js'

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
  verifiedClaims: { issuer: 'https://issuer.example/oidc', subject: 'subject-1', audience: ['client-1'] },
}

function signedInVault(): { vault: TokenVault; refs: () => number } {
  let refs = 0
  const vault = createTokenVault({ mintSessionRef: () => `session-ref-${String(++refs)}` })
  const flow = vault.beginPending()
  expect(vault.signIn(flow!, SESSION)).toBe(true)
  return { vault, refs: () => refs }
}

describe('ADR-0670 T1 offline local sovereign session', () => {
  it('seeds a clearly named memory-only local session with no token, refresh token or claims', () => {
    const { vault } = signedInVault()
    const ref = enterOfflineSovereignSession(vault, new Date(NOW * 1000))
    expect(ref).toBeTruthy()
    expect(vault.status()).toBe('signed-in')
    const session = vault.identitySession()
    expect(session?.issuer).toBe(OFFLINE_SOVEREIGN_ISSUER)
    expect(isOfflineSovereignSession(session)).toBe(true)
    expect(ref).toBe(session?.sessionRef)
    expect(vault.snapshot().displayName).toBe(OFFLINE_SOVEREIGN_DISPLAY_NAME)
    const material = vault.refreshMaterial()
    expect(material).toMatchObject({ accessToken: '', idToken: '', refreshToken: null, verifiedClaims: null })
    expect(offlineSovereignFacts(new Date(NOW * 1000))).toMatchObject({ issuer: OFFLINE_SOVEREIGN_ISSUER })
  })

  it('never seals the offline session to the persistent vault file', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-offline-vault-'))
    try {
      const cipher = {
        isEncryptionAvailable: () => true,
        encryptString: (plain: string) => Buffer.from(`enc:${plain}`, 'utf8'),
        decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/u, ''),
      }
      const persistent = createPersistentTokenVault({
        sageRoot: root,
        cipher,
        resolveIdentity: () => ({ identityHandle: 'handle-1' }),
        mintSessionRef: (() => { let n = 0; return () => `persist-ref-${String(++n)}` })(),
      })
      const flow = persistent.vault.beginPending()
      expect(persistent.vault.signIn(flow!, SESSION)).toBe(true)
      expect(existsSync(authoritySessionVaultPath(root))).toBe(true)
      const ref = enterOfflineSovereignSession(persistent.vault, new Date(NOW * 1000))
      expect(ref).toBeTruthy()
      expect(existsSync(authoritySessionVaultPath(root))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('degrades to offline sovereignty only when refresh is UNREACHABLE, not when rejected', async () => {
    const { vault } = signedInVault()
    const invalidate = vi.fn()
    const refresh = vi.fn(async () => ({ ok: false as const, code: 'identity-refresh-unavailable' as const }))
    const manager = createIdentitySessionManager({
      vault, refresh, now: () => NOW + 7200, invalidate,
      enterOfflineSovereign: () => enterOfflineSovereignSession(vault, new Date((NOW + 7200) * 1000)),
    })
    await expect(manager.ensureFresh()).resolves.toEqual({ state: 'fresh' })
    expect(isOfflineSovereignSession(vault.identitySession())).toBe(true)
    // Context invalidated as a rotation, never announced as identity-lost.
    expect(invalidate).toHaveBeenCalledWith('refreshed')
    expect(invalidate).not.toHaveBeenCalledWith('lost')
    expect(manager.lastFailure('')).toBe('identity-refresh-unavailable')
    // Subsequent calls keep the offline session without re-entering.
    const calls = invalidate.mock.calls.length
    await expect(manager.ensureFresh()).resolves.toEqual({ state: 'fresh' })
    expect(invalidate.mock.calls.length).toBe(calls)

    const rejected = signedInVault()
    const rejectedValidate = vi.fn()
    const rejectedManager = createIdentitySessionManager({
      vault: rejected.vault,
      refresh: async () => ({ ok: false as const, code: 'identity-refresh-rejected' as const }),
      now: () => NOW + 7200,
      invalidate: rejectedValidate,
      enterOfflineSovereign: vi.fn(() => 'must-not-be-used'),
    })
    await expect(rejectedManager.ensureFresh()).resolves.toEqual({ state: 'signed-out', code: 'identity-refresh-rejected' })
    expect(rejected.vault.status()).toBe('signed-out')
    expect(rejectedValidate).toHaveBeenCalledWith('lost')
  })

  it('keeps the original fail-closed behaviour when no offline fallback is wired', async () => {
    const { vault } = signedInVault()
    const invalidate = vi.fn()
    const manager = createIdentitySessionManager({
      vault,
      refresh: async () => ({ ok: false as const, code: 'identity-refresh-unavailable' as const }),
      now: () => NOW + 7200,
      invalidate,
    })
    await expect(manager.ensureFresh()).resolves.toEqual({ state: 'signed-out', code: 'identity-refresh-unavailable' })
    expect(vault.status()).toBe('signed-out')
    expect(invalidate).toHaveBeenCalledWith('lost')
  })
})
