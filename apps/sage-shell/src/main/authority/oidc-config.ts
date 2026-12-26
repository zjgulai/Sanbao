import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Environment-owned OIDC deployment inputs. No development client is compiled into the app:
 * a missing or malformed value resolves to a named failure and login stays unavailable. */
export interface OidcConfig {
  readonly issuer: string
  readonly clientId: string
  readonly redirectUri: string
  readonly scopes: string
  readonly resource: string
  readonly discoveryUrl: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly jwksUri: string
  readonly revocationEndpoint: string
  readonly loopbackPort: number
  readonly loginTimeoutMs: number
}

export type OidcConfigResult =
  | { readonly ok: true; readonly config: OidcConfig }
  | { readonly ok: false; readonly missing: readonly string[] }

const DEFAULT_LOGIN_TIMEOUT_MS = 5 * 60_000

function absoluteHttps(value: string | undefined): string | null {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    if (value.endsWith('/')) return null
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
    if (url.pathname !== '/' && url.pathname.endsWith('/')) return null
    return url.toString().replace(/\/$/, '')
  } catch {
    return null
  }
}

function loopbackRedirect(value: string | undefined): { readonly uri: string; readonly port: number } | null {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/callback') return null
    if (url.username || url.password || url.search || url.hash) return null
    if (url.port === '') return null
    const port = Number(url.port)
    if (!Number.isSafeInteger(port) || port < 0 || port > 65535) return null
    return { uri: url.toString(), port }
  } catch {
    return null
  }
}

const OIDC_ENV_KEYS = new Set([
  'SAGE_OIDC_ISSUER', 'SAGE_OIDC_CLIENT_ID', 'SAGE_OIDC_REDIRECT_URI',
  'SAGE_OIDC_RESOURCE', 'SAGE_OIDC_SCOPES', 'SAGE_OIDC_LOGIN_TIMEOUT_MS',
])

/** Packaged builds read one non-secret JSON document from Contents/Resources.
 * Only the known SAGE_OIDC_* keys are accepted; a missing or malformed file fails closed. */
export function resolveOidcConfigFile(path: string): OidcConfigResult {
  try {
    const raw = readFileSync(path, 'utf8')
    if (raw.length > 8192) return { ok: false, missing: ['oidc-config.json'] }
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, missing: ['oidc-config.json'] }
    }
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (OIDC_ENV_KEYS.has(key) && typeof value === 'string') env[key] = value
    }
    return resolveOidcConfig(env)
  } catch {
    return { ok: false, missing: ['oidc-config.json'] }
  }
}

/** One launch-time decision: packaged builds read the resource document; development
 * builds keep reading the injected SAGE_OIDC_* environment. */
export function resolveOidcConfigForLaunch(input: {
  readonly isPackaged: boolean
  readonly resourcesPath: string
  readonly env: Record<string, string | undefined>
}): OidcConfigResult {
  return input.isPackaged
    ? resolveOidcConfigFile(join(input.resourcesPath, 'oidc-config.json'))
    : resolveOidcConfig(input.env)
}

export const DEFAULT_OIDC_SCOPES =
  'openid profile email phone offline_access urn:logto:scope:organizations desktop.commerce.read desktop.store'

export function resolveOidcConfig(env: Record<string, string | undefined>): OidcConfigResult {
  const missing: string[] = []
  const issuer = absoluteHttps(env.SAGE_OIDC_ISSUER)
  if (issuer === null) missing.push('SAGE_OIDC_ISSUER')
  const resource = absoluteHttps(env.SAGE_OIDC_RESOURCE)
  if (resource === null) missing.push('SAGE_OIDC_RESOURCE')
  const redirect = loopbackRedirect(env.SAGE_OIDC_REDIRECT_URI)
  if (redirect === null) missing.push('SAGE_OIDC_REDIRECT_URI')
  const clientId = env.SAGE_OIDC_CLIENT_ID?.trim()
  if (!clientId) missing.push('SAGE_OIDC_CLIENT_ID')
  const scopes = (env.SAGE_OIDC_SCOPES?.trim() || DEFAULT_OIDC_SCOPES)
  if (!scopes.split(/\s+/).includes('openid')) missing.push('SAGE_OIDC_SCOPES')
  const timeout = Number(env.SAGE_OIDC_LOGIN_TIMEOUT_MS ?? DEFAULT_LOGIN_TIMEOUT_MS)
  if (!Number.isSafeInteger(timeout) || timeout <= 0) missing.push('SAGE_OIDC_LOGIN_TIMEOUT_MS')

  if (issuer === null || resource === null || redirect === null || !clientId || missing.length > 0) {
    return { ok: false, missing }
  }
  return {
    ok: true,
    config: {
      issuer,
      clientId,
      redirectUri: redirect.uri,
      scopes,
      resource,
      discoveryUrl: issuer + '/.well-known/openid-configuration',
      authorizationEndpoint: issuer + '/auth',
      tokenEndpoint: issuer + '/token',
      jwksUri: issuer + '/jwks',
      revocationEndpoint: issuer + '/token/revocation',
      loopbackPort: redirect.port,
      loginTimeoutMs: timeout,
    },
  }
}
