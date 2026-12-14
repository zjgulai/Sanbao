/**
 * Tri-state Universal HTTP MCP Client (`MCP-HOST-02` & `SAGE-W1-03`, `ADR-0666`):
 * - Streamable HTTP (`2025-03-26`) primary with `Mcp-Session-Id` lifecycle (`DELETE` on close),
 *   transparent container hot-reload session re-handshake (`404` / `-32001`), and dual JSON / SSE.
 * - Automatic Legacy SSE (`2024-11-05`) fallback when `transport === 'auto-http'` receives `404/405`.
 * - Private-network SSRF block by default (`allowPrivateNetwork: false`), `401 WWW-Authenticate`
 *   structured OAuth challenge extraction, 3-state circuit breaker (`3` failures -> `60s` open),
 *   `2500ms` cached `listTools` non-blocking fallback, and deterministic `ERR_MCP_JOB_QUEUE_FULL`.
 */
import { randomUUID } from 'node:crypto'

import {
  DEFAULT_WAIT_BUDGET_SEC,
  parseAsyncJobEnvelope,
  type ConnectorTier,
  type McpAsyncJobEnvelope,
  type McpToolAnnotations,
} from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'
import { safeJsonParse } from '../base/safe-json.js'
import {
  McpCircuitOpenError,
  McpHttpAuthChallengeError,
  McpJobQueueFullError,
  createMcpCircuitBreaker,
  parseWwwAuthenticateChallenge,
  stripSensitiveMcpHeaders,
  validateMcpHttpTargetUrl,
  type McpCircuitState,
} from './mcp-circuit-breaker.js'

export {
  McpCircuitOpenError,
  McpHttpAuthChallengeError,
  McpJobQueueFullError,
  validateMcpHttpTargetUrl as validateMcpHttpTarget,
  type McpCircuitState,
  type McpOAuthChallenge,
} from './mcp-circuit-breaker.js'

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const DEFAULT_LIST_TOOLS_CACHE_TIMEOUT_MS = 2_500

class SessionExpiredRpcError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionExpiredRpcError'
  }
}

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
  /** ADR-0670 T2: per-request dynamic headers (e.g. a clipped Logto bearer token). Never persisted. */
  readonly dynamicHeaders?: () => Promise<Readonly<Record<string, string>> | null> | Readonly<Record<string, string>> | null
  /** ADR-0670 T2: re-fetch auth headers after a 401; true retries the request once. */
  readonly refreshHeaders?: () => Promise<boolean> | boolean
  readonly toolsets?: readonly string[]
  readonly waitBudgetSec?: number
  readonly allowPrivateNetwork?: boolean
  readonly failureThreshold?: number
  readonly circuitCooldownMs?: number
  readonly listToolsTimeoutMs?: number
  readonly nowMs?: () => number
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
  getCircuitState(): McpCircuitState
  close(): Promise<void>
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

function isQueueFullIndicator(textOrCode: unknown): boolean {
  if (typeof textOrCode === 'number') return textOrCode === -32029
  if (typeof textOrCode === 'string') {
    return /ERR_MCP_JOB_QUEUE_FULL|JOB_QUEUE_FULL|QUEUE_FULL/iu.test(textOrCode)
  }
  if (isRecord(textOrCode)) {
    return isQueueFullIndicator(textOrCode.code)
      || isQueueFullIndicator(textOrCode.status)
      || isQueueFullIndicator(textOrCode.error)
      || isQueueFullIndicator(textOrCode.message)
      || isQueueFullIndicator(textOrCode.data)
  }
  return false
}

function isSessionNotFoundRpcError(errorObj: Record<string, unknown>): boolean {
  if (errorObj.code === -32001) return true
  if (typeof errorObj.message === 'string') {
    return /session[\s_-]*(?:not[\s_-]*found|expired|invalid|unknown)|unknown[\s_-]*session/iu.test(errorObj.message)
  }
  return false
}

