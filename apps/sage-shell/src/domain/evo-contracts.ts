/**
 * EVO-T01 (ADR-0652 D3): the one shared DTO contract of the SageOS 2.7 evolution.
 *
 * Single owner: every later ticket consumes these shapes and never restates a field. A migration
 * ticket may not write a second DTO (`03-to-ticket.md` §2).
 *
 * Lives in `domain/` because that is the existing zero-import home for cross-process shapes —
 * `domain/collaboration.ts` and `domain/business-matter.ts` already sit there, and `LAYER_RULES`
 * gives `domain` exactly one allowed dependency (`base`), which these two files do not use.
 * `appservice`, `product` and `main` all already import `domain/` today, so the renderer reaches
 * these types without a new top-level directory.
 *
 * Truth separation the types enforce (D3): `selected ≠ loaded`, `saved ≠ effective`,
 * `verified ≠ query finished`, `0 ≠ missing`, `empty search ≠ failure`,
 * `review passed ≠ publish granted`.
 */
import { isRecord } from '../base/record.js'
import {
  type DeterministicCalculatorInvocation,
  validateDeterministicCalculatorInvocation,
} from './deterministic-calculators.js'

/** 1. Stable connection identity with five separated states (UI-03 / UI-04). */
export interface ConnectorInstanceDTO {
  /** Stable UUID. Only ever shown inside a collapsed diagnostic area; never derived from a name. */
  readonly connectionId: string
  /** Generic naming: 'amazon-seller' | 'amazon-ads' | 'shopify' | 'feishu' … */
  readonly connectorType: string
  readonly systemCategory: ConnectorSystemCategory
  /** Editable display name — renaming never changes the target service. */
  readonly displayName: string
  /** Verified site / shop / organisation summary. `null` until obtained; the UI then shows 未知. */
  readonly verifiedAccountSummary: string | null
  readonly configState: 'saved' | 'pending_restart'
  readonly authState: 'authorized' | 'reauth_required' | 'unauthorized' | 'revoked'
  readonly runtimeState: 'verified_active' | 'running_legacy_config' | 'unavailable'
  /** WP7.8 connector operation tier. `execute` is declared but not opened this cycle. */
  readonly permissionTier: 'read_only' | 'draft_write' | 'execute'
  /** The real bound knowledge-base list — never truncated to a single base. */
  readonly boundKnowledgeBaseIds: readonly string[]
  /** Impact surface shown before revocation (WP7.7). */
  readonly affectedExpertIds: readonly string[]
  readonly affectedWorkflowSlugs: readonly string[]
}

/** The six connector system types. */
export type ConnectorSystemCategory =
  | 'ecommerce'
  | 'ads_marketing'
  | 'data_search'
  | 'social_im'
  | 'docs_collab'
  | 'erp_logistics'

const CONNECTOR_SYSTEM_CATEGORY_SET = new Set<string>([
  'ecommerce',
  'ads_marketing',
  'data_search',
  'social_im',
  'docs_collab',
  'erp_logistics',
])

export function isConnectorSystemCategory(value: unknown): value is ConnectorSystemCategory {
  return typeof value === 'string' && CONNECTOR_SYSTEM_CATEGORY_SET.has(value)
}

export function inferConnectorSystemCategory(input: {
  readonly connectorType?: string
  readonly serverName?: string
  readonly id?: string
}): ConnectorSystemCategory {
  const token = `${input.connectorType ?? ''} ${input.serverName ?? ''} ${input.id ?? ''}`.toLowerCase()
  if (/(?:ads|meta|tiktok-ads|google-ads|campaign|\bad-)/u.test(token)) return 'ads_marketing'
  if (/(?:amazon|shopify|ebay|etsy|walmart|temu|shein|shopee|lazada|ozon|store|seller|commerce)/u.test(token)) return 'ecommerce'
  if (/(?:feishu|lark|slack|wechat|wecom|dingtalk|whatsapp|telegram|discord|mail|gmail)/u.test(token)) return 'social_im'
  if (/(?:notion|confluence|github|gitlab|gdrive|docs|wiki|linear|jira)/u.test(token)) return 'docs_collab'
  if (/(?:erp|wms|1688|ship|logistics|freight|inventory|lingxing|mabangerp)/u.test(token)) return 'erp_logistics'
  return 'data_search'
}

