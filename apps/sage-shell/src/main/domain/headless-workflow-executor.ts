/**
 * Headless `workflow_ref` executor over scoped Store MCP API keys (`STORE_MCP_API_KEY`)
 * with strict bound `workspaceRoot` validation/landing and C7 3-way settlement routing.
 *
 * Keeps CB1 intact: scheduled/headless workflow triggers never call `/.sage/cloud-commerce`
 * or `desktop-store-client`. Without a configured `STORE_MCP_API_KEY` and Store MCP base URL,
 * execution returns `{ state: 'not-wired' }` so `automation-store` / `automation-scheduler`
 * continue recording `skipped / workflow-executor-not-wired`.
 */
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { isRecord } from '../../base/record.js'
import {
  routeAutomationOutcome,
  type AutomationRouting,
  type AutomationRunResult,
  type AutomationWorkflowRef,
  type AutomationWorkflowThreshold,
} from '../../domain/automation-workflow.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'
import { sanitizeSellerOutputText } from '../seller-output-guard.js'

const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_MAX_POLLS = 12
const DEFAULT_POLL_INTERVAL_MS = 250
export const C7_MIN_VALID_REVIEWS = 30

const PROTECTED_SYSTEM_EXACT = new Set([
  '/', '/etc', '/private', '/private/etc', '/System', '/usr', '/bin', '/sbin', '/Library',
  '/var', '/private/var', '/var/root', '/private/var/root', '/var/db', '/private/var/db', '/dev', '/proc',
])

const PROTECTED_SYSTEM_PREFIXES = [
  '/etc/', '/private/etc/', '/System/', '/usr/', '/bin/', '/sbin/', '/Library/',
  '/var/root/', '/private/var/root/', '/var/db/', '/private/var/db/', '/dev/', '/proc/',
] as const

export type WorkspaceRootValidationCode =
  | 'workspace-root-empty'
  | 'workspace-root-relative'
  | 'workspace-root-traversal'
  | 'workspace-root-system-protected'
  | 'workspace-root-inside-sage-root'
  | 'workspace-root-symlink-escape'
  | 'workspace-root-not-directory'

export type WorkspaceRootValidationResult =
  | { readonly ok: true; readonly workspaceRoot: string }
  | { readonly ok: false; readonly code: WorkspaceRootValidationCode }

function isProtectedSystemPath(candidate: string): boolean {
  return PROTECTED_SYSTEM_EXACT.has(candidate) || PROTECTED_SYSTEM_PREFIXES.some((prefix) => candidate.startsWith(prefix))
}

function isInsideRoot(rootPath: string, candidatePath: string): boolean {
  const normalizedRoot = resolve(rootPath)
  const normalizedCandidate = resolve(candidatePath)
  return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(`${normalizedRoot}/`)
}

export function validateAutomationWorkspaceRoot(
  rawPath: unknown,
  options?: { readonly homeDir?: string; readonly sageRoot?: string },
): WorkspaceRootValidationResult {
  if (typeof rawPath !== 'string') return { ok: false, code: 'workspace-root-empty' }
  const trimmed = rawPath.trim()
  if (trimmed === '' || trimmed.length > 4096 || trimmed.includes('\u0000')) {
    return { ok: false, code: 'workspace-root-empty' }
  }
  if (trimmed.split(/[\\/]+/u).some((seg) => seg === '..')) {
    return { ok: false, code: 'workspace-root-traversal' }
  }

  let expanded = trimmed
  if (trimmed === '~' || trimmed.startsWith('~/')) {
    const home = (options?.homeDir ?? homedir()).trim()
    if (home === '' || !home.startsWith('/') || home.split(/[\\/]+/u).includes('..')) {
      return { ok: false, code: 'workspace-root-relative' }
    }
    expanded = trimmed === '~' ? home : join(home, trimmed.slice(2))
  }

  if (!expanded.startsWith('/') || trimmed.includes('\\')) {
    return { ok: false, code: 'workspace-root-relative' }
  }

  const lexical = resolve(expanded)
  if (isProtectedSystemPath(lexical)) return { ok: false, code: 'workspace-root-system-protected' }

  const sageRoot = typeof options?.sageRoot === 'string' && options.sageRoot.trim() !== ''
    ? resolve(options.sageRoot.trim())
    : null
  if (sageRoot !== null && isInsideRoot(sageRoot, lexical)) {
    return { ok: false, code: 'workspace-root-inside-sage-root' }
  }

  let realSageRoot: string | null = null
  if (sageRoot !== null) {
    try {
      realSageRoot = realpathSync.native(sageRoot)
    } catch {
      realSageRoot = sageRoot
    }
  }

  try {
    const isLink = lstatSync(lexical).isSymbolicLink()
    const real = realpathSync.native(lexical)
    if (isProtectedSystemPath(real)) {
      return { ok: false, code: isLink ? 'workspace-root-symlink-escape' : 'workspace-root-system-protected' }
    }
    if (realSageRoot !== null && isInsideRoot(realSageRoot, real)) {
      return { ok: false, code: isLink ? 'workspace-root-symlink-escape' : 'workspace-root-inside-sage-root' }
    }
    if (!statSync(real).isDirectory()) return { ok: false, code: 'workspace-root-not-directory' }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return { ok: false, code: 'workspace-root-not-directory' }
    }
  }

  return { ok: true, workspaceRoot: lexical }
}

