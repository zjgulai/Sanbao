import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createIdentityRegistry } from '../src/main/authority/identity-registry.js'
import { createIdentitySessionManager } from '../src/main/authority/identity-session-manager.js'
import {
  AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA,
  AUTHORITY_SESSION_VAULT_OUTER_SCHEMA,
  SESSION_VAULT_KEYCHAIN_NOTICE,
  authoritySessionVaultPath,
  createMainAuthorityVault,
  createPersistentTokenVault,
  sessionVaultHydrationNotice,
  type SafeStorageCipherPort,
} from '../src/main/authority/token-vault-persistence.js'
import type { VaultSession } from '../src/main/authority/token-vault.js'
import { DATA_FILE_WRITERS, DATA_FILES } from '../src/persistence/data-files.js'

const tempDirs: string[] = []

function makeTempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-token-vault-persist-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function makeAesGcmCipher(key = randomBytes(32), available = true): SafeStorageCipherPort {
  return {
    isEncryptionAvailable: () => available,
    encryptString(plainText: string): Buffer {
      if (!available) throw new Error('cipher-unavailable')
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return Buffer.concat([iv, tag, enc])
    },
    decryptString(encrypted: Buffer): string {
      if (!available) throw new Error('cipher-unavailable')
      if (encrypted.byteLength < 28) throw new Error('truncated')
      const iv = encrypted.subarray(0, 12)
      const tag = encrypted.subarray(12, 28)
      const body = encrypted.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
    },
  }
}

const VERIFIED_SESSION: VaultSession = {
  accessToken: 'access-secret-v1',
  idToken: 'id-secret-v1',
  displayName: '林月如',
  identityHandle: 'runtime-handle-boot-1',
  issuer: 'https://auth.sagegogo.com/oidc',
  authenticatedAt: '2026-12-07T10:00:00.000Z',
  expiresAt: '2026-12-07T11:00:00.000Z',
  refreshToken: 'refresh-secret-v1',
  verifiedClaims: {
    issuer: 'https://auth.sagegogo.com/oidc',
    subject: 'usr_logto_8899',
    audience: ['sage-desktop-client'],
  },
}

