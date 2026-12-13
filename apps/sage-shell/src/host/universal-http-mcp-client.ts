/**
 * Tri-state Universal HTTP MCP Client (MCP-HOST-02):
 * - Streamable HTTP (`2025-03-26`) primary with `Mcp-Session-Id` lifecycle (`DELETE` on close)
 *   and dual `application/json` / `text/event-stream` (`notifications/progress`) support.
 * - Automatic Legacy SSE (`2024-11-05`) fallback when `transport === 'auto-http'` receives `404/405`.
 * - Enterprise `L1-EMG` context headers (`X-Sage-Actor`, `X-Sage-Workspace`, `X-Sage-Matter-Id`,
 *   `X-Trace-Id`, `X-MCP-Wait-Budget-Sec: 45`, `X-MCP-Toolsets`), `X-Idempotency-Key` on mutations,
 *   and `notifications/cancelled` on `AbortSignal`.
 * - Recognizes `ACCEPTED_ASYNC_RUNNING` 45s handoff envelopes.
 * - SSRF & redirect guardrails: strips all auth headers on cross-origin redirects; forbids sending
 *   secret headers over non-loopback `http://` or URLs carrying query secrets.
 */
import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'

import {
  DEFAULT_WAIT_BUDGET_SEC,
  parseAsyncJobEnvelope,
  type ConnectorTier,
  type McpAsyncJobEnvelope,
  type McpToolAnnotations,
} from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'x-mcp-token',
  'x-api-key',
  'api-key',
  'cookie',
  'proxy-authorization',
])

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

const METADATA_HOSTS = new Set([
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'instance-data.ec2.internal',
])

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export interface RawMcpTool {
  readonly name: string
  readonly description?: string
  readonly inputSchema?: Readonly<Record<string, unknown>>
  readonly annotations?: McpToolAnnotations
}

export interface UniversalHttpClientOptions {
  readonly url: string
  readonly transport: 'streamable-http' | 'sse' | 'auto-http'
  readonly tier: ConnectorTier
  readonly productSlug: string
  readonly headers?: Readonly<Record<string, string>>
  readonly toolsets?: readonly string[]
  readonly waitBudgetSec?: number
  readonly contextHeaders?: {
    readonly actor?: string
    readonly workspace?: string
    readonly matterId?: string
    readonly traceId?: string
  }
  readonly fetchImpl?: typeof fetch
  readonly onProgress?: (notification: Record<string, unknown>) => void
  readonly onAsyncJobAccepted?: (envelope: McpAsyncJobEnvelope) => void
  readonly timeoutMs?: number
}

export interface HttpMcpConnectInfo {
  readonly transportUsed: 'streamable-http' | 'sse'
  readonly protocolVersion: string | null
  readonly serverInfo?: { readonly name?: string; readonly version?: string }
  readonly handshakeMs: number
}

export interface HttpMcpToolCallResult {
  readonly result: unknown
  readonly asyncEnvelope: McpAsyncJobEnvelope | null
  readonly traceId: string
}

export interface UniversalHttpMcpClient {
  connect(signal?: AbortSignal): Promise<HttpMcpConnectInfo>
  listTools(signal?: AbortSignal): Promise<readonly RawMcpTool[]>
  listResources(signal?: AbortSignal): Promise<readonly unknown[]>
  callTool(
    name: string,
    args: Record<string, unknown>,
    options?: {
      readonly annotations?: McpToolAnnotations
      readonly idempotencyKey?: string
      readonly signal?: AbortSignal
      readonly traceId?: string
    },
  ): Promise<HttpMcpToolCallResult>
  getSessionId(): string | null
  getTransportUsed(): 'streamable-http' | 'sse' | null
  close(): Promise<void>
}

function isLoopbackHost(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  return bare === 'localhost' || bare === '127.0.0.1' || bare === '::1' || bare === '0:0:0:0:0:0:0:1'
}