function classifyRpcError(errorObj: Record<string, unknown>): Error {
  const message = typeof errorObj.message === 'string' ? errorObj.message : 'mcp-rpc-error'
  if (isQueueFullIndicator(errorObj)) {
    return new McpJobQueueFullError(message)
  }
  if (isSessionNotFoundRpcError(errorObj)) {
    return new SessionExpiredRpcError(message)
  }
  return new Error(message)
}

async function fetchWithRedirectGuard(
  fetchImpl: typeof fetch,
  initialUrl: string,
  init: {
    readonly method: string
    readonly headers: Record<string, string>
    readonly body?: string
    readonly signal?: AbortSignal
    readonly allowPrivateNetwork: boolean
  },
): Promise<{ readonly response: Response; readonly finalUrl: string; readonly finalHeaders: Record<string, string> }> {
  const targetOpts = { allowPrivateNetwork: init.allowPrivateNetwork }
  let currentUrl = validateMcpHttpTargetUrl(initialUrl, init.headers, targetOpts).toString()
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
    await response.body?.cancel().catch(() => undefined)

    const prevOrigin = new URL(currentUrl).origin
    const resolved = new URL(location, currentUrl)
    if (resolved.origin !== prevOrigin) {
      currentHeaders = stripSensitiveMcpHeaders(currentHeaders)
    }
    if (response.status === 303) {
      currentMethod = 'GET'
      currentBody = undefined
    }
    currentUrl = validateMcpHttpTargetUrl(resolved.toString(), currentHeaders, targetOpts).toString()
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

function shouldCountAsCircuitFailure(err: unknown, callerSignal?: AbortSignal): boolean {
  if (callerSignal?.aborted) return false
  if (err instanceof McpCircuitOpenError) return false
  if (err instanceof McpHttpAuthChallengeError) return false
  if (err instanceof McpJobQueueFullError) return false
  if (err instanceof Error && err.name === 'AbortError' && callerSignal?.aborted) return false
  return true
}

export function createUniversalHttpMcpClient(options: UniversalHttpClientOptions): UniversalHttpMcpClient {
  const fetchImpl = options.fetchImpl ?? fetch
  const allowPrivateNetwork = options.allowPrivateNetwork === true
  const waitBudgetSec = options.waitBudgetSec ?? DEFAULT_WAIT_BUDGET_SEC
  const listToolsTimeoutMs = options.listToolsTimeoutMs ?? DEFAULT_LIST_TOOLS_CACHE_TIMEOUT_MS
  const baseHeaders: Record<string, string> = { ...(options.headers ?? {}) }
  const initialUrl = buildEffectiveUrl(options.url, options.tier, options.toolsets)
  validateMcpHttpTargetUrl(initialUrl, baseHeaders, { allowPrivateNetwork })

  const circuitBreaker = createMcpCircuitBreaker({
    productSlug: options.productSlug,
    ...(options.failureThreshold === undefined ? {} : { failureThreshold: options.failureThreshold }),
    ...(options.circuitCooldownMs === undefined ? {} : { cooldownMs: options.circuitCooldownMs }),
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
  })

  let nextRpcId = 1
  let sessionId: string | null = null
  let transportUsed: 'streamable-http' | 'sse' | null = null
  let protocolVersion: string | null = null
  let cachedTools: readonly RawMcpTool[] | null = null

  let sseEndpointUrl: string | null = null
  let sseEndpointHeaders: Record<string, string> = { ...baseHeaders }
  let sseStreamAbort: AbortController | null = null
  const pendingSseWaiters = new Map<number, {
    readonly resolve: (value: unknown) => void
    readonly reject: (err: Error) => void
  }>()

  const initParams = {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'sage-desktop-host', version: '0.2.7' },
  }

  const buildRequestHeaders = async (extra?: {
    readonly traceId?: string
    readonly idempotencyKey?: string
    readonly isJsonRpcPost?: boolean
    readonly baseOverride?: Record<string, string>
  }): Promise<Record<string, string>> => {
    const dynamic = options.dynamicHeaders === undefined ? null : await options.dynamicHeaders()
    const out: Record<string, string> = { ...(extra?.baseOverride ?? baseHeaders), ...(dynamic ?? {}) }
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
          waiter.reject(classifyRpcError(msg.error))
        } else {
          waiter.resolve(msg.result)
        }
      }
      if (targetId !== undefined && msgId === targetId) {
        if (isRecord(msg.error)) {
          throw classifyRpcError(msg.error)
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

    const consumeFrames = (frames: readonly SseFrame[]): void => {
      for (const frame of frames) {
        const parsedOutcome = safeJsonParse(frame.data)
        if (!parsedOutcome.ok) continue
        const parsed = parsedOutcome.value
        const resolved = handleJsonRpcPayload(parsed, targetId)
        if (resolved !== undefined || (isRecord(parsed) && parsed.id === targetId)) {
          matchedResult = { found: true, value: resolved }
        }
      }
    }

    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const { frames, rest } = consumeSseBuffer(buffer, false)
        buffer = rest
        consumeFrames(frames)
        if (matchedResult.found) break
      }
      if (!matchedResult.found && buffer.trim() !== '') {
        consumeFrames(consumeSseBuffer(buffer, true).frames)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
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
        headers: await buildRequestHeaders({ isJsonRpcPost: true, baseOverride: targetHeaders }),
        body,
        signal: AbortSignal.timeout(3_000),
        allowPrivateNetwork,
      })
      await response.body?.cancel().catch(() => undefined)
    } catch {
      // Notifications are best-effort
    }
  }

  const throwForNonOkResponse = async (response: Response, prefix: string): Promise<never> => {
    const wwwAuth = response.headers.get('www-authenticate')
    const errText = await response.text().catch(() => '')
    if (response.status === 401) {
      const challenge = parseWwwAuthenticateChallenge(wwwAuth)
      throw new McpHttpAuthChallengeError(
        `${prefix}-401: ${challenge?.error ?? (errText.slice(0, 120) || 'unauthorized')}`,
        challenge,
      )
    }
    if ((response.status === 429 || response.status === 503) && isQueueFullIndicator(errText)) {
      throw new McpJobQueueFullError(errText.slice(0, 200))
    }
    throw new Error(`${prefix}-${String(response.status)}: ${errText.slice(0, 200)}`)
  }

  const postStreamableRpc = async (
    method: string,
    params: Record<string, unknown>,
    callOpts?: {
      readonly signal?: AbortSignal
      readonly timeoutOverrideMs?: number
      readonly traceId?: string
      readonly idempotencyKey?: string
    },
  ): Promise<{ readonly status: number; readonly result: unknown }> => {
    const id = nextRpcId++
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const effectiveTimeout = callOpts?.timeoutOverrideMs ?? options.timeoutMs
    const combinedSignal = combineSignals(callOpts?.signal, effectiveTimeout)

    const onAbort = (): void => {
      void sendStreamableNotification('notifications/cancelled', {
        requestId: id,
        reason: 'client-cancelled',
      })
    }
    callOpts?.signal?.addEventListener('abort', onAbort, { once: true })

    try {
      const postOnce = async () => fetchWithRedirectGuard(fetchImpl, initialUrl, {
        method: 'POST',
        headers: await buildRequestHeaders({
          isJsonRpcPost: true,
          ...(callOpts?.traceId === undefined ? {} : { traceId: callOpts.traceId }),
          ...(callOpts?.idempotencyKey === undefined ? {} : { idempotencyKey: callOpts.idempotencyKey }),
        }),
        body,
        ...(combinedSignal === undefined ? {} : { signal: combinedSignal }),
        allowPrivateNetwork,
      })
      let fetched = await postOnce()
      if (fetched.response.status === 401 && options.refreshHeaders !== undefined) {
        if (await options.refreshHeaders()) {
          await fetched.response.body?.cancel().catch(() => undefined)
          fetched = await postOnce()
        }
      }
      const { response } = fetched

      const respSession = response.headers.get('mcp-session-id')
      if (respSession !== null && respSession.trim() !== '') {
        sessionId = respSession.trim()
      }

      if (response.status === 404 || response.status === 405) {
        await response.body?.cancel().catch(() => undefined)
        return { status: response.status, result: undefined }
      }
      if (!response.ok) {
        await throwForNonOkResponse(response, 'mcp-http-status')
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
      if (contentType.includes('text/event-stream')) {
        const result = await readStreamableSseResponse(response, id)
        return { status: response.status, result }
      }

      const rawText = await response.text()
      const parsedJson = safeJsonParse(rawText)
      if (!parsedJson.ok) {
        throw new Error(`mcp-http-invalid-json: ${parsedJson.error}`)
      }
      const parsed = parsedJson.value
      if (isRecord(parsed) && isRecord(parsed.error)) {
        throw classifyRpcError(parsed.error)
      }
      const result = isRecord(parsed) ? parsed.result : parsed
      if (isQueueFullIndicator(result)) {
        throw new McpJobQueueFullError('server reported job queue full')
      }
      return { status: response.status, result }
    } finally {
      callOpts?.signal?.removeEventListener('abort', onAbort)
    }
  }

  const startLegacySseChannel = async (signal?: AbortSignal): Promise<void> => {
    const streamAbort = new AbortController()
    sseStreamAbort = streamAbort
    const combined = combineSignals(signal, options.timeoutMs)
    const onCallerAbort = (): void => {
      streamAbort.abort()
    }
    combined?.addEventListener('abort', onCallerAbort, { once: true })

    const startOnce = async () => fetchWithRedirectGuard(fetchImpl, initialUrl, {
      method: 'GET',
      headers: await buildRequestHeaders({ isJsonRpcPost: false }),
      signal: streamAbort.signal,
      allowPrivateNetwork,
    })
    let started = await startOnce()
    if (started.response.status === 401 && options.refreshHeaders !== undefined) {
      if (await options.refreshHeaders()) {
        await started.response.body?.cancel().catch(() => undefined)
        started = await startOnce()
      }
    }
    const { response, finalUrl, finalHeaders } = started
    if (response.status === 401) {
      await throwForNonOkResponse(response, 'mcp-sse-connect')
    }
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
                : stripSensitiveMcpHeaders(finalHeaders)
              validateMcpHttpTargetUrl(target.toString(), sseEndpointHeaders, { allowPrivateNetwork })
              sseEndpointUrl = target.toString()
              if (!endpointResolved) {
                endpointResolved = true
                resolveEndpoint(sseEndpointUrl)
              }
              continue
            }
            const parsedOutcome = safeJsonParse(frame.data)
            if (!parsedOutcome.ok) continue
            handleJsonRpcPayload(parsedOutcome.value)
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
    callOpts?: {
      readonly signal?: AbortSignal
      readonly timeoutOverrideMs?: number
      readonly traceId?: string
      readonly idempotencyKey?: string
    },
  ): Promise<unknown> => {
    if (sseEndpointUrl === null) throw new Error('mcp-sse-not-connected')
    const id = nextRpcId++
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const combined = combineSignals(callOpts?.signal, callOpts?.timeoutOverrideMs ?? options.timeoutMs)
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

    const postOnce = async () => fetchWithRedirectGuard(fetchImpl, sseEndpointUrl!, {
      method: 'POST',
      headers: await buildRequestHeaders({
        isJsonRpcPost: true,
        baseOverride: sseEndpointHeaders,
        ...(callOpts?.traceId === undefined ? {} : { traceId: callOpts.traceId }),
        ...(callOpts?.idempotencyKey === undefined ? {} : { idempotencyKey: callOpts.idempotencyKey }),
      }),
      body,
      ...(combined === undefined ? {} : { signal: combined }),
      allowPrivateNetwork,
    })
    let fetched = await postOnce()
    if (fetched.response.status === 401 && options.refreshHeaders !== undefined) {
      if (await options.refreshHeaders()) {
        await fetched.response.body?.cancel().catch(() => undefined)
        fetched = await postOnce()
      }
    }
    const { response } = fetched

    if (!response.ok) {
      pendingSseWaiters.delete(id)
      await throwForNonOkResponse(response, 'mcp-sse-post-failed')
    }
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
    if (response.status === 200 && contentType.includes('application/json')) {
      const rawText = await response.text()
      pendingSseWaiters.delete(id)
      const parsedJson = safeJsonParse(rawText)
      if (!parsedJson.ok) throw new Error(`mcp-sse-invalid-json: ${parsedJson.error}`)
      const json = parsedJson.value
      if (isRecord(json) && isRecord(json.error)) {
        throw classifyRpcError(json.error)
      }
      return isRecord(json) ? json.result : json
    }
    await response.body?.cancel().catch(() => undefined)
    return waiterPromise
  }

  const reinitializeStreamableSession = async (signal?: AbortSignal): Promise<void> => {
    sessionId = null
    const reinit = await postStreamableRpc('initialize', initParams, {
      ...(signal === undefined ? {} : { signal }),
    })
    if (reinit.status === 404 || reinit.status === 405) {
      throw new Error(`mcp-http-status-${String(reinit.status)}`)
    }
    const initObj = isRecord(reinit.result) ? reinit.result : {}
    protocolVersion = typeof initObj.protocolVersion === 'string' ? initObj.protocolVersion : '2025-03-26'
    await sendStreamableNotification('notifications/initialized', {})
  }

  const dispatchRpc = async (
    method: string,
    params: Record<string, unknown>,
    callOpts?: {
      readonly signal?: AbortSignal
      readonly timeoutOverrideMs?: number
      readonly traceId?: string
      readonly idempotencyKey?: string
      readonly canRetryOnSessionExpiry?: boolean
    },
  ): Promise<unknown> => {
    if (transportUsed === 'sse') {
      return postLegacySseRpc(method, params, callOpts)
    }

    const hadActiveSession = sessionId !== null
    try {
      const res = await postStreamableRpc(method, params, callOpts)
      if (res.status === 404 && hadActiveSession) {
        await reinitializeStreamableSession(callOpts?.signal)
        if (callOpts?.canRetryOnSessionExpiry !== true) {
          throw new Error('mcp-http-session-expired-reinitialized')
        }
        const retryRes = await postStreamableRpc(method, params, callOpts)
        if (retryRes.status === 404 || retryRes.status === 405) {
          throw new Error(`mcp-http-status-${String(retryRes.status)}`)
        }
        return retryRes.result
      }
      if (res.status === 404 || res.status === 405) {
        throw new Error(`mcp-http-status-${String(res.status)}`)
      }
      return res.result
    } catch (err) {
      if (err instanceof SessionExpiredRpcError && hadActiveSession) {
        await reinitializeStreamableSession(callOpts?.signal)
        if (callOpts?.canRetryOnSessionExpiry !== true) {
          throw err
        }
        const retryRes = await postStreamableRpc(method, params, callOpts)
        if (retryRes.status === 404 || retryRes.status === 405) {
          throw new Error(`mcp-http-status-${String(retryRes.status)}`)
        }
        return retryRes.result
      }
      throw err
    }
  }

  const executeWithCircuit = async <T>(fn: () => Promise<T>, callerSignal?: AbortSignal): Promise<T> => {
    circuitBreaker.beforeRequest()
    try {
      const out = await fn()
      circuitBreaker.recordSuccess()
      return out
    } catch (err) {
      if (shouldCountAsCircuitFailure(err, callerSignal)) {
        circuitBreaker.recordFailure()
      }
      throw err
    }
  }

  return {
    async connect(signal) {
      return executeWithCircuit(async () => {
        const startedAt = Date.now()

        const completeSseHandshake = async (): Promise<HttpMcpConnectInfo> => {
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

        if (options.transport === 'sse') {
          return completeSseHandshake()
        }

        const first = await postStreamableRpc('initialize', initParams, { ...(signal === undefined ? {} : { signal }) })
        if ((first.status === 404 || first.status === 405) && options.transport === 'auto-http') {
          return completeSseHandshake()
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
      }, signal)
    },

    async listTools(signal) {
      if (cachedTools !== null) {
        circuitBreaker.beforeRequest()
        const cacheAbort = new AbortController()
        let timedOutForCache = false
        const timer = setTimeout(() => {
          timedOutForCache = true
          cacheAbort.abort()
        }, listToolsTimeoutMs)
        timer.unref()
        const combinedSig = signal !== undefined
          ? AbortSignal.any([signal, cacheAbort.signal])
          : cacheAbort.signal
        try {
          const res = await dispatchRpc('tools/list', {}, {
            signal: combinedSig,
            timeoutOverrideMs: listToolsTimeoutMs + 500,
            canRetryOnSessionExpiry: true,
          })
          circuitBreaker.recordSuccess()
          if (isRecord(res) && Array.isArray(res.tools)) {
            cachedTools = res.tools.map(parseRawTool).filter((tool): tool is RawMcpTool => tool !== null)
          }
          return cachedTools
        } catch (err) {
          if (timedOutForCache && !signal?.aborted) {
            return cachedTools
          }
          if (shouldCountAsCircuitFailure(err, signal)) {
            circuitBreaker.recordFailure()
          }
          throw err
        } finally {
          clearTimeout(timer)
        }
      }

      return executeWithCircuit(async () => {
        const res = await dispatchRpc('tools/list', {}, {
          ...(signal === undefined ? {} : { signal }),
          canRetryOnSessionExpiry: true,
        })
        const tools = !isRecord(res) || !Array.isArray(res.tools)
          ? []
          : res.tools.map(parseRawTool).filter((tool): tool is RawMcpTool => tool !== null)
        cachedTools = tools
        return tools
      }, signal)
    },

    async listResources(signal) {
      try {
        const res = await dispatchRpc('resources/list', {}, {
          ...(signal === undefined ? {} : { signal }),
          canRetryOnSessionExpiry: true,
        })
        if (!isRecord(res) || !Array.isArray(res.resources)) return []
        return res.resources
      } catch {
        return []
      }
    },

    async callTool(name, args, callOpts) {
      return executeWithCircuit(async () => {
        const traceId = callOpts?.traceId ?? options.contextHeaders?.traceId ?? randomUUID()
        const needsIdempotency = callOpts?.annotations?.readOnlyHint !== true
        const idempotencyKey = needsIdempotency ? (callOpts?.idempotencyKey ?? randomUUID()) : callOpts?.idempotencyKey
        const canRetryOnSessionExpiry = callOpts?.annotations?.readOnlyHint === true
          || callOpts?.annotations?.idempotentHint === true
          || callOpts?.idempotencyKey !== undefined

        const result = await dispatchRpc('tools/call', { name, arguments: args }, {
          ...(callOpts?.signal === undefined ? {} : { signal: callOpts.signal }),
          traceId,
          ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
          canRetryOnSessionExpiry,
        })
        if (isQueueFullIndicator(result)) {
          throw new McpJobQueueFullError(`tool ${name} rejected: queue full`)
        }
        const asyncEnvelope = parseAsyncJobEnvelope(result)
        if (asyncEnvelope !== null) {
          options.onAsyncJobAccepted?.(asyncEnvelope)
        }
        return { result, asyncEnvelope, traceId }
      }, callOpts?.signal)
    },

    getSessionId() {
      return sessionId
    },

    getTransportUsed() {
      return transportUsed
    },

    getCircuitState() {
      return circuitBreaker.getState()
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
          const dynamic = options.dynamicHeaders === undefined ? null : await options.dynamicHeaders()
          const { response } = await fetchWithRedirectGuard(fetchImpl, initialUrl, {
            method: 'DELETE',
            headers: { ...baseHeaders, ...(dynamic ?? {}), 'mcp-session-id': activeSession },
            signal: AbortSignal.timeout(2_000),
            allowPrivateNetwork,
          })
          await response.body?.cancel().catch(() => undefined)
        } catch {
          // Best-effort session DELETE
        }
      }
    },
  }
}