function sanitizeRunFolderToken(rawRunRef: string | null, fallbackId: string): string | null {
  const token = rawRunRef !== null && rawRunRef.trim() !== '' ? rawRunRef.trim() : fallbackId.trim()
  if (token === '' || token.length > 128 || token === '.' || token === '..') return null
  if (token.includes('/') || token.includes('\\') || token.includes('\u0000') || token.includes('..')) return null
  return /^[A-Za-z0-9._-]+$/u.test(token) ? token : null
}

export function resolveContainedDeliverablePath(
  workspaceRoot: string,
  runFolder: string,
  artifactRelativePath: string,
  options?: { readonly homeDir?: string; readonly sageRoot?: string },
): { readonly ok: true; readonly workspaceRoot: string; readonly targetPath: string; readonly relativePath: string }
  | { readonly ok: false; readonly code: string } {
  const wsCheck = validateAutomationWorkspaceRoot(workspaceRoot, options)
  if (!wsCheck.ok) return wsCheck

  const safeFolder = sanitizeRunFolderToken(runFolder, '')
  if (safeFolder === null) return { ok: false, code: 'deliverable-path-escape' }

  const rawRel = artifactRelativePath.trim()
  if (
    rawRel === '' || rawRel.length > 256 || rawRel.includes('\u0000')
    || rawRel.startsWith('/') || rawRel.includes('\\') || /^[A-Za-z]:/u.test(rawRel)
    || rawRel.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    return { ok: false, code: 'deliverable-path-escape' }
  }

  const validWs = wsCheck.workspaceRoot
  const targetPath = resolve(validWs, 'deliverables', safeFolder, rawRel)
  const relFromWs = relative(validWs, targetPath)
  if (relFromWs === '' || relFromWs.startsWith('..') || isAbsolute(relFromWs)) {
    return { ok: false, code: 'deliverable-path-escape' }
  }

  let realWs: string | null = null
  try {
    realWs = realpathSync.native(validWs)
  } catch {
    realWs = null
  }

  let probeCursor = validWs
  for (const part of relFromWs.split(/[\\/]+/u)) {
    probeCursor = join(probeCursor, part)
    try {
      if (lstatSync(probeCursor).isSymbolicLink()) return { ok: false, code: 'deliverable-symlink-escape' }
      if (realWs !== null && !isInsideRoot(realWs, realpathSync.native(probeCursor))) {
        return { ok: false, code: 'deliverable-symlink-escape' }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') break
      return { ok: false, code: 'deliverable-path-escape' }
    }
  }

  return { ok: true, workspaceRoot: validWs, targetPath, relativePath: relFromWs.split('\\').join('/') }
}

export type C7SettlementPath = 'stored_deliverable' | 'threshold_met' | 'unbilled_history_only'

export interface C7InboxAlertPayload {
  readonly destination: '48_inbox'
  readonly priority: 'high'
  readonly status: 'pending'
  readonly definitionId: string
  readonly definitionName: string
  readonly runRef: string | null
  readonly title: string
  readonly summary: string
}

export interface C7PassiveNotificationPayload {
  readonly destination: '61_notification_center'
  readonly priority: 'passive'
  readonly definitionId: string
  readonly definitionName: string
  readonly runRef: string | null
  readonly reason: string
  readonly title: string
  readonly summary: string
}

export interface C7SettlementVerdict {
  readonly path: C7SettlementPath
  readonly routing: AutomationRouting
  readonly chargedCredits: number
  readonly validReviewsCount: number | null
  readonly negativeRatioPct: number | null
  readonly newBadReviewsCount: number | null
  readonly persistToDeliverables54: boolean
  readonly pushToInbox48: boolean
  readonly recordInHistory58: true
  readonly emitPassiveReminder61: boolean
  readonly inboxAlert: C7InboxAlertPayload | null
  readonly passiveNotification: C7PassiveNotificationPayload | null
}

export function settleAutomationC7Outcome(input: {
  readonly definitionId: string
  readonly definitionName: string
  readonly workflow: AutomationWorkflowRef
  readonly runRef: string | null
  readonly runState: 'delivered' | 'failed' | 'cancelled' | 'timed_out' | 'preflight_blocked'
  readonly failureCode?: string | null
  readonly validReviewsCount?: number | null
  readonly sampleInsufficientFlag?: boolean
  readonly negativeRatioPct?: number
  readonly newBadReviewsCount?: number
  readonly newBadReviewsThreshold?: number
  readonly quotedCredits?: number | null
  readonly summaryText?: string
}): { readonly result: AutomationRunResult; readonly c7: C7SettlementVerdict } {
  const validReviews = typeof input.validReviewsCount === 'number' && Number.isFinite(input.validReviewsCount)
    ? Math.trunc(input.validReviewsCount)
    : null
  const isSub30Sample = input.sampleInsufficientFlag === true
    || input.failureCode === 'INSUFFICIENT_SAMPLES'
    || input.failureCode === 'sample-insufficient'
    || (validReviews !== null && validReviews < C7_MIN_VALID_REVIEWS)

  // Path 3 (`unbilled_history_only`): valid reviews < 30 OR preflight blocked / run failed.
  if (isSub30Sample || input.runState !== 'delivered') {
    const result: AutomationRunResult = isSub30Sample
      ? { kind: 'sample_insufficient' }
      : { kind: 'failed', failureCode: input.failureCode ?? 'workflow-failed' }
    const baseRouting = routeAutomationOutcome(result, input.workflow.threshold)
    const routing: AutomationRouting = {
      ...baseRouting, deliverable: null, inbox: false, runRecord: true, notify: true, charge: false,
    }
    const summary = input.summaryText ?? (
      isSub30Sample
        ? `自动巡检「${input.definitionName}」（${input.workflow.workflowSlug}）有效评论不足 ${String(C7_MIN_VALID_REVIEWS)} 条，0 积分未扣费，仅记入运行历史。`
        : `自动巡检「${input.definitionName}」（${input.workflow.workflowSlug}）未完成（${routing.reason}），0 积分未扣费，仅记入运行历史。`
    )
    return {
      result,
      c7: {
        path: 'unbilled_history_only',
        routing,
        chargedCredits: 0,
        validReviewsCount: validReviews,
        negativeRatioPct: null,
        newBadReviewsCount: null,
        persistToDeliverables54: false,
        pushToInbox48: false,
        recordInHistory58: true,
        emitPassiveReminder61: true,
        inboxAlert: null,
        passiveNotification: {
          destination: '61_notification_center',
          priority: 'passive',
          definitionId: input.definitionId,
          definitionName: sanitizeSellerOutputText(input.definitionName),
          runRef: input.runRef,
          reason: routing.reason,
          title: sanitizeSellerOutputText(`巡检状态提醒：${input.definitionName}`),
          summary: sanitizeSellerOutputText(summary),
        },
      },
    }
  }

  const ratio = typeof input.negativeRatioPct === 'number' && Number.isFinite(input.negativeRatioPct)
    ? input.negativeRatioPct
    : undefined
  const badReviews = typeof input.newBadReviewsCount === 'number' && Number.isFinite(input.newBadReviewsCount)
    ? input.newBadReviewsCount
    : null
  const badReviewsLimit = typeof input.newBadReviewsThreshold === 'number'
    && Number.isFinite(input.newBadReviewsThreshold) && input.newBadReviewsThreshold > 0
    ? input.newBadReviewsThreshold
    : null
  const hitThreshold = (input.workflow.threshold !== undefined && ratio !== undefined && ratio >= input.workflow.threshold.atLeast)
    || (badReviewsLimit !== null && badReviews !== null && badReviews >= badReviewsLimit)

  const result: AutomationRunResult = { kind: 'delivered', ...(ratio === undefined ? {} : { negativeRatioPct: ratio }) }
  const baseRouting = routeAutomationOutcome(result, input.workflow.threshold)
  const effectiveCredits = typeof input.quotedCredits === 'number' && Number.isFinite(input.quotedCredits) && input.quotedCredits > 0
    ? input.quotedCredits
    : 200

  // Path 2 (`threshold_met`): monitor threshold configured AND run result hits threshold.
  if (hitThreshold) {
    const routing: AutomationRouting = {
      deliverable: '成果', inbox: true, runRecord: true, notify: true, charge: true, reason: 'threshold-met',
    }
    const alertSummary = input.summaryText
      ?? `${input.definitionName}：触发监控阈值${ratio !== undefined ? `（负向占比 ${String(ratio)}%）` : ''}${badReviews !== null ? `（新增差评 ${String(badReviews)} 条）` : ''}，已归档成果并推送收件预警。`
    return {
      result,
      c7: {
        path: 'threshold_met',
        routing,
        chargedCredits: effectiveCredits,
        validReviewsCount: validReviews,
        negativeRatioPct: ratio ?? null,
        newBadReviewsCount: badReviews,
        persistToDeliverables54: true,
        pushToInbox48: true,
        recordInHistory58: true,
        emitPassiveReminder61: false,
        inboxAlert: {
          destination: '48_inbox',
          priority: 'high',
          status: 'pending',
          definitionId: input.definitionId,
          definitionName: sanitizeSellerOutputText(input.definitionName),
          runRef: input.runRef,
          title: sanitizeSellerOutputText(`阈值预警：${input.definitionName}`),
          summary: sanitizeSellerOutputText(alertSummary),
        },
        passiveNotification: null,
      },
    }
  }

  // Path 1 (`stored_deliverable`): no threshold configured, OR metric did not hit threshold AND sample count is sufficient.
  const reason = input.workflow.threshold === undefined
    ? 'delivered-no-threshold'
    : (baseRouting.reason === 'threshold-unmeasured' ? 'threshold-unmeasured' : 'threshold-not-met')
  const routing: AutomationRouting = {
    deliverable: '成果', inbox: false, runRecord: true, notify: false, charge: true, reason,
  }
  return {
    result,
    c7: {
      path: 'stored_deliverable',
      routing,
      chargedCredits: effectiveCredits,
      validReviewsCount: validReviews,
      negativeRatioPct: ratio ?? null,
      newBadReviewsCount: badReviews,
      persistToDeliverables54: true,
      pushToInbox48: false,
      recordInHistory58: true,
      emitPassiveReminder61: false,
      inboxAlert: null,
      passiveNotification: null,
    },
  }
}

export interface HeadlessWorkflowExecutionContext {
  readonly definitionId: string
  readonly definitionName: string
  readonly startedAt: string
  readonly workspaceRoot?: string | null
  readonly matterRef?: string | null
}

export type HeadlessWorkflowExecutionOutcome =
  | { readonly state: 'not-wired' }
  | {
    readonly state: 'executed'
    readonly outcome: 'succeeded' | 'failed'
    readonly reason: string | null
    readonly runRef: string | null
    readonly routing: AutomationRouting
    readonly summary?: string
    readonly workspaceRoot?: string | null
    readonly landedDeliverables?: readonly string[]
    readonly c7Settlement?: C7SettlementVerdict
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
  readonly sageRoot?: string
  readonly homeDir?: string
  readonly requireWorkspaceRoot?: boolean
  readonly resolveWorkspaceRoot?: (context: HeadlessWorkflowExecutionContext) => string | null | undefined
  readonly emitInboxAlert?: (alert: C7InboxAlertPayload) => void | Promise<void>
  readonly emitPassiveNotification?: (notice: C7PassiveNotificationPayload) => void | Promise<void>
  readonly onRouted?: (event: {
    readonly definitionId: string
    readonly definitionName: string
    readonly workflow: AutomationWorkflowRef
    readonly runRef: string | null
    readonly result: AutomationRunResult
    readonly routing: AutomationRouting
    readonly c7Settlement: C7SettlementVerdict
    readonly workspaceRoot: string | null
    readonly landedDeliverables: readonly string[]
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
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))
  } catch {
    return false
  }
}

