/**
 * ADR-0670 T2 (W5-03b): controlled Logto fleet OIDC token passthrough for internal L1-EMG MCP
 * connectors.
 *
 * Security invariants:
 * - A connector declares only the resource scopes it needs (`logtoPassthrough.scopes`); the
 *   broker validates the verified Logto access token covers every declared scope and returns
 *   ONLY the declared scope set (extra granted scopes are never exposed or recorded).
 * - The token subject must match the declared/expected subject and the token organization must
 *   contain the expected organization; cross-subject / cross-organization tokens fail closed.
 * - Expired tokens trigger one injected refresh; a rejected refresh fails closed by name.
 * - The raw token exists only in the returned `authorizationHeader` for an outbound request; it
 *   is never persisted, serialized into connector declarations, or logged.
 */
import { isRecord } from '../../base/record.js'

export const OFFLINE_SOVEREIGN_ISSUER = 'urn:sage:offline-sovereignty'
const MAX_SCOPES = 32
const MAX_SCOPE_LENGTH = 128
const MAX_FIELD_LENGTH = 128
const MAX_TOKEN_LENGTH = 16 * 1024
const SCOPE_RE = /^[A-Za-z0-9][A-Za-z0-9:._/-]*$/u
const DECLARATION_KEYS = new Set(['scopes', 'organizationId', 'subject'])

export interface LogtoPassthroughDeclaration {
  readonly scopes: readonly string[]
  readonly organizationId?: string
  readonly subject?: string
}

export interface LogtoSessionToken {
  readonly accessToken: string
  readonly issuer: string
  readonly subject: string
  /** Subject/issuer claims decoded from the JWT payload when the token is a JWT. */
  readonly claimedSubject?: string
  readonly claimedIssuer?: string
  readonly scopes: readonly string[]
  readonly organizationIds: readonly string[]
  readonly expiresAtMs: number | null
}

export interface LogtoPassthroughGrant {
  readonly state: 'authorized'
  readonly authorizationHeader: string
  readonly scopes: readonly string[]
  readonly expiresAtMs: number | null
}

export type LogtoPassthroughRefusal = {
  readonly state: 'refused'
  readonly code: string
}

export type LogtoPassthroughResult = LogtoPassthroughGrant | LogtoPassthroughRefusal

function boundedString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > max || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null
  return trimmed
}

export function parseLogtoScopeList(raw: unknown): readonly string[] | null {
  let items: readonly unknown[]
  if (typeof raw === 'string') {
    items = raw.trim().split(/\s+/u).filter((entry) => entry !== '')
  } else if (Array.isArray(raw)) {
    items = raw
  } else {
    return null
  }
  if (items.length === 0 || items.length > MAX_SCOPES) return null
  const out: string[] = []
  for (const item of items) {
    if (typeof item !== 'string' || item.length > MAX_SCOPE_LENGTH || !SCOPE_RE.test(item)) return null
    if (!out.includes(item)) out.push(item)
  }
  return out.length === 0 ? null : out
}

/** Validate a connector's non-secret passthrough declaration. Unknown fields (including any
 *  attempted token/secret field) reject the whole declaration rather than being ignored. */
export function normalizeLogtoPassthroughDeclaration(raw: unknown): LogtoPassthroughDeclaration | null {
  if (!isRecord(raw)) return null
  if (!Object.keys(raw).every((key) => DECLARATION_KEYS.has(key))) return null
  if (!Object.hasOwn(raw, 'scopes')) return null
  const scopes = parseLogtoScopeList(raw.scopes)
  if (scopes === null) return null
  let organizationId: string | undefined
  if (raw.organizationId !== undefined) {
    const org = boundedString(raw.organizationId, MAX_FIELD_LENGTH)
    if (org === null) return null
    organizationId = org
  }
  let subject: string | undefined
  if (raw.subject !== undefined) {
    const sub = boundedString(raw.subject, MAX_FIELD_LENGTH)
    if (sub === null) return null
    subject = sub
  }
  return {
    scopes,
    ...(organizationId === undefined ? {} : { organizationId }),
    ...(subject === undefined ? {} : { subject }),
  }
}

