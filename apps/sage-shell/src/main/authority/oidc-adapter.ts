/** WT-02B.2B login adapter: system-browser auth-code + PKCE, kernel-verified, in-memory only.
 * Fully injected transports (fetch / openExternal / clock / loopback listener / randomness):
 * no Electron import here — production deps (shell.openExternal, node:http server) are assembled
 * by the main wiring task, keeping this module testable without a running Electron app. */
import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { verifyAuthorizationCallback, verifyCompactJws, verifyIdToken, verifyProviderMetadata, verifyRefreshedIdToken } from '../../security/oidc/index.js'
import type { OidcConfig } from './oidc-config.js'
import type { TokenVault, VaultRefreshMaterial } from './token-vault.js'
import { isRecord } from '../../base/record.js'

export type LoginErrorCode = 'idp-unreachable' | 'callback-invalid' | 'token-verification-failed' | 'login-scope-missing' | 'login-timeout' | 'login-in-progress' | 'login-superseded' | 'login-unconfigured' | 'login-port-in-use'
export type LoginOutcome = { readonly ok: true; readonly displayName: string | null } | { readonly ok: false; readonly code: LoginErrorCode }

/** A3: a refresh either yields the replacement tokens or names why it did not. The manager turns
 *  `identity-refresh-unavailable` (no local token / provider unreachable) and
 *  `identity-refresh-rejected` (grant refused / malformed / continuity failure) into its own
 *  sticky notice; neither ever carries provider text. */
export type RefreshOutcome =
  | {
      readonly ok: true
      readonly accessToken: string
      readonly expiresIn: number
      readonly refreshToken?: string
      readonly idToken?: string
      /** Present only when a new id_token was verified: the resolved identity must stay the same. */
      readonly identityHandle?: string
      readonly claims?: Record<string, unknown>
    }
  | { readonly ok: false; readonly code: 'identity-refresh-unavailable' | 'identity-refresh-rejected' }

export type RevocationOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'revocation-unavailable' | 'revocation-failed' }

export interface OidcAdapterDeps {
  /** Deployment inputs resolved once at bootstrap; null keeps login fail-closed. */
  readonly config: OidcConfig | null
  readonly fetchImpl: typeof fetch
  readonly openExternal: (url: string) => Promise<void>
  readonly now: () => number
  readonly listen: (port: number, handler: (req: IncomingMessage) => void) => Promise<void>
  readonly closeListen: () => Promise<void>
  readonly boundPort?: () => number
  readonly randomBytes: (n: number) => Buffer
  readonly loginTimeoutMs?: number
  /** WT-02B.2C: resolve the Sage-internal identity handle for the verified (issuer, subject).
   * WT-02B.2F: candidate org refs from the verified organization claim ride along as non-authoritative lookup hints. */
  readonly resolveIdentity: (input: {
    readonly issuer: string
    readonly subject: string
    readonly candidateOrgRefs: readonly string[]
  }) => { readonly identityHandle: string }
}

const MAX_DISCOVERY_BYTES = 64 * 1024
const MAX_JWKS_BYTES = 256 * 1024
const MAX_TOKEN_RESPONSE_BYTES = 64 * 1024
const MAX_JWKS_KEYS = 16
const MAX_CANDIDATE_ORG_REFS = 64
const MAX_CANDIDATE_ORG_REF_LENGTH = 128

/** WT-02B.2F: candidate organization refs from the verified `organization_data` claim (Logto,
 * requested via the `urn:logto:scope:organizations` scope). Lookup hints only — never membership
 * authority. Strict-whole: any malformed shape drops the entire claim (hints must not be
 * partially trusted), and nothing here ever fails a login. */
export function extractCandidateOrgRefs(claims: Record<string, unknown>): readonly string[] {
  const raw = claims.organization_data
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_CANDIDATE_ORG_REFS) return []
  const refs: string[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return []
    const id = (item as Record<string, unknown>).id
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      id !== id.trim() ||
      id.length > MAX_CANDIDATE_ORG_REF_LENGTH
    ) {
      return []
    }
    if (!refs.includes(id)) refs.push(id)
  }
  return refs
}

/** OIDC protocol scopes are not resource permissions. `desktop.store` is an optional product
 *  capability: a commerce-only user may sign in and read billing, while Store calls receive the
 *  server's named scope refusal. Every other requested resource scope remains required. */
const OIDC_PROTOCOL_SCOPES = new Set(['openid', 'profile', 'email', 'phone', 'offline_access', 'urn:logto:scope:organizations'])
const OPTIONAL_RESOURCE_SCOPES = new Set(['desktop.store'])