export function parseStoreMcpCredential(raw: string | null | undefined): HeadlessWorkflowCredentialConfig | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!isRecord(parsed)) return null
      const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim()
        : typeof parsed.key === 'string' ? parsed.key.trim() : ''
      if (apiKey.length < 8) return null
      const mcpUrl = typeof parsed.mcpUrl === 'string' && parsed.mcpUrl.trim() !== '' ? parsed.mcpUrl.trim() : undefined
      return { apiKey, ...(mcpUrl === undefined ? {} : { mcpUrl }) }
    } catch {
      return null
    }
  }
  return trimmed.length >= 8 ? { apiKey: trimmed } : null
}

function defaultResolveStoreMcpUrl(override?: string): string | null {
  if (typeof override === 'string' && isAllowedStoreMcpUrl(override)) return override.replace(/\/+$/u, '')
  const stamp = typeof process.resourcesPath === 'string' && process.resourcesPath !== ''
    ? readArtifactBuildStamp(process.resourcesPath)
    : null
  if (typeof stamp?.cloudStoreMcpUrl === 'string' && isAllowedStoreMcpUrl(stamp.cloudStoreMcpUrl)) {
    return stamp.cloudStoreMcpUrl.replace(/\/+$/u, '')
  }
  const envUrl = process.env.SAGE_STORE_MCP_URL?.trim() ?? ''
  if (envUrl !== '' && isAllowedStoreMcpUrl(envUrl)) return envUrl.replace(/\/+$/u, '')
  const baseUrl = stamp?.cloudCommerceWebsiteUrl ?? stamp?.cloudCommerceBaseUrl
    ?? process.env.SAGE_CLOUD_COMMERCE_BASE_URL?.trim() ?? ''
  if (baseUrl !== '') {
    const normalized = `${baseUrl.replace(/\/+$/u, '')}/mcp/v1`
    if (isAllowedStoreMcpUrl(normalized)) return normalized
  }
  if (stamp !== null && stamp.distribution === 'release' && !stamp.trialBuild && stamp.notarized) {
    return 'https://store.sagegogo.com/mcp/v1'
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
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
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
    return { ok: false, code, message: typeof body.error.message === 'string' ? body.error.message : code }
  }
  const result = isRecord(body.result) ? body.result : null
  if (result === null) return { ok: false, code: 'workflow-mcp-missing-result', message: 'Store MCP 缺少结果对象' }
  const structured = isRecord(result.structuredContent) ? result.structuredContent : null
  if (result.isError === true) {
    const err = structured !== null && isRecord(structured.error) ? structured.error : null
    const code = typeof err?.code === 'string' && err.code !== '' ? err.code : 'workflow-tool-failed'
    return { ok: false, code, message: typeof err?.message === 'string' ? err.message : code }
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

function extractFiniteNumber(candidates: readonly unknown[]): number | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  }
  return undefined
}

