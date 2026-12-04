/**
 * S01: Controlled system-proxy bridge from Electron's network stack to the Host child environment.
 *
 * Host runs as plain Node (`ELECTRON_RUN_AS_NODE=1`), so macOS / Windows OS-level proxy settings
 * configured in System Settings (Clash, Surge, corporate PAC) are invisible to Node HTTP clients
 * unless translated into standard `HTTPS_PROXY` / `HTTP_PROXY` variables.
 *
 * Contract:
 * - Explicit caller proxy variables (`HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`, `http_proxy`,
 *   `ALL_PROXY`, `all_proxy`) always win — we never overwrite an operator's explicit choice.
 * - Parses Chromium PAC directive strings (`PROXY host:port`, `HTTPS host:port`,
 *   `SOCKS5 host:port`, `SOCKS host:port`, `DIRECT`) deterministically and rejects malformed hosts.
 * - Bounded by a strict timeout (default 1000 ms); failure or `DIRECT` returns `{}`.
 */

export const SYSTEM_PROXY_PROBE_URL = 'https://api.deepseek.com'
export const SYSTEM_PROXY_TIMEOUT_MS = 1_000

const EXPLICIT_PROXY_KEYS = [
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const

const SAFE_HOST_PORT = /^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/u

const SCHEME_BY_DIRECTIVE: Readonly<Record<string, string>> = {
  PROXY: 'http',
  HTTP: 'http',
  HTTPS: 'https',
  SOCKS5: 'socks5',
  SOCKS: 'socks5',
  SOCKS4: 'socks4',
}

/** Convert Chromium's `session.resolveProxy` PAC string into a single proxy URL, or undefined for DIRECT. */
export function parseChromiumProxyString(pacResult: string): string | undefined {
  for (const rawClause of pacResult.split(';')) {
    const clause = rawClause.trim()
    if (clause === '') continue
    if (clause.toUpperCase() === 'DIRECT') return undefined
    const parts = clause.split(/\s+/u)
    if (parts.length !== 2) continue
    const directive = parts[0]!.toUpperCase()
    const target = parts[1]!
    const scheme = SCHEME_BY_DIRECTIVE[directive]
    if (scheme === undefined) continue
    const match = SAFE_HOST_PORT.exec(target)
    if (match === null) continue
    const port = Number(match[1])
    if (!Number.isInteger(port) || port < 1 || port > 65_535) continue
    return `${scheme}://${target}`
  }
  return undefined
}

export async function resolveSystemProxyEnv(input: {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly resolveProxy?: (url: string) => Promise<string>
  readonly targetUrl?: string
  readonly timeoutMs?: number
}): Promise<Readonly<Record<string, string>>> {
  if (EXPLICIT_PROXY_KEYS.some((key) => {
    const val = input.env[key]
    return typeof val === 'string' && val.trim() !== ''
  })) {
    return {}
  }
  if (input.resolveProxy === undefined) return {}
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), input.timeoutMs ?? SYSTEM_PROXY_TIMEOUT_MS)
      timer.unref()
    })
    const pac = await Promise.race([
      input.resolveProxy(input.targetUrl ?? SYSTEM_PROXY_PROBE_URL).catch(() => null),
      timeout,
    ])
    if (typeof pac !== 'string') return {}
    const proxyUrl = parseChromiumProxyString(pac)
    if (proxyUrl === undefined) return {}
    return Object.freeze({ HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