function requiredResourceScopes(config: OidcConfig): readonly string[] {
  return config.scopes.split(/\s+/).filter((scope) =>
    scope !== '' && !OIDC_PROTOCOL_SCOPES.has(scope) && !OPTIONAL_RESOURCE_SCOPES.has(scope))
}

type AccessTokenCheck =
  | { readonly ok: true; readonly exp: number | null }
  | { readonly ok: false; readonly code: 'invalid' | 'scope-missing' }

const MAX_TOKEN_LIFETIME_SECONDS = 31_536_000 * 10

/** Session expiry is the earliest reasonable positive bound: access_token.exp and expires_in. */
function resolveSessionExpiresAtSeconds(input: {
  readonly accessExp: number | null
  readonly expiresIn: unknown
  readonly now: number
}): number | null {
  const candidates: number[] = []
  if (input.accessExp !== null) {
    if (!Number.isFinite(input.accessExp)) return null
    // A verified access token at/past `now` (even inside the 60s skew tolerance) is expired:
    // fail closed rather than extending the session with a longer `expires_in`.
    if (input.accessExp <= input.now) return null
    candidates.push(input.accessExp)
  }
  if (
    typeof input.expiresIn === 'number'
    && Number.isFinite(input.expiresIn)
    && input.expiresIn > 0
    && input.expiresIn <= MAX_TOKEN_LIFETIME_SECONDS
  ) {
    const ttl = Math.floor(input.expiresIn)
    if (ttl > 0) candidates.push(input.now + ttl)
  }
  if (candidates.length === 0) return null
  const minimum = Math.min(...candidates)
  return Number.isFinite(minimum) && minimum > input.now ? minimum : null
}

function verifyAccessToken(input: {
  readonly token: unknown
  readonly jwks: unknown
  readonly config: OidcConfig
  readonly expectedSubject: string
  readonly now: number
  /** Login may rely on `expires_in` alone; refresh keeps requiring an explicit access-token exp. */
  readonly requireExp?: boolean
}): AccessTokenCheck {
  if (typeof input.token !== 'string' || input.token === '' || input.token.length > MAX_TOKEN_RESPONSE_BYTES) {
    return { ok: false, code: 'invalid' }
  }
  const jws = verifyCompactJws({ untrustedToken: input.token, jwks: input.jwks, acceptedAlgs: ['RS256', 'ES256', 'ES384'] })
  if (!jws.ok || !isRecord(jws.payload)) return { ok: false, code: 'invalid' }
  const payload = jws.payload
  if (payload.iss !== input.config.issuer) return { ok: false, code: 'invalid' }
  const audience = payload.aud
  const audienceOk = typeof audience === 'string'
    ? audience === input.config.resource
    : Array.isArray(audience) && audience.includes(input.config.resource)
  if (!audienceOk || payload.sub !== input.expectedSubject) return { ok: false, code: 'invalid' }
  let accessExp: number | null = null
  if (payload.exp === undefined) {
    if (input.requireExp === true) return { ok: false, code: 'invalid' }
  } else {
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= input.now - 60) {
      return { ok: false, code: 'invalid' }
    }
    accessExp = payload.exp
  }
  const granted = typeof payload.scope === 'string' ? payload.scope.split(/\s+/).filter((scope) => scope !== '') : []
  return requiredResourceScopes(input.config).every((scope) => granted.includes(scope))
    ? { ok: true, exp: accessExp }
    : { ok: false, code: 'scope-missing' }
}

async function fetchJsonWithLimit(fetchImpl: typeof fetch, url: string, limit: number): Promise<unknown | undefined> {
  const response = await fetchImpl(url)
  if (!response.ok) return undefined
  const text = await response.text()
  if (text.length > limit) return undefined
  try { return JSON.parse(text) } catch { return undefined }
}