function extractNegativeRatioPct(data: Record<string, unknown>): number | undefined {
  return extractFiniteNumber([
    data.negative_ratio_pct, data.negativeRatioPct, data.negative_sentiment_ratio_pct,
    isRecord(data.metrics) ? data.metrics.negative_ratio_pct : undefined,
    isRecord(data.metrics) ? data.metrics.negativeRatioPct : undefined,
    isRecord(data.summary_metrics) ? data.summary_metrics.negative_ratio_pct : undefined,
  ])
}

function extractValidReviewsCount(data: Record<string, unknown>): number | undefined {
  return extractFiniteNumber([
    data.valid_reviews, data.validReviews, data.sample_size, data.sampleSize,
    isRecord(data.metrics) ? data.metrics.valid_reviews : undefined,
    isRecord(data.metrics) ? data.metrics.sample_size : undefined,
    isRecord(data.summary_metrics) ? data.summary_metrics.valid_reviews : undefined,
  ])
}

function extractNewBadReviewsCount(data: Record<string, unknown>): number | undefined {
  return extractFiniteNumber([
    data.new_bad_reviews, data.newBadReviews,
    isRecord(data.metrics) ? data.metrics.new_bad_reviews : undefined,
    isRecord(data.metrics) ? data.metrics.newBadReviews : undefined,
    isRecord(data.summary_metrics) ? data.summary_metrics.new_bad_reviews : undefined,
  ])
}