/** 2a. Knowledge ownership (WP11): six layers, single-select, permission never bubbles upward. */
export type KnowledgeOwnershipScope =
  | 'personal'
  | 'org'
  | 'business_domain'
  | 'business_scenario'
  | 'company'
  | 'sage_pack'

/** 2b. Controlled external range (UI-05 / UI-06). Ownership and range are orthogonal. */
export interface ExternalSourceRange {
  readonly connectionId: string
  readonly rangeMode: 'entire_connection' | 'scoped_containers'
  readonly containerRefs: readonly ExternalContainerRef[]
  readonly validationState: 'pending' | 'verified' | 'inaccessible' | 'unsupported' | 'stale'
}

export interface ExternalContainerRef {
  /** Stable external container / document id. */
  readonly externalId: string
  readonly label?: string
  /** Dynamic children are queried on demand, never auto-synced. */
  readonly isDynamicContainer: boolean
}

/**
 * 3. Composer three-state knowledge selection intent (UI-08 / UI-09).
 *
 * An empty array is never an implicit signal: `use_default` needs an explicitly resolved list,
 * `explicit_none` carries no list at all, and `explicit_selected` demands a non-empty list.
 * The parser rejects `[]` for every mode — see `parseKnowledgeSelectionIntent`.
 */
export type KnowledgeSelectionIntent =
  | { readonly mode: 'use_default'; readonly resolvedDefaultKbIds: readonly string[] }
  | { readonly mode: 'explicit_selected'; readonly selectedKbIds: readonly string[]; readonly strictFailClosed: true }
  | { readonly mode: 'explicit_none' }

/** 4. In-object multi-step receipt with single-step recovery (UI-11 / Stitch A16b). */
export interface OperationStepReceipt {
  readonly operationId: string
  readonly stepKey: 'save_connection' | 'verify_auth' | 'register_kb' | 'validate_range' | 'bind_expert' | 'verify_runtime'
  readonly state: 'succeeded' | 'failed' | 'pending' | 'unknown_timeout'
  readonly retainedObjectSummary?: string
  /** `failed` retries only this step; `unknown_timeout` must reconcile first and never rebuilds. */
  readonly retryableSingleStep: boolean
  /** Written to `data-reason` and the collapsed diagnostic only; user copy goes through `explainRefusal()`. */
  readonly reasonCode?: string
}

/** 5. Chat UI controlled action seam (UI-T14 / UI-T15 / Stitch A08b). */
export interface DiagnosticAction {
  readonly actionId: string
  readonly label: string
  /** Backend whitelist enum — never parsed out of model Markdown. */
  readonly intent: string
  readonly availability: 'ready' | 'missing_connector' | 'unauthorized'
  readonly unavailableHint?: string
  readonly payload: Readonly<Record<string, unknown>>
}

/**
 * 6a. One metric cell of the storefront diagnostics card (UI-T16 / Stitch A08c).
 *
 * Discriminated on `state` rather than an optional `value`: a `missing` cell cannot carry a value
 * at all, so "missing must render `-`, never `0`, and never a frontend-computed ROI" is a
 * compile-time property instead of a convention.
 */
export type MetricCell<T = number> =
  | { readonly state: 'ok'; readonly value: T; readonly currency?: string; readonly periodLabel: string }
  | { readonly state: 'missing'; readonly periodLabel: string }

/** 6b. Storefront diagnostics: backend facts and model inference are physically separated. */
export interface CommerceDiagnosticsDTO {
  readonly coreMetrics: {
    readonly sessions: MetricCell
    readonly conversionRatePct: MetricCell
    readonly adSpend: MetricCell
    /** Issued by the backend only; the backend sends `missing` when `adSpend` is missing. */
    readonly roas: MetricCell
  }
  /** Rendered on a warm stone ground with a 3px amber left bar and a ⚠️ 模型推断 label. */
  readonly derivedInsights: readonly { readonly hypothesisId: string; readonly statement: string }[]
  readonly actions: readonly DiagnosticAction[]
}

/** 7. Market insight four-level evidence contract (UI-T17 / Stitch A08d). */
export interface MarketInsightItemDTO {
  readonly insightId: string
  readonly evidenceLevel: 'high_confidence' | 'supported_by_cases' | 'speculative' | 'conflict'
  /** Rendered as N=x for `supported_by_cases`. */
  readonly caseCount?: number
  readonly claimText: string
  /** Rendered as a two-column 1px-gutter comparison for `conflict`. */
  readonly conflictingClaims?: readonly [string, string]
  readonly occurrenceRefs: readonly EvidenceOccurrenceRef[]
}

