/**
 * SANBAO-23 / XREPO-04: compile-time pinned Ed25519 official key ring for `.sagepack`
 * signature verification, aligned with `sage-artifact-bundle-v1.schema.json`.
 *
 * The canonical trust anchor is this compiled module, never a key supplied inside the remote
 * response or bundle (`pinnedPublicKeyPem` / `publicKeyPem` / `trustSelfSigned` are forbidden).
 * Key rotation is supported by matching the bundle's `signature.key_id` against an active ring
 * entry; rotated, revoked and out-of-window keys fail closed. Only an explicit test injection can
 * override the compiled ring.
 */
export type SagepackKeyStatus = 'active' | 'rotated' | 'revoked'

export interface OfficialKeyRingEntry {
  readonly key_id: string
  readonly signature_alg: 'ed25519'
  readonly public_key_pem: string
  readonly status: SagepackKeyStatus
  readonly introduced_epoch: string
  readonly not_before?: string
  readonly not_after?: string
}

export interface OfficialPublicKeyRing {
  readonly ring_version: string
  readonly keys: readonly OfficialKeyRingEntry[]
}

/** Backwards-compatible alias for an official key ring entry. */
export type SagepackTrustKey = OfficialKeyRingEntry

export const SAGEPACK_TRUST_RING_VERSION = 1

export const SAGEPACK_OFFICIAL_TRUST_KID = 'sage-official-ed25519-2026-12'

export const SAGEPACK_OFFICIAL_KEY_RING_VERSION = '1'

export const SAGEPACK_OFFICIAL_INTRODUCED_EPOCH = '1.4'

export const SAGEPACK_TEST_TRUST_KID = 'sage-trust-test-v1'

/** Compiled-in official verification key(s); private key is held offline and never ships. */
const OFFICIAL_PUBLIC_KEY_PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAXn8R4e6xCo9PFy87I9b7PQcAefTDIDyB92yq7y+eKBw=\n-----END PUBLIC KEY-----\n"

/** Deterministic test-fixture public key (`sha256('sage-store-wave2-sagepack-ed25519-test-fixture-v1')`); never trusted in production runtime. */
const TEST_PUBLIC_KEY_PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAr7gCSg4us7SRVnzcxBTmBi4kFUvW7g0P2byDFsTI8Nk=\n-----END PUBLIC KEY-----\n"

const OFFICIAL_KEY_ENTRY: OfficialKeyRingEntry = Object.freeze({
  key_id: SAGEPACK_OFFICIAL_TRUST_KID,
  signature_alg: 'ed25519',
  public_key_pem: OFFICIAL_PUBLIC_KEY_PEM,
  status: 'active',
  introduced_epoch: SAGEPACK_OFFICIAL_INTRODUCED_EPOCH,
})

const TEST_KEY_ENTRY: OfficialKeyRingEntry = Object.freeze({
  key_id: SAGEPACK_TEST_TRUST_KID,
  signature_alg: 'ed25519',
  public_key_pem: TEST_PUBLIC_KEY_PEM,
  status: 'active',
  introduced_epoch: SAGEPACK_OFFICIAL_INTRODUCED_EPOCH,
})

/** Schema-conformant host-compiled official public key ring (`OfficialPublicKeyRing`). */
export const SAGEPACK_OFFICIAL_KEY_RING: OfficialPublicKeyRing = Object.freeze({
  ring_version: SAGEPACK_OFFICIAL_KEY_RING_VERSION,
  keys: Object.freeze([OFFICIAL_KEY_ENTRY]),
})

/**
 * Default ring used only by Vitest / `NODE_ENV=test` (or explicit test injection).
 * Packaged production runtime stays restricted to `SAGEPACK_OFFICIAL_KEY_RING`.
 */
export const SAGEPACK_TEST_DEFAULT_KEY_RING: OfficialPublicKeyRing = Object.freeze({
  ring_version: SAGEPACK_OFFICIAL_KEY_RING_VERSION,
  keys: Object.freeze([OFFICIAL_KEY_ENTRY, TEST_KEY_ENTRY]),
})

/** Backwards-compatible view of the official keys array. */
export const SAGEPACK_OFFICIAL_TRUST_RING: readonly OfficialKeyRingEntry[] =
  SAGEPACK_OFFICIAL_KEY_RING.keys

export function isSagepackTestTrustEnvironment(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)
}

let testRingOverride: OfficialPublicKeyRing | null = null

const KEY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/u
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u

function cloneKeyRingEntry(entry: OfficialKeyRingEntry): OfficialKeyRingEntry {
  return Object.freeze({
    key_id: entry.key_id,
    signature_alg: entry.signature_alg,
    public_key_pem: entry.public_key_pem,
    status: entry.status,
    introduced_epoch: entry.introduced_epoch,
    ...(entry.not_before === undefined ? {} : { not_before: entry.not_before }),
    ...(entry.not_after === undefined ? {} : { not_after: entry.not_after }),
  })
}