function extractNewBadReviewsThreshold(workflow: AutomationWorkflowRef): number | undefined {
  return extractFiniteNumber([
    workflow.inputs.newBadReviewsThreshold,
    workflow.inputs.maxNewBadReviews,
    workflow.inputs.new_bad_reviews_threshold,
  ])
}

function buildHeadlessRunSummary(
  definitionName: string,
  workflow: AutomationWorkflowRef,
  result: AutomationRunResult,
  routing: AutomationRouting,
  runData?: Record<string, unknown>,
): string {
  if (result.kind === 'sample_insufficient') {
    return sanitizeSellerOutputText(`自动巡检「${definitionName}」（${workflow.workflowSlug}）因样本不足未扣费，已记录运行日志。`)
  }
  if (result.kind === 'failed') {
    return sanitizeSellerOutputText(`自动巡检「${definitionName}」（${workflow.workflowSlug}）执行未完成（${result.failureCode ?? 'failed'}），已退回预留额度。`)
  }
  const serverSummary = typeof runData?.summary === 'string' && runData.summary.trim() !== ''
    ? runData.summary.trim()
    : `已完成工作流「${workflow.workflowSlug}」交付`
  const ratioNote = typeof result.negativeRatioPct === 'number' ? ` · 负向占比 ${String(result.negativeRatioPct)}%` : ''
  const alertNote = routing.inbox ? '（已触发阈值预警并写入收件箱）' : ''
  return sanitizeSellerOutputText(`${definitionName}：${serverSummary}${ratioNote}${alertNote}`)
}