export interface EvidenceOccurrenceRef {
  readonly docId: string
  readonly docTitle: string
  readonly revisionId?: string
  readonly lineRange?: readonly [number, number]
  readonly excerpt: string
}

/** 8. Content review three-state separation with precise location (UI-T18 / Stitch 23). */
export interface ContentReviewReportDTO {
  readonly baselinePackageRevisionId: string
  readonly coverageState: 'complete' | 'partial' | 'none'
  readonly riskSummary: 'has_risk' | 'no_known_risk' | 'unverified_risk' | 'empty'
  /**
   * Only `complete && no_known_risk` may show the green mark. `partial + no_known_risk` may only
   * say 已检查范围内未发现.
   */
  readonly operationState: 'idle' | 'awaiting_revision_receipt' | 'saved_pending_recheck' | 'failed'
  /** Until this arrives the card stays amber (状态待核定); a silent success is forbidden. */
  readonly newPackageRevisionId?: string
  readonly proposals: readonly ReviewProposal[]
}

export interface ReviewProposal {
  readonly proposalId: string
  readonly occurrenceRef: {
    readonly filePath: string
    readonly revisionId: string
    readonly startLine: number
    readonly endLine: number
    readonly exactQuote: string
  }
  /** Applied by line range against the baseline revision — never a global string replace. */
  readonly replacementText: string
  readonly ruleCitation: string
}

// ---------------------------------------------------------------------------------------------
// Negative-control guards (T-W0-02 acceptance).
//
// Each guard is the runtime half of a property the types above make structural. They take
// `unknown` so a caller can run them on raw wire input before any cast.
// ---------------------------------------------------------------------------------------------

/**
 * Parse a Composer selection intent from raw input.
 *
 * Returns `null` for every shape that would let an empty array mean "use the default" or
 * "explicitly none": `mode: 'use_default'` with no resolved ids, `mode: 'explicit_selected'`
 * with an empty or missing list, and any unknown mode. `explicit_none` is the only mode that
 * legitimately carries no list.
 */
export function parseKnowledgeSelectionIntent(input: unknown): KnowledgeSelectionIntent | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (record.mode === 'explicit_none') return { mode: 'explicit_none' }
  if (record.mode === 'use_default') {
    const ids = record.resolvedDefaultKbIds
    if (!Array.isArray(ids) || ids.length === 0) return null
    if (ids.some((id) => typeof id !== 'string' || id === '')) return null
    return { mode: 'use_default', resolvedDefaultKbIds: ids as readonly string[] }
  }
  if (record.mode === 'explicit_selected') {
    const ids = record.selectedKbIds
    if (!Array.isArray(ids) || ids.length === 0) return null
    if (ids.some((id) => typeof id !== 'string' || id === '')) return null
    return { mode: 'explicit_selected', selectedKbIds: ids as readonly string[], strictFailClosed: true }
  }
  return null
}

/**
 * The green "saved" state requires a real receipt. Without `newPackageRevisionId` the review
 * operation stays in `awaiting_revision_receipt` — a HTTP 200 alone is not a save.
 */
export function reviewOperationState(report: ContentReviewReportDTO): ContentReviewReportDTO['operationState'] {
  if (report.operationState === 'failed' || report.operationState === 'idle') return report.operationState
  const revisionId = report.newPackageRevisionId
  const hasRevision = typeof revisionId === 'string' && revisionId !== ''
  return hasRevision ? 'saved_pending_recheck' : 'awaiting_revision_receipt'
}

/**
 * The green review mark requires full coverage AND no known risk. Partial coverage may never be
 * rendered as a pass.
 */
export function isReviewFullyClear(report: ContentReviewReportDTO): boolean {
  return report.coverageState === 'complete' && report.riskSummary === 'no_known_risk'
}

/**
 * The value a metric cell may contribute to a computation. `missing` yields `null`, never `0`:
 * a missing ad spend must cut the ROI chain rather than fabricate a denominator.
 */
export function metricValue<T>(cell: MetricCell<T>): T | null {
  return cell.state === 'ok' ? cell.value : null
}

/** ROAS is backend-issued only. With a missing ad spend there is nothing to divide by. */
export function roasFromBackend(diagnostics: CommerceDiagnosticsDTO): number | null {
  return metricValue(diagnostics.coreMetrics.roas)
}

