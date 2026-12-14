/**
 * Proxy Fail-Closed Anti-Association Kill-Switch (`SAGE-W4-01`, `ADR-0669`).
 *
 * Security invariants:
 * - Chromium net/docs/proxy.md documents `<-loopback>` as subtracting implicit localhost,
 *   link-local and unspecified-IP proxy bypass. SSRF rejection remains separate.
 * - Configures partition proxy with `proxyBypassRules: '<-loopback>'` and NEVER permits `'DIRECT'` fallback
 *   or `<local>` bypass when a dedicated store proxy is bound.
 * - Blocks loopback, RFC1918 (`10.*`, `172.16-31.*`, `192.168.*`), CGNAT (`100.64-127.*`),
 *   IPv6 private/link-local (`::1`, `fc00::/7`, `fe80::/10`), and `169.254.*` metadata SSRF targets.
 * - Immediately trips Fail-Closed Kill-Switch when dedicated proxy TCP health probe fails
 *   (`ECONNREFUSED` / timeout), rejecting new requests and closing existing sockets; the TCP probe alone is not exit-IP proof.
 */
import { request as httpRequest } from 'node:http'
import { createConnection } from 'node:net'

import type { PartitionSessionHandle } from '../commerce/store-partition-types.js'
import { checkSsrfUrl } from '../security/ssrf-guard.js'

export const PROXY_KILLSWITCH_SAFETY_SCREEN = Object.freeze({
  titleZh: '专属代理离线 · 已启动防关联断网保护',
  detailZh: '为保护店铺防关联安全，专属代理恢复前已阻断本店铺全部网络请求，零本机 IP 裸连。',
})

export interface ProxyKillSwitchSafetyScreen {
  readonly titleZh: string
  readonly detailZh: string
}

export interface ProxyProbeTarget {
  readonly scheme: string
  readonly host: string
  readonly port: number
  readonly timeoutMs: number
}

export interface ProxyProbeResult {
  readonly reachable: boolean
  readonly latencyMs: number
  readonly reasonCode?: string | undefined
}

export type StoreOutboundVerdict =
  | {
    readonly allowed: true
    readonly url: string
    readonly viaProxyRule: string | null
  }
  | {
    readonly allowed: false
    readonly code: 'ERR_STORE_SSRF_BLOCKED' | 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN'
    readonly reason: string
  }
  | {
    readonly allowed: false
    readonly code: 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH'
    readonly reason: string
    readonly safetyScreen: ProxyKillSwitchSafetyScreen
  }

export interface WebRequestBeforeSurface {
  onBeforeRequest(
    listener: (
      details: { readonly url: string },
      callback: (response: { readonly cancel: boolean }) => void,
    ) => void,
  ): void
}

const PROXY_SCHEMES = new Set(['http:', 'https:', 'socks5:', 'socks4:'])
const BLACKHOLE_PROXY_RULE = 'http://0.0.0.0:1' as const

export function parseDedicatedProxyEndpoint(rawRule: string):
  | { readonly ok: true; readonly scheme: string; readonly host: string; readonly port: number; readonly cleanRule: string }
  | { readonly ok: false; readonly reason: string } {
  const trimmed = rawRule.trim()
  if (trimmed === '' || /\bDIRECT\b/iu.test(trimmed) || trimmed.includes(';')) {
    return { ok: false, reason: 'direct-or-multi-clause-proxy-forbidden' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: 'proxy-url-malformed' }
  }
  const scheme = parsed.protocol.toLowerCase()
  if (!PROXY_SCHEMES.has(scheme) || parsed.hostname === '' || parsed.port === '') {
    return { ok: false, reason: 'proxy-host-or-port-missing' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'plaintext-proxy-credentials-forbidden' }
  }
  const port = Number.parseInt(parsed.port, 10)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    return { ok: false, reason: 'proxy-port-out-of-range' }
  }
  const host = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  return { ok: true, scheme, host, port, cleanRule: `${scheme}//${parsed.hostname.toLowerCase()}:${String(port)}` }
}