function materializeDeliverablesInWorkspace(input: {
  readonly workspaceRoot: string
  readonly runFolder: string
  readonly definitionId: string
  readonly workflow: AutomationWorkflowRef
  readonly runRef: string | null
  readonly summary: string
  readonly artifacts: readonly Record<string, unknown>[]
  readonly wsOptions: { readonly homeDir?: string; readonly sageRoot?: string }
}): { readonly ok: true; readonly landedPaths: readonly string[] } | { readonly ok: false; readonly code: string } {
  const plannedWrites: Array<{ readonly targetPath: string; readonly body: string }> = []
  if (input.artifacts.length > 0) {
    for (let i = 0; i < input.artifacts.length; i += 1) {
      const artifact = input.artifacts[i]!
      const rawName = typeof artifact.filename === 'string' ? artifact.filename
        : typeof artifact.name === 'string' ? artifact.name
          : `artifact-${String(i + 1)}.json`
      const resolved = resolveContainedDeliverablePath(input.workspaceRoot, input.runFolder, rawName, input.wsOptions)
      if (!resolved.ok) return resolved
      const body = typeof artifact.content === 'string'
        ? artifact.content
        : JSON.stringify({
          definitionId: input.definitionId,
          workflow: input.workflow.workflowSlug,
          runRef: input.runRef,
          summary: input.summary,
          artifact,
        }, null, 2)
      plannedWrites.push({ targetPath: resolved.targetPath, body })
    }
  } else {
    const resolved = resolveContainedDeliverablePath(input.workspaceRoot, input.runFolder, 'deliverable-report.json', input.wsOptions)
    if (!resolved.ok) return resolved
    const body = JSON.stringify({
      definitionId: input.definitionId,
      workflow: input.workflow.workflowSlug,
      runRef: input.runRef,
      summary: input.summary,
    }, null, 2)
    plannedWrites.push({ targetPath: resolved.targetPath, body })
  }

  const landedPaths: string[] = []
  for (const item of plannedWrites) {
    try {
      mkdirSync(dirname(item.targetPath), { recursive: true, mode: 0o700 })
      if (!writeAtomicBytes0600(item.targetPath, item.body).ok) return { ok: false, code: 'deliverable-write-failed' }
      landedPaths.push(item.targetPath)
    } catch {
      return { ok: false, code: 'deliverable-write-failed' }
    }
  }
  return { ok: true, landedPaths }
}

