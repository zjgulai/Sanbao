/**
 * Host MCP SSRF Private-Network Classifier, OAuth 401 `WWW-Authenticate` Parser &
 * 3-State Circuit Breaker (`SAGE-W1-03`, `ADR-0666`).
 *
 * Host layer invariant: imports only `../base/*` and `node:*`.
 */
import { isIP } from 'node:net'

const METADATA_HOSTS = new Set([
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'instance-data.ec2.internal',
])

const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal'] as const

const QUERY_SECRET_KEYS = new Set([
  'token',
  'access_token',
  'api_key',
  'apikey',
  'secret',
  'client_secret',
  'auth',
  'password',
  'sig',
  'signature',
])

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'x-mcp-token',
  'x-api-key',
  'api-key',
  'cookie',
  'proxy-authorization',
])

export type McpCircuitState = 'closed' | 'open' | 'half-open'

export interface McpOAuthChallenge {
  readonly scheme: string
  readonly realm?: string
  readonly resourceMetadata?: string
  readonly scope?: string
  readonly error?: string
  readonly errorDescription?: string
  readonly rawHeader: string
}

export class McpHttpAuthChallengeError extends Error {
  readonly code = 'ERR_MCP_AUTH_CHALLENGE' as const
  readonly status = 401 as const
  readonly oauthChallenge: McpOAuthChallenge | null

  constructor(message: string, oauthChallenge: McpOAuthChallenge | null) {
    super(message)
    this.name = 'McpHttpAuthChallengeError'
    this.oauthChallenge = oauthChallenge
  }
}

export class McpCircuitOpenError extends Error {
  readonly code = 'ERR_MCP_CIRCUIT_OPEN' as const
  readonly retryAfterMs: number

  constructor(productSlug: string, retryAfterMs: number) {
    super(`ERR_MCP_CIRCUIT_OPEN: ${productSlug} circuit open (retry after ${String(retryAfterMs)}ms)`)
    this.name = 'McpCircuitOpenError'
    this.retryAfterMs = retryAfterMs
  }
}

export class McpJobQueueFullError extends Error {
  readonly code = 'ERR_MCP_JOB_QUEUE_FULL' as const

  constructor(detail: string) {
    super(`ERR_MCP_JOB_QUEUE_FULL: ${detail}`)
    this.name = 'McpJobQueueFullError'
  }
}

export function isLoopbackHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  return bare === 'localhost'
    || bare.endsWith('.localhost')
    || bare === '127.0.0.1'
    || bare.startsWith('127.')
    || bare === '::1'
    || bare === '0:0:0:0:0:0:0:1'
}

export function isAlwaysBlockedMetadataHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (METADATA_HOSTS.has(bare) || bare.endsWith('.internal')) return true
  const kind = isIP(bare)
  if (kind === 4) {
    const parts = bare.split('.').map((p) => Number.parseInt(p, 10))
    return parts[0] === 169 && parts[1] === 254
  }
  if (kind === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(bare)
    if (mapped?.[1] !== undefined) {
      const parts = mapped[1].split('.').map((p) => Number.parseInt(p, 10))
      return parts[0] === 169 && parts[1] === 254
    }
  }
  return false
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map((p) => Number.parseInt(p, 10))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a = -1, b = -1] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a >= 224) return true
  return false
}

function isPrivateIpv6(rawHost: string): boolean {
  const bare = rawHost.replace(/^\[|\]$/gu, '').toLowerCase()
  if (bare === '::1' || bare === '::' || bare === '0:0:0:0:0:0:0:1' || bare === '0:0:0:0:0:0:0:0') {
    return true
  }
  if (bare.startsWith('fc') || bare.startsWith('fd')) return true
  if (bare.startsWith('fe8') || bare.startsWith('fe9') || bare.startsWith('fea') || bare.startsWith('feb')) {
    return true
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(bare)
  if (mapped?.[1] !== undefined) return isPrivateIpv4(mapped[1])
  return false
}

export function isPrivateNetworkMcpHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (isAlwaysBlockedMetadataHost(bare)) return true
  if (bare === 'localhost' || bare === 'localhost.localdomain') return true
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => bare.endsWith(suffix))) return true
  const kind = isIP(bare)
  if (kind === 4) return isPrivateIpv4(bare)
  if (kind === 6) return isPrivateIpv6(bare)
  return false
}