/** Real TCP socket reachability probe to proxy `host:port` with strict timeout. */
export function probeProxyConnectivity(target: ProxyProbeTarget): Promise<ProxyProbeResult> {
  const startedAt = Date.now()
  return new Promise<ProxyProbeResult>((resolve) => {
    let settled = false
    const socket = createConnection({ host: target.host, port: target.port })
    const finish = (reachable: boolean, reasonCode?: string): void => {
      if (settled) return
      settled = true
      socket.removeAllListeners()
      socket.destroy()
      resolve({ reachable, latencyMs: Math.max(0, Date.now() - startedAt), reasonCode })
    }
    socket.setTimeout(Math.max(50, target.timeoutMs), () => finish(false, 'ETIMEDOUT'))
    socket.once('connect', () => finish(true))
    socket.once('error', (err: NodeJS.ErrnoException) => finish(false, err.code ?? 'ECONNREFUSED'))
  })
}

export function createStoreProxyKillSwitch(options: {
  readonly storeId: string
  readonly partitionSession: PartitionSessionHandle
  readonly dedicatedProxyRule?: string | undefined
  readonly probeTimeoutMs?: number | undefined
  readonly probePort?: ((target: ProxyProbeTarget) => Promise<ProxyProbeResult>) | undefined
  /** Test-only harness flag permitting a loopback target server while still forcing proxy routing. */
  readonly allowTestLoopbackTarget?: boolean | undefined
  readonly onTrip?: (() => void) | undefined
}) {
  const timeoutMs = options.probeTimeoutMs ?? 1_500
  const probeFn = options.probePort ?? probeProxyConnectivity
  let killSwitchTripped = true
  let lastFailureReason: string | null = 'PROXY_NOT_CONFIGURED'
  const trip = async (reason: string): Promise<void> => {
    killSwitchTripped = true
    lastFailureReason = reason
    options.onTrip?.()
    try {
      await options.partitionSession.setProxy({ proxyRules: BLACKHOLE_PROXY_RULE, proxyBypassRules: '<-loopback>' })
    } finally { await options.partitionSession.closeAllConnections?.() }
  }

  const applyStrictPartitionProxy = async (): Promise<
    | { readonly ok: true; readonly appliedProxyRules: string }
    | { readonly ok: false; readonly code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN' | 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH'; readonly safetyScreen?: ProxyKillSwitchSafetyScreen }
  > => {
    if (options.dedicatedProxyRule === undefined) {
      await trip('PROXY_REQUIRED')
      return { ok: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN' }
    }
    const parsed = parseDedicatedProxyEndpoint(options.dedicatedProxyRule)
    if (!parsed.ok) {
      killSwitchTripped = true
      lastFailureReason = parsed.reason
      await options.partitionSession.setProxy({ proxyRules: BLACKHOLE_PROXY_RULE, proxyBypassRules: '<-loopback>' })
      return { ok: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN' }
    }
    const probe = await probeFn({ scheme: parsed.scheme, host: parsed.host, port: parsed.port, timeoutMs })
    if (!probe.reachable) {
      killSwitchTripped = true
      lastFailureReason = probe.reasonCode ?? 'PROXY_UNREACHABLE'
      await options.partitionSession.setProxy({ proxyRules: BLACKHOLE_PROXY_RULE, proxyBypassRules: '<-loopback>' })
      return {
        ok: false,
        code: 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH',
        safetyScreen: PROXY_KILLSWITCH_SAFETY_SCREEN,
      }
    }
    await options.partitionSession.setProxy({ proxyRules: parsed.cleanRule, proxyBypassRules: '<-loopback>' })
    await options.partitionSession.closeAllConnections?.()
    killSwitchTripped = false
    lastFailureReason = null
    return { ok: true, appliedProxyRules: parsed.cleanRule }
  }

  const evaluateStoreOutboundRequest = async (rawTargetUrl: string): Promise<StoreOutboundVerdict> => {
    const allowLoopback = options.allowTestLoopbackTarget === true
    const ssrf = checkSsrfUrl(rawTargetUrl, {
      allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'],
      allowLoopback,
    })
    if (!ssrf.ok) {
      return { allowed: false, code: 'ERR_STORE_SSRF_BLOCKED', reason: ssrf.code }
    }
    if (options.dedicatedProxyRule === undefined) {
      return { allowed: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN', reason: 'PROXY_REQUIRED' }
    }
    const parsed = parseDedicatedProxyEndpoint(options.dedicatedProxyRule)
    if (!parsed.ok) {
      killSwitchTripped = true
      lastFailureReason = parsed.reason
      await options.partitionSession.setProxy({ proxyRules: BLACKHOLE_PROXY_RULE, proxyBypassRules: '<-loopback>' })
      return { allowed: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN', reason: parsed.reason }
    }
    const probe = await probeFn({ scheme: parsed.scheme, host: parsed.host, port: parsed.port, timeoutMs })
    if (!probe.reachable) {
      killSwitchTripped = true
      lastFailureReason = probe.reasonCode ?? 'PROXY_UNREACHABLE'
      await options.partitionSession.setProxy({ proxyRules: BLACKHOLE_PROXY_RULE, proxyBypassRules: '<-loopback>' })
      return {
        allowed: false,
        code: 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH',
        reason: lastFailureReason,
        safetyScreen: PROXY_KILLSWITCH_SAFETY_SCREEN,
      }
    }
    const resolved = await options.partitionSession.resolveProxy?.(ssrf.url)
    if (resolved !== undefined && (/\bDIRECT\b/u.test(resolved) || resolved.trim() === '')) {
      await trip('PROXY_RESOLVED_DIRECT')
      return { allowed: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN', reason: 'PROXY_RESOLVED_DIRECT' }
    }
    return { allowed: true, url: ssrf.url, viaProxyRule: parsed.cleanRule }
  }

  /**
   * Executes an outbound HTTP GET strictly through the configured proxy after passing SSRF and
   * TCP proxy liveness checks. When the dedicated proxy is offline, `0` sockets open to target!
   */
  const dispatchGuardedHttpGet = async (
    rawTargetUrl: string,
    proxyAuth?: { readonly username: string; readonly password: string } | null,
  ): Promise<
    | { readonly ok: true; readonly statusCode: number; readonly body: string }
    | Extract<StoreOutboundVerdict, { readonly allowed: false }>
  > => {
    const verdict = await evaluateStoreOutboundRequest(rawTargetUrl)
    if (!verdict.allowed) return verdict
    if (verdict.viaProxyRule === null) {
      const res = await fetch(verdict.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5_000) })
      return { ok: true, statusCode: res.status, body: await res.text() }
    }
    const proxy = parseDedicatedProxyEndpoint(verdict.viaProxyRule)
    if (!proxy.ok) {
      return { allowed: false, code: 'ERR_DEDICATED_PROXY_DIRECT_FORBIDDEN', reason: proxy.reason }
    }
    return new Promise((resolve) => {
      const headers: Record<string, string> = { host: new URL(verdict.url).host }
      if (proxyAuth !== undefined && proxyAuth !== null) {
        const token = Buffer.from(`${proxyAuth.username}:${proxyAuth.password}`, 'utf8').toString('base64')
        headers['proxy-authorization'] = `Basic ${token}`
      }
      const req = httpRequest(
        { host: proxy.host, port: proxy.port, method: 'GET', path: verdict.url, headers, timeout: timeoutMs },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('end', () => resolve({ ok: true, statusCode: res.statusCode ?? 502, body: Buffer.concat(chunks).toString('utf8') }))
        },
      )
      req.once('timeout', () => { req.destroy(new Error('ETIMEDOUT')) })
      req.once('error', (err: NodeJS.ErrnoException) => {
        killSwitchTripped = true
        lastFailureReason = err.code ?? 'PROXY_TRANSPORT_FAILED'
        resolve({
          allowed: false,
          code: 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH',
          reason: lastFailureReason,
          safetyScreen: PROXY_KILLSWITCH_SAFETY_SCREEN,
        })
      })
      req.end()
    })
  }

  const attachWebRequestInterception = (webRequest: WebRequestBeforeSurface): void => {
    webRequest.onBeforeRequest((details, callback) => {
      if (killSwitchTripped) {
        callback({ cancel: true })
        return
      }
      const allowLoopback = options.allowTestLoopbackTarget === true
      const ssrf = checkSsrfUrl(details.url, {
        allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'],
        allowLoopback,
      })
      callback({ cancel: !ssrf.ok })
    })
  }

  return {
    storeId: options.storeId,
    isKillSwitchTripped: () => killSwitchTripped,
    lastFailureReason: () => lastFailureReason,
    applyStrictPartitionProxy,
    evaluateStoreOutboundRequest,
    dispatchGuardedHttpGet,
    attachWebRequestInterception,
    trip,
  }
}