export function createHeadlessWorkflowExecutor(deps: HeadlessWorkflowExecutorDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch
  const maxPolls = deps.maxPolls ?? DEFAULT_MAX_POLLS
  const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolveSleep) => {
    const t = setTimeout(resolveSleep, ms)
    t.unref?.()
  }))
  const wsValidationOptions = {
    ...(deps.homeDir === undefined ? {} : { homeDir: deps.homeDir }),
    ...(deps.sageRoot === undefined ? {} : { sageRoot: deps.sageRoot }),
  }

  const emitAndReturn = async (input: {
    readonly context: HeadlessWorkflowExecutionContext
    readonly workflow: AutomationWorkflowRef
    readonly runRef: string | null
    readonly settled: ReturnType<typeof settleAutomationC7Outcome>
    readonly workspaceRoot: string | null
    readonly landedDeliverables: readonly string[]
    readonly artifacts: readonly Record<string, unknown>[]
    readonly runData?: Record<string, unknown>
  }): Promise<HeadlessWorkflowExecutionOutcome> => {
    const summary = buildHeadlessRunSummary(
      input.context.definitionName,
      input.workflow,
      input.settled.result,
      input.settled.c7.routing,
      input.runData,
    )
    if (input.settled.c7.path === 'threshold_met' && input.settled.c7.inboxAlert !== null) {
      await deps.emitInboxAlert?.({ ...input.settled.c7.inboxAlert, summary })
    }
    if (input.settled.c7.path === 'unbilled_history_only' && input.settled.c7.passiveNotification !== null) {
      await deps.emitPassiveNotification?.({ ...input.settled.c7.passiveNotification, summary })
    }
    await deps.onRouted?.({
      definitionId: input.context.definitionId,
      definitionName: sanitizeSellerOutputText(input.context.definitionName),
      workflow: input.workflow,
      runRef: input.runRef,
      result: input.settled.result,
      routing: input.settled.c7.routing,
      c7Settlement: input.settled.c7,
      workspaceRoot: input.workspaceRoot,
      landedDeliverables: input.landedDeliverables,
      summary,
      artifacts: input.artifacts,
    })
    if (input.settled.c7.path === 'unbilled_history_only') {
      const reason = input.settled.result.kind === 'sample_insufficient'
        ? 'sample-insufficient'
        : (input.settled.result.failureCode ?? 'workflow-failed')
      return {
        state: 'executed',
        outcome: 'failed',
        reason,
        runRef: input.runRef,
        routing: input.settled.c7.routing,
        summary,
        workspaceRoot: input.workspaceRoot,
        landedDeliverables: [],
        c7Settlement: input.settled.c7,
      }
    }
    return {
      state: 'executed',
      outcome: 'succeeded',
      reason: null,
      runRef: input.runRef,
      routing: input.settled.c7.routing,
      summary,
      workspaceRoot: input.workspaceRoot,
      landedDeliverables: input.landedDeliverables,
      c7Settlement: input.settled.c7,
    }
  }

  return async (
    workflow: AutomationWorkflowRef,
    context: HeadlessWorkflowExecutionContext,
  ): Promise<HeadlessWorkflowExecutionOutcome> => {
    const parsedCred = parseStoreMcpCredential(deps.readSecret?.())
    if (parsedCred === null) return { state: 'not-wired' }

    const resolvedUrl = deps.resolveMcpUrl?.()?.trim()
    const mcpUrl = resolvedUrl !== undefined && resolvedUrl !== '' && isAllowedStoreMcpUrl(resolvedUrl)
      ? resolvedUrl.replace(/\/+$/u, '')
      : defaultResolveStoreMcpUrl(parsedCred.mcpUrl)
    if (mcpUrl === null) return { state: 'not-wired' }

    const settleEarlyFailure = (
      workspaceRoot: string | null,
      opts: {
        readonly runState: 'preflight_blocked' | 'failed'
        readonly failureCode?: string
        readonly validReviewsCount?: number | null
        readonly sampleInsufficientFlag?: boolean
      },
    ): Promise<HeadlessWorkflowExecutionOutcome> => {
      const settled = settleAutomationC7Outcome({
        definitionId: context.definitionId,
        definitionName: context.definitionName,
        workflow,
        runRef: null,
        ...opts,
      })
      return emitAndReturn({
        context,
        workflow,
        runRef: null,
        settled,
        workspaceRoot,
        landedDeliverables: [],
        artifacts: [],
      })
    }

    const rawCandidateWs = context.workspaceRoot
      ?? (typeof workflow.inputs.workspaceRoot === 'string' ? workflow.inputs.workspaceRoot : undefined)
      ?? deps.resolveWorkspaceRoot?.(context)

    let validatedWorkspaceRoot: string | null = null
    if (rawCandidateWs !== undefined && rawCandidateWs !== null) {
      const wsCheck = validateAutomationWorkspaceRoot(rawCandidateWs, wsValidationOptions)
      if (!wsCheck.ok) return settleEarlyFailure(null, { runState: 'preflight_blocked', failureCode: wsCheck.code })
      validatedWorkspaceRoot = wsCheck.workspaceRoot
    } else if (deps.requireWorkspaceRoot === true) {
      return settleEarlyFailure(null, { runState: 'preflight_blocked', failureCode: 'workspace-root-unbound' })
    }

    const quoteInputs = { ...workflow.inputs }
    delete quoteInputs.workspaceRoot
    const quote = await callStoreMcpTool(fetchImpl, mcpUrl, parsedCred.apiKey, `quote-${context.definitionId}`, 'sage_quote', {
      workflow: workflow.workflowSlug,
      inputs: quoteInputs,
    })
    if (!quote.ok) {
      return settleEarlyFailure(validatedWorkspaceRoot, {
        runState: 'preflight_blocked',
        failureCode: quote.code,
        sampleInsufficientFlag: quote.code === 'INSUFFICIENT_SAMPLES',
      })
    }

    const quoteValidReviews = extractValidReviewsCount(quote.data)
    if (
      quote.data.sample_tier === 'insufficient'
      || (quoteValidReviews !== undefined && quoteValidReviews < C7_MIN_VALID_REVIEWS)
    ) {
      return settleEarlyFailure(validatedWorkspaceRoot, {
        runState: 'preflight_blocked',
        validReviewsCount: quoteValidReviews ?? null,
        sampleInsufficientFlag: true,
      })
    }

    const quoteId = typeof quote.data.quote_id === 'string' ? quote.data.quote_id : ''
    if (quoteId === '' || quote.data.needs_confirm === true || quote.data.blocked === true) {
      const code = quote.data.needs_confirm === true ? 'workflow-quote-needs-confirm'
        : quote.data.blocked === true ? 'workflow-quote-blocked' : 'workflow-quote-invalid'
      return settleEarlyFailure(validatedWorkspaceRoot, { runState: 'preflight_blocked', failureCode: code })
    }

    const quotedCredits = extractFiniteNumber([quote.data.max_credits, quote.data.unit_price, quote.data.credits]) ?? null
    const idempotencyKey = `auto-${createHash('sha256')
      .update(`${context.definitionId}:${context.startedAt}:${quoteId}`)
      .digest('hex')
      .slice(0, 32)}`
    const started = await callStoreMcpTool(fetchImpl, mcpUrl, parsedCred.apiKey, `run-${context.definitionId}`, 'sage_run', {
      quote_id: quoteId,
      idempotency_key: idempotencyKey,
    })
    if (!started.ok) {
      return settleEarlyFailure(validatedWorkspaceRoot, {
        runState: 'failed',
        failureCode: started.code,
        sampleInsufficientFlag: started.code === 'INSUFFICIENT_SAMPLES',
      })
    }

    let runData = started.data
    const runRef = typeof runData.run_id === 'string' && runData.run_id !== '' ? runData.run_id : quoteId
    let runState = typeof runData.state === 'string' ? runData.state : 'queued'

    for (let attempt = 0; attempt < maxPolls && (runState === 'queued' || runState === 'running'); attempt += 1) {
      await sleep(pollIntervalMs)
      const polled = await callStoreMcpTool(
        fetchImpl, mcpUrl, parsedCred.apiKey, `poll-${context.definitionId}-${String(attempt)}`, 'sage_get_run', { run_id: runRef },
      )
      if (!polled.ok) break
      runData = polled.data
      runState = typeof runData.state === 'string' ? runData.state : runState
    }

    const failureCode = typeof runData.failure === 'string' && runData.failure !== ''
      ? runData.failure
      : runState === 'cancelled' ? 'workflow-cancelled' : runState !== 'delivered' ? 'workflow-timed-out' : undefined
    const measuredRatio = runState === 'delivered' ? extractNegativeRatioPct(runData) : undefined
    const validReviewsCount = extractValidReviewsCount(runData) ?? quoteValidReviews ?? null
    const newBadReviewsCount = runState === 'delivered' ? extractNewBadReviewsCount(runData) : undefined
    const newBadReviewsThreshold = extractNewBadReviewsThreshold(workflow)
    const chargedFromRun = extractFiniteNumber([runData.charged, runData.charged_credits]) ?? quotedCredits
    const artifacts = Array.isArray(runData.deliverables)
      ? runData.deliverables.filter((item): item is Record<string, unknown> => isRecord(item))
      : []

    let settled = settleAutomationC7Outcome({
      definitionId: context.definitionId,
      definitionName: context.definitionName,
      workflow,
      runRef,
      runState: runState === 'delivered' ? 'delivered'
        : runState === 'cancelled' ? 'cancelled'
          : failureCode === 'workflow-timed-out' ? 'timed_out' : 'failed',
      ...(failureCode === undefined ? {} : { failureCode }),
      validReviewsCount,
      sampleInsufficientFlag: runData.sample_tier === 'insufficient' || failureCode === 'INSUFFICIENT_SAMPLES',
      ...(measuredRatio === undefined ? {} : { negativeRatioPct: measuredRatio }),
      ...(newBadReviewsCount === undefined ? {} : { newBadReviewsCount }),
      ...(newBadReviewsThreshold === undefined ? {} : { newBadReviewsThreshold }),
      quotedCredits: chargedFromRun,
    })

    let landedDeliverables: readonly string[] = []
    if (settled.c7.persistToDeliverables54 && validatedWorkspaceRoot !== null) {
      const safeFolder = sanitizeRunFolderToken(runRef, `${context.definitionId}-${String(Date.parse(context.startedAt) || 0)}`)
      if (safeFolder === null) {
        settled = settleAutomationC7Outcome({
          definitionId: context.definitionId, definitionName: context.definitionName, workflow, runRef,
          runState: 'preflight_blocked', failureCode: 'deliverable-path-escape',
        })
      } else {
        const preliminarySummary = buildHeadlessRunSummary(context.definitionName, workflow, settled.result, settled.c7.routing, runData)
        const materialized = materializeDeliverablesInWorkspace({
          workspaceRoot: validatedWorkspaceRoot,
          runFolder: safeFolder,
          definitionId: context.definitionId,
          workflow,
          runRef,
          summary: preliminarySummary,
          artifacts,
          wsOptions: wsValidationOptions,
        })
        if (!materialized.ok) {
          settled = settleAutomationC7Outcome({
            definitionId: context.definitionId, definitionName: context.definitionName, workflow, runRef,
            runState: 'preflight_blocked', failureCode: materialized.code,
          })
        } else {
          landedDeliverables = materialized.landedPaths
        }
      }
    }

    return emitAndReturn({
      context,
      workflow,
      runRef,
      settled,
      workspaceRoot: validatedWorkspaceRoot,
      landedDeliverables,
      artifacts: settled.c7.persistToDeliverables54 ? artifacts : [],
      runData,
    })
  }
}

export type { AutomationWorkflowThreshold }