// ---------------------------------------------------------------------------------------------
// T-W6-01: structured business payload guards.
//
// These are the negative-control half of the Wave 3 cards: a raw tool-result declaration is
// untrusted, so every field the card consumes is validated here before the projection admits it.
// A payload that cannot be shown truthfully returns `null`, and the caller degrades it to a
// sanitized `fallback` field instead of rendering a partial card.
// ---------------------------------------------------------------------------------------------

const MAX_ACTION_TEXT = 120
const MAX_ACTION_REF = 128
const MAX_ACTION_PAYLOAD_KEYS = 16
const MAX_ACTION_PAYLOAD_TEXT = 500
const MAX_STRUCTURED_ACTIONS = 8
const MAX_METRIC_LABEL = 40
const MAX_CURRENCY = 8
const MAX_INSIGHT_TEXT = 1200
const MAX_MARKET_INSIGHTS = 12
const MAX_OCCURRENCE_REFS = 8
const MAX_REVIEW_TEXT = 4000
const MAX_REVIEW_PROPOSALS = 50
const MAX_KNOWLEDGE_LABEL = 200
const MAX_KNOWLEDGE_DETAIL = 400
const MAX_KNOWLEDGE_QUERIES = 16
const MAX_KNOWLEDGE_SOURCES = 32
const MAX_KNOWLEDGE_SKILLS = 16

function boundedRef(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value.length <= max && !value.includes('\u0000')
    ? value
    : null
}

function boundedCopy(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max && !value.includes('\u0000') ? value : null
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null
}

function optionalCopy(value: unknown, max: number): string | null | undefined {
  if (value === undefined) return undefined
  return boundedCopy(value, max)
}

/** One controlled action: a closed availability enum, a whitelisted intent and scalar payload. */
export function parseDiagnosticAction(input: unknown): DiagnosticAction | null {
  if (!isRecord(input)) return null
  const actionId = boundedRef(input.actionId, MAX_ACTION_REF)
  const label = boundedCopy(input.label, MAX_ACTION_TEXT)
  const intent = boundedRef(input.intent, 64)
  const availability = input.availability
  if (actionId === null || label === null || label === '' || intent === null) return null
  if (availability !== 'ready' && availability !== 'missing_connector' && availability !== 'unauthorized') return null
  const unavailableHint = optionalCopy(input.unavailableHint, 200)
  if (unavailableHint === null || !isRecord(input.payload)) return null
  const payload: Record<string, string | number | boolean> = {}
  const keys = Object.keys(input.payload)
  if (keys.length > MAX_ACTION_PAYLOAD_KEYS) return null
  for (const key of keys) {
    if (key === '' || key.length > 80) return null
    const value = input.payload[key]
    if (typeof value === 'string') {
      if (value.length > MAX_ACTION_PAYLOAD_TEXT || value.includes('\u0000')) return null
      payload[key] = value
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      payload[key] = value
    } else if (typeof value === 'boolean') {
      payload[key] = value
    } else {
      return null
    }
  }
  return {
    actionId,
    label,
    intent,
    availability,
    payload,
    ...(unavailableHint === undefined ? {} : { unavailableHint }),
  }
}

/** The backend whitelist enum for chat business actions. Closed by code: adding an intent is a
 *  reviewed change here, never a value accepted from a model sentence or a tool payload. */
export const BUSINESS_ACTION_INTENTS = Object.freeze({
  adjust_free_shipping: Object.freeze({ effectClass: 'external-write', label: '调整包邮门槛' }),
  save_deliverable: Object.freeze({ effectClass: 'local-write', label: '保存为成果文件' }),
  create_automation_draft: Object.freeze({ effectClass: 'local-write', label: '沉淀为自动化规则' }),
  dispatch_expert: Object.freeze({ effectClass: 'local-write', label: '派发给专家执行' }),
  open_workspace_writeback: Object.freeze({ effectClass: 'local-write', label: '创建工作区写回草稿' }),
} as const)

export type BusinessActionIntent = keyof typeof BUSINESS_ACTION_INTENTS

export function isBusinessActionIntent(value: unknown): value is BusinessActionIntent {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BUSINESS_ACTION_INTENTS, value)
}