export function hasSensitiveMcpHeaders(headers: Readonly<Record<string, string>>): boolean {
  return Object.entries(headers).some(([key, val]) => {
    const lower = key.toLowerCase()
    return (SENSITIVE_HEADER_NAMES.has(lower) || lower.includes('token') || lower.includes('secret'))
      && val.trim() !== ''
  })
}

export function stripSensitiveMcpHeaders(headers: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {}
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (SENSITIVE_HEADER_NAMES.has(lower) || lower.includes('token') || lower.includes('secret')) {
      continue
    }
    cleaned[key] = val
  }
  return cleaned
}

export function validateMcpHttpTargetUrl(
  rawUrl: string,
  headers: Readonly<Record<string, string>>,
  options?: { readonly allowPrivateNetwork?: boolean },
): URL {
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`mcp-http-scheme-refused: ${parsed.protocol}`)
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('mcp-http-url-credentials-refused')
  }
  for (const paramKey of parsed.searchParams.keys()) {
    if (QUERY_SECRET_KEYS.has(paramKey.trim().toLowerCase())) {
      throw new Error(`mcp-http-url-query-secret-forbidden: ${paramKey}`)
    }
  }
  if (isAlwaysBlockedMetadataHost(parsed.hostname)) {
    throw new Error(`mcp-http-ssrf-blocked: ${parsed.hostname}`)
  }
  if (options?.allowPrivateNetwork !== true && isPrivateNetworkMcpHost(parsed.hostname)) {
    throw new Error(`mcp-http-ssrf-blocked: private network blocked by default (${parsed.hostname})`)
  }
  if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname) && hasSensitiveMcpHeaders(headers)) {
    throw new Error(`mcp-http-plaintext-secret-forbidden: ${parsed.hostname}`)
  }
  return parsed
}

export function parseWwwAuthenticateChallenge(rawHeader: string | null): McpOAuthChallenge | null {
  if (rawHeader === null || rawHeader.trim() === '') return null
  const trimmed = rawHeader.trim()
  const schemeMatch = /^([A-Za-z0-9!#$%&'*+.^_`|~-]+)(?:\s+([\s\S]*))?$/u.exec(trimmed)
  if (schemeMatch === null || schemeMatch[1] === undefined) return null

  const scheme = schemeMatch[1]
  const rest = schemeMatch[2] ?? ''
  const params = new Map<string, string>()
  const paramRe = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|([^\s,]+))/gu
  for (const match of rest.matchAll(paramRe)) {
    const key = match[1]!.toLowerCase()
    const value = (match[2] ?? match[3] ?? '').replace(/\\"/gu, '"')
    params.set(key, value)
  }

  return {
    scheme,
    ...(params.has('realm') ? { realm: params.get('realm')! } : {}),
    ...(params.has('resource_metadata') ? { resourceMetadata: params.get('resource_metadata')! } : {}),
    ...(params.has('scope') ? { scope: params.get('scope')! } : {}),
    ...(params.has('error') ? { error: params.get('error')! } : {}),
    ...(params.has('error_description') ? { errorDescription: params.get('error_description')! } : {}),
    rawHeader: trimmed,
  }
}

export interface McpCircuitBreaker {
  beforeRequest(): void
  recordSuccess(): void
  recordFailure(): void
  getState(): McpCircuitState
}

export function createMcpCircuitBreaker(options?: {
  readonly productSlug?: string
  readonly failureThreshold?: number
  readonly cooldownMs?: number
  readonly nowMs?: () => number
}): McpCircuitBreaker {
  const slug = options?.productSlug ?? 'mcp'
  const threshold = Math.max(1, Math.trunc(options?.failureThreshold ?? 3))
  const cooldownMs = Math.max(1, Math.trunc(options?.cooldownMs ?? 60_000))
  const nowMs = options?.nowMs ?? (() => Date.now())

  let state: McpCircuitState = 'closed'
  let consecutiveFailures = 0
  let openedAt = 0

  return {
    beforeRequest() {
      if (state !== 'open') return
      const elapsed = nowMs() - openedAt
      if (elapsed >= cooldownMs) {
        state = 'half-open'
        return
      }
      throw new McpCircuitOpenError(slug, Math.max(1, cooldownMs - elapsed))
    },

    recordSuccess() {
      consecutiveFailures = 0
      state = 'closed'
    },

    recordFailure() {
      consecutiveFailures += 1
      if (state === 'half-open' || consecutiveFailures >= threshold) {
        state = 'open'
        openedAt = nowMs()
      }
    },

    getState() {
      if (state === 'open' && nowMs() - openedAt >= cooldownMs) {
        return 'half-open'
      }
      return state
    },
  }
}