function normalizeKeyRing(
  ring: readonly OfficialKeyRingEntry[] | OfficialPublicKeyRing,
): OfficialPublicKeyRing {
  if (Array.isArray(ring)) {
    return Object.freeze({
      ring_version: SAGEPACK_OFFICIAL_KEY_RING_VERSION,
      keys: Object.freeze(ring.map((entry) => cloneKeyRingEntry(entry))),
    })
  }
  const candidate = ring as OfficialPublicKeyRing
  return Object.freeze({
    ring_version: typeof candidate.ring_version === 'string' && candidate.ring_version !== ''
      ? candidate.ring_version
      : SAGEPACK_OFFICIAL_KEY_RING_VERSION,
    keys: Object.freeze(candidate.keys.map((entry) => cloneKeyRingEntry(entry))),
  })
}

/** Explicit test-only injection. Production code never calls this. */
export function setSagepackTrustRingForTests(
  ring: readonly OfficialKeyRingEntry[] | OfficialPublicKeyRing | null,
): void {
  testRingOverride = ring === null ? null : normalizeKeyRing(ring)
}

export function getActiveSagepackKeyRing(
  options?: { readonly includeTestKey?: boolean },
): OfficialPublicKeyRing {
  if (testRingOverride !== null) return testRingOverride
  const includeTestKey = options?.includeTestKey ?? isSagepackTestTrustEnvironment()
  return includeTestKey ? SAGEPACK_TEST_DEFAULT_KEY_RING : SAGEPACK_OFFICIAL_KEY_RING
}

export function getActiveSagepackTrustRing(): readonly OfficialKeyRingEntry[] {
  return getActiveSagepackKeyRing().keys
}

function ringKeys(
  ring: readonly OfficialKeyRingEntry[] | OfficialPublicKeyRing | undefined,
): readonly OfficialKeyRingEntry[] {
  if (ring === undefined) return getActiveSagepackTrustRing()
  return Array.isArray(ring) ? ring : normalizeKeyRing(ring).keys
}

function resolveNowMs(now: number | string | Date | undefined): number | null {
  if (now === undefined) return Date.now()
  if (now instanceof Date) return Number.isFinite(now.getTime()) ? now.getTime() : null
  if (typeof now === 'number') return Number.isFinite(now) ? now : null
  if (typeof now === 'string' && ISO_DATETIME_RE.test(now)) {
    const parsed = Date.parse(now)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function parseTrustWindowTimestamp(raw: string | undefined): number | null {
  if (raw === undefined) return null
  if (!ISO_DATETIME_RE.test(raw)) return Number.NaN
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

export type SagepackTrustResolveErrorCode =
  | 'sagepack-kid-unknown'
  | 'sagepack-kid-rotated'
  | 'sagepack-kid-revoked'
  | 'sagepack-kid-not-yet-valid'
  | 'sagepack-kid-expired'
  | 'sagepack-key-invalid'

export type SagepackTrustResolveOutcome =
  | { readonly ok: true; readonly key: OfficialKeyRingEntry }
  | { readonly ok: false; readonly code: SagepackTrustResolveErrorCode }

export function resolveSagepackTrustKey(input: {
  readonly keyId?: unknown
  readonly kid?: unknown
  readonly ring?: readonly OfficialKeyRingEntry[] | OfficialPublicKeyRing
  readonly now?: number | string | Date
}): SagepackTrustResolveOutcome {
  const rawKeyId = input.keyId ?? input.kid
  if (typeof rawKeyId !== 'string' || !KEY_ID_RE.test(rawKeyId)) {
    return { ok: false, code: 'sagepack-kid-unknown' }
  }
  const entries = ringKeys(input.ring)
  const entry = entries.find((candidate) => candidate.key_id === rawKeyId)
  if (entry === undefined) return { ok: false, code: 'sagepack-kid-unknown' }
  if (entry.signature_alg !== 'ed25519' || typeof entry.public_key_pem !== 'string' || entry.public_key_pem.length < 32) {
    return { ok: false, code: 'sagepack-key-invalid' }
  }
  if (entry.status === 'rotated') return { ok: false, code: 'sagepack-kid-rotated' }
  if (entry.status === 'revoked') return { ok: false, code: 'sagepack-kid-revoked' }
  if (entry.status !== 'active') return { ok: false, code: 'sagepack-key-invalid' }

  const nowMs = resolveNowMs(input.now)
  if (nowMs === null) return { ok: false, code: 'sagepack-key-invalid' }
  const notBeforeMs = parseTrustWindowTimestamp(entry.not_before)
  if (notBeforeMs !== null) {
    if (Number.isNaN(notBeforeMs)) return { ok: false, code: 'sagepack-key-invalid' }
    if (nowMs < notBeforeMs) return { ok: false, code: 'sagepack-kid-not-yet-valid' }
  }
  const notAfterMs = parseTrustWindowTimestamp(entry.not_after)
  if (notAfterMs !== null) {
    if (Number.isNaN(notAfterMs)) return { ok: false, code: 'sagepack-key-invalid' }
    if (nowMs > notAfterMs) return { ok: false, code: 'sagepack-kid-expired' }
  }
  return { ok: true, key: entry }
}