export function createOidcAdapter(deps: OidcAdapterDeps) {
  const consumedStates = new Set<string>()
  let activePendingFlow: unknown = null
  return {
    async startLogin(vault: TokenVault): Promise<LoginOutcome> {
      const config = deps.config
      if (config === null) return { ok: false, code: 'login-unconfigured' }
      const flow = vault.beginPending()
      if (flow === null) return { ok: false, code: 'login-in-progress' }
      activePendingFlow = flow
      let timer: ReturnType<typeof setTimeout> | undefined
      let listening = false
      let state = ''
      try {
        state = deps.randomBytes(32).toString('base64url')
        const nonce = deps.randomBytes(32).toString('base64url')
        const verifier = deps.randomBytes(48).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        consumedStates.add(state)

        const discovery = await fetchJsonWithLimit(deps.fetchImpl, config.discoveryUrl, MAX_DISCOVERY_BYTES)
        if (discovery === undefined) return { ok: false, code: 'idp-unreachable' }
        const metadataOk = verifyProviderMetadata({
          untrusted: discovery,
          expected: {
            issuer: config.issuer,
            authorizationEndpoint: config.authorizationEndpoint,
            tokenEndpoint: config.tokenEndpoint,
            jwksUri: config.jwksUri,
          },
        })
        if (!metadataOk.ok) return { ok: false, code: 'idp-unreachable' }

        let callbackResolve: (query: Record<string, string> | null) => void
        const callbackPromise = new Promise<Record<string, string> | null>((resolve) => { callbackResolve = resolve })
        const timeoutMs = deps.loginTimeoutMs ?? config.loginTimeoutMs
        timer = setTimeout(() => callbackResolve(null), timeoutMs)
        timer.unref?.()

        try {
          await deps.listen(config.loopbackPort, (req: IncomingMessage) => {
            const activePort = deps.boundPort?.() ?? 0
            const portForUrl = config.loopbackPort === 0 && activePort > 0 ? activePort : config.loopbackPort
            const url = new URL(req.url ?? '/callback', `http://127.0.0.1:${String(portForUrl)}`)
            const query: Record<string, string> = {}
            for (const [k, v] of url.searchParams) query[k] = v
            callbackResolve(query)
          })
        } catch (error) {
          clearTimeout(timer)
          timer = undefined
          const errCode = (error as NodeJS.ErrnoException | null)?.code
          const errMessage = error instanceof Error ? error.message : String(error)
          if (errCode === 'EADDRINUSE' || /\bEADDRINUSE\b/u.test(errMessage)) {
            return { ok: false, code: 'login-port-in-use' }
          }
          throw error
        }
        listening = true

        const resolvedPort = deps.boundPort?.() ?? 0
        const effectiveRedirectUri = config.loopbackPort === 0 && resolvedPort > 0
          ? `http://127.0.0.1:${String(resolvedPort)}/callback`
          : config.redirectUri

        const authUrl = new URL(config.authorizationEndpoint)
        authUrl.searchParams.set('client_id', config.clientId)
        authUrl.searchParams.set('redirect_uri', effectiveRedirectUri)
        authUrl.searchParams.set('response_type', 'code')
        authUrl.searchParams.set('scope', config.scopes)
        authUrl.searchParams.set('state', state)
        authUrl.searchParams.set('nonce', nonce)
        authUrl.searchParams.set('code_challenge', challenge)
        authUrl.searchParams.set('code_challenge_method', 'S256')
        authUrl.searchParams.set('resource', config.resource)
        authUrl.searchParams.set('prompt', 'consent')
        await deps.openExternal(authUrl.toString())

        const query = await callbackPromise
        clearTimeout(timer)
        timer = undefined
        listening = false
        await deps.closeListen()

        const callback = verifyAuthorizationCallback({
          untrustedQuery: query ?? {},
          expectedState: state,
          consumeState: (s) => consumedStates.delete(s),
          codeVerifier: verifier,
        })
        if (!callback.ok) return { ok: false, code: query === null ? 'login-timeout' : 'callback-invalid' }

        const tokenResponse = await deps.fetchImpl(config.tokenEndpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: callback.authorizationCode,
            redirect_uri: effectiveRedirectUri,
            client_id: config.clientId,
            code_verifier: verifier,
            resource: config.resource,
          }).toString(),
        })
        if (!tokenResponse.ok) return { ok: false, code: 'token-verification-failed' }
        const tokenText = await tokenResponse.text()
        if (tokenText.length > MAX_TOKEN_RESPONSE_BYTES) return { ok: false, code: 'token-verification-failed' }
        let tokenJson: unknown
        try { tokenJson = JSON.parse(tokenText) } catch { return { ok: false, code: 'token-verification-failed' } }
        const record = tokenJson as Record<string, unknown>
        if (typeof record.id_token !== 'string') return { ok: false, code: 'token-verification-failed' }

        const jwks = await fetchJsonWithLimit(deps.fetchImpl, config.jwksUri, MAX_JWKS_BYTES)
        if (jwks === undefined) return { ok: false, code: 'idp-unreachable' }
        const keys = (jwks as { keys?: unknown[] }).keys
        if (!Array.isArray(keys) || keys.length > MAX_JWKS_KEYS) return { ok: false, code: 'idp-unreachable' }

        const verified = verifyIdToken({
          untrustedToken: record.id_token,
          jwks,
          expectedIssuer: config.issuer,
          clientId: config.clientId,
          expectedNonce: nonce,
          now: deps.now(),
          clockSkewSeconds: 60,
        })
        if (!verified.ok) return { ok: false, code: 'token-verification-failed' }

        const claims = verified.claims
        // WT-02B.2C: identity mapping needs the exact verified (issuer, subject); the kernel only
        // forces `iss`, so `sub` is guarded here — a token without both cannot mint a handle.
        // WT-02B.2E: `exp` passed the kernel's finite-number guard; re-narrowed here for the session record.
        if (typeof claims.iss !== 'string' || typeof claims.sub !== 'string' || typeof claims.exp !== 'number') {
          return { ok: false, code: 'token-verification-failed' }
        }
        const accessToken = record.access_token
        if (typeof accessToken !== 'string') return { ok: false, code: 'token-verification-failed' }
        const accessCheck = verifyAccessToken({ token: accessToken, jwks, config, expectedSubject: claims.sub, now: deps.now() })
        if (!accessCheck.ok) {
          return { ok: false, code: accessCheck.code === 'scope-missing' ? 'login-scope-missing' : 'token-verification-failed' }
        }
        const sessionExpiresAt = resolveSessionExpiresAtSeconds({
          accessExp: accessCheck.exp,
          expiresIn: record.expires_in,
          now: deps.now(),
        })
        if (sessionExpiresAt === null) return { ok: false, code: 'token-verification-failed' }
        const displayName = typeof claims.name === 'string' ? claims.name
          : typeof claims.username === 'string' ? claims.username : null
        const candidateOrgRefs = extractCandidateOrgRefs(claims)
        const rawAudience = claims.aud
        const audience: readonly string[] | null =
          typeof rawAudience === 'string' ? [rawAudience]
            : Array.isArray(rawAudience) && rawAudience.every((entry): entry is string => typeof entry === 'string') ? rawAudience
              : null
        if (audience === null) return { ok: false, code: 'token-verification-failed' }
        const verifiedClaims = {
          issuer: claims.iss,
          subject: claims.sub,
          audience,
          ...(typeof claims.azp === 'string' ? { authorizedParty: claims.azp } : {}),
          ...(typeof claims.auth_time === 'number' ? { authenticatedAt: claims.auth_time } : {}),
          ...(typeof claims.nonce === 'string' ? { nonce: claims.nonce } : {}),
        }
        const refreshToken = typeof record.refresh_token === 'string' && record.refresh_token !== ''
          ? record.refresh_token : undefined
        const { identityHandle } = deps.resolveIdentity({ issuer: claims.iss, subject: claims.sub, candidateOrgRefs })
        const applied = vault.signIn(flow, {
          accessToken,
          idToken: record.id_token,
          displayName,
          identityHandle,
          issuer: claims.iss,
          authenticatedAt: new Date(deps.now() * 1000).toISOString(),
          expiresAt: new Date(sessionExpiresAt * 1000).toISOString(),
          verifiedClaims,
          ...(refreshToken === undefined ? {} : { refreshToken }),
        })
        if (!applied) return { ok: false, code: 'login-superseded' }
        return { ok: true, displayName }
      } catch {
        return { ok: false, code: 'idp-unreachable' }
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        if (state !== '') consumedStates.delete(state)
        if (listening) {
          try { await deps.closeListen() } catch { /* best-effort listener cleanup */ }
        }
        // BUG-2.1a: only clear pending state when THIS flow still owns it.
        if (vault.status() === 'pending' && activePendingFlow === flow) vault.signOut()
        if (activePendingFlow === flow) activePendingFlow = null
      }
    },

    /** A3: one refresh-token grant. No background timer, no retry: the manager owns single-flight
     *  and invalidation; this method only performs the protocol against the verified endpoint. */
    async refreshSession(material: VaultRefreshMaterial): Promise<RefreshOutcome> {
      const config = deps.config
      if (config === null) return { ok: false, code: 'identity-refresh-unavailable' }
      // No local refresh token means this session cannot auto-recover at all.
      if (material.refreshToken === null || material.refreshToken === '') {
        return { ok: false, code: 'identity-refresh-unavailable' }
      }
      // Continuity cannot be checked without the original verified claims.
      if (material.verifiedClaims === null) return { ok: false, code: 'identity-refresh-rejected' }
      try {
        const discovery = await fetchJsonWithLimit(deps.fetchImpl, config.discoveryUrl, MAX_DISCOVERY_BYTES)
        if (discovery === undefined) return { ok: false, code: 'identity-refresh-unavailable' }
        const metadataOk = verifyProviderMetadata({
          untrusted: discovery,
          expected: {
            issuer: config.issuer,
            authorizationEndpoint: config.authorizationEndpoint,
            tokenEndpoint: config.tokenEndpoint,
            jwksUri: config.jwksUri,
          },
        })
        if (!metadataOk.ok) return { ok: false, code: 'identity-refresh-unavailable' }

        const response = await deps.fetchImpl(config.tokenEndpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: material.refreshToken,
            client_id: config.clientId,
            resource: config.resource,
          }).toString(),
        })
        if (!response.ok) return { ok: false, code: 'identity-refresh-rejected' }
        const text = await response.text()
        if (text.length > MAX_TOKEN_RESPONSE_BYTES) return { ok: false, code: 'identity-refresh-rejected' }
        let json: unknown
        try { json = JSON.parse(text) } catch { return { ok: false, code: 'identity-refresh-rejected' } }
        const record = isRecord(json) ? json : null
        if (record === null || typeof record.access_token !== 'string' || record.access_token === '') {
          return { ok: false, code: 'identity-refresh-rejected' }
        }
        const expiresIn = record.expires_in
        if (typeof expiresIn !== 'number' || !Number.isSafeInteger(expiresIn) || expiresIn <= 0 || expiresIn > 31_536_000 * 10) {
          return { ok: false, code: 'identity-refresh-rejected' }
        }
        const jwks = await fetchJsonWithLimit(deps.fetchImpl, config.jwksUri, MAX_JWKS_BYTES)
        if (jwks === undefined) return { ok: false, code: 'identity-refresh-unavailable' }
        const keys = (jwks as { keys?: unknown[] }).keys
        if (!Array.isArray(keys) || keys.length > MAX_JWKS_KEYS) return { ok: false, code: 'identity-refresh-unavailable' }
        if (!material.verifiedClaims ||
            !verifyAccessToken({ token: record.access_token, jwks, config,
              expectedSubject: material.verifiedClaims.subject, now: deps.now(), requireExp: true }).ok) {
          return { ok: false, code: 'identity-refresh-rejected' }
        }

        let refreshToken: string | undefined
        if (record.refresh_token !== undefined) {
          // Explicit null/empty/wrong type is a malformed rotation, never "keep silently".
          if (typeof record.refresh_token !== 'string' || record.refresh_token === '') {
            return { ok: false, code: 'identity-refresh-rejected' }
          }
          refreshToken = record.refresh_token
        }

        let idToken: string | undefined
        let identityHandle: string | undefined
        let claims: Record<string, unknown> | undefined
        if (record.id_token !== undefined) {
          if (typeof record.id_token !== 'string') return { ok: false, code: 'identity-refresh-rejected' }
          const verified = verifyRefreshedIdToken({
            untrustedToken: record.id_token,
            jwks,
            expectedIssuer: config.issuer,
            clientId: config.clientId,
            now: deps.now(),
            clockSkewSeconds: 60,
            previous: material.verifiedClaims,
          })
          if (!verified.ok) return { ok: false, code: 'identity-refresh-rejected' }
          const confirmed = verified.claims
          if (typeof confirmed.iss !== 'string' || typeof confirmed.sub !== 'string') {
            return { ok: false, code: 'identity-refresh-rejected' }
          }
          identityHandle = deps.resolveIdentity({ issuer: confirmed.iss, subject: confirmed.sub, candidateOrgRefs: [] }).identityHandle
          idToken = record.id_token
          claims = confirmed
        }
        return {
          ok: true,
          accessToken: record.access_token,
          expiresIn,
          ...(refreshToken === undefined ? {} : { refreshToken }),
          ...(idToken === undefined ? {} : { idToken }),
          ...(identityHandle === undefined ? {} : { identityHandle }),
          ...(claims === undefined ? {} : { claims }),
        }
      } catch {
        return { ok: false, code: 'identity-refresh-unavailable' }
      }
    },

    /** Best-effort refresh-token revocation; never throws and never blocks logout for long. */
    async revokeRefreshToken(refreshToken: string): Promise<RevocationOutcome> {
      const config = deps.config
      if (config === null) return { ok: false, code: 'revocation-unavailable' }
      if (typeof refreshToken !== 'string' || refreshToken === '') return { ok: true }
      try {
        const response = await deps.fetchImpl(config.revocationEndpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            token: refreshToken,
            token_type_hint: 'refresh_token',
            client_id: config.clientId,
          }).toString(),
          signal: AbortSignal.timeout(5000),
        })
        return response.ok ? { ok: true } : { ok: false, code: 'revocation-failed' }
      } catch {
        return { ok: false, code: 'revocation-unavailable' }
      }
    },
  }
}

export type OidcAdapter = ReturnType<typeof createOidcAdapter>