export function parseAccessTokenClaims(accessToken: string): {
  readonly issuer?: string
  readonly subject?: string
  readonly scopes: readonly string[]
  readonly organizationIds: readonly string[]
  readonly expiresAtMs: number | null
} | null {
  if (typeof accessToken !== 'string' || accessToken.length === 0 || accessToken.length > MAX_TOKEN_LENGTH) return null
  const parts = accessToken.split('.')
  if (parts.length !== 3 || parts[1] === '') return null
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as unknown
  } catch {
    return null
  }
  if (!isRecord(payload)) return null
  const issuer = typeof payload.iss === 'string' && payload.iss !== '' ? payload.iss : undefined
  const subject = typeof payload.sub === 'string' && payload.sub !== '' ? payload.sub : undefined
  let scopes: readonly string[] = []
  if (typeof payload.scope === 'string') {
    scopes = [...new Set(payload.scope.split(/\s+/u).filter((entry) => entry !== ''))]
  } else if (Array.isArray(payload.scp)) {
    scopes = [...new Set(payload.scp.filter((entry): entry is string => typeof entry === 'string' && entry !== ''))]
  }
  const orgs = new Set<string>()
  if (typeof payload.organization_id === 'string' && payload.organization_id.trim() !== '') orgs.add(payload.organization_id.trim())
  if (typeof payload.org_id === 'string' && payload.org_id.trim() !== '') orgs.add(payload.org_id.trim())
  for (const field of ['organization_ids', 'organizations'] as const) {
    const value = payload[field]
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (typeof entry === 'string' && entry.trim() !== '') orgs.add(entry.trim())
      }
    }
  }
  if (Array.isArray(payload.organization_data)) {
    for (const entry of payload.organization_data) {
      if (isRecord(entry) && typeof entry.id === 'string' && entry.id.trim() !== '') orgs.add(entry.id.trim())
    }
  }
  const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) && payload.exp > 0
    ? Math.trunc(payload.exp * 1000)
    : null
  return {
    ...(issuer === undefined ? {} : { issuer }),
    ...(subject === undefined ? {} : { subject }),
    scopes,
    organizationIds: [...orgs],
    expiresAtMs: exp,
  }
}

/** Build the broker's token snapshot from a verified vault/logto session plus its JWT payload.
 *  Returns null for an offline-sovereign or empty session — never a synthetic token. */
export function buildLogtoSessionToken(input: {
  readonly accessToken: string
  readonly issuer: string
  readonly subject: string
  readonly expiresAtMs?: number | null
  readonly scopes?: readonly string[]
  readonly organizationIds?: readonly string[]
}): LogtoSessionToken | null {
  if (typeof input.accessToken !== 'string' || input.accessToken === '') return null
  if (input.issuer === OFFLINE_SOVEREIGN_ISSUER) return null
  const claims = parseAccessTokenClaims(input.accessToken)
  return {
    accessToken: input.accessToken,
    issuer: input.issuer,
    subject: input.subject,
    ...(claims?.subject === undefined ? {} : { claimedSubject: claims.subject }),
    ...(claims?.issuer === undefined ? {} : { claimedIssuer: claims.issuer }),
    scopes: claims?.scopes ?? input.scopes ?? [],
    organizationIds: claims?.organizationIds ?? input.organizationIds ?? [],
    expiresAtMs: claims?.expiresAtMs ?? input.expiresAtMs ?? null,
  }
}