function parseMetricCell(input: unknown): MetricCell | null {
  if (!isRecord(input)) return null
  const periodLabel = boundedRef(input.periodLabel, MAX_METRIC_LABEL)
  if (periodLabel === null) return null
  if (input.state === 'missing') return { state: 'missing', periodLabel }
  if (input.state !== 'ok') return null
  const value = finiteNumber(input.value)
  if (value === null) return null
  const currency = optionalCopy(input.currency, MAX_CURRENCY)
  if (currency === null) return null
  return { state: 'ok', value, periodLabel, ...(currency === undefined ? {} : { currency }) }
}

export function parseCommerceDiagnosticsDTO(input: unknown): CommerceDiagnosticsDTO | null {
  if (!isRecord(input) || !isRecord(input.coreMetrics)) return null
  const sessions = parseMetricCell(input.coreMetrics.sessions)
  const conversionRatePct = parseMetricCell(input.coreMetrics.conversionRatePct)
  const adSpend = parseMetricCell(input.coreMetrics.adSpend)
  const roas = parseMetricCell(input.coreMetrics.roas)
  if (sessions === null || conversionRatePct === null || adSpend === null || roas === null) return null
  if (!Array.isArray(input.derivedInsights) || input.derivedInsights.length > MAX_MARKET_INSIGHTS) return null
  const derivedInsights: { hypothesisId: string, statement: string }[] = []
  for (const entry of input.derivedInsights) {
    if (!isRecord(entry)) return null
    const hypothesisId = boundedRef(entry.hypothesisId, MAX_ACTION_REF)
    const statement = boundedCopy(entry.statement, MAX_INSIGHT_TEXT)
    if (hypothesisId === null || statement === null || statement.trim() === '') return null
    derivedInsights.push({ hypothesisId, statement })
  }
  if (!Array.isArray(input.actions) || input.actions.length > MAX_STRUCTURED_ACTIONS) return null
  const actions: DiagnosticAction[] = []
  for (const entry of input.actions) {
    const action = parseDiagnosticAction(entry)
    if (action === null) return null
    actions.push(action)
  }
  return {
    coreMetrics: { sessions, conversionRatePct, adSpend, roas },
    derivedInsights,
    actions,
  }
}

function parseOccurrenceRef(input: unknown): EvidenceOccurrenceRef | null {
  if (!isRecord(input)) return null
  const docId = boundedRef(input.docId, 256)
  const docTitle = boundedCopy(input.docTitle, MAX_KNOWLEDGE_LABEL)
  const excerpt = boundedCopy(input.excerpt, MAX_INSIGHT_TEXT)
  const revisionId = optionalCopy(input.revisionId, 256)
  if (docId === null || docTitle === null || excerpt === null || revisionId === null) return null
  let lineRange: readonly [number, number] | undefined
  if (input.lineRange !== undefined) {
    if (!Array.isArray(input.lineRange) || input.lineRange.length !== 2) return null
    const start = positiveInteger(input.lineRange[0])
    const end = positiveInteger(input.lineRange[1])
    if (start === null || end === null || end < start) return null
    lineRange = [start, end]
  }
  return {
    docId,
    docTitle,
    excerpt,
    ...(revisionId === undefined ? {} : { revisionId }),
    ...(lineRange === undefined ? {} : { lineRange }),
  }
}

export function parseMarketInsightItems(input: unknown): readonly MarketInsightItemDTO[] | null {
  if (!Array.isArray(input) || input.length > MAX_MARKET_INSIGHTS) return null
  const items: MarketInsightItemDTO[] = []
  for (const entry of input) {
    if (!isRecord(entry)) return null
    const insightId = boundedRef(entry.insightId, MAX_ACTION_REF)
    const claimText = boundedCopy(entry.claimText, MAX_INSIGHT_TEXT)
    const level = entry.evidenceLevel
    if (insightId === null || claimText === null || claimText.trim() === '') return null
    if (level !== 'high_confidence' && level !== 'supported_by_cases' && level !== 'speculative' && level !== 'conflict') return null
    let caseCount: number | undefined
    if (entry.caseCount !== undefined) {
      const parsed = nonNegativeInteger(entry.caseCount)
      if (parsed === null) return null
      caseCount = parsed
    }
    let conflictingClaims: readonly [string, string] | undefined
    if (input !== undefined && entry.conflictingClaims !== undefined) {
      if (!Array.isArray(entry.conflictingClaims) || entry.conflictingClaims.length !== 2) return null
      const left = boundedCopy(entry.conflictingClaims[0], MAX_INSIGHT_TEXT)
      const right = boundedCopy(entry.conflictingClaims[1], MAX_INSIGHT_TEXT)
      if (left === null || right === null || left.trim() === '' || right.trim() === '') return null
      conflictingClaims = [left, right]
    }
    // A conflict claim without its two sides cannot be rendered as the two-column comparison.
    if (level === 'conflict' && conflictingClaims === undefined) return null
    if (!Array.isArray(entry.occurrenceRefs) || entry.occurrenceRefs.length > MAX_OCCURRENCE_REFS) return null
    const occurrenceRefs: EvidenceOccurrenceRef[] = []
    for (const ref of entry.occurrenceRefs) {
      const parsed = parseOccurrenceRef(ref)
      if (parsed === null) return null
      occurrenceRefs.push(parsed)
    }
    items.push({
      insightId,
      evidenceLevel: level,
      claimText,
      occurrenceRefs,
      ...(caseCount === undefined ? {} : { caseCount }),
      ...(conflictingClaims === undefined ? {} : { conflictingClaims }),
    })
  }
  return items
}

