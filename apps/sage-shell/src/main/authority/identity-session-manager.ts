/** A3: the one owner of identity freshness.
 *
 * - `now >= authorityExpiresAt` is the only trigger; there is no background timer or pre-refresh.
 * - Concurrent callers share one in-flight refresh (single-flight).
 * - A successful refresh mints a new sessionRef through the vault's epoch/ref CAS and calls the
 *   boundary invalidator exactly once: old active context, actor scope and read ledger die with
 *   the old ref; they are never migrated.
 * - A failure clears the session only while it is still the current one and records a sticky,
 *   non-secret code until the next successful sign-in. A refresh superseded by logout or a newer
 *   sign-in records nothing.
 */
import type { RefreshOutcome } from './oidc-adapter.js'
import type { TokenVault, VaultRefreshMaterial } from './token-vault.js'

export type IdentityFailureCode = 'identity-refresh-unavailable' | 'identity-refresh-rejected'
export type FreshnessCode = IdentityFailureCode | 'identity-refresh-superseded'

export type Freshness =
  | { readonly state: 'fresh' }
  | { readonly state: 'signed-out', readonly code: FreshnessCode | null }

export interface IdentitySessionManager {
  /** Ensures one fresh session fact for this request; never fetches a still-valid session. */
  ensureFresh(): Promise<Freshness>
  /** Sticky failure from the last failed refresh, cleared by the next successful sign-in. */
  lastFailure(matterRef: string): IdentityFailureCode | null
}

export interface IdentitySessionManagerDeps {
  readonly vault: TokenVault
  /** The adapter's protocol only; this manager owns single-flight, CAS and invalidation. */
  readonly refresh: (material: VaultRefreshMaterial) => Promise<RefreshOutcome>
  /** Seconds since the epoch (the adapter/verifier clock unit). */
  readonly now: () => number
  /** Revoke the active matter context and the projection-read ledger (old refs must not survive). */
  readonly invalidate: () => void
}

export function createIdentitySessionManager(deps: IdentitySessionManagerDeps): IdentitySessionManager {
  let inFlight: Promise<Freshness> | null = null
  // A failure belongs to the session that hit it: a later (different) sessionRef clears it.
  let failure: { readonly code: IdentityFailureCode, readonly sessionRef: string | null } | null = null

  const fail = (lease: Parameters<TokenVault['clearIfCurrent']>[0], code: IdentityFailureCode): Freshness => {
    const sessionRef = lease.sessionRef
    deps.vault.clearIfCurrent(lease)
    failure = { code, sessionRef }
    deps.invalidate()
    return { state: 'signed-out', code }
  }

  const runRefresh = async (): Promise<Freshness> => {
    const lease = deps.vault.sessionLease()
    const material = deps.vault.refreshMaterial()
    if (lease === null || material === null) return { state: 'signed-out', code: failure?.code ?? null }
    // No local refresh token: this session cannot auto-recover; clear it and say so.
    if (material.refreshToken === null) return fail(lease, 'identity-refresh-unavailable')

    const outcome = await deps.refresh(material)
    if (!outcome.ok) {
      // A logout or newer sign-in happened during the grant: the answer is stale, not a failure.
      if (!deps.vault.clearIfCurrent(lease)) return { state: 'signed-out', code: 'identity-refresh-superseded' }
      failure = { code: outcome.code, sessionRef: lease.sessionRef }
      deps.invalidate()
      return { state: 'signed-out', code: outcome.code }
    }
    // A new id_token must resolve the same Sage identity; anything else is a rejected grant.
    if (outcome.identityHandle !== undefined && outcome.identityHandle !== material.identityHandle) {
      return fail(lease, 'identity-refresh-rejected')
    }
    const committed = deps.vault.commitRefresh(lease, {
      accessToken: outcome.accessToken,
      idToken: outcome.idToken ?? material.idToken,
      ...(outcome.refreshToken === undefined ? {} : { refreshToken: outcome.refreshToken }),
      expiresAt: new Date((deps.now() + outcome.expiresIn) * 1000).toISOString(),
    })
    if (!committed) return { state: 'signed-out', code: 'identity-refresh-superseded' }
    failure = null
    deps.invalidate()
    return { state: 'fresh' }
  }

  const expired = (material: VaultRefreshMaterial): boolean => {
    const expiresAt = Date.parse(material.expiresAt)
    return Number.isFinite(expiresAt) && deps.now() * 1000 >= expiresAt
  }

  return {
    async ensureFresh(): Promise<Freshness> {
      if (deps.vault.status() !== 'signed-in') {
        return { state: 'signed-out', code: failure?.code ?? null }
      }
      const material = deps.vault.refreshMaterial()
      if (material === null) return { state: 'signed-out', code: failure?.code ?? null }
      // A new session (different ref from the failed one) clears the sticky notice.
      if (failure !== null) {
        const current = deps.vault.sessionLease()
        if (current !== null && current.sessionRef !== failure.sessionRef) failure = null
      }
      if (!expired(material)) return { state: 'fresh' }
      if (inFlight === null) inFlight = runRefresh().finally(() => { inFlight = null })
      return inFlight
    },
    lastFailure(matterRef: string): IdentityFailureCode | null {
      void matterRef
      return failure?.code ?? null
    },
  }
}