export function authorizeLogtoPassthrough(input: {
  readonly declaration: LogtoPassthroughDeclaration
  readonly token: LogtoSessionToken | null
  readonly expectedSubject?: string | null
  readonly expectedOrganizationId?: string | null
  readonly nowMs?: number
}): LogtoPassthroughResult {
  const declaration = normalizeLogtoPassthroughDeclaration(input.declaration)
  if (declaration === null) return { state: 'refused', code: 'mcp-logto-declaration-invalid' }
  const token = input.token
  if (
    token === null
    || token.accessToken === ''
    || token.issuer === OFFLINE_SOVEREIGN_ISSUER
    || token.subject.trim() === ''
  ) {
    return { state: 'refused', code: 'mcp-logto-token-unavailable' }
  }
  if (token.claimedIssuer !== undefined && token.claimedIssuer !== token.issuer) {
    return { state: 'refused', code: 'mcp-logto-issuer-mismatch' }
  }
  if (token.claimedSubject !== undefined && token.claimedSubject !== token.subject) {
    return { state: 'refused', code: 'mcp-logto-subject-mismatch' }
  }
  const expectedSubject = declaration.subject ?? input.expectedSubject ?? null
  if (expectedSubject !== null && expectedSubject !== '' && token.subject !== expectedSubject) {
    return { state: 'refused', code: 'mcp-logto-subject-mismatch' }
  }
  const expectedOrganization = declaration.organizationId ?? input.expectedOrganizationId ?? null
  if (expectedOrganization !== null && expectedOrganization !== '' && !token.organizationIds.includes(expectedOrganization)) {
    return { state: 'refused', code: 'mcp-logto-organization-mismatch' }
  }
  const nowMs = input.nowMs ?? Date.now()
  if (token.expiresAtMs !== null && token.expiresAtMs <= nowMs) {
    return { state: 'refused', code: 'mcp-logto-token-expired' }
  }
  const granted = new Set(token.scopes)
  if (!declaration.scopes.every((scope) => granted.has(scope))) {
    return { state: 'refused', code: 'mcp-logto-scope-denied' }
  }
  return {
    state: 'authorized',
    authorizationHeader: `Bearer ${token.accessToken}`,
    // Clipped grant: only connector-declared scopes cross this boundary.
    scopes: [...declaration.scopes],
    expiresAtMs: token.expiresAtMs,
  }
}

export interface LogtoMcpPassthroughDeps {
  readonly readToken: () => Promise<LogtoSessionToken | null> | LogtoSessionToken | null
  readonly refreshToken?: () => Promise<boolean> | boolean
  readonly expectedSubject?: () => string | null
  readonly expectedOrganizationId?: () => string | null
  readonly nowMs?: () => number
}

export interface LogtoMcpPassthroughBroker {
  resolve(
    serverName: string,
    declaration: LogtoPassthroughDeclaration,
    options?: { readonly forceRefresh?: boolean },
  ): Promise<LogtoPassthroughResult>
}

export function createLogtoMcpPassthroughBroker(deps: LogtoMcpPassthroughDeps): LogtoMcpPassthroughBroker {
  const nowMs = deps.nowMs ?? (() => Date.now())
  let refreshInFlight: Promise<boolean> | null = null

  const runRefresh = async (): Promise<boolean> => {
    if (deps.refreshToken === undefined) return false
    if (refreshInFlight === null) {
      refreshInFlight = Promise.resolve(deps.refreshToken())
        .then((ok) => ok === true)
        .catch(() => false)
        .finally(() => { refreshInFlight = null })
    }
    return refreshInFlight
  }

  const authorize = async (
    declaration: LogtoPassthroughDeclaration,
  ): Promise<LogtoPassthroughResult> => {
    const token = await deps.readToken()
    return authorizeLogtoPassthrough({
      declaration,
      token,
      expectedSubject: deps.expectedSubject?.() ?? null,
      expectedOrganizationId: deps.expectedOrganizationId?.() ?? null,
      nowMs: nowMs(),
    })
  }

  return {
    async resolve(serverName, declaration, options) {
      void serverName
      const normalized = normalizeLogtoPassthroughDeclaration(declaration)
      if (normalized === null) return { state: 'refused', code: 'mcp-logto-declaration-invalid' }
      if (options?.forceRefresh === true) {
        const refreshed = await runRefresh()
        if (!refreshed) return { state: 'refused', code: 'mcp-logto-refresh-failed' }
        return authorize(normalized)
      }
      const first = await authorize(normalized)
      if (first.state === 'refused' && first.code === 'mcp-logto-token-expired') {
        const refreshed = await runRefresh()
        if (!refreshed) return { state: 'refused', code: 'mcp-logto-refresh-failed' }
        return authorize(normalized)
      }
      return first
    },
  }
}
