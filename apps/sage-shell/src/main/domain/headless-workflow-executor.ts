/**
 * Headless `workflow_ref` executor over scoped Store MCP API keys (`STORE_MCP_API_KEY`).
 *
 * Keeps CB1 intact: scheduled/headless workflow triggers never call `/.sage/cloud-commerce`
 * or `desktop-store-client`. Without a configured `STORE_MCP_API_KEY` and Store MCP base URL,
 * execution returns `{ state: 'not-wired' }` so `automation-store` / `automation-scheduler`
 * continue recording `skipped / workflow-executor-not-wired`.
 */
import { createHash } from 'node:crypto'

import { isRecord } from '../../base/record.js'
import {
  routeAutomationOutcome,
  type AutomationRunResult,
  type AutomationRouting,
  type AutomationWorkflowRef,
} from '../../domain/automation-workflow.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'

const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_MAX_POLLS = 12
const DEFAULT_POLL_INTERVAL_MS = 250

export type HeadlessWorkflowExecutionOutcome =
  | { readonly state: 'not-wired' }
  | {
    readonly state: 'executed'
    readonly outcome: 'succeeded' | 'failed'
    readonly reason: string | null
    readonly runRef: string | null
    readonly routing: AutomationRouting
    readonly summary?: string
  }

export interface HeadlessWorkflowCredentialConfig {
  readonly apiKey: string
  readonly mcpUrl?: string
}

export interface HeadlessWorkflowExecutorDeps {
  readonly readSecret?: () => string | null | undefined
  readonly resolveMcpUrl?: () => string | null | undefined
  readonly fetchImpl?: typeof fetch
  readonly maxPolls?: number
  readonly pollIntervalMs?: number
  readonly sleep?: (ms: number) => Promise<void>
  readonly onRouted?: (event: {
    readonly definitionId: string
    readonly definitionName: string
    readonly workflow: AutomationWorkflowRef
    readonly runRef: string | null
    readonly result: AutomationRunResult
    readonly routing: AutomationRouting
    readonly summary: string
    readonly artifacts: readonly Record<string, unknown>[]
  }) => void | Promise<void>
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === '127.0.0.1' || lower === 'localhost' || lower === '::1' || lower === '[::1]'
}

export function isAllowedStoreMcpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (trimmed === '') return false
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return false
  }
  if (parsed.protocol === 'https:') return true
  if (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)) return true
  return false
}

export function parseStoreMcpCredential(raw: string | null | undefined): HeadlessWorkflowCredentialConfig | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (trimmed.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return null
    }
    if (!isRecord(parsed)) return null
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim()
      : typeof parsed.key === 'string' ? parsed.key.trim() : ''
    if (apiKey.length < 8) return null
    const mcpUrl = typeof parsed.mcpUrl === 'string' && parsed.mcpUrl.trim() !== ''
      ? parsed.mcpUrl.trim()
      : undefined
    return {
      apiKey,
      ...(mcpUrl === undefined ? {} : { mcpUrl }),
    }
  }
  if (trimmed.length < 8) return null
  return { apiKey: trimmed }
}

function defaultResolveStoreMcpUrl(override?: string): string | null {
  if (typeof override === 'string' && isAllowedStoreMcpUrl(override)) {
    return override.replace(/\/+$/u, '')
  }
  const stamp = typeof process.resourcesPath === 'string' && process.resourcesPath !== ''
    ? readArtifactBuildStamp(process.resourcesPath)
    : null
  if (typeof stamp?.cloudStoreMcpUrl === 'string' && isAllowedStoreMcpUrl(stamp.cloudStoreMcpUrl)) {
    return stamp.cloudStoreMcpUrl.replace(/\/+$/u, '')
  }
  const envUrl = process.env.SAGE_STORE_MCP_URL?.trim() ?? ''
  if (envUrl !== '' && isAllowedStoreMcpUrl(envUrl)) {
    return envUrl.replace(/\/+$/u, '')
  }
  const stampUrl = stamp?.cloudCommerceWebsiteUrl ?? stamp?.cloudCommerceBaseUrl
  const baseUrl = stampUrl ?? process.env.SAGE_CLOUD_COMMERCE_BASE_URL?.trim() ?? ''
  if (baseUrl !== '') {
    const normalized = `${baseUrl.replace(/\/+$/u, '')}/mcp/v1`
    if (isAllowedStoreMcpUrl(normalized)) return normalized
  }
  return null
}

