/**
 * ADR-0670 T1 (W5-03a): offline local sovereign identity.
 *
 * When the identity provider cannot be reached (`identity-refresh-unavailable`), a desktop that
 * previously held a session must not lock the owner out of their own local data. This module
 * seeds a clearly named, memory-only local operator session so the existing policy-driven local
 * reads / deterministic calculators / local exports keep working:
 *
 * - the session carries NO token, NO refresh token and NO verified claims, so the persistent
 *   token vault refuses to seal it to disk — a restart re-evaluates the real identity;
 * - `identity-refresh-rejected` (the provider explicitly said no) never reaches this path;
 * - no grant is invented: every policy decision still goes through the operator's
 *   `organization-policy.json`; this module only supplies a session window so the existing
 *   evaluators can run.
 */
import type { TokenVault, VaultIdentitySession } from './token-vault.js'

export const OFFLINE_SOVEREIGN_ISSUER = 'urn:sage:offline-sovereignty'
export const OFFLINE_SOVEREIGN_IDENTITY = 'identity:offline-local-operator'
export const OFFLINE_SOVEREIGN_DISPLAY_NAME = '本地离线操作员'
export const OFFLINE_SOVEREIGN_TTL_MS = 24 * 60 * 60 * 1000

export function offlineSovereignFacts(now: Date): {
  readonly displayName: string
  readonly identityHandle: string
  readonly issuer: string
  readonly authenticatedAt: string
  readonly expiresAt: string
} {
  return {
    displayName: OFFLINE_SOVEREIGN_DISPLAY_NAME,
    identityHandle: OFFLINE_SOVEREIGN_IDENTITY,
    issuer: OFFLINE_SOVEREIGN_ISSUER,
    authenticatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + OFFLINE_SOVEREIGN_TTL_MS).toISOString(),
  }
}

export function isOfflineSovereignSession(session: Pick<VaultIdentitySession, 'issuer'> | null): boolean {
  return session?.issuer === OFFLINE_SOVEREIGN_ISSUER
}

/**
 * Replaces any residual session with a memory-only local operator session and returns its new
 * `sessionRef`. Returns null when the vault cannot open a pending flow (e.g. an external flow
 * already took it) — the caller must then keep the original fail-closed behaviour.
 */
export function enterOfflineSovereignSession(vault: TokenVault, now: Date): string | null {
  if (vault.status() !== 'signed-out') vault.signOut()
  const flow = vault.beginPending()
  if (flow === null) return null
  const facts = offlineSovereignFacts(now)
  const signedIn = vault.signIn(flow, {
    accessToken: '',
    idToken: '',
    displayName: facts.displayName,
    identityHandle: facts.identityHandle,
    issuer: facts.issuer,
    authenticatedAt: facts.authenticatedAt,
    expiresAt: facts.expiresAt,
    // No verifiedClaims: the persistent vault's seal function refuses to write this session.
  })
  if (!signedIn) return null
  return vault.identitySession()?.sessionRef ?? null
}