export function parseContentReviewReport(input: unknown): ContentReviewReportDTO | null {
  if (!isRecord(input)) return null
  const baselinePackageRevisionId = boundedRef(input.baselinePackageRevisionId, 256)
  const coverageState = input.coverageState
  const riskSummary = input.riskSummary
  const operationState = input.operationState
  if (baselinePackageRevisionId === null) return null
  if (coverageState !== 'complete' && coverageState !== 'partial' && coverageState !== 'none') return null
  if (riskSummary !== 'has_risk' && riskSummary !== 'no_known_risk' && riskSummary !== 'unverified_risk' && riskSummary !== 'empty') return null
  if (operationState !== 'idle' && operationState !== 'awaiting_revision_receipt' && operationState !== 'saved_pending_recheck' && operationState !== 'failed') return null
  const newPackageRevisionId = optionalCopy(input.newPackageRevisionId, 256)
  if (newPackageRevisionId === null) return null
  if (!Array.isArray(input.proposals) || input.proposals.length > MAX_REVIEW_PROPOSALS) return null
  const proposals: ReviewProposal[] = []
  for (const entry of input.proposals) {
    if (!isRecord(entry) || !isRecord(entry.occurrenceRef)) return null
    const proposalId = boundedRef(entry.proposalId, MAX_ACTION_REF)
    const filePath = boundedRef(entry.occurrenceRef.filePath, 1024)
    const revisionId = boundedRef(entry.occurrenceRef.revisionId, 256)
    const startLine = positiveInteger(entry.occurrenceRef.startLine)
    const endLine = positiveInteger(entry.occurrenceRef.endLine)
    const exactQuote = boundedCopy(entry.occurrenceRef.exactQuote, MAX_REVIEW_TEXT)
    const replacementText = boundedCopy(entry.replacementText, MAX_REVIEW_TEXT)
    const ruleCitation = boundedCopy(entry.ruleCitation, MAX_ACTION_TEXT)
    if (proposalId === null || filePath === null || revisionId === null || exactQuote === null
      || replacementText === null || ruleCitation === null || startLine === null || endLine === null || endLine < startLine) return null
    proposals.push({
      proposalId,
      occurrenceRef: { filePath, revisionId, startLine, endLine, exactQuote },
      replacementText,
      ruleCitation,
    })
  }
  return {
    baselinePackageRevisionId,
    coverageState,
    riskSummary,
    operationState,
    proposals,
    ...(newPackageRevisionId === undefined ? {} : { newPackageRevisionId }),
  }
}

export type KnowledgeQueryState = 'hit' | 'no_hit' | 'partial' | 'refused' | 'timeout'

export interface KnowledgeQueryView {
  readonly queryId: string
  readonly libraryLabel: string
  readonly state: KnowledgeQueryState
  readonly hitCount?: number
  readonly detail?: string
}

export interface KnowledgeSourceView {
  readonly refId: string
  readonly label: string
  readonly kind: 'verified_local' | 'external'
  readonly url?: string
}

export interface KnowledgeSkillView {
  readonly skillId: string
  readonly label: string
  readonly state: 'loaded' | 'supplemented' | 'unknown'
}