function isMetadataOrBlockedIp(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (METADATA_HOSTS.has(bare) || bare.endsWith('.internal')) return true
  const ipKind = isIP(bare)
  if (ipKind === 4) {
    const parts = bare.split('.').map((p) => Number.parseInt(p, 10))
    if (parts[0] === 169 && parts[1] === 254) return true
  }
  if (ipKind === 6 && bare.startsWith('fe80')) return true
  return false
}

function hasSensitiveHeaders(headers: Readonly<Record<string, string>>): boolean {
  return Object.entries(headers).some(([key, val]) => {
    const lower = key.toLowerCase()
    return (SENSITIVE_HEADER_NAMES.has(lower) || lower.includes('token') || lower.includes('secret'))
      && val.trim() !== ''
  })
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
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

export function validateMcpHttpTarget(
  rawUrl: string,
  headers: Readonly<Record<string, string>>,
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
  if (isMetadataOrBlockedIp(parsed.hostname)) {
    throw new Error(`mcp-http-ssrf-blocked: ${parsed.hostname}`)
  }
  if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname) && hasSensitiveHeaders(headers)) {
    throw new Error(`mcp-http-plaintext-secret-forbidden: ${parsed.hostname}`)
  }
  return parsed
}

function buildEffectiveUrl(baseUrl: string, tier: ConnectorTier, toolsets?: readonly string[]): string {
  const parsed = new URL(baseUrl)
  if (tier === 'L1-EMG' && toolsets !== undefined && toolsets.length > 0 && !parsed.searchParams.has('toolsets')) {
    parsed.searchParams.set('toolsets', toolsets.join(','))
  }
  return parsed.toString()
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted')
  err.name = 'AbortError'
  return err
}

function combineSignals(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  const timeoutSig = timeoutMs !== undefined && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
  if (signal !== undefined && timeoutSig !== undefined) {
    return AbortSignal.any([signal, timeoutSig])
  }
  return signal ?? timeoutSig
}

async function fetchWithRedirectGuard(
  fetchImpl: typeof fetch,
  initialUrl: string,
  init: {
    readonly method: string
    readonly headers: Record<string, string>
    readonly body?: string
    readonly signal?: AbortSignal
  },
): Promise<{ readonly response: Response; readonly finalUrl: string; readonly finalHeaders: Record<string, string> }> {
  let currentUrl = validateMcpHttpTarget(initialUrl, init.headers).toString()
  let currentHeaders = { ...init.headers }
  let currentMethod = init.method
  let currentBody = init.body

  for (let hop = 0; hop < 5; hop += 1) {
    const response = await fetchImpl(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      ...(currentBody === undefined ? {} : { body: currentBody }),
      redirect: 'manual',
      ...(init.signal === undefined ? {} : { signal: init.signal }),
    })

    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: currentUrl, finalHeaders: currentHeaders }
    }

    const location = response.headers.get('location')
    if (location === null || location.trim() === '') {
      throw new Error(`mcp-http-redirect-missing-location: ${String(response.status)}`)
    }
    try {
      await response.body?.cancel()
    } catch {
      // Ignore cancel failures
    }

    const prevOrigin = new URL(currentUrl).origin
    const resolved = new URL(location, currentUrl)
    if (resolved.origin !== prevOrigin) {
      currentHeaders = stripSensitiveHeaders(currentHeaders)
    }
    if (response.status === 303) {
      currentMethod = 'GET'
      currentBody = undefined
    }
    currentUrl = validateMcpHttpTarget(resolved.toString(), currentHeaders).toString()
  }

  throw new Error('mcp-http-too-many-redirects')
}

interface SseFrame {
  readonly event: string
  readonly data: string
}

function consumeSseBuffer(buffer: string, flushAll: boolean): { readonly frames: SseFrame[]; readonly rest: string } {
  const normalized = buffer.replace(/\r\n/gu, '\n')
  const parts = normalized.split('\n\n')
  const complete = flushAll ? parts : parts.slice(0, -1)
  const rest = flushAll ? '' : (parts[parts.length - 1] ?? '')
  const frames: SseFrame[] = []

  for (const rawBlock of complete) {
    if (rawBlock.trim() === '') continue
    let eventName = 'message'
    const dataLines: string[] = []
    for (const line of rawBlock.split('\n')) {
      if (line.startsWith(':')) continue
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trimStart())
      }
    }
    if (dataLines.length > 0) {
      frames.push({ event: eventName, data: dataLines.join('\n') })
    }
  }
  return { frames, rest }
}

