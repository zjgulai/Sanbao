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
  /** Revoke the active matter context and the projection-read ledger (old refs must not survive).
   *  `reason` distinguishes a successful token rotation (`refreshed`) from a lost session (`lost`). */
  readonly invalidate: (reason?: 'refreshed' | 'lost') => void
  /** ADR-0670 T1: called only when the refresh endpoint is UNREACHABLE (`identity-refresh-unavailable`).
   *  Production seeds a memory-only local offline session and returns its new sessionRef; null
   *  keeps the original fail-closed answer. Absent (tests / strict callers) → unchanged behaviour. */
  readonly enterOfflineSovereign?: () => string | null
}

export function createIdentitySessionManager(deps: IdentitySessionManagerDeps): IdentitySessionManager {
  let inFlight: { readonly sessionRef: string, readonly promise: Promise<Freshness> } | null = null
  // A failure belongs to the session that hit it: a later (different) sessionRef clears it.
  let failure: { readonly code: IdentityFailureCode, readonly sessionRef: string | null } | null = null

  const fail = (lease: Parameters<TokenVault['clearIfCurrent']>[0], code: IdentityFailureCode): Freshness => {
    if (!deps.vault.clearIfCurrent(lease)) {
      return { state: 'signed-out', code: 'identity-refresh-superseded' }
    }
    failure = { code, sessionRef: lease.sessionRef }
    deps.invalidate('lost')
    return { state: 'signed-out', code }
  }

  const runRefresh = async (): Promise<Freshness> => {
    const lease = deps.vault.sessionLease()
    const material = deps.vault.refreshMaterial()
    if (lease === null || material === null) return { state: 'signed-out', code: failure?.code ?? null }
    // No local refresh token: this session cannot auto-recover; fail closed and clear it.
    // Never enter offline sovereignty without an actual unreachable-provider answer (XREPO-10/15).
    if (material.refreshToken === null) {
      return fail(lease, 'identity-refresh-unavailable')
    }

    const outcome = await deps.refresh(material)
    if (!outcome.ok) {
      // ADR-0670 T1: an unreachable identity service degrades into the memory-only local offline
      // session instead of locking the owner out. The sealed on-disk session file is preserved so
      // a later online restart can hydrate and refresh again.
      if (outcome.code === 'identity-refresh-unavailable') {
        const current = deps.vault.sessionLease()
        if (current === null || current.epoch !== lease.epoch || current.sessionRef !== lease.sessionRef) {
          return { state: 'signed-out', code: 'identity-refresh-superseded' }
        }
        const offlineRef = deps.enterOfflineSovereign?.()
        if (offlineRef !== null && offlineRef !== undefined) {
          failure = { code: outcome.code, sessionRef: offlineRef }
          deps.invalidate('refreshed')
          return { state: 'fresh' }
        }
        return fail(lease, outcome.code)
      }
      // A logout or newer sign-in happened during the grant: the answer is stale, not a failure.
      if (!deps.vault.clearIfCurrent(lease)) return { state: 'signed-out', code: 'identity-refresh-superseded' }
      failure = { code: outcome.code, sessionRef: lease.sessionRef }
      deps.invalidate('lost')
      return { state: 'signed-out', code: outcome.code }
    }
    // A new id_token must resolve the same Sage identity; anything else is a rejected grant.
    if (outcome.identityHandle !== undefined && outcome.identityHandle !== material.identityHandle) {
      return fail(lease, 'identity-refresh-rejected')
    }
    const maxExpiresIn = 31_536_000 * 10
    const safeExpiresIn = Math.min(Math.max(1, outcome.expiresIn), maxExpiresIn)
    const committed = deps.vault.commitRefresh(lease, {
      accessToken: outcome.accessToken,
      idToken: outcome.idToken ?? material.idToken,
      ...(outcome.refreshToken === undefined ? {} : { refreshToken: outcome.refreshToken }),
      expiresAt: new Date((deps.now() + safeExpiresIn) * 1000).toISOString(),
    })
    if (!committed) return { state: 'signed-out', code: 'identity-refresh-superseded' }
    failure = null
    deps.invalidate('refreshed')
    return { state: 'fresh' }
  }

  const expired = (material: VaultRefreshMaterial): boolean => {
    const expiresAt = Date.parse(material.expiresAt)
    // Fail closed: malformed expiresAt must trigger refresh/reauth, never stay permanently fresh.
    if (!Number.isFinite(expiresAt)) return true
    return deps.now() * 1000 >= expiresAt
  }

  return {
    async ensureFresh(): Promise<Freshness> {
      if (deps.vault.status() !== 'signed-in') {
        return { state: 'signed-out', code: failure?.code ?? null }
      }
      const material = deps.vault.refreshMaterial()
      const current = deps.vault.sessionLease()
      if (material === null || current === null) return { state: 'signed-out', code: failure?.code ?? null }
      // A new session (different ref from the failed one) clears the sticky notice.
      if (failure !== null && current.sessionRef !== failure.sessionRef) {
        failure = null
      }
      if (!expired(material)) return { state: 'fresh' }
      if (inFlight === null || inFlight.sessionRef !== current.sessionRef) {
        const sessionRef = current.sessionRef
        const promise = runRefresh().finally(() => {
          if (inFlight?.promise === promise) inFlight = null
        })
        inFlight = { sessionRef, promise }
      }
      return inFlight.promise
    },
    lastFailure(matterRef: string): IdentityFailureCode | null {
      void matterRef
      return failure?.code ?? null
    },
  }
}
