/**
 * SANBAO-23: compile-time pinned Ed25519 trust ring for `.sagepack` signature verification.
 *
 * The canonical trust anchor is this compiled module, never a key supplied inside the remote
 * response payload (`bundle.pinnedPublicKeyPem` / `bundle.publicKeyPem` are untrusted data).
 * Key rotation is supported by matching the bundle's `kid` against a ring entry; bundles without
 * `kid` match only by exact public-key PEM inside the trusted ring. Only an explicit test
 * injection can override the compiled ring.
 */
export interface SagepackTrustKey {
  readonly kid: string
  readonly algorithm: 'ed25519'
  readonly publicKeyPem: string
  readonly keyOrigin: 'official' | 'test'
}

export const SAGEPACK_TRUST_RING_VERSION = 1

export const SAGEPACK_OFFICIAL_TRUST_KID = 'sage-official-ed25519-2026-12'

/** Compiled-in official verification key(s); private key is held offline and never ships. */
const OFFICIAL_PUBLIC_KEY_PEM = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAz44kIGUvwJwF7acMrNuSZ53jl4sXk2EERMOFt+bhXfI=\n-----END PUBLIC KEY-----\n"

export const SAGEPACK_OFFICIAL_TRUST_RING: readonly SagepackTrustKey[] = Object.freeze([
  Object.freeze({
    kid: SAGEPACK_OFFICIAL_TRUST_KID,
    algorithm: 'ed25519',
    publicKeyPem: OFFICIAL_PUBLIC_KEY_PEM,
    keyOrigin: 'official',
  }),
])

let testRingOverride: readonly SagepackTrustKey[] | null = null

/** Explicit test-only injection. Production code never calls this. */
export function setSagepackTrustRingForTests(ring: readonly SagepackTrustKey[] | null): void {
  testRingOverride = ring === null
    ? null
    : Object.freeze(ring.map((entry) => Object.freeze({ ...entry })))
}

export function getActiveSagepackTrustRing(): readonly SagepackTrustKey[] {
  return testRingOverride ?? SAGEPACK_OFFICIAL_TRUST_RING
}

export type SagepackTrustResolveOutcome =
  | { readonly ok: true; readonly key: SagepackTrustKey }
  | { readonly ok: false; readonly code: 'sagepack-kid-unknown' | 'sagepack-public-key-mismatch' | 'sagepack-public-key-untrusted' }

export function resolveSagepackTrustKey(input: {
  readonly kid: unknown
  readonly publicKeyPem: string
  readonly ring?: readonly SagepackTrustKey[]
}): SagepackTrustResolveOutcome {
  const ring = input.ring ?? getActiveSagepackTrustRing()
  const kid = typeof input.kid === 'string' && input.kid.trim() !== '' ? input.kid.trim() : null
  if (kid !== null) {
    const entry = ring.find((candidate) => candidate.kid === kid)
    if (entry === undefined) return { ok: false, code: 'sagepack-kid-unknown' }
    if (entry.algorithm !== 'ed25519' || entry.publicKeyPem !== input.publicKeyPem) {
      return { ok: false, code: 'sagepack-public-key-mismatch' }
    }
    return { ok: true, key: entry }
  }
  const entry = ring.find((candidate) => candidate.algorithm === 'ed25519' && candidate.publicKeyPem === input.publicKeyPem)
  if (entry === undefined) return { ok: false, code: 'sagepack-public-key-untrusted' }
  return { ok: true, key: entry }
}