async function callStoreMcpTool(
  fetchImpl: typeof fetch,
  mcpUrl: string,
  apiKey: string,
  id: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ readonly ok: true; readonly data: Record<string, unknown> } | { readonly ok: false; readonly code: string; readonly message: string }> {
  let response: Response
  try {
    response = await fetchImpl(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    })
  } catch {
    return { ok: false, code: 'workflow-mcp-network-error', message: 'Store MCP 网络不可达' }
  }
  if (!response.ok) {
    return { ok: false, code: `workflow-mcp-http-${String(response.status)}`, message: `Store MCP 返回 HTTP ${String(response.status)}` }
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    return { ok: false, code: 'workflow-mcp-invalid-json', message: 'Store MCP 响应格式无效' }
  }
  if (!isRecord(body)) return { ok: false, code: 'workflow-mcp-invalid-json', message: 'Store MCP 响应结构无效' }
  if (isRecord(body.error)) {
    const code = typeof body.error.code === 'string' && body.error.code !== '' ? body.error.code : 'workflow-mcp-rpc-error'
    const message = typeof body.error.message === 'string' ? body.error.message : code
    return { ok: false, code, message }
  }
  const result = isRecord(body.result) ? body.result : null
  if (result === null) return { ok: false, code: 'workflow-mcp-missing-result', message: 'Store MCP 缺少结果对象' }
  const structured = isRecord(result.structuredContent) ? result.structuredContent : null
  if (result.isError === true) {
    const err = structured !== null && isRecord(structured.error) ? structured.error : null
    const code = typeof err?.code === 'string' && err.code !== '' ? err.code : 'workflow-tool-failed'
    const message = typeof err?.message === 'string' ? err.message : code
    return { ok: false, code, message }
  }
  if (structured !== null) return { ok: true, data: structured }
  const firstText = Array.isArray(result.content) && isRecord(result.content[0]) && typeof result.content[0].text === 'string'
    ? result.content[0].text
    : null
  if (firstText !== null) {
    try {
      const parsed: unknown = JSON.parse(firstText)
      if (isRecord(parsed)) return { ok: true, data: parsed }
    } catch {
      // ignore non-json text
    }
  }
  return { ok: true, data: result }
}

function extractNegativeRatioPct(data: Record<string, unknown>): number | undefined {
  const candidates = [
    data.negative_ratio_pct,
    isRecord(data.metrics) ? data.metrics.negative_ratio_pct : undefined,
    isRecord(data.summary_metrics) ? data.summary_metrics.negative_ratio_pct : undefined,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  }
  return undefined
}

function buildHeadlessRunSummary(
  definitionName: string,
  workflow: AutomationWorkflowRef,
  result: AutomationRunResult,
  routing: AutomationRouting,
  runData?: Record<string, unknown>,
): string {
  if (result.kind === 'sample_insufficient') {
    return `自动巡检「${definitionName}」（${workflow.workflowSlug}）因样本不足未扣费，已记录运行日志。`
  }
  if (result.kind === 'failed') {
    return `自动巡检「${definitionName}」（${workflow.workflowSlug}）执行未完成（${result.failureCode ?? 'failed'}），已退回预留额度。`
  }
  const serverSummary = typeof runData?.summary === 'string' && runData.summary.trim() !== ''
    ? runData.summary.trim()
    : `已完成工作流「${workflow.workflowSlug}」交付`
  const ratio = result.negativeRatioPct
  const ratioNote = typeof ratio === 'number' ? ` · 负向占比 ${String(ratio)}%` : ''
  const alertNote = routing.inbox ? '（已触发阈值预警并写入收件箱）' : ''
  return `${definitionName}：${serverSummary}${ratioNote}${alertNote}`
}

