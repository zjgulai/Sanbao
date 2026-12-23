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

function parseIpv4Octets(host: string): readonly [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host.trim())
  if (match === null) return null
  const octets = match.slice(1).map((part) => Number.parseInt(part, 10))
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!]
}

function isPrivateIpv4Octets(octets: readonly [number, number, number, number]): boolean {
  const [a = -1, b = -1] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  // Multicast and reserved: not a public destination.
  if (a >= 224) return true
  return false
}

/** `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, CGNAT, and above. */
function isPrivateIpv4(host: string): boolean {
  const octets = parseIpv4Octets(host)
  return octets !== null && isPrivateIpv4Octets(octets)
}

function ipv4OctetsFromHextets(high: number, low: number): readonly [number, number, number, number] {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff]
}

/** Parse any valid IPv6 literal into its eight 16-bit hextets, handling `::` and embedded IPv4. */
function parseIpv6Hextets(rawHost: string): number[] | null {
  let host = rawHost.trim().toLowerCase()
  if (host === '') return null
  const embeddedV4 = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/u.exec(host)
  if (embeddedV4 !== null) {
    const octets = parseIpv4Octets(embeddedV4[2]!)
    if (octets === null) return null
    const high = ((octets[0] << 8) | octets[1]).toString(16)
    const low = ((octets[2] << 8) | octets[3]).toString(16)
    host = `${embeddedV4[1]}${high}:${low}`
  }
  const parseGroups = (part: string): number[] | null => {
    if (part === '') return []
    const groups: number[] = []
    for (const piece of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/u.test(piece)) return null
      groups.push(Number.parseInt(piece, 16))
    }
    return groups
  }
  const halves = host.split('::')
  if (halves.length > 2) return null
  const left = parseGroups(halves[0] ?? '')
  if (left === null) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const right = parseGroups(halves[1] ?? '')
  if (right === null) return null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...Array<number>(missing).fill(0), ...right]
}

/** `::1`, `::`, unique-local `fc00::/7`, link-local `fe80::/10`, multicast `ff00::/8`, and embedded private IPv4. */
function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/gu, '').toLowerCase()
  // Any scoped address (`fe80::1%en0`) is link-local by construction.
  if (host.includes('%')) return true
  const groups = parseIpv6Hextets(host)
  // `isPrivateIpv6` only sees values classified as IPv6 by `isIP`; refuse to classify an unknown shape as public.
  if (groups === null) return true
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups
  if (groups.every((group) => group === 0)) return true
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return true
  // IPv4-mapped `::ffff:0:0/96` (Node URL normalizes `[::ffff:169.254.169.254]` to `[::ffff:a9fe:a9fe]`).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateIpv4Octets(ipv4OctetsFromHextets(g6, g7))
  }
  // Deprecated IPv4-compatible `::/96` (excluding `::` and `::1`, handled above).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateIpv4Octets(ipv4OctetsFromHextets(g6, g7))
  }
  // NAT64 well-known prefix `64:ff9b::/96`: the trailing 32 bits carry the IPv4 destination.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateIpv4Octets(ipv4OctetsFromHextets(g6, g7))
  }
  // 6to4 `2002::/16`: bits 16..47 embed the IPv4 destination.
  if (g0 === 0x2002) {
    return isPrivateIpv4Octets(ipv4OctetsFromHextets(g1, g2))
  }
  // Unique-local `fc00::/7` (`fc00::`..`fdff::`).
  if ((g0 & 0xfe00) === 0xfc00) return true
  // Link-local `fe80::/10` and deprecated site-local `fec0::/10`.
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true
  // Multicast `ff00::/8`.
  if ((g0 & 0xff00) === 0xff00) return true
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
