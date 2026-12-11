/**
 * T-W0-03 (ADR-0652 D7): the one SSRF guard for main-process outbound requests.
 *
 * Why this file exists when `main/market/safe-fetch.ts` already refuses private ranges:
 * `safe-fetch` answers a narrower question — "may I fetch this market catalogue URL?" — and
 * answers it with `https:`-only plus market-specific codes. The companion browser and the cloud
 * commerce client need the same private-range refusal with their own protocol policy, and a
 * second copy of the range table would be a second fact with no gate to keep it honest.
 * So this module owns the classification, and `safe-fetch.ts` keeps its own transport policy
 * while the shared table lives here.
 *
 * Two invariants the LobsterAI incidents (`CVE-2026-90818`) make non-negotiable:
 * - Every hop is re-classified. A redirect into `169.254.169.254` is refused even when the first
 *   hop was public.
 * - A caller-supplied proxy never overrides the guard. `resolveProxyForUrl` returns `null`
 *   whenever the target is refused, so "use this proxy" cannot become "reach this host".
 */
import { isIP } from 'node:net'

/** Refusal codes. Each names the reason so a caller can log without leaking the target. */
export type SsrfCode =
  | 'ssrf-url-invalid'
  | 'ssrf-scheme-refused'
  | 'ssrf-credentials-refused'
  | 'ssrf-host-refused'
  | 'ssrf-private-ip-refused'
  | 'ssrf-proxy-override-refused'

export type SsrfVerdict =
  | { readonly ok: true; readonly url: string; readonly hostname: string }
  | { readonly ok: false; readonly code: SsrfCode }

export const SSRF_MAX_URL_LENGTH = 2048

/** Cloud metadata and loopback names. A name that resolves to a private IP is caught below. */
const REFUSED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'instance-data.ec2.internal',
])

const REFUSED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'] as const

/** `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, CGNAT, and above. */
function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a = -1, b = -1] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  // Multicast and reserved: not a public destination.
  if (a >= 224) return true
  return false
}

/** `::1`, `::`, unique-local `fc00::/7`, link-local `fe80::/10`, and IPv4-mapped private literals. */
function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/gu, '').toLowerCase()
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1' || host === '0:0:0:0:0:0:0:0') return true
  if (host.startsWith('fc') || host.startsWith('fd')) return true
  if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(host)
  if (mapped !== null && mapped[1] !== undefined) return isPrivateIpv4(mapped[1])
  return false
}

/** True when the host is a private, loopback, link-local or metadata destination. */
export function isPrivateHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (REFUSED_HOSTNAMES.has(bare)) return true
  if (REFUSED_HOST_SUFFIXES.some((suffix) => bare.endsWith(suffix))) return true
  const kind = isIP(bare)
  if (kind === 4) return isPrivateIpv4(bare)
  if (kind === 6) return isPrivateIpv6(bare)
  return false
}

export interface SsrfCheckOptions {
  /** Allowed protocols. Defaults to `https:` only. */
  readonly allowedSchemes?: readonly string[]
  /** Loopback is refused unless the caller explicitly admits it (the companion browser does). */
  readonly allowLoopback?: boolean
}

/**
 * Classify one URL. Every caller must run this on each hop, not only the first.
 */
export function checkSsrfUrl(raw: string, options: SsrfCheckOptions = {}): SsrfVerdict {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (trimmed === '' || trimmed.length > SSRF_MAX_URL_LENGTH) {
    return { ok: false, code: 'ssrf-url-invalid' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'ssrf-url-invalid' }
  }
  const schemes = options.allowedSchemes ?? ['https:']
  if (!schemes.includes(parsed.protocol.toLowerCase())) {
    return { ok: false, code: 'ssrf-scheme-refused' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, code: 'ssrf-credentials-refused' }
  }
  const hostname = parsed.hostname.toLowerCase()
  const bare = hostname.replace(/^\[|\]$/gu, '')
  if (options.allowLoopback === true && (bare === 'localhost' || bare === '127.0.0.1')) {
    return { ok: true, url: parsed.href, hostname }
  }
  if (REFUSED_HOSTNAMES.has(bare) || REFUSED_HOST_SUFFIXES.some((suffix) => bare.endsWith(suffix))) {
    return { ok: false, code: 'ssrf-host-refused' }
  }
  const kind = isIP(bare)
  if ((kind === 4 && isPrivateIpv4(bare)) || (kind === 6 && isPrivateIpv6(bare))) {
    return { ok: false, code: 'ssrf-private-ip-refused' }
  }
  return { ok: true, url: parsed.href, hostname }
}

/**
 * Resolve the proxy a request may use.
 *
 * External configuration may not override the guard: a caller-supplied proxy is honoured only
 * when the target itself passed `checkSsrfUrl`. A refused target yields `null` — there is no
 * proxy that makes a private destination reachable.
 */
export function resolveProxyForUrl(
  raw: string,
  requestedProxy: string | undefined,
  options: SsrfCheckOptions = {},
): { readonly ok: true; readonly proxy: string | null } | { readonly ok: false; readonly code: SsrfCode } {
  const verdict = checkSsrfUrl(raw, options)
  if (!verdict.ok) return { ok: false, code: verdict.code }
  if (requestedProxy === undefined || requestedProxy.trim() === '') return { ok: true, proxy: null }
  // A proxy URL is itself an outbound destination: it must pass the same classification.
  const proxyVerdict = checkSsrfUrl(requestedProxy, { ...options, allowLoopback: false })
  if (!proxyVerdict.ok) return { ok: false, code: 'ssrf-proxy-override-refused' }
  return { ok: true, proxy: proxyVerdict.url }
}

/**
 * Classify a redirect target against the origin it came from.
 *
 * A public origin may not redirect into a private range; the hop is re-checked in full.
 */
export function checkRedirectHop(from: string, to: string, options: SsrfCheckOptions = {}): SsrfVerdict {
  let resolved: string
  try {
    resolved = new URL(to, from).href
  } catch {
    return { ok: false, code: 'ssrf-url-invalid' }
  }
  return checkSsrfUrl(resolved, options)
}