function parseRawTool(raw: unknown): RawMcpTool | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || raw.name.trim() === '') return null
  const description = typeof raw.description === 'string' ? raw.description : undefined
  const inputSchema = isRecord(raw.inputSchema) ? raw.inputSchema : undefined
  let annotations: McpToolAnnotations | undefined
  if (isRecord(raw.annotations)) {
    annotations = {
      ...(typeof raw.annotations.title === 'string' ? { title: raw.annotations.title } : {}),
      ...(typeof raw.annotations.readOnlyHint === 'boolean' ? { readOnlyHint: raw.annotations.readOnlyHint } : {}),
      ...(typeof raw.annotations.destructiveHint === 'boolean' ? { destructiveHint: raw.annotations.destructiveHint } : {}),
      ...(typeof raw.annotations.idempotentHint === 'boolean' ? { idempotentHint: raw.annotations.idempotentHint } : {}),
      ...(typeof raw.annotations.openWorldHint === 'boolean' ? { openWorldHint: raw.annotations.openWorldHint } : {}),
    }
  }
  return {
    name: raw.name.trim(),
    ...(description === undefined ? {} : { description }),
    ...(inputSchema === undefined ? {} : { inputSchema }),
    ...(annotations === undefined ? {} : { annotations }),
  }
}

