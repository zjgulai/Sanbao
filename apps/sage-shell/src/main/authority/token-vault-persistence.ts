/**
 * OS-keychain (`safeStorage`) sealed persistence for `TokenVault` across restarts & updates.
 *
 * Security invariants:
 * - Plaintext tokens NEVER touch disk: if `cipher.isEncryptionAvailable()` is false or throws,
 *   saving is refused (fail-closed to in-memory-only session).
 * - Runtime `identityHandle` NEVER touches disk (WT-02B.2C): on boot hydration, `resolveIdentity`
 *   mints a fresh runtime handle for `(issuer, subject)` and seeds `IdentityRegistry` so later
 *   OIDC refresh token grants stay continuous with `IdentitySessionManager`.
 * - Trial sessions (`trial-mode.ts` D4, no `verifiedClaims`) NEVER persist.
 * - `signOut()` and `clearIfCurrent()` immediately unlink the sealed file so logout/revocation
 *   is durable across restarts.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { quarantineCorruptFile, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { createIdentityRegistry, type IdentityRegistry } from './identity-registry.js'
import {
  createTokenVault,
  type TokenVault,
  type VaultLease,
  type VaultRefreshCommit,
  type VaultSession,
  type VaultVerifiedClaims,
} from './token-vault.js'
import { trialSessionFacts } from './trial-mode.js'

const { O_NOFOLLOW, O_RDONLY } = constants
const MAX_SEALED_FILE_BYTES = 65_536

export const AUTHORITY_SESSION_VAULT_OUTER_SCHEMA = 'sage.authority.session-vault.sealed.v1'
export const AUTHORITY_SESSION_VAULT_INNER_SCHEMA = 'sage.authority.session-vault.inner.v1'
export const AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA = 'sage.authority.local-byok-session.v1'
export const LOCAL_BYOK_ISSUER = 'urn:sage:local-byok'
export const SESSION_VAULT_KEYCHAIN_NOTICE = '钥匙串暂不可用，请重试授权'

export interface SafeStorageCipherPort {
  readonly isEncryptionAvailable: () => boolean
  readonly encryptString: (plainText: string) => Buffer
  readonly decryptString: (encrypted: Buffer) => string
}

export type HydrateSessionVaultOutcome =
  | { readonly state: 'hydrated'; readonly displayName: string | null }
  | { readonly state: 'absent' }
  | { readonly state: 'cipher-unavailable' }
  | { readonly state: 'cipher-decrypt-failed' }
  | { readonly state: 'expired-unrefreshable' }
  | { readonly state: 'corrupt' }

export function sessionVaultHydrationNotice(outcome: HydrateSessionVaultOutcome): string | null {
  return outcome.state === 'cipher-unavailable' || outcome.state === 'cipher-decrypt-failed'
    ? SESSION_VAULT_KEYCHAIN_NOTICE
    : null
}

interface InnerSealedSessionPayload {
  readonly schemaVersion: typeof AUTHORITY_SESSION_VAULT_INNER_SCHEMA
  readonly accessToken: string
  readonly idToken: string
  readonly displayName: string | null
  readonly issuer: string
  readonly authenticatedAt: string
  readonly expiresAt: string
  readonly refreshToken?: string
  readonly verifiedClaims: VaultVerifiedClaims
}

interface LocalByokSessionMetadata {
  readonly displayName: string | null
  readonly issuer: typeof LOCAL_BYOK_ISSUER
  readonly authenticatedAt: string
  readonly expiresAt: string
  readonly verifiedClaims: VaultVerifiedClaims
}

function parseLocalByokEnvelope(outer: unknown): LocalByokSessionMetadata | null {
  if (!isRecord(outer) || outer.schemaVersion !== AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA) return null
  const meta = outer.localByokSession
  if (!isRecord(meta)) return null
  // Refuse any envelope carrying token properties so zero-secret invariant holds on read too.
  if ('accessToken' in meta || 'idToken' in meta || 'refreshToken' in meta || 'identityHandle' in meta) return null
  if (meta.issuer !== LOCAL_BYOK_ISSUER) return null
  if (meta.displayName !== null && typeof meta.displayName !== 'string') return null
  if (typeof meta.authenticatedAt !== 'string' || !Number.isFinite(Date.parse(meta.authenticatedAt))) return null
  if (typeof meta.expiresAt !== 'string' || !Number.isFinite(Date.parse(meta.expiresAt))) return null
  const verifiedClaims = parseVerifiedClaims(meta.verifiedClaims)
  if (verifiedClaims === null || verifiedClaims.issuer !== LOCAL_BYOK_ISSUER) return null
  return {
    displayName: meta.displayName,
    issuer: LOCAL_BYOK_ISSUER,
    authenticatedAt: meta.authenticatedAt,
    expiresAt: meta.expiresAt,
    verifiedClaims,
  }
}

export function authoritySessionVaultPath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.authoritySessionVault)
}

function clearSealedSessionFile(filePath: string): void {
  try {
    unlinkSync(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    quarantineCorruptFile(filePath)
  }
}

function isEncryptionReady(cipher: SafeStorageCipherPort | null): cipher is SafeStorageCipherPort {
  if (cipher === null) return false
  try {
    return cipher.isEncryptionAvailable() === true
  } catch {
    return false
  }
}

function parseVerifiedClaims(raw: unknown): VaultVerifiedClaims | null {
  if (!isRecord(raw)) return null
  if (typeof raw.issuer !== 'string' || raw.issuer.trim() === '') return null
  if (typeof raw.subject !== 'string' || raw.subject.trim() === '') return null
  if (!Array.isArray(raw.audience) || !raw.audience.every((aud) => typeof aud === 'string' && aud !== '')) {
    return null
  }
  if (raw.authorizedParty !== undefined && typeof raw.authorizedParty !== 'string') return null
  if (raw.authenticatedAt !== undefined && (typeof raw.authenticatedAt !== 'number' || !Number.isFinite(raw.authenticatedAt))) {
    return null
  }
  if (raw.nonce !== undefined && typeof raw.nonce !== 'string') return null
  return {
    issuer: raw.issuer,
    subject: raw.subject,
    audience: [...(raw.audience as readonly string[])],
    ...(raw.authorizedParty === undefined ? {} : { authorizedParty: raw.authorizedParty }),
    ...(raw.authenticatedAt === undefined ? {} : { authenticatedAt: raw.authenticatedAt }),
    ...(raw.nonce === undefined ? {} : { nonce: raw.nonce }),
  }
}

function parseInnerPayload(rawText: string): InnerSealedSessionPayload | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.schemaVersion !== AUTHORITY_SESSION_VAULT_INNER_SCHEMA) return null
  if (typeof parsed.accessToken !== 'string' || typeof parsed.idToken !== 'string') return null
  if (parsed.displayName !== null && typeof parsed.displayName !== 'string') return null
  if (typeof parsed.issuer !== 'string' || parsed.issuer.trim() === '') return null
  if (typeof parsed.authenticatedAt !== 'string' || !Number.isFinite(Date.parse(parsed.authenticatedAt))) return null
  if (typeof parsed.expiresAt !== 'string' || !Number.isFinite(Date.parse(parsed.expiresAt))) return null
  if (parsed.refreshToken !== undefined && typeof parsed.refreshToken !== 'string') return null
  const verifiedClaims = parseVerifiedClaims(parsed.verifiedClaims)
  if (verifiedClaims === null || verifiedClaims.issuer !== parsed.issuer) return null
  return {
    schemaVersion: AUTHORITY_SESSION_VAULT_INNER_SCHEMA,
    accessToken: parsed.accessToken,
    idToken: parsed.idToken,
    displayName: parsed.displayName,
    issuer: parsed.issuer,
    authenticatedAt: parsed.authenticatedAt,
    expiresAt: parsed.expiresAt,
    ...(parsed.refreshToken !== undefined && parsed.refreshToken !== '' ? { refreshToken: parsed.refreshToken } : {}),
    verifiedClaims,
  }
}

function sealCurrentVaultState(
  filePath: string,
  vault: TokenVault,
  cipher: SafeStorageCipherPort | null,
  nowIso: () => string,
): boolean {
  const identity = vault.identitySession()
  const material = vault.refreshMaterial()
  const snap = vault.snapshot()
  if (identity === null || material === null || snap.status !== 'signed-in' || material.verifiedClaims === null) {
    return false
  }
  const hasEmptyTokens = material.accessToken === ''
    && material.idToken === ''
    && (material.refreshToken === null || material.refreshToken === '')
  if (!isEncryptionReady(cipher)) {
    // Unpackaged Electron (cipher === null) may persist ONLY a zero-secret local-byok metadata envelope.
    // Non-empty tokens or any other issuer are strictly refused unencrypted.
    if (
      cipher !== null
      || identity.issuer !== LOCAL_BYOK_ISSUER
      || material.verifiedClaims.issuer !== LOCAL_BYOK_ISSUER
      || !hasEmptyTokens
    ) {
      return false
    }
    const localByokSession: LocalByokSessionMetadata = {
      displayName: snap.displayName,
      issuer: LOCAL_BYOK_ISSUER,
      authenticatedAt: identity.authenticatedAt,
      expiresAt: identity.expiresAt,
      verifiedClaims: material.verifiedClaims,
    }
    return writeAtomicJson0600(filePath, {
      schemaVersion: AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA,
      sealedAt: nowIso(),
      localByokSession,
    }).ok
  }
  const inner: InnerSealedSessionPayload = {
    schemaVersion: AUTHORITY_SESSION_VAULT_INNER_SCHEMA,
    accessToken: material.accessToken,
    idToken: material.idToken,
    displayName: snap.displayName,
    issuer: identity.issuer,
    authenticatedAt: identity.authenticatedAt,
    expiresAt: identity.expiresAt,
    ...(material.refreshToken !== null && material.refreshToken !== '' ? { refreshToken: material.refreshToken } : {}),
    verifiedClaims: material.verifiedClaims,
  }
  let encrypted: Buffer
  try {
    encrypted = cipher.encryptString(JSON.stringify(inner))
  } catch {
    return false
  }
  if (!Buffer.isBuffer(encrypted) || encrypted.byteLength === 0) return false
  return writeAtomicJson0600(filePath, {
    schemaVersion: AUTHORITY_SESSION_VAULT_OUTER_SCHEMA,
    sealedAt: nowIso(),
    ciphertextBase64: encrypted.toString('base64'),
  }).ok
}

function readAndHydrateIntoVault(input: {
  readonly filePath: string
  readonly vault: TokenVault
  readonly cipher: SafeStorageCipherPort | null
  readonly resolveIdentity: (arg: {
    readonly issuer: string
    readonly subject: string
    readonly candidateOrgRefs: readonly string[]
  }) => { readonly identityHandle: string }
  readonly nowMs: () => number
}): HydrateSessionVaultOutcome {
  let st
  try {
    st = lstatSync(input.filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'absent' }
    return { state: 'corrupt' }
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_SEALED_FILE_BYTES) {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  // A keychain outage is transient and must never delete a valid sealed session file.
  if (input.cipher !== null && !isEncryptionReady(input.cipher)) {
    return { state: 'cipher-unavailable' }
  }
  let outerRaw: string
  try {
    const fd = openSync(input.filePath, O_RDONLY | O_NOFOLLOW)
    try {
      outerRaw = readFileSync(fd).toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    // Unreadable file is not proven corrupt; keep it intact for a later retry.
    return { state: 'corrupt' }
  }
  let outer: unknown
  try {
    outer = JSON.parse(outerRaw)
  } catch {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  if (isRecord(outer) && outer.schemaVersion === AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA) {
    const localMeta = parseLocalByokEnvelope(outer)
    if (localMeta === null) {
      quarantineCorruptFile(input.filePath)
      return { state: 'corrupt' }
    }
    if (Date.parse(localMeta.expiresAt) <= input.nowMs()) {
      clearSealedSessionFile(input.filePath)
      return { state: 'expired-unrefreshable' }
    }
    const { identityHandle } = input.resolveIdentity({
      issuer: localMeta.verifiedClaims.issuer,
      subject: localMeta.verifiedClaims.subject,
      candidateOrgRefs: [],
    })
    const flow = input.vault.beginPending()
    if (flow === null) return { state: 'corrupt' }
    const accepted = input.vault.signIn(flow, {
      accessToken: '',
      idToken: '',
      displayName: localMeta.displayName,
      identityHandle,
      issuer: localMeta.issuer,
      authenticatedAt: localMeta.authenticatedAt,
      expiresAt: localMeta.expiresAt,
      verifiedClaims: localMeta.verifiedClaims,
    })
    if (!accepted) return { state: 'corrupt' }
    return { state: 'hydrated', displayName: localMeta.displayName }
  }
  if (!isEncryptionReady(input.cipher)) {
    return { state: 'cipher-unavailable' }
  }
  if (
    !isRecord(outer)
    || outer.schemaVersion !== AUTHORITY_SESSION_VAULT_OUTER_SCHEMA
    || typeof outer.ciphertextBase64 !== 'string'
    || outer.ciphertextBase64.trim() === ''
  ) {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  const ciphertextBase64 = outer.ciphertextBase64.trim()
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(ciphertextBase64) || ciphertextBase64.length % 4 !== 0) {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  const ciphertext = Buffer.from(ciphertextBase64, 'base64')
  if (ciphertext.byteLength === 0) {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  let decryptedText: string
  try {
    decryptedText = input.cipher.decryptString(ciphertext)
  } catch {
    // Keychain refusal / locked keychain / wrong keychain identity: preserve the sealed file.
    return { state: 'cipher-decrypt-failed' }
  }
  if (typeof decryptedText !== 'string') return { state: 'cipher-decrypt-failed' }
  const inner = parseInnerPayload(decryptedText)
  if (inner === null) {
    quarantineCorruptFile(input.filePath)
    return { state: 'corrupt' }
  }
  const expiresMs = Date.parse(inner.expiresAt)
  const hasRefreshToken = inner.refreshToken !== undefined && inner.refreshToken !== ''
  if (!hasRefreshToken && expiresMs <= input.nowMs()) {
    clearSealedSessionFile(input.filePath)
    return { state: 'expired-unrefreshable' }
  }
  const { identityHandle } = input.resolveIdentity({
    issuer: inner.verifiedClaims.issuer,
    subject: inner.verifiedClaims.subject,
    candidateOrgRefs: [],
  })
  const flow = input.vault.beginPending()
  if (flow === null) return { state: 'corrupt' }
  const accepted = input.vault.signIn(flow, {
    accessToken: inner.accessToken,
    idToken: inner.idToken,
    displayName: inner.displayName,
    identityHandle,
    issuer: inner.issuer,
    authenticatedAt: inner.authenticatedAt,
    expiresAt: inner.expiresAt,
    ...(hasRefreshToken ? { refreshToken: inner.refreshToken } : {}),
    verifiedClaims: inner.verifiedClaims,
  })
  if (!accepted) return { state: 'corrupt' }
  return { state: 'hydrated', displayName: inner.displayName }
}

export interface PersistentTokenVaultOptions {
  readonly sageRoot: string
  readonly cipher: SafeStorageCipherPort | null
  readonly resolveIdentity: (input: {
    readonly issuer: string
    readonly subject: string
    readonly candidateOrgRefs: readonly string[]
  }) => { readonly identityHandle: string }
  readonly mintSessionRef: () => string
  readonly mintFlowRef?: () => string
  readonly nowMs?: () => number
}

export function createPersistentTokenVault(options: PersistentTokenVaultOptions): {
  readonly vault: TokenVault
  readonly hydration: HydrateSessionVaultOutcome
} {
  const filePath = authoritySessionVaultPath(options.sageRoot)
  const nowMs = options.nowMs ?? (() => Date.now())
  const nowIso = () => new Date(nowMs()).toISOString()
  const inner = createTokenVault({
    mintSessionRef: options.mintSessionRef,
    ...(options.mintFlowRef === undefined ? {} : { mintFlowRef: options.mintFlowRef }),
  })
  const hydration = readAndHydrateIntoVault({
    filePath,
    vault: inner,
    cipher: options.cipher,
    resolveIdentity: options.resolveIdentity,
    nowMs,
  })

  const vault: TokenVault = {
    status: () => inner.status(),
    beginPending: () => inner.beginPending(),
    signIn(flowRef: string, session: VaultSession): boolean {
      const ok = inner.signIn(flowRef, session)
      if (ok) {
        sealCurrentVaultState(filePath, inner, options.cipher, nowIso)
      }
      return ok
    },
    signOut(): void {
      inner.signOut()
      clearSealedSessionFile(filePath)
    },
    snapshot: () => inner.snapshot(),
    identitySession: () => inner.identitySession(),
    sessionLease: () => inner.sessionLease(),
    refreshMaterial: () => inner.refreshMaterial(),
    commitRefresh(lease: VaultLease, next: VaultRefreshCommit): boolean {
      const ok = inner.commitRefresh(lease, next)
      if (ok) {
        sealCurrentVaultState(filePath, inner, options.cipher, nowIso)
      }
      return ok
    },
    clearIfCurrent(lease: VaultLease): boolean {
      const ok = inner.clearIfCurrent(lease)
      if (ok) {
        clearSealedSessionFile(filePath)
      }
      return ok
    },
    replaceSessionInMemory(next): string | null {
      // Memory-only offline fallback: deliberately does not seal or unlink the sealed file.
      return inner.replaceSessionInMemory?.(next) ?? null
    },
  }

  return { vault, hydration }
}

export function createMainAuthorityVault(input: {
  readonly sageRoot: string
  readonly isPackaged: boolean
  readonly trialActive: boolean
  readonly trialReason?: string
  readonly trialStartedAt: Date
  readonly cipher: SafeStorageCipherPort | null
  readonly randomBase64Url: () => string
}): {
  readonly vault: TokenVault
  readonly identityRegistry: IdentityRegistry
  readonly hydratedFromDisk: boolean
  readonly hydration: HydrateSessionVaultOutcome
  readonly hydrationNotice: string | null
} {
  const identityRegistry = createIdentityRegistry({ randomHandle: input.randomBase64Url })
  if (input.trialActive) {
    const vault = createTokenVault({ mintSessionRef: input.randomBase64Url })
    const flow = vault.beginPending()
    if (flow !== null) {
      const facts = trialSessionFacts(input.trialStartedAt)
      vault.signIn(flow, {
        accessToken: '',
        idToken: '',
        displayName: facts.displayName,
        identityHandle: facts.identityHandle,
        issuer: facts.issuer,
        authenticatedAt: facts.authenticatedAt,
        expiresAt: facts.expiresAt,
      })
    }
    process.stdout.write(`sage shell: trial mode active (${input.trialReason ?? 'trial'})\n`)
    return {
      vault,
      identityRegistry,
      hydratedFromDisk: false,
      hydration: { state: 'absent' },
      hydrationNotice: null,
    }
  }
  const { vault, hydration } = createPersistentTokenVault({
    sageRoot: input.sageRoot,
    cipher: input.isPackaged ? input.cipher : null,
    resolveIdentity: (arg) => identityRegistry.resolve(arg),
    mintSessionRef: input.randomBase64Url,
  })
  const hydrationNotice = sessionVaultHydrationNotice(hydration)
  if (hydrationNotice !== null && input.isPackaged) {
    process.stdout.write(`sage shell: ${hydrationNotice}\n`)
  }
  return {
    vault,
    identityRegistry,
    hydratedFromDisk: hydration.state === 'hydrated',
    hydration,
    hydrationNotice,
  }
}
