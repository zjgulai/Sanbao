/** OIDC Core §12.2 refresh-response ID-token continuity (A3).
 *
 * A refresh response MAY omit `id_token`. When present, the token must describe the SAME
 * authentication: `iss`/`sub`/`aud` unchanged, `auth_time` unchanged when carried, `azp`
 * continuous, and `nonce` absent (SHOULD NOT be present) or exactly the original value.
 * Ordinary JWS/exp/nbf/iat checks still apply. Fail closed on every mismatch.
 */
import { timingSafeEqual } from 'node:crypto'
import { verifyCompactJws, type JwsRejection } from './jws.js'

export type RefreshRejection =
  | JwsRejection | 'missing-claim' | 'expired' | 'not-yet-valid' | 'iat-unreasonable'
  | 'continuity-mismatch'

export interface RefreshContinuity {
  readonly subject: string
  readonly audience: readonly string[]
  readonly authorizedParty?: string
  readonly authenticatedAt?: number
  readonly nonce?: string
}

function sameSecret(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sameAudience(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  if (leftSet.size !== rightSet.size) return false
  for (const entry of leftSet) {
    if (!rightSet.has(entry)) return false
  }
  for (const entry of rightSet) {
    if (!leftSet.has(entry)) return false
  }
  return true
}

export function verifyRefreshedIdToken(input: {
  readonly untrustedToken: string
  readonly jwks: unknown
  readonly expectedIssuer: string
  readonly clientId: string
  readonly now: number
  readonly clockSkewSeconds: number
  readonly previous: RefreshContinuity
}): { readonly ok: true; readonly claims: Record<string, unknown> } | { readonly ok: false; readonly reason: RefreshRejection } {
  const jws = verifyCompactJws({ untrustedToken: input.untrustedToken, jwks: input.jwks, acceptedAlgs: ['RS256', 'ES256', 'ES384'] })
  if (!jws.ok) return { ok: false, reason: jws.reason }
  const claims = jws.payload as Record<string, unknown>
  if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) return { ok: false, reason: 'missing-claim' }

  if (typeof claims.iss !== 'string' || !sameSecret(claims.iss, input.expectedIssuer)) return { ok: false, reason: 'continuity-mismatch' }
  const aud = claims.aud
  const audiences = typeof aud === 'string' ? [aud] : Array.isArray(aud) && aud.every((entry) => typeof entry === 'string') ? aud : undefined
  if (audiences === undefined) return { ok: false, reason: 'missing-claim' }
  if (!audiences.includes(input.clientId)) return { ok: false, reason: 'continuity-mismatch' }
  // Multi-audience tokens must name this client as the authorized party, as at login.
  if (audiences.length > 1 && claims.azp !== input.clientId) return { ok: false, reason: 'continuity-mismatch' }

  const skew = input.clockSkewSeconds
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) return { ok: false, reason: 'missing-claim' }
  if (input.now - claims.exp > skew) return { ok: false, reason: 'expired' }
  if (typeof claims.nbf === 'number' && Number.isFinite(claims.nbf) && claims.nbf - input.now > skew) {
    return { ok: false, reason: 'not-yet-valid' }
  }
  if (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat)) return { ok: false, reason: 'missing-claim' }
  if (claims.iat - input.now > skew) return { ok: false, reason: 'iat-unreasonable' }

  // §12.2 continuity against the original authentication.
  if (typeof claims.sub !== 'string' || !sameSecret(claims.sub, input.previous.subject)) {
    return { ok: false, reason: 'continuity-mismatch' }
  }
  if (!sameAudience(audiences, input.previous.audience)) return { ok: false, reason: 'continuity-mismatch' }
  if (input.previous.authorizedParty !== undefined && claims.azp !== input.previous.authorizedParty) {
    return { ok: false, reason: 'continuity-mismatch' }
  }
  if (claims.auth_time !== undefined) {
    if (typeof claims.auth_time !== 'number' || input.previous.authenticatedAt === undefined
      || claims.auth_time !== input.previous.authenticatedAt) {
      return { ok: false, reason: 'continuity-mismatch' }
    }
  }
  // SHOULD NOT be present; when present it must equal the original nonce.
  if (claims.nonce !== undefined) {
    if (typeof claims.nonce !== 'string' || input.previous.nonce === undefined
      || !sameSecret(claims.nonce, input.previous.nonce)) {
      return { ok: false, reason: 'continuity-mismatch' }
    }
  }
  return { ok: true, claims }
}