describe('TokenVault safeStorage sealed persistence', () => {
  it('registers authoritySessionVault in DATA_FILES and DATA_FILE_WRITERS', () => {
    expect(DATA_FILES.authoritySessionVault).toBe('authority/session-vault.sealed.v1')
    expect(DATA_FILE_WRITERS.authoritySessionVault).toBe('main/authority/token-vault-persistence.ts')
  })

  it('returns a keychain retry notice only for cipher-unavailable and cipher-decrypt-failed hydration', () => {
    expect(SESSION_VAULT_KEYCHAIN_NOTICE).toBe('钥匙串暂不可用，请重试授权')
    expect(sessionVaultHydrationNotice({ state: 'cipher-unavailable' })).toBe(SESSION_VAULT_KEYCHAIN_NOTICE)
    expect(sessionVaultHydrationNotice({ state: 'cipher-decrypt-failed' })).toBe(SESSION_VAULT_KEYCHAIN_NOTICE)
    expect(sessionVaultHydrationNotice({ state: 'hydrated', displayName: null })).toBeNull()
    expect(sessionVaultHydrationNotice({ state: 'absent' })).toBeNull()
    expect(sessionVaultHydrationNotice({ state: 'corrupt' })).toBeNull()
    expect(sessionVaultHydrationNotice({ state: 'expired-unrefreshable' })).toBeNull()
  })

  it('seals OIDC tokens on sign-in with mode 0600, zero plaintext on disk, hydrates on restart, and preserves IdentityRegistry continuity across token refresh', async () => {
    const root = makeTempRoot()
    const key = randomBytes(32)
    const cipher = makeAesGcmCipher(key)
    const nowBoot1 = Date.parse('2026-12-07T10:05:00.000Z')

    // Boot 1: user logs in
    const reg1 = createIdentityRegistry({ randomHandle: () => 'handle-boot-1' })
    const boot1 = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: (arg) => reg1.resolve(arg),
      mintSessionRef: () => 'sref-boot-1',
      nowMs: () => nowBoot1,
    })
    expect(boot1.hydration.state).toBe('absent')
    const flow = boot1.vault.beginPending()!
    const handle1 = reg1.resolve({
      issuer: VERIFIED_SESSION.issuer,
      subject: VERIFIED_SESSION.verifiedClaims!.subject,
      candidateOrgRefs: [],
    }).identityHandle
    expect(boot1.vault.signIn(flow, { ...VERIFIED_SESSION, identityHandle: handle1 })).toBe(true)

    const vaultFile = authoritySessionVaultPath(root)
    expect(existsSync(vaultFile)).toBe(true)
    const mode = statSync(vaultFile).mode & 0o777
    expect(mode).toBe(0o600)

    const diskText = readFileSync(vaultFile, 'utf8')
    expect(diskText).not.toContain('access-secret-v1')
    expect(diskText).not.toContain('id-secret-v1')
    expect(diskText).not.toContain('refresh-secret-v1')
    expect(diskText).not.toContain('usr_logto_8899')
    expect(diskText).not.toContain('handle-boot-1')
    expect(diskText).not.toContain('林月如')

    // Boot 2: app restarts 2 hours later (id_token expired, refreshToken still valid)
    const nowBoot2 = Date.parse('2026-12-07T12:00:00.000Z')
    let srefSeq = 0
    const reg2 = createIdentityRegistry({ randomHandle: () => 'handle-boot-2' })
    const boot2 = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: (arg) => reg2.resolve(arg),
      mintSessionRef: () => `sref-boot-2-${String(++srefSeq)}`,
      nowMs: () => nowBoot2,
    })
    expect(boot2.hydration).toEqual({ state: 'hydrated', displayName: '林月如' })
    expect(boot2.vault.status()).toBe('signed-in')
    expect(boot2.vault.snapshot()).toEqual({ status: 'signed-in', displayName: '林月如' })
    expect(boot2.vault.identitySession()?.identityHandle).toBe('handle-boot-2')

    // IdentitySessionManager refreshes the expired token and confirms IdentityRegistry returns 'handle-boot-2'
    const manager = createIdentitySessionManager({
      vault: boot2.vault,
      now: () => Math.floor(nowBoot2 / 1000),
      invalidate: () => undefined,
      refresh: async (material) => {
        expect(material.refreshToken).toBe('refresh-secret-v1')
        const resolved = reg2.resolve({
          issuer: material.verifiedClaims!.issuer,
          subject: material.verifiedClaims!.subject,
          candidateOrgRefs: [],
        })
        return {
          ok: true,
          accessToken: 'access-secret-v2',
          idToken: 'id-secret-v2',
          refreshToken: 'refresh-secret-v2',
          expiresIn: 3600,
          identityHandle: resolved.identityHandle,
        }
      },
    })
    const fresh = await manager.ensureFresh()
    expect(fresh).toEqual({ state: 'fresh' })
    expect(boot2.vault.refreshMaterial()?.refreshToken).toBe('refresh-secret-v2')

    // Boot 3: rotated refresh token was persisted on commitRefresh
    const reg3 = createIdentityRegistry({ randomHandle: () => 'handle-boot-3' })
    const boot3 = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: (arg) => reg3.resolve(arg),
      mintSessionRef: () => 'sref-boot-3',
      nowMs: () => nowBoot2 + 60_000,
    })
    expect(boot3.hydration).toEqual({ state: 'hydrated', displayName: '林月如' })
    expect(boot3.vault.refreshMaterial()?.refreshToken).toBe('refresh-secret-v2')
    expect(boot3.vault.refreshMaterial()?.accessToken).toBe('access-secret-v2')

    // Explicit signOut immediately unlinks the sealed file
    boot3.vault.signOut()
    expect(existsSync(vaultFile)).toBe(false)

    // Boot 4: starts signed-out after logout
    const boot4 = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'unused' }),
      mintSessionRef: () => 'sref-boot-4',
    })
    expect(boot4.hydration.state).toBe('absent')
    expect(boot4.vault.status()).toBe('signed-out')
  })

  it('wipes persisted file on revoked refresh grant, expired unrefreshable session, or corrupt ciphertext, and never writes plaintext when cipher is unavailable or in trial mode', async () => {
    const root = makeTempRoot()
    const cipher = makeAesGcmCipher()
    const unavailableCipher = makeAesGcmCipher(randomBytes(32), false)
    const vaultFile = authoritySessionVaultPath(root)

    // 1. Cipher unavailable -> fails closed (no file written), in-memory login still works
    const noCipherVault = createPersistentTokenVault({
      sageRoot: root,
      cipher: unavailableCipher,
      resolveIdentity: () => ({ identityHandle: 'h-mem' }),
      mintSessionRef: () => 'sref-mem',
    })
    expect(noCipherVault.vault.signIn(noCipherVault.vault.beginPending()!, VERIFIED_SESSION)).toBe(true)
    expect(noCipherVault.vault.status()).toBe('signed-in')
    expect(existsSync(vaultFile)).toBe(false)

    // 2. Trial mode -> never writes to disk (trial-mode.ts D4)
    const trial = createMainAuthorityVault({
      sageRoot: root,
      isPackaged: true,
      trialActive: true,
      trialReason: 'dev-trial',
      trialStartedAt: new Date('2026-12-07T10:00:00.000Z'),
      cipher,
      randomBase64Url: () => 'rand-trial',
    })
    expect(trial.vault.status()).toBe('signed-in')
    expect(trial.hydratedFromDisk).toBe(false)
    expect(existsSync(vaultFile)).toBe(false)

    // 3. Expired session WITHOUT refreshToken -> wiped on boot hydration
    const unrefreshable = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-unref' }),
      mintSessionRef: () => 'sref-unref',
      nowMs: () => Date.parse('2026-12-07T10:05:00.000Z'),
    })
    const { refreshToken: _omit, ...noRefreshSession } = VERIFIED_SESSION
    expect(unrefreshable.vault.signIn(unrefreshable.vault.beginPending()!, noRefreshSession)).toBe(true)
    expect(existsSync(vaultFile)).toBe(true)

    const bootAfterExpiry = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-unref-2' }),
      mintSessionRef: () => 'sref-unref-2',
      nowMs: () => Date.parse('2026-12-07T12:00:00.000Z'),
    })
    expect(bootAfterExpiry.hydration.state).toBe('expired-unrefreshable')
    expect(bootAfterExpiry.vault.status()).toBe('signed-out')
    expect(existsSync(vaultFile)).toBe(false)

    // 4. Revoked refresh grant -> clearIfCurrent wipes file from disk
    const revocable = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-rev' }),
      mintSessionRef: () => 'sref-rev',
      nowMs: () => Date.parse('2026-12-07T12:00:00.000Z'),
    })
    expect(revocable.vault.signIn(revocable.vault.beginPending()!, VERIFIED_SESSION)).toBe(true)
    expect(existsSync(vaultFile)).toBe(true)
    const revManager = createIdentitySessionManager({
      vault: revocable.vault,
      now: () => Math.floor(Date.parse('2026-12-07T12:00:00.000Z') / 1000),
      invalidate: () => undefined,
      refresh: async () => ({ ok: false, code: 'identity-refresh-rejected' }),
    })
    expect(await revManager.ensureFresh()).toEqual({ state: 'signed-out', code: 'identity-refresh-rejected' })
    expect(revocable.vault.status()).toBe('signed-out')
    expect(existsSync(vaultFile)).toBe(false)

    // 5. Corrupt ciphertext that fails decryption -> sealed file is preserved (keychain may be
    // locked/transiently unavailable); only physical JSON/structure corruption is quarantined.
    const sealedSource = createPersistentTokenVault({
      sageRoot: root,
      cipher: makeAesGcmCipher(randomBytes(32)),
      resolveIdentity: () => ({ identityHandle: 'h-sealed' }),
      mintSessionRef: () => 'sref-sealed',
      nowMs: () => Date.parse('2026-12-07T12:00:00.000Z'),
    })
    expect(sealedSource.vault.signIn(sealedSource.vault.beginPending()!, VERIFIED_SESSION)).toBe(true)
    const sealedBytes = readFileSync(vaultFile, 'utf8')
    const decryptFailedBoot = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-corrupt' }),
      mintSessionRef: () => 'sref-corrupt',
    })
    expect(decryptFailedBoot.hydration.state).toBe('cipher-decrypt-failed')
    expect(decryptFailedBoot.vault.status()).toBe('signed-out')
    expect(existsSync(vaultFile)).toBe(true)
    expect(readFileSync(vaultFile, 'utf8')).toBe(sealedBytes)
    expect(readdirSync(dirname(vaultFile)).filter((name) => name.includes('.corrupt-'))).toHaveLength(0)

    // Cipher unavailable (locked keychain) keeps the same sealed file intact.
    const unavailableBoot = createPersistentTokenVault({
      sageRoot: root,
      cipher: unavailableCipher,
      resolveIdentity: () => ({ identityHandle: 'h-unavail' }),
      mintSessionRef: () => 'sref-unavail',
    })
    expect(unavailableBoot.hydration.state).toBe('cipher-unavailable')
    expect(existsSync(vaultFile)).toBe(true)
    expect(readFileSync(vaultFile, 'utf8')).toBe(sealedBytes)

    // Physical JSON corruption -> quarantined and starts signed-out cleanly.
    writeFileSync(vaultFile, '{not-json')
    const corruptBoot = createPersistentTokenVault({
      sageRoot: root,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-corrupt' }),
      mintSessionRef: () => 'sref-corrupt',
    })
    expect(corruptBoot.hydration.state).toBe('corrupt')
    expect(corruptBoot.vault.status()).toBe('signed-out')
    expect(existsSync(vaultFile)).toBe(false)
    const quarantined = readdirSync(dirname(vaultFile)).filter((name) => name.includes('.corrupt-'))
    expect(quarantined.length).toBe(1)
  })

  it('persists local-byok via safeStorage when packaged, or zero-secret 0600 metadata when cipher is null (unpackaged)', () => {
    const localByokSession: VaultSession = {
      accessToken: '',
      idToken: '',
      displayName: '本机密钥模式',
      identityHandle: 'identity:local-byok-operator',
      issuer: 'urn:sage:local-byok',
      authenticatedAt: '2026-12-29T00:00:00.000Z',
      expiresAt: '2027-12-29T00:00:00.000Z',
      verifiedClaims: {
        issuer: 'urn:sage:local-byok',
        subject: 'local-byok-operator',
        audience: ['sage-desktop'],
      },
    }

    // 1. Packaged app (cipher ready): sealed ciphertext envelope
    const packagedRoot = makeTempRoot()
    const cipher = makeAesGcmCipher()
    const pkg1 = createPersistentTokenVault({
      sageRoot: packagedRoot,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-pkg-1' }),
      mintSessionRef: () => 'sref-pkg-1',
      nowMs: () => Date.parse('2026-12-29T01:00:00.000Z'),
    })
    expect(pkg1.vault.signIn(pkg1.vault.beginPending()!, localByokSession)).toBe(true)
    const pkgFile = authoritySessionVaultPath(packagedRoot)
    expect(existsSync(pkgFile)).toBe(true)
    expect(statSync(pkgFile).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(pkgFile, 'utf8')).schemaVersion).toBe(AUTHORITY_SESSION_VAULT_OUTER_SCHEMA)

    const pkg2 = createPersistentTokenVault({
      sageRoot: packagedRoot,
      cipher,
      resolveIdentity: () => ({ identityHandle: 'h-pkg-2' }),
      mintSessionRef: () => 'sref-pkg-2',
      nowMs: () => Date.parse('2026-12-29T02:00:00.000Z'),
    })
    expect(pkg2.hydration).toEqual({ state: 'hydrated', displayName: '本机密钥模式' })
    expect(pkg2.vault.identitySession()?.issuer).toBe('urn:sage:local-byok')
    pkg2.vault.signOut()
    expect(existsSync(pkgFile)).toBe(false)

    // 2. Unpackaged Electron (cipher === null): zero-secret 0600 localByokSession envelope
    const devRoot = makeTempRoot()
    const dev1 = createPersistentTokenVault({
      sageRoot: devRoot,
      cipher: null,
      resolveIdentity: () => ({ identityHandle: 'h-dev-1' }),
      mintSessionRef: () => 'sref-dev-1',
      nowMs: () => Date.parse('2026-12-29T01:00:00.000Z'),
    })
    expect(dev1.vault.signIn(dev1.vault.beginPending()!, localByokSession)).toBe(true)
    const devFile = authoritySessionVaultPath(devRoot)
    expect(existsSync(devFile)).toBe(true)
    expect(statSync(devFile).mode & 0o777).toBe(0o600)
    const diskObj = JSON.parse(readFileSync(devFile, 'utf8')) as Record<string, unknown>
    expect(diskObj.schemaVersion).toBe(AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA)
    expect(JSON.stringify(diskObj)).not.toContain('accessToken')
    expect(JSON.stringify(diskObj)).not.toContain('idToken')
    expect(JSON.stringify(diskObj)).not.toContain('refreshToken')
    expect(JSON.stringify(diskObj)).not.toContain('identityHandle')

    const dev2 = createPersistentTokenVault({
      sageRoot: devRoot,
      cipher: null,
      resolveIdentity: () => ({ identityHandle: 'h-dev-2' }),
      mintSessionRef: () => 'sref-dev-2',
      nowMs: () => Date.parse('2026-12-29T02:00:00.000Z'),
    })
    expect(dev2.hydration).toEqual({ state: 'hydrated', displayName: '本机密钥模式' })
    expect(dev2.vault.identitySession()?.issuer).toBe('urn:sage:local-byok')
    dev2.vault.signOut()
    expect(existsSync(devFile)).toBe(false)

    // 3. Strictly refuse non-empty tokens unencrypted even for local-byok
    const nonEmptyRoot = makeTempRoot()
    const refused = createPersistentTokenVault({
      sageRoot: nonEmptyRoot,
      cipher: null,
      resolveIdentity: () => ({ identityHandle: 'h-ref' }),
      mintSessionRef: () => 'sref-ref',
    })
    expect(refused.vault.signIn(refused.vault.beginPending()!, { ...localByokSession, accessToken: 'sk-should-not-write' })).toBe(true)
    expect(existsSync(authoritySessionVaultPath(nonEmptyRoot))).toBe(false)

    // 4. Tampered localByokSession carrying token fields is quarantined
    writeFileSync(devFile, JSON.stringify({
      schemaVersion: AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA,
      sealedAt: '2026-12-29T01:00:00.000Z',
      localByokSession: {
        displayName: '本机密钥模式',
        issuer: 'urn:sage:local-byok',
        authenticatedAt: '2026-12-29T00:00:00.000Z',
        expiresAt: '2027-12-29T00:00:00.000Z',
        accessToken: 'leaked',
        verifiedClaims: localByokSession.verifiedClaims,
      },
    }))
    const tampered = createPersistentTokenVault({
      sageRoot: devRoot,
      cipher: null,
      resolveIdentity: () => ({ identityHandle: 'h-bad' }),
      mintSessionRef: () => 'sref-bad',
      nowMs: () => Date.parse('2026-12-29T02:00:00.000Z'),
    })
    expect(tampered.hydration.state).toBe('corrupt')
    expect(existsSync(devFile)).toBe(false)
  })
})
