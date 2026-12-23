/** WT-02B.2B in-memory token vault: tokens never leave main, never persist, never log.
 * WT-02B.2E adds the non-secret session context (issuer provenance, timing, session ref)
 * that the Authority Runtime needs to build identity assertions.
 * A3 adds the in-memory refresh material and the epoch/ref CAS that makes a late refresh,
 * logout or new sign-in unable to overwrite a newer session. */
import { randomUUID } from 'node:crypto'

/** Claims a refresh must stay continuous with. Non-secret identity facts, main-only. */
export interface VaultVerifiedClaims {
  readonly issuer: string
  readonly subject: string
  readonly audience: readonly string[]
  readonly authorizedParty?: string
  readonly authenticatedAt?: number
  readonly nonce?: string
}

export interface VaultSession {
  readonly accessToken: string
  readonly idToken: string
  readonly displayName: string | null
  /** WT-02B.2C: opaque Sage-internal identity handle for this session (main-internal ref, never a token). */
  readonly identityHandle: string
  /** WT-02B.2E: exact verified issuer — non-secret provenance, never a subject. */
  readonly issuer: string
  /** WT-02B.2E: local accept moment (ISO UTC); deliberately not the token `iat` (IdP clock skew). */
  readonly authenticatedAt: string
  /** WT-02B.2E: verified id_token `exp` (ISO UTC); the authorization window never outlives it. */
  readonly expiresAt: string
  /** A3: the authorization-code response may omit it; then this session cannot auto-refresh. */
  readonly refreshToken?: string
  /** A3: verified claims (including subject) kept in main memory only for refresh continuity. */
  readonly verifiedClaims?: VaultVerifiedClaims
}

/** WT-02B.2E main-internal session context; five non-secret fields, replaced per sign-in. */
export interface VaultIdentitySession {
  readonly sessionRef: string
  readonly identityHandle: string
  readonly issuer: string
  readonly authenticatedAt: string
  readonly expiresAt: string
}

/** A3: an epoch/ref pair a caller pins for one operation; any later transition invalidates it. */
export interface VaultLease {
  readonly sessionRef: string
  readonly epoch: number
}

/** A3: the tokens a refresh may replace. `refreshToken` omitted means "keep the current one". */
export interface VaultRefreshCommit {
  readonly accessToken: string
  readonly idToken: string
  readonly refreshToken?: string
  readonly expiresAt: string
}

/** A3: what a main-owned refresher needs; never crosses to the renderer or the bridge. */
export interface VaultRefreshMaterial {
  readonly accessToken: string
  readonly identityHandle: string
  readonly idToken: string
  readonly refreshToken: string | null
  readonly verifiedClaims: VaultVerifiedClaims | null
  readonly expiresAt: string
}

export interface TokenVaultSnapshot {
  readonly status: 'signed-out' | 'signed-in'
  readonly displayName: string | null
}

export interface TokenVault {
  status(): 'signed-out' | 'pending' | 'signed-in'
  /** Opens the one pending flow and returns its opaque ref; null when a flow is already open/signed in. */
  beginPending(): string | null
  /** Applies only to the flow that opened this pending window; a stale flow never consumes a newer one. */
  signIn(flowRef: string, session: VaultSession): boolean
  signOut(): void
  snapshot(): TokenVaultSnapshot
  /** Main-internal session context (WT-02B.2E); null when signed out. Never part of the renderer-facing snapshot. */
  identitySession(): VaultIdentitySession | null
  /** Main-internal epoch/ref pair; every transition (sign-in, refresh, sign-out) invalidates it. */
  sessionLease(): VaultLease | null
  /** Main-internal refresh material; null when signed out. Never part of the public snapshot. */
  refreshMaterial(): VaultRefreshMaterial | null
  /** CAS: applies only while the lease still names the current session; mints a new sessionRef. */
  commitRefresh(lease: VaultLease, next: VaultRefreshCommit): boolean
  /** CAS: clears the session only when the lease still names it (a stale failure clears nothing). */
  clearIfCurrent(lease: VaultLease): boolean
  /** Replaces the in-memory session without touching persisted storage (offline memory-only state). */
  replaceSessionInMemory?(session: VaultSession): string | null
}

export function createTokenVault(options: {
  readonly mintSessionRef: () => string
  /** Opaque per-flow ref; tests inject a deterministic mint, production uses a random one. */
  readonly mintFlowRef?: () => string
}): TokenVault {
  let status: 'signed-out' | 'pending' | 'signed-in' = 'signed-out'
  let flowRef: string | null = null
  let epoch = 0
  let session: (VaultSession & { readonly sessionRef: string }) | null = null
  const mintFlow = options.mintFlowRef ?? (() => randomUUID())
  const isCurrent = (lease: VaultLease): boolean => session !== null && status === 'signed-in'
    && lease.epoch === epoch && lease.sessionRef === session.sessionRef
  return {
    status: () => status,
    beginPending(): string | null {
      // Spec §4.1: a login may only start from signed-out — signed-in requires an explicit logout first.
      if (status !== 'signed-out') return null
      flowRef = mintFlow()
      status = 'pending'
      return flowRef
    },
    signIn(ref: string, next: VaultSession): boolean {
      // A completed flow must not resurrect a session the user signed out of mid-flow, and a
      // callback from an older flow must never consume the currently open one.
      if (status !== 'pending' || flowRef === null || ref !== flowRef) return false
      flowRef = null
      // The ref is random, non-secret and non-bearer; minted once per accepted sign-in only.
      epoch += 1
      session = { ...next, sessionRef: options.mintSessionRef() }
      status = 'signed-in'
      return true
    },
    signOut(): void {
      // Drop references immediately; nothing persisted anywhere else by contract.
      session = null
      flowRef = null
      epoch += 1
      status = 'signed-out'
    },
    snapshot: () => session === null
      ? { status: 'signed-out' as const, displayName: null }
      : { status: 'signed-in' as const, displayName: session.displayName },
    identitySession: () => session === null ? null : {
      sessionRef: session.sessionRef,
      identityHandle: session.identityHandle,
      issuer: session.issuer,
      authenticatedAt: session.authenticatedAt,
      expiresAt: session.expiresAt,
    },
    sessionLease: () => session === null ? null : { sessionRef: session.sessionRef, epoch },
    refreshMaterial: () => session === null ? null : {
      accessToken: session.accessToken,
      identityHandle: session.identityHandle,
      idToken: session.idToken,
      refreshToken: session.refreshToken ?? null,
      verifiedClaims: session.verifiedClaims ?? null,
      expiresAt: session.expiresAt,
    },
    commitRefresh(lease: VaultLease, next: VaultRefreshCommit): boolean {
      if (!isCurrent(lease) || session === null) return false
      epoch += 1
      session = {
        ...session,
        accessToken: next.accessToken,
        idToken: next.idToken,
        expiresAt: next.expiresAt,
        ...(next.refreshToken === undefined ? {} : { refreshToken: next.refreshToken }),
        sessionRef: options.mintSessionRef(),
      }
      return true
    },
    clearIfCurrent(lease: VaultLease): boolean {
      if (!isCurrent(lease)) return false
      session = null
      epoch += 1
      status = 'signed-out'
      return true
    },
    replaceSessionInMemory(next: VaultSession): string | null {
      flowRef = null
      epoch += 1
      session = { ...next, sessionRef: options.mintSessionRef() }
      status = 'signed-in'
      return session.sessionRef
    },
  }
}
