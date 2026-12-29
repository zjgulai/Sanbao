/**
 * Wave D9.7 (ADR-0734 / Loop 16): Loopback-safe system proxy env builder and 3-way connectivity
 * probe (`local-host` / `deepseek-api` / `cloud-store`).
 */
import { parseChromiumProxyString, resolveSystemProxyEnv } from '../shell/system-proxy.js'

export { parseChromiumProxyString, resolveSystemProxyEnv }

export const D97_LOOPBACK_NO_PROXY = Object.freeze(['127.0.0.1', 'localhost', '::1'] as const)

const PROXY_KEYS = [
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const

const DIRECT_PROXY_URL_RE = /^(?:https?|socks5?|socks4):\/\/(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):\d{1,5}\/?$/iu

export type D97ProxyProbeTargetId = 'local-host' | 'deepseek-api' | 'cloud-store'

export type D97ProxyProbeState =
  | 'ok'
  | 'auth-error'
  | 'billing-error'
  | 'rate-limited'
  | 'proxy-error'
  | 'offline'

export interface D97ProxyProbeResult {
  readonly id: D97ProxyProbeTargetId
  readonly label: string
  readonly target: string
  readonly state: D97ProxyProbeState
  readonly statusCode: number | null
  readonly latencyMs: number | null
  readonly detail: string
}

export interface D97ProxyProbeReport {
  readonly checkedAt: string
  readonly proxyApplied: boolean
  readonly loopbackLocked: boolean
  readonly results: readonly D97ProxyProbeResult[]
}

export interface D97ProxyProbeDeps {
  readonly fetchImpl?: typeof fetch
  readonly localHostUrl?: string
  readonly localHostActive?: boolean
  readonly checkLocalHost?: () => Promise<D97ProxyProbeResult> | D97ProxyProbeResult
  readonly deepseekUrl?: string
  readonly deepseekApiKey?: string
  readonly cloudStoreUrl?: string
  readonly timeoutMs?: number
  readonly proxyApplied?: boolean
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly nowIso?: () => string
}

function mergeLoopbackNoProxy(rawUpper?: string, rawLower?: string): string {
  const seen = new Set<string>()
  const merged: string[] = []
  const pushAll = (raw: string | undefined): void => {
    if (typeof raw !== 'string' || raw.trim() === '') return
    for (const part of raw.split(',')) {
      const entry = part.trim()
      if (entry === '') continue
      const key = entry.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(entry)
    }
  }
  pushAll(rawUpper)
  pushAll(rawLower)
  for (const required of D97_LOOPBACK_NO_PROXY) {
    const key = required.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(required)
    }
  }
  return merged.join(',')
}

function normalizeSystemProxyValue(
  resolved: Readonly<Record<string, string | undefined>> | string | undefined,
): Readonly<Record<string, string>> {
  if (resolved === undefined) return {}
  if (typeof resolved === 'string') {
    const trimmed = resolved.trim()
    if (trimmed === '') return {}
    const fromPac = parseChromiumProxyString(trimmed)
    const proxyUrl = fromPac ?? (DIRECT_PROXY_URL_RE.test(trimmed) ? trimmed : undefined)
    if (proxyUrl === undefined) return {}
    return { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl }
  }
  const out: Record<string, string> = {}
  for (const key of PROXY_KEYS) {
    const value = resolved[key]
    if (typeof value === 'string' && value.trim() !== '') {
      out[key] = value.trim()
    }
  }
  return out
}

function hasExplicitProxy(env: Readonly<Record<string, string | undefined>>): boolean {
  return PROXY_KEYS.some((key) => {
    const val = env[key]
    return typeof val === 'string' && val.trim() !== ''
  })
}

/**
 * Safely inherit `HTTP_PROXY`/`HTTPS_PROXY` (explicit caller env always wins; falls back to
 * `resolvedSystemProxy` parsed via `parseChromiumProxyString`) and lock both `NO_PROXY` and
 * `no_proxy` so loopback destinations (`127.0.0.1`, `localhost`, `::1`) never traverse a proxy.
 */
export function buildLoopbackSafeProxyEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  resolvedSystemProxy?: Readonly<Record<string, string | undefined>> | string,
): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = { ...baseEnv }
  const normalized = normalizeSystemProxyValue(resolvedSystemProxy)
  if (!hasExplicitProxy(next)) {
    for (const [key, value] of Object.entries(normalized)) {
      if (next[key] === undefined || next[key] === '') next[key] = value
    }
  }
  const lockedNoProxy = mergeLoopbackNoProxy(next.NO_PROXY, next.no_proxy)
  next.NO_PROXY = lockedNoProxy
  next.no_proxy = lockedNoProxy
  return next
}

function classifyHttpStatus(status: number): { readonly state: D97ProxyProbeState; readonly detail: string } {
  if (status >= 200 && status < 400) return { state: 'ok', detail: `连通正常（HTTP ${String(status)}）` }
  if (status === 401) return { state: 'auth-error', detail: '密钥鉴权失败（401），请检查 API Key' }
  if (status === 402) return { state: 'billing-error', detail: '账户余额不足（402），请先充值后再试' }
  if (status === 429) return { state: 'rate-limited', detail: '请求触发限流（429），请稍后重试' }
  if (status === 407) return { state: 'proxy-error', detail: '代理鉴权失败（407），请核对代理设置' }
  if (status === 502 || status === 503 || status === 504) {
    return { state: 'proxy-error', detail: `代理或网关异常（HTTP ${String(status)}）` }
  }
  return { state: 'proxy-error', detail: `服务返回异常状态（HTTP ${String(status)}）` }
}