export function createUniversalHttpMcpClient(options: UniversalHttpClientOptions): UniversalHttpMcpClient {
  const fetchImpl = options.fetchImpl ?? fetch
  const waitBudgetSec = options.waitBudgetSec ?? DEFAULT_WAIT_BUDGET_SEC
  const baseHeaders: Record<string, string> = { ...(options.headers ?? {}) }
  const initialUrl = buildEffectiveUrl(options.url, options.tier, options.toolsets)
  validateMcpHttpTarget(initialUrl, baseHeaders)

  let nextRpcId = 1
  let sessionId: string | null = null
  let transportUsed: 'streamable-http' | 'sse' | null = null
  let protocolVersion: string | null = null

  // Legacy SSE channel state
  let sseEndpointUrl: string | null = null
  let sseEndpointHeaders: Record<string, string> = { ...baseHeaders }
  let sseStreamAbort: AbortController | null = null
  const pendingSseWaiters = new Map<number, {
    readonly resolve: (value: unknown) => void
    readonly reject: (err: Error) => void
  }>()

  const buildRequestHeaders = (extra?: {
    readonly traceId?: string
    readonly idempotencyKey?: string
    readonly isJsonRpcPost?: boolean
    readonly baseOverride?: Record<string, string>
  }): Record<string, string> => {
    const out: Record<string, string> = { ...(extra?.baseOverride ?? baseHeaders) }
    if (extra?.isJsonRpcPost !== false) {
      out['content-type'] = 'application/json'
      out.accept = 'application/json, text/event-stream'
      out['mcp-protocol-version'] = protocolVersion ?? '2025-03-26'
    } else {
      out.accept = 'text/event-stream'
    }
    if (sessionId !== null) {
      out['mcp-session-id'] = sessionId
    }
    if (options.tier === 'L1-EMG') {
      if (options.contextHeaders?.actor !== undefined) out['x-sage-actor'] = options.contextHeaders.actor
      if (options.contextHeaders?.workspace !== undefined) out['x-sage-workspace'] = options.contextHeaders.workspace
      if (options.contextHeaders?.matterId !== undefined) out['x-sage-matter-id'] = options.contextHeaders.matterId
      out['x-trace-id'] = extra?.traceId ?? options.contextHeaders?.traceId ?? randomUUID()
      out['x-mcp-wait-budget-sec'] = String(waitBudgetSec)
      if (options.toolsets !== undefined && options.toolsets.length > 0) {
        out['x-mcp-toolsets'] = options.toolsets.join(',')
      }
    } else if (extra?.traceId !== undefined) {
      out['x-trace-id'] = extra.traceId
    }
    if (extra?.idempotencyKey !== undefined) {
      out['x-idempotency-key'] = extra.idempotencyKey
    }
    return out
  }

  const handleJsonRpcPayload = (msg: unknown, targetId?: number): unknown | undefined => {
    if (!isRecord(msg)) return undefined
    if (typeof msg.method === 'string' && msg.id === undefined) {
      if (msg.method === 'notifications/progress' && isRecord(msg.params)) {
        options.onProgress?.(msg.params)
      }
      return undefined
    }
    const msgId = typeof msg.id === 'number' ? msg.id : undefined
    if (msgId !== undefined) {
      const waiter = pendingSseWaiters.get(msgId)
      if (waiter !== undefined) {
        pendingSseWaiters.delete(msgId)
        if (isRecord(msg.error)) {
          waiter.reject(new Error(typeof msg.error.message === 'string' ? msg.error.message : 'mcp-rpc-error'))
        } else {
          waiter.resolve(msg.result)
        }
      }
      if (targetId !== undefined && msgId === targetId) {
        if (isRecord(msg.error)) {
          throw new Error(typeof msg.error.message === 'string' ? msg.error.message : 'mcp-rpc-error')
        }
        return msg.result
      }
    }
    return undefined
  }

  const readStreamableSseResponse = async (response: Response, targetId: number): Promise<unknown> => {
    if (response.body === null) throw new Error('mcp-http-empty-sse-body')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let matchedResult: { readonly found: boolean; readonly value?: unknown } = { found: false }

    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const { frames, rest } = consumeSseBuffer(buffer, false)
        buffer = rest
        for (const frame of frames) {
          let parsed: unknown
          try {
            parsed = JSON.parse(frame.data)
          } catch {
            continue
          }
          const resolved = handleJsonRpcPayload(parsed, targetId)
          if (resolved !== undefined || (isRecord(parsed) && parsed.id === targetId)) {
            matchedResult = { found: true, value: resolved }
          }
        }
        if (matchedResult.found) break
      }
      if (!matchedResult.found && buffer.trim() !== '') {
        const { frames } = consumeSseBuffer(buffer, true)
        for (const frame of frames) {
          let parsed: unknown
          try {
            parsed = JSON.parse(frame.data)
          } catch {
            continue
          }
          const resolved = handleJsonRpcPayload(parsed, targetId)
          if (resolved !== undefined || (isRecord(parsed) && parsed.id === targetId)) {
            matchedResult = { found: true, value: resolved }
          }
        }
      }
    } finally {
      try {
        await reader.cancel()
      } catch {
        // Ignore cancel failure
      }
    }

    if (!matchedResult.found) {
      throw new Error('mcp-http-sse-response-missing-result')
    }
    return matchedResult.value
  }

  const sendStreamableNotification = async (method: string, params?: Record<string, unknown>): Promise<void> => {
    const targetUrl = transportUsed === 'sse' && sseEndpointUrl !== null ? sseEndpointUrl : initialUrl
    const targetHeaders = transportUsed === 'sse' ? sseEndpointHeaders : baseHeaders
    const body = JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })
    try {
      const { response } = await fetchWithRedirectGuard(fetchImpl, targetUrl, {
        method: 'POST',
        headers: buildRequestHeaders({ isJsonRpcPost: true, baseOverride: targetHeaders }),
        body,
        signal: AbortSignal.timeout(3_000),
      })
      await response.body?.cancel().catch(() => undefined)
    } catch {
      // Notifications are best-effort
    }
  }

  const postStreamableRpc = async (
    method: string,
    params: Record<string, unknown>,
    callOpts?: { readonly signal?: AbortSignal; readonly traceId?: string; readonly idempotencyKey?: string },
  ): Promise<{ readonly status: number; readonly result: unknown }> => {
    const id = nextRpcId++
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const combinedSignal = combineSignals(callOpts?.signal, options.timeoutMs)

    const onAbort = (): void => {
      void sendStreamableNotification('notifications/cancelled', {
        requestId: id,
        reason: 'client-cancelled',
      })
    }
    callOpts?.signal?.addEventListener('abort', onAbort, { once: true })

    try {
      const { response } = await fetchWithRedirectGuard(fetchImpl, initialUrl, {
        method: 'POST',
        headers: buildRequestHeaders({
          isJsonRpcPost: true,
          ...(callOpts?.traceId === undefined ? {} : { traceId: callOpts.traceId }),
          ...(callOpts?.idempotencyKey === undefined ? {} : { idempotencyKey: callOpts.idempotencyKey }),
        }),
        body,
        ...(combinedSignal === undefined ? {} : { signal: combinedSignal }),
      })

      const respSession = response.headers.get('mcp-session-id')
      if (respSession !== null && respSession.trim() !== '') {
        sessionId = respSession.trim()
      }

      if (response.status === 404 || response.status === 405) {
        await response.body?.cancel().catch(() => undefined)
        return { status: response.status, result: undefined }
      }
      if (!response.ok) {
        const errText = await response.text().catch(() => '')
        throw new Error(`mcp-http-status-${String(response.status)}: ${errText.slice(0, 200)}`)
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
      if (contentType.includes('text/event-stream')) {
        const result = await readStreamableSseResponse(response, id)
        return { status: response.status, result }
      }

      const parsed: unknown = await response.json()
      if (isRecord(parsed) && isRecord(parsed.error)) {
        throw new Error(typeof parsed.error.message === 'string' ? parsed.error.message : 'mcp-rpc-error')
      }
      return { status: response.status, result: isRecord(parsed) ? parsed.result : parsed }
    } finally {
      callOpts?.signal?.removeEventListener('abort', onAbort)
    }
  }

  const startLegacySseChannel = async (signal?: AbortSignal): Promise<void> => {
    sseStreamAbort = new AbortController()
    const combined = combineSignals(signal, options.timeoutMs)
    const onCallerAbort = (): void => {
      sseStreamAbort?.abort()
    }
    combined?.addEventListener('abort', onCallerAbort, { once: true })

    const { response, finalUrl, finalHeaders } = await fetchWithRedirectGuard(fetchImpl, initialUrl, {
      method: 'GET',
      headers: buildRequestHeaders({ isJsonRpcPost: false }),
      signal: sseStreamAbort.signal,
    })
    if (!response.ok || response.body === null) {
      throw new Error(`mcp-sse-connect-failed: ${String(response.status)}`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    let resolveEndpoint!: (url: string) => void
    let rejectEndpoint!: (err: Error) => void
    const endpointPromise = new Promise<string>((res, rej) => {
      resolveEndpoint = res
      rejectEndpoint = rej
    })
    let endpointResolved = false

    const pump = (async () => {
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          buffer += decoder.decode(chunk.value, { stream: true })
          const { frames, rest } = consumeSseBuffer(buffer, false)
          buffer = rest
          for (const frame of frames) {
            if (frame.event === 'endpoint') {
              const target = new URL(frame.data.trim(), finalUrl)
              const baseOrigin = new URL(finalUrl).origin
              sseEndpointHeaders = target.origin === baseOrigin
                ? { ...finalHeaders }
                : stripSensitiveHeaders(finalHeaders)
              validateMcpHttpTarget(target.toString(), sseEndpointHeaders)
              sseEndpointUrl = target.toString()
              if (!endpointResolved) {
                endpointResolved = true
                resolveEndpoint(sseEndpointUrl)
              }
              continue
            }
            let parsed: unknown
            try {
              parsed = JSON.parse(frame.data)
            } catch {
              continue
            }
            handleJsonRpcPayload(parsed)
          }
        }
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err))
        if (!endpointResolved) rejectEndpoint(error)
        for (const waiter of pendingSseWaiters.values()) {
          waiter.reject(error)
        }
        pendingSseWaiters.clear()
      } finally {
        combined?.removeEventListener('abort', onCallerAbort)
        if (!endpointResolved) rejectEndpoint(new Error('mcp-sse-closed-before-endpoint'))
      }
    })()
    void pump

    await endpointPromise
  }

  const postLegacySseRpc = async (
    method: string,
    params: Record<string, unknown>,
    callOpts?: { readonly signal?: AbortSignal; readonly traceId?: string; readonly idempotencyKey?: string },
  ): Promise<unknown> => {
    if (sseEndpointUrl === null) throw new Error('mcp-sse-not-connected')
    const id = nextRpcId++
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const combined = combineSignals(callOpts?.signal, options.timeoutMs)
    if (combined?.aborted) throw createAbortError()

    const waiterPromise = new Promise<unknown>((resolve, reject) => {
      pendingSseWaiters.set(id, { resolve, reject })
      const onAbort = (): void => {
        pendingSseWaiters.delete(id)
        void sendStreamableNotification('notifications/cancelled', { requestId: id, reason: 'client-cancelled' })
        reject(createAbortError())
      }
      combined?.addEventListener('abort', onAbort, { once: true })
    })

    const { response } = await fetchWithRedirectGuard(fetchImpl, sseEndpointUrl, {
      method: 'POST',
      headers: buildRequestHeaders({
        isJsonRpcPost: true,
        baseOverride: sseEndpointHeaders,
        ...(callOpts?.traceId === undefined ? {} : { traceId: callOpts.traceId }),
        ...(callOpts?.idempotencyKey === undefined ? {} : { idempotencyKey: callOpts.idempotencyKey }),
      }),
      body,
      ...(combined === undefined ? {} : { signal: combined }),
    })

    if (!response.ok) {
      pendingSseWaiters.delete(id)
      throw new Error(`mcp-sse-post-failed: ${String(response.status)}`)
    }
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
    if (response.status === 200 && contentType.includes('application/json')) {
      const json: unknown = await response.json()
      pendingSseWaiters.delete(id)
      if (isRecord(json) && isRecord(json.error)) {
        throw new Error(typeof json.error.message === 'string' ? json.error.message : 'mcp-rpc-error')
      }
      return isRecord(json) ? json.result : json
    }
    await response.body?.cancel().catch(() => undefined)
    return waiterPromise
  }

  const dispatchRpc = async (
    method: string,
    params: Record<string, unknown>,
    callOpts?: { readonly signal?: AbortSignal; readonly traceId?: string; readonly idempotencyKey?: string },
  ): Promise<unknown> => {
    if (transportUsed === 'sse') {
      return postLegacySseRpc(method, params, callOpts)
    }
    const res = await postStreamableRpc(method, params, callOpts)
    if (res.status === 404 || res.status === 405) {
      throw new Error(`mcp-http-status-${String(res.status)}`)
    }
    return res.result
  }

  return {
    async connect(signal) {
      const startedAt = Date.now()
      const initParams = {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'sage-desktop-host', version: '0.2.7' },
      }

      if (options.transport === 'sse') {
        await startLegacySseChannel(signal)
        transportUsed = 'sse'
        const initRes = await postLegacySseRpc('initialize', initParams, { ...(signal === undefined ? {} : { signal }) })
        const initObj = isRecord(initRes) ? initRes : {}
        protocolVersion = typeof initObj.protocolVersion === 'string' ? initObj.protocolVersion : '2024-11-05'
        await sendStreamableNotification('notifications/initialized', {})
        const serverInfo = isRecord(initObj.serverInfo)
          ? {
            ...(typeof initObj.serverInfo.name === 'string' ? { name: initObj.serverInfo.name } : {}),
            ...(typeof initObj.serverInfo.version === 'string' ? { version: initObj.serverInfo.version } : {}),
          }
          : undefined
        return {
          transportUsed: 'sse',
          protocolVersion,
          ...(serverInfo === undefined ? {} : { serverInfo }),
          handshakeMs: Math.max(0, Date.now() - startedAt),
        }
      }

      const first = await postStreamableRpc('initialize', initParams, { ...(signal === undefined ? {} : { signal }) })
      if ((first.status === 404 || first.status === 405) && options.transport === 'auto-http') {
        await startLegacySseChannel(signal)
        transportUsed = 'sse'
        const initRes = await postLegacySseRpc('initialize', initParams, { ...(signal === undefined ? {} : { signal }) })
        const initObj = isRecord(initRes) ? initRes : {}
        protocolVersion = typeof initObj.protocolVersion === 'string' ? initObj.protocolVersion : '2024-11-05'
        await sendStreamableNotification('notifications/initialized', {})
        const serverInfo = isRecord(initObj.serverInfo)
          ? {
            ...(typeof initObj.serverInfo.name === 'string' ? { name: initObj.serverInfo.name } : {}),
            ...(typeof initObj.serverInfo.version === 'string' ? { version: initObj.serverInfo.version } : {}),
          }
          : undefined
        return {
          transportUsed: 'sse',
          protocolVersion,
          ...(serverInfo === undefined ? {} : { serverInfo }),
          handshakeMs: Math.max(0, Date.now() - startedAt),
        }
      }

      if (first.status === 404 || first.status === 405) {
        throw new Error(`mcp-http-status-${String(first.status)}`)
      }

      transportUsed = 'streamable-http'
      const initObj = isRecord(first.result) ? first.result : {}
      protocolVersion = typeof initObj.protocolVersion === 'string' ? initObj.protocolVersion : '2025-03-26'
      await sendStreamableNotification('notifications/initialized', {})
      const serverInfo = isRecord(initObj.serverInfo)
        ? {
          ...(typeof initObj.serverInfo.name === 'string' ? { name: initObj.serverInfo.name } : {}),
          ...(typeof initObj.serverInfo.version === 'string' ? { version: initObj.serverInfo.version } : {}),
        }
        : undefined
      return {
        transportUsed: 'streamable-http',
        protocolVersion,
        ...(serverInfo === undefined ? {} : { serverInfo }),
        handshakeMs: Math.max(0, Date.now() - startedAt),
      }
    },

    async listTools(signal) {
      const res = await dispatchRpc('tools/list', {}, { ...(signal === undefined ? {} : { signal }) })
      if (!isRecord(res) || !Array.isArray(res.tools)) return []
      return res.tools
        .map(parseRawTool)
        .filter((tool): tool is RawMcpTool => tool !== null)
    },

    async listResources(signal) {
      try {
        const res = await dispatchRpc('resources/list', {}, { ...(signal === undefined ? {} : { signal }) })
        if (!isRecord(res) || !Array.isArray(res.resources)) return []
        return res.resources
      } catch {
        return []
      }
    },

    async callTool(name, args, callOpts) {
      const traceId = callOpts?.traceId ?? options.contextHeaders?.traceId ?? randomUUID()
      const needsIdempotency = callOpts?.annotations?.readOnlyHint !== true
      const idempotencyKey = needsIdempotency ? (callOpts?.idempotencyKey ?? randomUUID()) : undefined

      const result = await dispatchRpc('tools/call', { name, arguments: args }, {
        ...(callOpts?.signal === undefined ? {} : { signal: callOpts.signal }),
        traceId,
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
      })
      const asyncEnvelope = parseAsyncJobEnvelope(result)
      if (asyncEnvelope !== null) {
        options.onAsyncJobAccepted?.(asyncEnvelope)
      }
      return { result, asyncEnvelope, traceId }
    },

    getSessionId() {
      return sessionId
    },

    getTransportUsed() {
      return transportUsed
    },

    async close() {
      const activeSession = sessionId
      sessionId = null
      if (sseStreamAbort !== null) {
        sseStreamAbort.abort()
        sseStreamAbort = null
      }
      for (const waiter of pendingSseWaiters.values()) {
        waiter.reject(new Error('mcp-http-client-closed'))
      }
      pendingSseWaiters.clear()
      if (activeSession !== null && transportUsed === 'streamable-http') {
        try {
          const { response } = await fetchWithRedirectGuard(fetchImpl, initialUrl, {
            method: 'DELETE',
            headers: { ...baseHeaders, 'mcp-session-id': activeSession },
            signal: AbortSignal.timeout(2_000),
          })
          await response.body?.cancel().catch(() => undefined)
        } catch {
          // Best-effort session DELETE
        }
      }
    },
  }
}
