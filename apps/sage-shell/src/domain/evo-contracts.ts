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