export interface KnowledgeCoverageSummaryDTO {
  readonly queries: readonly KnowledgeQueryView[]
  readonly sources: readonly KnowledgeSourceView[]
  readonly skills: readonly KnowledgeSkillView[]
  readonly redactedCount?: number
}

export function parseKnowledgeCoverageSummary(input: unknown): KnowledgeCoverageSummaryDTO | null {
  if (!isRecord(input)) return null
  if (!Array.isArray(input.queries) || input.queries.length > MAX_KNOWLEDGE_QUERIES) return null
  if (!Array.isArray(input.sources) || input.sources.length > MAX_KNOWLEDGE_SOURCES) return null
  if (!Array.isArray(input.skills) || input.skills.length > MAX_KNOWLEDGE_SKILLS) return null
  const queries: KnowledgeQueryView[] = []
  for (const entry of input.queries) {
    if (!isRecord(entry)) return null
    const queryId = boundedRef(entry.queryId, MAX_ACTION_REF)
    const libraryLabel = boundedCopy(entry.libraryLabel, MAX_KNOWLEDGE_LABEL)
    const state = entry.state
    if (queryId === null || libraryLabel === null || libraryLabel.trim() === '') return null
    if (state !== 'hit' && state !== 'no_hit' && state !== 'partial' && state !== 'refused' && state !== 'timeout') return null
    let hitCount: number | undefined
    if (entry.hitCount !== undefined) {
      const parsed = nonNegativeInteger(entry.hitCount)
      if (parsed === null) return null
      hitCount = parsed
    }
    const detail = optionalCopy(entry.detail, MAX_KNOWLEDGE_DETAIL)
    if (detail === null) return null
    queries.push({ queryId, libraryLabel, state, ...(hitCount === undefined ? {} : { hitCount }), ...(detail === undefined ? {} : { detail }) })
  }
  const sources: KnowledgeSourceView[] = []
  for (const entry of input.sources) {
    if (!isRecord(entry)) return null
    const refId = boundedRef(entry.refId, 256)
    const label = boundedCopy(entry.label, MAX_KNOWLEDGE_LABEL)
    const kind = entry.kind
    if (refId === null || label === null || label.trim() === '') return null
    if (kind !== 'verified_local' && kind !== 'external') return null
    let url: string | undefined
    if (entry.url !== undefined) {
      if (typeof entry.url !== 'string' || entry.url.length > 2048 || !/^https?:\/\//iu.test(entry.url)) return null
      url = entry.url
    }
    sources.push({ refId, label, kind, ...(url === undefined ? {} : { url }) })
  }
  const skills: KnowledgeSkillView[] = []
  for (const entry of input.skills) {
    if (!isRecord(entry)) return null
    const skillId = boundedRef(entry.skillId, 256)
    const label = boundedCopy(entry.label, MAX_KNOWLEDGE_LABEL)
    const state = entry.state
    if (skillId === null || label === null || label.trim() === '') return null
    if (state !== 'loaded' && state !== 'supplemented' && state !== 'unknown') return null
    skills.push({ skillId, label, state })
  }
  let redactedCount: number | undefined
  if (input.redactedCount !== undefined) {
    const parsed = nonNegativeInteger(input.redactedCount)
    if (parsed === null) return null
    redactedCount = parsed
  }
  return { queries, sources, skills, ...(redactedCount === undefined ? {} : { redactedCount }) }
}

const MAX_DETERMINISTIC_INVOCATIONS = 8
const MAX_CALC_CARD_TEXT = 160

/** A08f: backend-issued deterministic cross-border calculator card (no frontend float math). */
export interface DeterministicCalculatorCardDTO {
  readonly title?: string
  readonly skuRef?: string
  readonly engineVersion?: string
  readonly invocations: readonly DeterministicCalculatorInvocation[]
}

export function parseDeterministicCalculatorCard(input: unknown): DeterministicCalculatorCardDTO | null {
  if (!isRecord(input)) return null
  let rawInvocations: readonly unknown[] | null = null
  let title: string | undefined
  let skuRef: string | undefined
  let engineVersion: string | undefined

  if (Array.isArray(input.invocations)) {
    rawInvocations = input.invocations
    const t = optionalCopy(input.title, MAX_CALC_CARD_TEXT)
    const s = optionalCopy(input.skuRef, MAX_CALC_CARD_TEXT)
    const e = optionalCopy(input.engineVersion, MAX_CALC_CARD_TEXT)
    if (t === null || s === null || e === null) return null
    title = t === undefined || t.trim() === '' ? undefined : t.trim()
    skuRef = s === undefined || s.trim() === '' ? undefined : s.trim()
    engineVersion = e === undefined || e.trim() === '' ? undefined : e.trim()
  } else if (input.ok === true && isRecord(input.invocation)) {
    rawInvocations = [input.invocation]
  } else if (typeof input.calculator_kind === 'string') {
    rawInvocations = [input]
  }

  if (rawInvocations === null || rawInvocations.length === 0 || rawInvocations.length > MAX_DETERMINISTIC_INVOCATIONS) {
    return null
  }
  const invocations: DeterministicCalculatorInvocation[] = []
  for (const item of rawInvocations) {
    const validated = validateDeterministicCalculatorInvocation(item)
    if (!validated.ok) return null
    invocations.push(validated.record)
  }
  return {
    invocations,
    ...(title === undefined ? {} : { title }),
    ...(skuRef === undefined ? {} : { skuRef }),
    ...(engineVersion === undefined ? {} : { engineVersion }),
  }
}

export interface StoreSentimentSessionCardDTO {
  readonly workflowSlug: 'user-sentiment-analysis'
  readonly title: string
  readonly ownerAlias: string
  readonly mode: 'quote' | 'result'
  readonly productRef: string
  readonly days: 30 | 90
  readonly estimatedReviews: number | null
  readonly suggest90Days: boolean
  readonly betaEligible: boolean
  readonly unitPrice: number
  readonly maxCredits: number
  readonly runId?: string | null
  readonly runState?: 'queued' | 'running' | 'delivered' | 'failed' | 'cancelled'
  readonly sampleSize?: number | null
  readonly sampleTier?: 'ok' | 'low' | 'insufficient' | null
  readonly charged?: number
  readonly appealDeadline?: string | null
  readonly initialSafeReplaced?: boolean
  readonly appeal?: unknown
}

export function parseStoreSentimentSessionCard(input: unknown): StoreSentimentSessionCardDTO | null {
  if (!isRecord(input)) return null
  const title = optionalCopy(input.title, MAX_CALC_CARD_TEXT)
  const ownerAlias = optionalCopy(input.ownerAlias, 40)
  const productRef = optionalCopy(input.productRef, 256)
  if (title === null || ownerAlias === null || productRef === null) return null
  const mode = input.mode === 'result' ? 'result' : 'quote'
  const days = input.days === 30 ? 30 : 90
  const estimatedReviews = typeof input.estimatedReviews === 'number' && Number.isSafeInteger(input.estimatedReviews) && input.estimatedReviews >= 0
    ? input.estimatedReviews
    : null
  const sampleSize = typeof input.sampleSize === 'number' && Number.isSafeInteger(input.sampleSize) && input.sampleSize >= 0
    ? input.sampleSize
    : null
  const sampleTier = input.sampleTier === 'ok' || input.sampleTier === 'low' || input.sampleTier === 'insufficient'
    ? input.sampleTier
    : null
  const runState = input.runState === 'queued' || input.runState === 'running' || input.runState === 'delivered' || input.runState === 'failed' || input.runState === 'cancelled'
    ? input.runState
    : 'delivered'
  return {
    workflowSlug: 'user-sentiment-analysis',
    title: title ?? '用户情绪分析',
    ownerAlias: ownerAlias ?? '听澜',
    mode,
    productRef: productRef ?? 'SYN0000204',
    days,
    estimatedReviews,
    suggest90Days: input.suggest90Days === true,
    betaEligible: input.betaEligible !== false,
    unitPrice: typeof input.unitPrice === 'number' && Number.isFinite(input.unitPrice) ? input.unitPrice : 200,
    maxCredits: typeof input.maxCredits === 'number' && Number.isFinite(input.maxCredits) ? input.maxCredits : 200,
    ...(typeof input.runId === 'string' && input.runId !== '' ? { runId: input.runId } : {}),
    ...(input.appeal !== undefined ? { appeal: input.appeal } : {}),
    runState,
    sampleSize,
    sampleTier,
    charged: typeof input.charged === 'number' && Number.isFinite(input.charged) ? input.charged : 0,
    ...(typeof input.appealDeadline === 'string' ? { appealDeadline: input.appealDeadline } : {}),
    ...(input.initialSafeReplaced === true ? { initialSafeReplaced: true } : {}),
  }
}