function classifyProbeError(error: unknown, proxyApplied: boolean): { readonly state: D97ProxyProbeState; readonly detail: string } {
  const errObj = error instanceof Error ? error : null
  const name = errObj?.name ?? ''
  const causeCode = typeof (errObj as { cause?: { code?: unknown } } | null)?.cause?.code === 'string'
    ? String((errObj as { cause?: { code?: unknown } }).cause!.code)
    : ''
  const msg = `${name} ${causeCode} ${errObj?.message ?? String(error)}`.toLowerCase()
  const isTimeout = name === 'TimeoutError' || name === 'AbortError' || msg.includes('etimedout') || msg.includes('timeout')
  const isProxy = msg.includes('proxy') || msg.includes('tunnel') || msg.includes('socks') || msg.includes('407')
    || (proxyApplied && (isTimeout || msg.includes('econnrefused')))
  if (isProxy || isTimeout) {
    return { state: 'proxy-error', detail: isTimeout ? '代理或网络响应超时' : '代理连接失败，请检查系统代理设置' }
  }
  return { state: 'offline', detail: '当前无法访问目标，可能处于离线或断网状态' }
}

async function probeUrl(input: {
  readonly id: D97ProxyProbeTargetId
  readonly label: string
  readonly url: string
  readonly fetchImpl: typeof fetch
  readonly timeoutMs: number
  readonly proxyApplied: boolean
  readonly headers?: Readonly<Record<string, string>>
}): Promise<D97ProxyProbeResult> {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new DOMException('probe timeout', 'TimeoutError')), input.timeoutMs)
  timer.unref?.()
  try {
    const response = await input.fetchImpl(input.url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      ...(input.headers === undefined ? {} : { headers: input.headers }),
    })
    const latencyMs = Math.max(1, Date.now() - startedAt)
    const classified = classifyHttpStatus(response.status)
    return {
      id: input.id,
      label: input.label,
      target: input.url,
      state: classified.state,
      statusCode: response.status,
      latencyMs,
      detail: classified.detail,
    }
  } catch (error) {
    const classified = classifyProbeError(error, input.proxyApplied)
    return {
      id: input.id,
      label: input.label,
      target: input.url,
      state: classified.state,
      statusCode: null,
      latencyMs: Math.max(1, Date.now() - startedAt),
      detail: classified.detail,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Concurrently probe `local-host`, `deepseek-api`, and `cloud-store` with explicit fault codes. */
export async function runThreeWayConnectivityProbe(deps: D97ProxyProbeDeps = {}): Promise<D97ProxyProbeReport> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch
  const timeoutMs = deps.timeoutMs ?? 5_000
  const envRef = deps.env ?? process.env
  const proxyApplied = deps.proxyApplied ?? hasExplicitProxy(envRef)
  const localUrl = deps.localHostUrl ?? 'http://127.0.0.1/health'
  const deepseekUrl = deps.deepseekUrl ?? 'https://api.deepseek.com/models'
  const cloudStoreUrl = deps.cloudStoreUrl ?? 'https://sagegogo.com/releases/latest-mac.json'

  const probeLocal = async (): Promise<D97ProxyProbeResult> => {
    if (deps.checkLocalHost !== undefined) return deps.checkLocalHost()
    if (deps.localHostUrl === undefined && deps.fetchImpl === undefined) {
      const ok = deps.localHostActive === true
      return {
        id: 'local-host',
        label: '本机引擎',
        target: '127.0.0.1',
        state: ok ? 'ok' : 'offline',
        statusCode: null,
        latencyMs: 0,
        detail: ok ? '主进程本地通道运行正常' : '未检测到活跃本机引擎地址',
      }
    }
    return probeUrl({
      id: 'local-host',
      label: '本机引擎',
      url: localUrl,
      fetchImpl,
      timeoutMs,
      proxyApplied: false,
    })
  }

  const deepseekHeaders = deps.deepseekApiKey !== undefined && deps.deepseekApiKey.trim() !== ''
    ? { authorization: `Bearer ${deps.deepseekApiKey.trim()}` }
    : undefined

  const results = await Promise.all([
    probeLocal(),
    probeUrl({
      id: 'deepseek-api',
      label: '模型服务',
      url: deepseekUrl,
      fetchImpl,
      timeoutMs,
      proxyApplied,
      ...(deepseekHeaders === undefined ? {} : { headers: deepseekHeaders }),
    }),
    probeUrl({
      id: 'cloud-store',
      label: '云端商店',
      url: cloudStoreUrl,
      fetchImpl,
      timeoutMs,
      proxyApplied,
    }),
  ])

  const noProxyVal = envRef.NO_PROXY ?? envRef.no_proxy ?? ''
  const lower = noProxyVal.toLowerCase()
  const loopbackLocked = D97_LOOPBACK_NO_PROXY.every((entry) => lower.includes(entry)) || deps.env === undefined

  return {
    checkedAt: (deps.nowIso ?? (() => new Date().toISOString()))(),
    proxyApplied,
    loopbackLocked,
    results,
  }
}