export function createHeadlessWorkflowExecutor(deps: HeadlessWorkflowExecutorDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch
  const maxPolls = deps.maxPolls ?? DEFAULT_MAX_POLLS
  const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    t.unref?.()
  }))

  return async (
    workflow: AutomationWorkflowRef,
    context: { readonly definitionId: string; readonly definitionName: string; readonly startedAt: string },
  ): Promise<HeadlessWorkflowExecutionOutcome> => {
    const parsedCred = parseStoreMcpCredential(deps.readSecret?.())
    if (parsedCred === null) return { state: 'not-wired' }

    const resolvedUrl = deps.resolveMcpUrl?.()?.trim()
    const mcpUrl = resolvedUrl !== undefined && resolvedUrl !== '' && isAllowedStoreMcpUrl(resolvedUrl)
      ? resolvedUrl.replace(/\/+$/u, '')
      : defaultResolveStoreMcpUrl(parsedCred.mcpUrl)
    if (mcpUrl === null) return { state: 'not-wired' }

    const quote = await callStoreMcpTool(fetchImpl, mcpUrl, parsedCred.apiKey, `quote-${context.definitionId}`, 'sage_quote', {
      workflow: workflow.workflowSlug,
      inputs: { ...workflow.inputs },
    })
    if (!quote.ok) {
      const result: AutomationRunResult = { kind: 'failed', failureCode: quote.code }
      const routing = routeAutomationOutcome(result, workflow.threshold)
      const summary = buildHeadlessRunSummary(context.definitionName, workflow, result, routing)
      await deps.onRouted?.({
        definitionId: context.definitionId,
        definitionName: context.definitionName,
        workflow,
        runRef: null,
        result,
        routing,
        summary,
        artifacts: [],
      })
      return { state: 'executed', outcome: 'failed', reason: quote.code, runRef: null, routing, summary }
    }

    const quoteId = typeof quote.data.quote_id === 'string' ? quote.data.quote_id : ''
    if (quoteId === '' || quote.data.needs_confirm === true || quote.data.blocked === true) {
      const code = quote.data.needs_confirm === true ? 'workflow-quote-needs-confirm'
        : quote.data.blocked === true ? 'workflow-quote-blocked'
          : 'workflow-quote-invalid'
      const result: AutomationRunResult = { kind: 'failed', failureCode: code }
      const routing = routeAutomationOutcome(result, workflow.threshold)
      const summary = buildHeadlessRunSummary(context.definitionName, workflow, result, routing)
      await deps.onRouted?.({
        definitionId: context.definitionId,
        definitionName: context.definitionName,
        workflow,
        runRef: null,
        result,
        routing,
        summary,
        artifacts: [],
      })
      return { state: 'executed', outcome: 'failed', reason: code, runRef: null, routing, summary }
    }

    const idempotencyKey = `auto-${createHash('sha256')
      .update(`${context.definitionId}:${context.startedAt}:${quoteId}`)
      .digest('hex')
      .slice(0, 32)}`
    const started = await callStoreMcpTool(fetchImpl, mcpUrl, parsedCred.apiKey, `run-${context.definitionId}`, 'sage_run', {
      quote_id: quoteId,
      idempotency_key: idempotencyKey,
    })
    if (!started.ok) {
      const code = started.code === 'INSUFFICIENT_SAMPLES' ? 'sample-insufficient' : started.code
      const result: AutomationRunResult = started.code === 'INSUFFICIENT_SAMPLES'
        ? { kind: 'sample_insufficient' }
        : { kind: 'failed', failureCode: started.code }
      const routing = routeAutomationOutcome(result, workflow.threshold)
      const summary = buildHeadlessRunSummary(context.definitionName, workflow, result, routing)
      await deps.onRouted?.({
        definitionId: context.definitionId,
        definitionName: context.definitionName,
        workflow,
        runRef: null,
        result,
        routing,
        summary,
        artifacts: [],
      })
      return { state: 'executed', outcome: 'failed', reason: code, runRef: null, routing, summary }
    }

    let runData = started.data
    const runRef = typeof runData.run_id === 'string' && runData.run_id !== '' ? runData.run_id : quoteId
    let runState = typeof runData.state === 'string' ? runData.state : 'queued'

    for (let attempt = 0; attempt < maxPolls && (runState === 'queued' || runState === 'running'); attempt += 1) {
      await sleep(pollIntervalMs)
      const polled = await callStoreMcpTool(
        fetchImpl,
        mcpUrl,
        parsedCred.apiKey,
        `poll-${context.definitionId}-${String(attempt)}`,
        'sage_get_run',
        { run_id: runRef },
      )
      if (!polled.ok) break
      runData = polled.data
      runState = typeof runData.state === 'string' ? runData.state : runState
    }

    const failureCode = typeof runData.failure === 'string' && runData.failure !== ''
      ? runData.failure
      : runState === 'cancelled' ? 'workflow-cancelled' : runState !== 'delivered' ? 'workflow-timed-out' : undefined
    const measuredRatio = runState === 'delivered' ? extractNegativeRatioPct(runData) : undefined
    const result: AutomationRunResult = runState === 'delivered'
      ? {
          kind: 'delivered',
          ...(measuredRatio === undefined ? {} : { negativeRatioPct: measuredRatio }),
        }
      : failureCode === 'INSUFFICIENT_SAMPLES'
        ? { kind: 'sample_insufficient' }
        : { kind: 'failed', ...(failureCode === undefined ? {} : { failureCode }) }

    const routing = routeAutomationOutcome(result, workflow.threshold)
    const artifacts = Array.isArray(runData.deliverables)
      ? runData.deliverables.filter((item): item is Record<string, unknown> => isRecord(item))
      : []
    const summary = buildHeadlessRunSummary(context.definitionName, workflow, result, routing, runData)

    await deps.onRouted?.({
      definitionId: context.definitionId,
      definitionName: context.definitionName,
      workflow,
      runRef,
      result,
      routing,
      summary,
      artifacts,
    })

    if (result.kind === 'delivered') {
      return {
        state: 'executed',
        outcome: 'succeeded',
        reason: null,
        runRef,
        routing,
        summary,
      }
    }
    return {
      state: 'executed',
      outcome: 'failed',
      reason: result.kind === 'sample_insufficient' ? 'sample-insufficient' : (failureCode ?? 'workflow-failed'),
      runRef,
      routing,
      summary,
    }
  }
}
