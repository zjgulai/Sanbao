/**
 * T-W4-02-WIRE + AP-T01 (ADR-0687) + Wave F3 (ADR-0700):
 * Main-owned HTTPS client for `Sage-2.0 /api/desktop/store/*`.
 *
 * Contract source (read-only cross-check against `Sage-2.0` `cc86a07`):
 *   `Sage-2.0/backend/desktop_store.py` (bearer + `X-Billing-Account`, `/accounts`, `/workflows`, `/signups`),
 *   `Sage-2.0/backend/store.py` (dynamic workflow catalog & demand signups),
 *   `Sage-2.0/backend/store_web.py` (quotes allowed payload keys, runs, cancel, accept, appeal),
 *   `Sage-2.0/backend/store_runs.py` (`run_dict` / `quote_dict` / `appeal_dict`),
 *   `Sage-2.0/backend/store_drafts.py` (`draft_dict` + the 403 REVIEW_REQUIRED gate),
 *   `Sage-2.0/backend/store_v2_access.py` (`access-plans/<plan_code>` & `.../receipt`).
 */
import type { CloudCommerceStoreQuoteAction } from '../../appservice/cloud-commerce-contracts.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isRecord } from '../../base/record.js'
import {
  STORE_APPEAL_MAX_ITEM_LENGTH,
  STORE_APPEAL_MAX_REASON_LENGTH,
  canonicalizeStoreWorkflowSlug,
  normalizeQuoteBlockReason,
  resolveBillingAccountState,
  sanitizeActivationUrl,
  toDesktopCatalogWorkflowSlug,
  type BillingAccountEntry,
  type BillingAccountStatus,
  type QuoteBlockReason,
} from '../../domain/billing-account-state.js'
export { resolveBillingAccountState, normalizeQuoteBlockReason, type BillingAccountEntry, type QuoteBlockReason }
import {
  ACCESS_PLAN_CODE_RE,
  type AccessReceiptReportRequestWire,
  type DesktopStoreAccessPlanPullResponse,
  type DesktopStoreAccessReceiptReportResponse,
} from '../../domain/access-plan-contracts.js'
import {
  PRODUCTION_CLOUD_COMMERCE_BASE_URL,
  normalizeCloudCommerceOrigin,
  parseRetryAfterSeconds,
  readBoundedCloudBody,
  validateLoopbackHttpOrigin,
} from './cloud-commerce-client.js'
import {
  assertControlledStoreOrigin,
  bearerTokenAllowsDesktopStoreScope,
  parseDesktopAccessReceiptReportResponse,
  validateAccessReceiptReportRequest,
  verifyAndParsePulledAccessPlan,
} from './desktop-store-access-plan.js'
import {
  buildStoreMultipartBody,
  parseAccessPlanArtifactResponse,
  parseStoreSummaryCsvLinks,
  parseStoreUnitRows,
  parseUploadedStoreFile,
  validateStoreUploadBatch,
  validateStoreUploadFile,
  type DesktopStoreReviewItem,
  type DesktopStoreSummaryCsvLinks,
  type DesktopStoreUnitRow,
  type DesktopStoreUploadFileInput,
  type DesktopStoreUploadedFile,
} from './store-files-and-deliverables.js'

import { OIDC_ID_TOKEN_HEADER, classifyDesktopHttpRefusalCode, protocolNegotiationHeaders } from './desktop-protocol.js'
import {
  fetchWorkflowDetailSingleFlight,
  getCachedWorkflowDetail,
  normalizeWorkflowDetailPayload,
  type NormalizedWorkflowDetail,
} from './store-workflow-schema.js'

export type {
  DesktopStoreReviewItem,
  DesktopStoreSummaryCsvLinks,
  DesktopStoreUnitRow,
  DesktopStoreUploadFileInput,
  DesktopStoreUploadedFile,
}

export const DESKTOP_STORE_TIMEOUT_MS = 10_000
export const DESKTOP_STORE_MAX_BODY_BYTES = 256 * 1024
export const DESKTOP_STORE_CATALOG_MAX_BODY_BYTES = 512 * 1024
const DESKTOP_STORE_MAX_ARTIFACT_BYTES = 4 * 1024 * 1024
/** 55 成果 needs deliverable links; the list route has none, so at most this many recent
 *  delivered runs are re-read one by one. A bound keeps one page from becoming a fan-out. */
const MAX_DELIVERABLE_RUNS = 5

export type DesktopStoreResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | {
    readonly state: 'refused'
    readonly code: string
    readonly retryAfterSeconds?: number | null
    readonly activationUrl?: string
  }

export type DesktopStoreAppealStatus = 'appealing' | 'appeal_approved' | 'appeal_rejected'

export interface DesktopStoreAppealDetail {
  readonly number: string; readonly state: 'open' | 'decided'; readonly units: readonly string[]
  readonly item: string; readonly reason: string; readonly created_at: string | null
  readonly decisions: Readonly<Record<string, 'upheld' | 'rejected'>> | null
  readonly decision_reason: string; readonly decided_at: string | null; readonly refund_credits: number
}

export interface DesktopStoreUnitRowsSummary {
  readonly total: number; readonly delivered: number; readonly reviewed: number
  readonly cancelled: number; readonly failed: number
}

export interface DesktopStoreRunSummary {
  readonly run_id: string; readonly workflow: string; readonly workflow_name_zh: string
  readonly state: 'queued' | 'running' | 'delivered' | 'failed' | 'cancelled'
  readonly sample_size: number | null; readonly sample_tier: 'ok' | 'low' | 'insufficient' | null
  readonly failure_code: string; readonly charged: number; readonly beta: boolean
  readonly appeal_deadline: string | null; readonly finished_at: string | null
  readonly deliverables: readonly DesktopStoreDeliverable[]
  readonly progress?: { readonly done: number; readonly total: number }
  readonly units?: number; readonly trial_units?: number; readonly unit_price?: number
  readonly reserved?: number; readonly max_credits?: number; readonly list_charge?: number
  readonly refunded?: number; readonly released_credits?: number
  readonly billable_units?: number; readonly free_units?: number; readonly delivered_units?: number
  readonly cancel_requested?: boolean; readonly accepted_at?: string | null
  readonly can_cancel?: boolean; readonly can_accept?: boolean; readonly can_appeal?: boolean
  readonly unit_rows_summary?: DesktopStoreUnitRowsSummary
  readonly unit_rows?: readonly DesktopStoreUnitRow[]
  readonly summary_csv?: DesktopStoreSummaryCsvLinks | null
  readonly appeal?: DesktopStoreAppealDetail | null
  readonly appeal_status?: DesktopStoreAppealStatus | null
}

export interface DesktopStoreDeliverable {
  readonly kind: 'report' | 'reviews' | 'topics'; readonly filename: string; readonly size: number; readonly url: string | null
}

export interface DesktopStoreEstimate {
  readonly state: 'ok' | 'unknown' | 'unavailable'; readonly estimated_reviews: number | null
  readonly tier: 'ok' | 'low' | 'insufficient' | null; readonly suggest_90_days: boolean
}

export interface DesktopStoreQuoteFunding {
  readonly scope: string; readonly available: string; readonly seat: string | null; readonly shared: string | null
  readonly cap: { readonly limit: string; readonly used: string; readonly reached: boolean } | null
  readonly seatless: boolean
}

export interface DesktopStoreQuote {
  readonly quote_id: string; readonly workflow: string; readonly category?: string
  readonly units?: number; readonly unit_price: number; readonly trial_units?: number; readonly paid_units?: number
  readonly list_max?: number; readonly max_credits: number; readonly estimated_credits?: number
  readonly price_placeholder?: boolean; readonly beta: boolean; readonly expires_at?: string | null
  readonly expired?: boolean; readonly needs_confirm?: boolean; readonly confirm_url?: string | null
  readonly funding?: DesktopStoreQuoteFunding; readonly summary: string; readonly blocked: boolean
  readonly block_reason?: QuoteBlockReason | string
}

export interface DesktopStoreDraft {
  readonly draft_id: string; readonly insight_key: string; readonly expert_id: string
  readonly state: 'drafting' | 'lvh_reviewing' | 'reviewed_ready'; readonly title: string; readonly can_copy: boolean
}

export interface DesktopStoreHandoff {
  readonly key: string; readonly expert_id: string; readonly expert_name: string; readonly label: string; readonly gated: boolean
}

export interface DesktopStoreDrafts {
  readonly drafts: readonly DesktopStoreDraft[]; readonly handoffs: readonly DesktopStoreHandoff[]
}

export interface DesktopStoreAccounts {
  readonly accounts: readonly {
    readonly id: string; readonly name: string; readonly kind: string; readonly role: string
    readonly displayName?: string; readonly planLabel?: string
    readonly availableCredits?: number | null; readonly cycleQuotaCredits?: number | null
    readonly status?: BillingAccountStatus; readonly disabledReason?: string | null
  }[]
}

export interface DesktopStoreDraftExport {
  readonly draft_id: string; readonly title: string; readonly body: string; readonly expert_id: string; readonly state: 'reviewed_ready'
}

export interface DesktopStoreMatterBinding {
  readonly binding_id: string
  readonly matter_ref: string
  readonly display_matter_ref: string
  readonly execution_context: string
  readonly re_executed: boolean
  readonly additional_credits_charged: number
  readonly requires_independent_receiver_acceptance: boolean
  readonly requires_independent_recipient_acceptance: boolean
  readonly recipient_acceptance_state: string
  readonly bound_by_id: string
  readonly independent_recipient_id: string | null
  readonly recipient_decided_at: string | null
  readonly created_at: string
}

export interface DesktopStoreMatterEnvelope {
  readonly run_id: string
  readonly workflow: string
  readonly run_state: string
  readonly execution_mode: string
  readonly execution_context: string
  readonly auto_create_matter: boolean
  readonly stop_and_release_audit: Readonly<Record<string, unknown>>
  readonly matter_binding: DesktopStoreMatterBinding | null
  readonly bound_matters: readonly DesktopStoreMatterBinding[]
  readonly idempotent_replay?: boolean
}

export interface DesktopStoreWorkflowCatalogWireItem {
  readonly slug: string; readonly uiSlug: string; readonly status: 'listed' | 'preparing'
  readonly name_zh: string; readonly name_en: string; readonly summary?: string | null; readonly runnable: boolean
  readonly unit_price: number | null; readonly trial_available?: boolean
  readonly display_text?: string | null; readonly unit_label?: string | null; readonly price_placeholder?: boolean
  readonly signup: { readonly notify: boolean; readonly created_at: string } | null
}

export interface DesktopStoreWorkflowCatalog {
  readonly authenticated: boolean; readonly account_id: string | null; readonly product_updates: boolean | null
  readonly items: readonly DesktopStoreWorkflowCatalogWireItem[]
}

export interface DesktopStoreSignupWireReceipt {
  readonly workflow: string; readonly uiSlug: string; readonly notify: boolean; readonly created_at: string; readonly created: boolean
}

export type DesktopStoreAction =
  | { readonly action: 'store-estimate'; readonly productRef: string; readonly days: 30 | 90 }
  | CloudCommerceStoreQuoteAction
  | { readonly action: 'store-start'; readonly quoteId: string }
  | { readonly action: 'store-cancel'; readonly runId: string }
  | { readonly action: 'store-accept'; readonly runId: string }
  | {
    readonly action: 'store-appeal'
    readonly runId: string
    readonly reason: string
    readonly item?: string
    readonly units?: readonly string[]
  }
  | {
    readonly action: 'store-appeal-supplement'
    readonly runId: string
    readonly note: string
    readonly fileIds?: readonly string[]
    readonly appealNumber?: string
  }
  | { readonly action: 'store-retry'; readonly runId: string; readonly lang?: 'zh' | 'en' }
  | { readonly action: 'store-draft-export'; readonly draftId: string; readonly format: 'copy' | 'export' }

export interface DesktopStoreClientDeps {
  readonly baseUrl?: string
  /** Packaged builds require controlled HTTPS origins; unpackaged dev/E2E runs may target explicit loopback HTTP. */
  readonly isPackaged?: boolean
  readonly accessToken: () => string | null
  readonly idToken?: () => string | null
  readonly rootGeneration: () => number | null
  /** Optional explicit `X-Billing-Account` UUID provider; falls back to `/api/desktop/store/accounts`. */
  readonly billingAccountId?: () => string | null
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly nowMs?: () => number
  readonly desktopVersion?: string
}

export interface DesktopStoreAccessPlanCallOptions {
  readonly billingAccountId?: string
  readonly nowMs?: number
}

export interface DesktopStoreClient {
  readonly accounts: () => Promise<DesktopStoreResult<DesktopStoreAccounts>>
  readonly workflows: () => Promise<DesktopStoreResult<DesktopStoreWorkflowCatalog>>
  readonly publicCatalog: () => Promise<DesktopStoreResult<DesktopStoreWorkflowCatalog>>
  readonly catalogDetail?: (slug: string) => Promise<DesktopStoreResult<NormalizedWorkflowDetail>>
  readonly signup: (input: { readonly workflow: string; readonly notify?: boolean }) => Promise<DesktopStoreResult<DesktopStoreSignupWireReceipt>>
  readonly runs: () => Promise<DesktopStoreResult<readonly DesktopStoreRunSummary[]>>
  readonly run: (runId: string) => Promise<DesktopStoreResult<DesktopStoreRunSummary>>
  readonly drafts: (runId: string) => Promise<DesktopStoreResult<DesktopStoreDrafts>>
  readonly act: (action: DesktopStoreAction) => Promise<DesktopStoreResult<unknown>>
  readonly uploadFile: (input: DesktopStoreUploadFileInput) => Promise<DesktopStoreResult<DesktopStoreUploadedFile>>
  readonly uploadFiles: (
    files: readonly DesktopStoreUploadFileInput[],
  ) => Promise<DesktopStoreResult<{ readonly files: readonly DesktopStoreUploadedFile[]; readonly fileIds: readonly string[] }>>
  readonly getAccessPlan: (
    planCode: string,
    options?: DesktopStoreAccessPlanCallOptions,
  ) => Promise<DesktopStoreResult<DesktopStoreAccessPlanPullResponse>>
  readonly getAccessPlanArtifact: (
    planCode: string,
    slug: string,
    options?: DesktopStoreAccessPlanCallOptions,
  ) => Promise<DesktopStoreResult<{
    readonly plan_code: string
    readonly artifact_delivery: Readonly<Record<string, unknown>> | null
    readonly bundle: Readonly<Record<string, unknown>>
  }>>
  readonly reportAccessPlanReceipt: (
    planCode: string,
    receipt: AccessReceiptReportRequestWire,
    options?: { readonly billingAccountId?: string },
  ) => Promise<DesktopStoreResult<DesktopStoreAccessReceiptReportResponse>>
  readonly bindMatter: (
    runId: string,
    matterRef: string,
    clientRequestId?: string,
  ) => Promise<DesktopStoreResult<DesktopStoreMatterEnvelope>>
  readonly confirmMatterReceipt: (
    runId: string,
    decision?: 'accept' | 'reject',
    clientRequestId?: string,
  ) => Promise<DesktopStoreResult<DesktopStoreMatterEnvelope>>
}

const ACCESS_PLAN_ARTIFACT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const DESKTOP_STORE_MATTER_REF_RE = /^#?[A-Z]{1,4}-\d{1,6}$/u

const RUN_ID = /^R[0-9A-Z]{9}$/u
const QUOTE_ID = /^[0-9A-Z]{2,8}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const WORKFLOW_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/u
const MAX_TEXT = 4096
const MAX_UNITS = 20

const refused = (
  code: string,
  retryAfterSeconds?: number | null,
  activationUrl?: string,
): {
  readonly state: 'refused'
  readonly code: string
  readonly retryAfterSeconds?: number | null
  readonly activationUrl?: string
} => ({
  state: 'refused',
  code,
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  ...(activationUrl === undefined ? {} : { activationUrl }),
})
const nonNegInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_TEXT
const textOrNull = (value: unknown): value is string | null => value === null || (typeof value === 'string' && value.length <= MAX_TEXT)
const oneOf = <T extends string>(value: unknown, set: readonly T[]): value is T =>
  typeof value === 'string' && (set as readonly string[]).includes(value)

const RUN_STATES = ['queued', 'running', 'delivered', 'failed', 'cancelled'] as const
const TIERS = ['ok', 'low', 'insufficient'] as const
const DELIVERABLE_KINDS = ['report', 'reviews', 'topics'] as const

function parseDeliverable(value: unknown): DesktopStoreDeliverable | null {
  if (!isRecord(value) || !oneOf(value.kind, DELIVERABLE_KINDS)) return null
  if (!text(value.filename) || !nonNegInt(value.size)) return null
  const url = value.url === undefined ? null : value.url
  if (url !== null && (!text(url) || !/^https?:\/\//u.test(url))) return null
  return { kind: value.kind, filename: value.filename, size: value.size, url }
}

function parseAppealDetail(value: unknown): {
  readonly appeal: DesktopStoreAppealDetail
  readonly status: DesktopStoreAppealStatus
} | null {
  if (!isRecord(value)) return null
  if (!text(value.number) || !oneOf(value.state, ['open', 'decided'] as const)) return null
  if (!Array.isArray(value.units) || !value.units.every((u) => typeof u === 'string')) return null
  if (typeof value.item !== 'string' || typeof value.reason !== 'string') return null
  if (!textOrNull(value.created_at) || !textOrNull(value.decided_at)) return null
  if (typeof value.decision_reason !== 'string' || !nonNegInt(value.refund_credits)) return null

  let decisions: Record<string, 'upheld' | 'rejected'> | null = null
  if (value.decisions !== null && value.decisions !== undefined) {
    if (!isRecord(value.decisions)) return null
    decisions = {}
    for (const [unitRef, verdict] of Object.entries(value.decisions)) {
      if (verdict !== 'upheld' && verdict !== 'rejected') return null
      decisions[unitRef] = verdict
    }
  }

  const appeal: DesktopStoreAppealDetail = {
    number: value.number, state: value.state, units: value.units as readonly string[],
    item: value.item, reason: value.reason, created_at: value.created_at as string | null,
    decisions, decision_reason: value.decision_reason, decided_at: value.decided_at as string | null,
    refund_credits: value.refund_credits,
  }
  const hasUpheld = appeal.refund_credits > 0 || (decisions !== null && Object.values(decisions).some((v) => v === 'upheld'))
  const status: DesktopStoreAppealStatus = appeal.state === 'open' ? 'appealing' : hasUpheld ? 'appeal_approved' : 'appeal_rejected'
  return { appeal, status }
}

function parseUnitRowsSummary(rows: unknown): DesktopStoreUnitRowsSummary | null {
  if (!Array.isArray(rows)) return null
  let delivered = 0
  let reviewed = 0
  let cancelled = 0
  let failed = 0
  for (const raw of rows) {
    if (!isRecord(raw) || typeof raw.state !== 'string') return null
    if (raw.state === 'reviewed') {
      reviewed += 1
      delivered += 1
    } else if (raw.state === 'no_content') {
      delivered += 1
    } else if (raw.state === 'cancelled') {
      cancelled += 1
    } else if (raw.state === 'failed' || raw.state === 'rejected') {
      failed += 1
    }
  }
  return { total: rows.length, delivered, reviewed, cancelled, failed }
}

/** `run_dict` in list and detail modes. Preserves existing minimal fields + full lifecycle fields. */
function parseRun(value: unknown): DesktopStoreRunSummary | null {
  if (!isRecord(value) || !text(value.run_id) || !RUN_ID.test(value.run_id)) return null
  if (!text(value.workflow) || typeof value.workflow_name_zh !== 'string' || !oneOf(value.state, RUN_STATES)) return null
  if (value.sample_size !== null && !nonNegInt(value.sample_size)) return null
  const sampleTier = value.sample_tier === '' || (typeof value.sample_tier === 'string' && /^[0-9]+_items$/u.test(value.sample_tier))
    ? null
    : value.sample_tier
  if (sampleTier !== null && !oneOf(sampleTier, TIERS)) return null
  if (typeof value.failure_code !== 'string' || typeof value.beta !== 'boolean') return null
  if (!nonNegInt(value.charged) || !textOrNull(value.appeal_deadline) || !textOrNull(value.finished_at)) return null
  if (!Array.isArray(value.deliverables)) return null
  const deliverables: DesktopStoreDeliverable[] = []
  for (const raw of value.deliverables) {
    const item = parseDeliverable(raw)
    if (item === null) return null
    deliverables.push(item)
  }

  let progress: { readonly done: number; readonly total: number } | undefined
  if (value.progress !== undefined) {
    if (!isRecord(value.progress) || !nonNegInt(value.progress.done) || !nonNegInt(value.progress.total)) return null
    progress = { done: value.progress.done, total: value.progress.total }
  }
  if (value.units !== undefined && !nonNegInt(value.units)) return null
  if (value.trial_units !== undefined && !nonNegInt(value.trial_units)) return null
  if (value.unit_price !== undefined && !nonNegInt(value.unit_price)) return null
  if (value.reserved !== undefined && !nonNegInt(value.reserved)) return null
  if (value.max_credits !== undefined && !nonNegInt(value.max_credits)) return null
  if (value.list_charge !== undefined && !nonNegInt(value.list_charge)) return null
  if (value.refunded !== undefined && !nonNegInt(value.refunded)) return null
  if (value.billable_units !== undefined && !nonNegInt(value.billable_units)) return null
  if (value.free_units !== undefined && !nonNegInt(value.free_units)) return null
  if (value.cancel_requested !== undefined && typeof value.cancel_requested !== 'boolean') return null
  if (value.accepted_at !== undefined && !textOrNull(value.accepted_at)) return null
  if (value.can_cancel !== undefined && typeof value.can_cancel !== 'boolean') return null
  if (value.can_accept !== undefined && typeof value.can_accept !== 'boolean') return null
  if (value.can_appeal !== undefined && typeof value.can_appeal !== 'boolean') return null

  let unitRowsSummary: DesktopStoreUnitRowsSummary | undefined
  let unitRows: readonly DesktopStoreUnitRow[] | undefined
  if (value.unit_rows !== undefined) {
    const summary = parseUnitRowsSummary(value.unit_rows)
    const rows = parseStoreUnitRows(value.unit_rows)
    if (summary === null || rows === null) return null
    unitRowsSummary = summary
    unitRows = rows
  }
  const summaryCsv = value.summary_csv !== undefined && value.summary_csv !== null
    ? parseStoreSummaryCsvLinks(value.summary_csv)
    : undefined

  let hasAppealKey = false
  let appeal: DesktopStoreAppealDetail | null = null
  let appealStatus: DesktopStoreAppealStatus | null = null
  if (Object.hasOwn(value, 'appeal') && value.appeal !== undefined) {
    hasAppealKey = true
    if (value.appeal !== null) {
      const parsedAppeal = parseAppealDetail(value.appeal)
      if (parsedAppeal === null) return null
      appeal = parsedAppeal.appeal
      appealStatus = parsedAppeal.status
    }
  }

  const maxCredits = value.max_credits as number | undefined
  const reserved = value.reserved as number | undefined
  const isTerminal = value.state === 'delivered' || value.state === 'failed' || value.state === 'cancelled'
  const releasedCredits = isTerminal && maxCredits !== undefined && reserved !== undefined
    ? Math.max(0, maxCredits - reserved - value.charged)
    : undefined
  const deliveredUnits = unitRowsSummary !== undefined ? unitRowsSummary.delivered : (value.billable_units as number | undefined)

  return {
    run_id: value.run_id, workflow: value.workflow, workflow_name_zh: value.workflow_name_zh,
    state: value.state, sample_size: value.sample_size as number | null,
    sample_tier: sampleTier as (typeof TIERS)[number] | null,
    failure_code: value.failure_code, charged: value.charged, beta: value.beta,
    appeal_deadline: value.appeal_deadline as string | null, finished_at: value.finished_at as string | null,
    deliverables,
    ...(progress === undefined ? {} : { progress }),
    ...(value.units === undefined ? {} : { units: value.units }),
    ...(value.trial_units === undefined ? {} : { trial_units: value.trial_units }),
    ...(value.unit_price === undefined ? {} : { unit_price: value.unit_price }),
    ...(reserved === undefined ? {} : { reserved }),
    ...(maxCredits === undefined ? {} : { max_credits: maxCredits }),
    ...(value.list_charge === undefined ? {} : { list_charge: value.list_charge }),
    ...(value.refunded === undefined ? {} : { refunded: value.refunded }),
    ...(releasedCredits === undefined ? {} : { released_credits: releasedCredits }),
    ...(value.billable_units === undefined ? {} : { billable_units: value.billable_units }),
    ...(value.free_units === undefined ? {} : { free_units: value.free_units }),
    ...(deliveredUnits === undefined ? {} : { delivered_units: deliveredUnits }),
    ...(value.cancel_requested === undefined ? {} : { cancel_requested: value.cancel_requested }),
    ...(value.accepted_at === undefined ? {} : { accepted_at: value.accepted_at as string | null }),
    ...(value.can_cancel === undefined ? {} : { can_cancel: value.can_cancel }),
    ...(value.can_accept === undefined ? {} : { can_accept: value.can_accept }),
    ...(value.can_appeal === undefined ? {} : { can_appeal: value.can_appeal }),
    ...(unitRowsSummary === undefined ? {} : { unit_rows_summary: unitRowsSummary }),
    ...(unitRows === undefined ? {} : { unit_rows: unitRows }),
    ...(summaryCsv === undefined ? {} : { summary_csv: summaryCsv }),
    ...(hasAppealKey ? { appeal, appeal_status: appealStatus } : {}),
  }
}

function parseEstimate(value: unknown): DesktopStoreEstimate | null {
  if (!isRecord(value) || !oneOf(value.state, ['ok', 'unknown', 'unavailable'] as const)) return null
  if (value.estimated_reviews !== null && !nonNegInt(value.estimated_reviews)) return null
  if (value.tier !== null && !oneOf(value.tier, TIERS)) return null
  if (typeof value.suggest_90_days !== 'boolean') return null
  return {
    state: value.state,
    estimated_reviews: value.estimated_reviews as number | null,
    tier: value.tier as (typeof TIERS)[number] | null,
    suggest_90_days: value.suggest_90_days,
  }
}

function parseQuoteFunding(value: unknown): DesktopStoreQuoteFunding | null {
  if (!isRecord(value) || typeof value.scope !== 'string' || typeof value.available !== 'string') return null
  if (!textOrNull(value.seat) || !textOrNull(value.shared) || typeof value.seatless !== 'boolean') return null
  let cap: DesktopStoreQuoteFunding['cap'] = null
  if (value.cap !== null && value.cap !== undefined) {
    if (
      !isRecord(value.cap)
      || typeof value.cap.limit !== 'string'
      || typeof value.cap.used !== 'string'
      || typeof value.cap.reached !== 'boolean'
    ) return null
    cap = { limit: value.cap.limit, used: value.cap.used, reached: value.cap.reached }
  }
  return {
    scope: value.scope,
    available: value.available,
    seat: value.seat as string | null,
    shared: value.shared as string | null,
    cap,
    seatless: value.seatless,
  }
}

function parseQuote(value: unknown): DesktopStoreQuote | null {
  if (!isRecord(value) || !text(value.quote_id) || !QUOTE_ID.test(value.quote_id)) return null
  if (!text(value.workflow) || !text(value.summary)) return null
  if (!nonNegInt(value.unit_price) || !nonNegInt(value.max_credits)) return null
  if (typeof value.beta !== 'boolean') return null
  const blocked = value.blocked === null ? false : typeof value.blocked === 'string' ? true : value.blocked
  if (typeof blocked !== 'boolean') return null
  const rawReason = typeof value.blocked === 'string'
    ? value.blocked
    : typeof value.block_reason === 'string'
      ? value.block_reason
      : null
  const blockReason = rawReason === null ? null : (normalizeQuoteBlockReason(rawReason) ?? rawReason)

  if (value.category !== undefined && typeof value.category !== 'string') return null
  if (value.units !== undefined && !nonNegInt(value.units)) return null
  if (value.trial_units !== undefined && !nonNegInt(value.trial_units)) return null
  if (value.paid_units !== undefined && !nonNegInt(value.paid_units)) return null
  if (value.list_max !== undefined && !nonNegInt(value.list_max)) return null
  if (value.estimated_credits !== undefined && !nonNegInt(value.estimated_credits)) return null
  if (value.price_placeholder !== undefined && typeof value.price_placeholder !== 'boolean') return null
  if (value.expires_at !== undefined && !textOrNull(value.expires_at)) return null
  if (value.expired !== undefined && typeof value.expired !== 'boolean') return null
  if (value.needs_confirm !== undefined && typeof value.needs_confirm !== 'boolean') return null
  if (value.confirm_url !== undefined && !textOrNull(value.confirm_url)) return null

  let funding: DesktopStoreQuoteFunding | undefined
  if (value.funding !== undefined && value.funding !== null) {
    const parsedFunding = parseQuoteFunding(value.funding)
    if (parsedFunding === null) return null
    funding = parsedFunding
  }

  return {
    quote_id: value.quote_id, workflow: value.workflow,
    ...(value.category === undefined ? {} : { category: value.category }),
    ...(value.units === undefined ? {} : { units: value.units }),
    unit_price: value.unit_price,
    ...(value.trial_units === undefined ? {} : { trial_units: value.trial_units }),
    ...(value.paid_units === undefined ? {} : { paid_units: value.paid_units }),
    ...(value.list_max === undefined ? {} : { list_max: value.list_max }),
    max_credits: value.max_credits,
    ...(value.estimated_credits === undefined ? {} : { estimated_credits: value.estimated_credits }),
    ...(value.price_placeholder === undefined ? {} : { price_placeholder: value.price_placeholder }),
    beta: value.beta,
    ...(value.expires_at === undefined ? {} : { expires_at: value.expires_at as string | null }),
    ...(value.expired === undefined ? {} : { expired: value.expired }),
    ...(value.needs_confirm === undefined ? {} : { needs_confirm: value.needs_confirm }),
    ...(value.confirm_url === undefined ? {} : { confirm_url: value.confirm_url as string | null }),
    ...(funding === undefined ? {} : { funding }),
    summary: sanitizeSellerOutputText(value.summary), blocked,
    ...(blockReason === null ? {} : { block_reason: blockReason }),
  }
}

function parseDrafts(value: unknown): DesktopStoreDrafts | null {
  if (!isRecord(value) || !Array.isArray(value.drafts) || !Array.isArray(value.handoffs)) return null
  const drafts: DesktopStoreDraft[] = []
  for (const raw of value.drafts) {
    if (!isRecord(raw) || !text(raw.draft_id) || !text(raw.insight_key) || !text(raw.expert_id)) return null
    if (!oneOf(raw.state, ['drafting', 'lvh_reviewing', 'reviewed_ready'] as const)) return null
    if (typeof raw.title !== 'string' || typeof raw.can_copy !== 'boolean') return null
    drafts.push({
      draft_id: raw.draft_id, insight_key: raw.insight_key, expert_id: raw.expert_id,
      state: raw.state, title: sanitizeSellerOutputText(raw.title), can_copy: raw.can_copy,
    })
  }
  const handoffs: DesktopStoreHandoff[] = []
  for (const raw of value.handoffs) {
    if (!isRecord(raw) || !text(raw.key) || !text(raw.expert_id) || !text(raw.expert_name) || !text(raw.label)) return null
    if (typeof raw.gated !== 'boolean') return null
    handoffs.push({ key: raw.key, expert_id: raw.expert_id, expert_name: sanitizeSellerOutputText(raw.expert_name), label: sanitizeSellerOutputText(raw.label), gated: raw.gated })
  }
  return { drafts, handoffs }
}

export function parseDesktopStoreAccounts(value: unknown): DesktopStoreAccounts | null {
  if (!isRecord(value) || !Array.isArray(value.accounts)) return null
  const accounts: DesktopStoreAccounts['accounts'][number][] = []
  for (const raw of value.accounts) {
    if (!isRecord(raw) || !text(raw.id) || !UUID.test(raw.id)) return null
    if (typeof raw.name !== 'string' || typeof raw.role !== 'string') return null
    if (raw.kind !== undefined && typeof raw.kind !== 'string') return null
    const status = raw.status === 'active' || raw.status === 'disabled' || raw.status === 'expired' || raw.status === 'frozen' ? raw.status : undefined
    const displayName = typeof raw.display_name === 'string' ? raw.display_name : typeof raw.displayName === 'string' ? raw.displayName : undefined
    const planLabel = typeof raw.plan_label === 'string' ? raw.plan_label : typeof raw.planLabel === 'string' ? raw.planLabel : undefined
    accounts.push({
      id: raw.id, name: raw.name, kind: raw.kind ?? '', role: raw.role,
      ...(displayName === undefined ? {} : { displayName }),
      ...(planLabel === undefined ? {} : { planLabel }),
      ...(typeof raw.available_credits === 'number' || raw.available_credits === null ? { availableCredits: raw.available_credits } : {}),
      ...(typeof raw.cycle_quota_credits === 'number' || raw.cycle_quota_credits === null ? { cycleQuotaCredits: raw.cycle_quota_credits } : {}),
      ...(status === undefined ? {} : { status }),
      ...(typeof raw.disabled_reason === 'string' || raw.disabled_reason === null ? { disabledReason: raw.disabled_reason } : {}),
    })
  }
  return { accounts }
}

function parseWorkflowCatalog(value: unknown): DesktopStoreWorkflowCatalog | null {
  if (!isRecord(value) || typeof value.authenticated !== 'boolean' || !Array.isArray(value.items)) return null
  if (value.account_id !== null && typeof value.account_id !== 'string') return null
  if (value.product_updates !== null && value.product_updates !== undefined && typeof value.product_updates !== 'boolean') return null
  const items: DesktopStoreWorkflowCatalogWireItem[] = []
  for (const raw of value.items) {
    if (!isRecord(raw) || !text(raw.slug) || !WORKFLOW_SLUG.test(raw.slug) || !oneOf(raw.status, ['listed', 'preparing'] as const)) return null
    if (typeof raw.name_zh !== 'string' || typeof raw.name_en !== 'string' || typeof raw.runnable !== 'boolean') return null
    if (raw.unit_price !== null && !nonNegInt(raw.unit_price)) return null
    if (raw.trial_available !== undefined && typeof raw.trial_available !== 'boolean') return null
    let signup: DesktopStoreWorkflowCatalogWireItem['signup'] = null
    if (raw.signup !== null && raw.signup !== undefined) {
      if (!isRecord(raw.signup) || typeof raw.signup.notify !== 'boolean' || !text(raw.signup.created_at)) return null
      signup = { notify: raw.signup.notify, created_at: raw.signup.created_at }
    }
    const pricing = isRecord(raw.pricing) ? raw.pricing : null
    const rawDisplay = pricing?.display_text ?? raw.display_text
    const rawUnitLabel = pricing?.unit_label ?? raw.unit_label
    const rawPlaceholder = pricing?.price_placeholder ?? raw.price_placeholder
    if (rawDisplay !== undefined && !textOrNull(rawDisplay)) return null
    if (rawUnitLabel !== undefined && !textOrNull(rawUnitLabel)) return null
    if (rawPlaceholder !== undefined && typeof rawPlaceholder !== 'boolean') return null
    const rawSummary = typeof raw.summary_zh === 'string' ? raw.summary_zh : (typeof raw.summary === 'string' ? raw.summary : undefined)
    items.push({
      slug: raw.slug, uiSlug: toDesktopCatalogWorkflowSlug(raw.slug), status: raw.status,
      name_zh: raw.name_zh, name_en: raw.name_en,
      ...(rawSummary === undefined || rawSummary.trim() === '' ? {} : { summary: sanitizeSellerOutputText(rawSummary.trim().slice(0, MAX_TEXT)) }),
      runnable: raw.runnable,
      unit_price: raw.unit_price as number | null,
      ...(raw.trial_available === undefined ? {} : { trial_available: raw.trial_available }),
      ...(rawDisplay === undefined ? {} : { display_text: rawDisplay as string | null }),
      ...(rawUnitLabel === undefined ? {} : { unit_label: rawUnitLabel as string | null }),
      ...(rawPlaceholder === undefined ? {} : { price_placeholder: rawPlaceholder }),
      signup,
    })
  }
  return {
    authenticated: value.authenticated, account_id: value.account_id as string | null,
    product_updates: value.product_updates === undefined ? null : (value.product_updates as boolean | null),
    items,
  }
}

function parsePublicCatalog(value: unknown): DesktopStoreWorkflowCatalog | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null
  const items: DesktopStoreWorkflowCatalogWireItem[] = []
  for (const raw of value.items) {
    if (!isRecord(raw) || raw.asset_kind !== 'workflow') continue
    const slug = typeof raw.canonical_slug === 'string' && WORKFLOW_SLUG.test(raw.canonical_slug)
      ? raw.canonical_slug
      : typeof raw.slug === 'string' && WORKFLOW_SLUG.test(raw.slug) ? raw.slug : null
    if (slug === null || typeof raw.name_zh !== 'string' || typeof raw.name_en !== 'string') return null
    const pricing = isRecord(raw.pricing) ? raw.pricing : null
    const status = raw.declared_supply_state === 'runnable' ? 'listed' : 'preparing'
    const unitPrice = pricing !== null && nonNegInt(pricing.unit_price_credits) ? pricing.unit_price_credits : null
    const displayText = pricing !== null && textOrNull(pricing.display_text) ? pricing.display_text : undefined
    const unitLabel = pricing !== null && textOrNull(pricing.unit_label) ? pricing.unit_label : undefined
    const pricePlaceholder = pricing !== null && typeof pricing.price_placeholder === 'boolean' ? pricing.price_placeholder : undefined
    const trialAvailable = pricing !== null && typeof pricing.trial_available === 'boolean' ? pricing.trial_available : undefined
    const rawSummary = typeof raw.summary_zh === 'string' ? raw.summary_zh : (typeof raw.summary === 'string' ? raw.summary : undefined)
    items.push({
      slug, uiSlug: toDesktopCatalogWorkflowSlug(slug), status,
      name_zh: raw.name_zh, name_en: raw.name_en,
      ...(rawSummary === undefined || rawSummary.trim() === '' ? {} : { summary: sanitizeSellerOutputText(rawSummary.trim().slice(0, MAX_TEXT)) }),
      runnable: status === 'listed' && raw.executor_wired === true,
      unit_price: unitPrice,
      ...(trialAvailable === undefined ? {} : { trial_available: trialAvailable }),
      ...(displayText === undefined ? {} : { display_text: displayText }),
      ...(unitLabel === undefined ? {} : { unit_label: unitLabel }),
      ...(pricePlaceholder === undefined ? {} : { price_placeholder: pricePlaceholder }),
      signup: null,
    })
  }
  return { authenticated: false, account_id: null, product_updates: null, items }
}

function parseSignupReceipt(value: unknown): DesktopStoreSignupWireReceipt | null {
  if (!isRecord(value) || !text(value.workflow) || typeof value.notify !== 'boolean' || !text(value.created_at) || typeof value.created !== 'boolean') return null
  return { workflow: value.workflow, uiSlug: toDesktopCatalogWorkflowSlug(value.workflow), notify: value.notify, created_at: value.created_at, created: value.created }
}

function parseDraftExport(value: unknown): DesktopStoreDraftExport | null {
  if (!isRecord(value) || !isRecord(value.draft)) return null
  const draft = value.draft
  if (!text(draft.draft_id) || !text(draft.title) || typeof draft.body !== 'string' || !text(draft.expert_id)) return null
  if (draft.state !== 'reviewed_ready') return null
  return { draft_id: draft.draft_id, title: draft.title, body: draft.body, expert_id: draft.expert_id, state: draft.state }
}

function parseMatterBinding(value: unknown): DesktopStoreMatterBinding | null {
  if (!isRecord(value)) return null
  if (!text(value.binding_id) || !text(value.matter_ref) || !text(value.display_matter_ref)) return null
  if (!text(value.execution_context) || typeof value.re_executed !== 'boolean') return null
  if (!nonNegInt(value.additional_credits_charged)) return null
  if (typeof value.requires_independent_receiver_acceptance !== 'boolean') return null
  if (typeof value.requires_independent_recipient_acceptance !== 'boolean') return null
  if (!text(value.recipient_acceptance_state) || !text(value.bound_by_id)) return null
  if (!textOrNull(value.independent_recipient_id) || !textOrNull(value.recipient_decided_at)) return null
  if (!text(value.created_at)) return null
  return {
    binding_id: value.binding_id,
    matter_ref: value.matter_ref,
    display_matter_ref: value.display_matter_ref,
    execution_context: value.execution_context,
    re_executed: value.re_executed,
    additional_credits_charged: value.additional_credits_charged,
    requires_independent_receiver_acceptance: value.requires_independent_receiver_acceptance,
    requires_independent_recipient_acceptance: value.requires_independent_recipient_acceptance,
    recipient_acceptance_state: value.recipient_acceptance_state,
    bound_by_id: value.bound_by_id,
    independent_recipient_id: value.independent_recipient_id,
    recipient_decided_at: value.recipient_decided_at,
    created_at: value.created_at,
  }
}

function parseMatterEnvelope(body: unknown): DesktopStoreMatterEnvelope | null {
  if (!isRecord(body)) return null
  if (!text(body.run_id) || !RUN_ID.test(body.run_id)) return null
  if (!text(body.workflow) || !text(body.run_state)) return null
  if (!text(body.execution_mode) || !text(body.execution_context)) return null
  if (typeof body.auto_create_matter !== 'boolean') return null
  if (!isRecord(body.stop_and_release_audit)) return null
  let matterBinding: DesktopStoreMatterBinding | null = null
  if (body.matter_binding !== null) {
    matterBinding = parseMatterBinding(body.matter_binding)
    if (matterBinding === null) return null
  }
  if (!Array.isArray(body.bound_matters)) return null
  const boundMatters: DesktopStoreMatterBinding[] = []
  for (const raw of body.bound_matters) {
    const parsed = parseMatterBinding(raw)
    if (parsed === null) return null
    boundMatters.push(parsed)
  }
  if (body.idempotent_replay !== undefined && typeof body.idempotent_replay !== 'boolean') return null
  return {
    run_id: body.run_id,
    workflow: body.workflow,
    run_state: body.run_state,
    execution_mode: body.execution_mode,
    execution_context: body.execution_context,
    auto_create_matter: body.auto_create_matter,
    stop_and_release_audit: body.stop_and_release_audit,
    matter_binding: matterBinding,
    bound_matters: boundMatters,
    ...(body.idempotent_replay === undefined ? {} : { idempotent_replay: body.idempotent_replay }),
  }
}

export function createDesktopStoreClient(deps: DesktopStoreClientDeps): DesktopStoreClient {
  const rawBase = deps.baseUrl ?? PRODUCTION_CLOUD_COMMERCE_BASE_URL
  const loopbackOrigin = deps.isPackaged === false ? validateLoopbackHttpOrigin(rawBase) : { ok: false as const }
  const base = loopbackOrigin.ok ? loopbackOrigin.origin : normalizeCloudCommerceOrigin(rawBase)
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? DESKTOP_STORE_TIMEOUT_MS
  const negotiationHeaders = protocolNegotiationHeaders(deps.desktopVersion)
  let discoveredAccountId: string | undefined

  async function call<T>(
    path: string,
    init: { readonly method: 'GET' | 'POST'; readonly body?: unknown; readonly includeIdToken?: boolean; readonly maxBodyBytes?: number },
    parse: (body: unknown) => T | null,
    accountMode: 'none' | 'optional' | 'required',
  ): Promise<DesktopStoreResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refused('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refused('cloud-root-closed')
    if (accountMode === 'required') {
      const account = await resolveAccount()
      if ('code' in account) return refused(account.code, undefined, account.activationUrl)
      return send(path, init, parse, token, generation, account.id)
    }
    if (accountMode === 'optional') {
      const explicit = deps.billingAccountId?.()?.trim().toLowerCase() ?? null
      const optionalAccount = explicit !== null && UUID.test(explicit) ? explicit : null
      return send(path, init, parse, token, generation, optionalAccount)
    }
    return send(path, init, parse, token, generation, null)
  }

  async function send<T>(
    path: string,
    init: {
      readonly method: 'GET' | 'POST'
      readonly body?: unknown
      readonly rawBody?: Uint8Array
      readonly extraHeaders?: Readonly<Record<string, string>>
      readonly maxBodyBytes?: number
      readonly includeIdToken?: boolean
    },
    parse: (body: unknown) => T | null,
    token: string,
    generation: number,
    account: string | null,
  ): Promise<DesktopStoreResult<T>> {
    const headers: Record<string, string> = { ...negotiationHeaders, accept: 'application/json', authorization: `Bearer ${token}`, ...(init.extraHeaders ?? {}) }
    if (account !== null) headers['x-billing-account'] = account
    if (init.includeIdToken === true) {
      const rawIdToken = deps.idToken?.()?.trim() ?? null
      if (rawIdToken !== null && rawIdToken !== '') {
        headers[OIDC_ID_TOKEN_HEADER] = rawIdToken
      }
    }
    if (init.body !== undefined && init.rawBody === undefined) headers['content-type'] = 'application/json'
    let response: Response
    let raw: string | 'too-large'
    try {
      const wireBody = init.rawBody !== undefined ? init.rawBody : init.body !== undefined ? JSON.stringify(init.body) : undefined
      const signal = deps.signal === undefined ? AbortSignal.timeout(timeoutMs) : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)])
      response = await fetchImpl(`${base}${path}`, {
        method: init.method, redirect: 'manual', credentials: 'omit', headers,
        ...(wireBody === undefined ? {} : { body: wireBody as BodyInit }), signal,
      })
      raw = await readBoundedCloudBody(response, init.maxBodyBytes ?? DESKTOP_STORE_MAX_BODY_BYTES)
    } catch { return refused('cloud-unreachable') }
    if (deps.rootGeneration() !== generation) return refused('cloud-generation-stale')
    if (raw === 'too-large') return refused('cloud-response-too-large')
    const retryAfter = response.status === 429 ? parseRetryAfterSeconds(response.headers.get('retry-after'), deps.nowMs?.()) : null
    let body: unknown
    try { body = JSON.parse(raw) } catch {
      if (response.status >= 500 || response.status === 429) {
        return retryAfter === null ? refused(`store-http-${String(response.status)}`) : refused(`store-http-${String(response.status)}`, retryAfter)
      }
      return refused('cloud-response-invalid')
    }
    if (!response.ok) {
      const code = classifyDesktopHttpRefusalCode(response.status, body, { allowBareCode: false })
      const activationUrl = response.status === 403 && code === 'desktop-account-not-linked' && isRecord(body)
        ? sanitizeActivationUrl(body.activation_url ?? (isRecord(body.error) ? body.error.activation_url : undefined))
        : undefined
      return retryAfter === null ? refused(code, undefined, activationUrl) : refused(code, retryAfter, activationUrl)
    }
    const data = parse(body)
    return data === null ? refused('cloud-response-invalid') : { state: 'read', data }
  }

  async function resolveAccount(): Promise<{ readonly id: string } | { readonly code: string; readonly activationUrl?: string }> {
    const explicit = deps.billingAccountId?.()?.trim().toLowerCase() ?? null
    if (explicit !== null && explicit !== '') {
      return UUID.test(explicit) ? { id: explicit } : { code: 'cloud-request-invalid' }
    }
    if (discoveredAccountId !== undefined) return { id: discoveredAccountId }
    const result = await call('/api/desktop/store/accounts', { method: 'GET', includeIdToken: true }, parseDesktopStoreAccounts, 'none')
    if (result.state !== 'read') {
      return result.activationUrl === undefined ? { code: result.code } : { code: result.code, activationUrl: result.activationUrl }
    }
    const active = result.data.accounts.filter((account) => account.status === undefined || account.status === 'active')
    if (active.length === 0) return { code: 'store-account-unavailable' }
    if (active.length > 1) return { code: 'store-account-selection-required' }
    discoveredAccountId = active[0]!.id
    return { id: discoveredAccountId }
  }

  async function resolveTargetAccount(overrideAccountId?: string): Promise<{ readonly id: string } | { readonly code: string; readonly activationUrl?: string }> {
    const candidate = overrideAccountId ?? deps.billingAccountId?.() ?? null
    if (candidate !== null && candidate.trim() !== '') {
      const normalized = candidate.trim().toLowerCase()
      return UUID.test(normalized) ? { id: normalized } : { code: 'cloud-request-invalid' }
    }
    return resolveAccount()
  }

  async function prepareScopedTarget(overrideAccountId?: string): Promise<
    | { readonly ok: true; readonly token: string; readonly generation: number; readonly accountId: string }
    | { readonly ok: false; readonly code: string }
  > {
    const originCheck = loopbackOrigin.ok
      ? { ok: true as const, origin: loopbackOrigin.origin }
      : assertControlledStoreOrigin(base)
    if (!originCheck.ok) return { ok: false, code: originCheck.code }
    const token = deps.accessToken()
    if (token === null || token === '') return { ok: false, code: 'cloud-signed-out' }
    if (!bearerTokenAllowsDesktopStoreScope(token)) return { ok: false, code: 'desktop-token-scope-denied' }
    const generation = deps.rootGeneration()
    if (generation === null) return { ok: false, code: 'cloud-root-closed' }
    const account = await resolveTargetAccount(overrideAccountId)
    return 'code' in account ? { ok: false, code: account.code } : { ok: true, token, generation, accountId: account.id }
  }

  const parseEnvelopeRun = (body: unknown): DesktopStoreRunSummary | null => (isRecord(body) ? parseRun(body.run) : null)

  return {
    accounts: () => call('/api/desktop/store/accounts', { method: 'GET', includeIdToken: true }, parseDesktopStoreAccounts, 'none'),
    workflows: () => call('/api/desktop/store/workflows', { method: 'GET', maxBodyBytes: DESKTOP_STORE_CATALOG_MAX_BODY_BYTES }, parseWorkflowCatalog, 'optional'),
    publicCatalog: async () => {
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      let response: Response
      let raw: string | 'too-large'
      try {
        const signal = deps.signal === undefined ? AbortSignal.timeout(timeoutMs) : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)])
        response = await fetchImpl(`${base}/api/store/v1/catalog?asset_type=workflow`, {
          method: 'GET', redirect: 'manual', credentials: 'omit',
          headers: { ...negotiationHeaders, accept: 'application/json' }, signal,
        })
        raw = await readBoundedCloudBody(response, DESKTOP_STORE_CATALOG_MAX_BODY_BYTES)
      } catch { return refused('cloud-unreachable') }
      if (deps.rootGeneration() !== generation) return refused('cloud-generation-stale')
      if (raw === 'too-large') return refused('cloud-response-too-large')
      let body: unknown
      try { body = JSON.parse(raw) } catch {
        return response.status >= 500 || response.status === 429 ? refused(`store-http-${String(response.status)}`) : refused('cloud-response-invalid')
      }
      if (!response.ok) return refused(classifyDesktopHttpRefusalCode(response.status, body, { allowBareCode: false }))
      const data = parsePublicCatalog(body)
      return data === null ? refused('cloud-response-invalid') : { state: 'read', data }
    },
    catalogDetail: async (rawSlug) => {
      const canonical = canonicalizeStoreWorkflowSlug(rawSlug)
      if (!WORKFLOW_SLUG.test(canonical)) return refused('cloud-request-invalid')
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      const cached = getCachedWorkflowDetail(canonical)
      if (cached !== null) return { state: 'read', data: cached }
      let failureCode = 'cloud-response-invalid'
      const detail = await fetchWorkflowDetailSingleFlight(canonical, async () => {
        let response: Response
        let raw: string | 'too-large'
        try {
          const signal = deps.signal === undefined ? AbortSignal.timeout(timeoutMs) : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)])
          response = await fetchImpl(`${base}/api/store/v1/catalog/${encodeURIComponent(canonical)}`, {
            method: 'GET', redirect: 'manual', credentials: 'omit',
            headers: { ...negotiationHeaders, accept: 'application/json' }, signal,
          })
          raw = await readBoundedCloudBody(response, DESKTOP_STORE_MAX_BODY_BYTES)
        } catch { failureCode = 'cloud-unreachable'; return null }
        if (deps.rootGeneration() !== generation) { failureCode = 'cloud-generation-stale'; return null }
        if (raw === 'too-large') { failureCode = 'cloud-response-too-large'; return null }
        let body: unknown
        try { body = JSON.parse(raw) } catch {
          failureCode = response.status >= 500 || response.status === 429 ? `store-http-${String(response.status)}` : 'cloud-response-invalid'
          return null
        }
        if (!response.ok) {
          failureCode = classifyDesktopHttpRefusalCode(response.status, body, { allowBareCode: false })
          return null
        }
        const normalized = normalizeWorkflowDetailPayload(canonical, body)
        if (normalized === null) { failureCode = 'cloud-response-invalid'; return null }
        return normalized
      })
      if (deps.rootGeneration() !== generation) return refused('cloud-generation-stale')
      return detail === null ? refused(failureCode) : { state: 'read', data: detail }
    },
    signup: (input) => {
      const canonical = canonicalizeStoreWorkflowSlug(input.workflow)
      if (!WORKFLOW_SLUG.test(canonical)) return Promise.resolve(refused('cloud-request-invalid'))
      return call('/api/desktop/store/signups', { method: 'POST', body: { workflow: canonical, notify: input.notify ?? true } }, parseSignupReceipt, 'required')
    },
    runs: async () => {
      const listed = await call('/api/desktop/store/runs?offset=0', { method: 'GET' }, (body) => {
        if (!isRecord(body) || !Array.isArray(body.items)) return null
        const runs: DesktopStoreRunSummary[] = []
        for (const raw of body.items) {
          const run = parseRun(raw)
          if (run === null) return null
          runs.push(run)
        }
        return runs
      }, 'required')
      if (listed.state !== 'read') return listed
      const targets = new Set(
        listed.data
          .filter((r) => r.state === 'delivered' && (r.workflow === 'user-sentiment-analysis' || r.workflow === 'content-review'))
          .slice(0, MAX_DELIVERABLE_RUNS)
          .map((r) => r.run_id),
      )
      const detailed: DesktopStoreRunSummary[] = []
      for (const run of listed.data) {
        if (!targets.has(run.run_id)) { detailed.push(run); continue }
        const detail = await call(`/api/desktop/store/runs/${run.run_id}`, { method: 'GET' }, parseEnvelopeRun, 'required')
        detailed.push(detail.state === 'read' ? detail.data : run)
      }
      return { state: 'read', data: detailed }
    },
    run: (runId) => RUN_ID.test(runId)
      ? call(`/api/desktop/store/runs/${runId}`, { method: 'GET' }, parseEnvelopeRun, 'required')
      : Promise.resolve(refused('cloud-request-invalid')),
    drafts: (runId) => RUN_ID.test(runId)
      ? call(`/api/desktop/store/runs/${runId}/drafts`, { method: 'GET' }, parseDrafts, 'required')
      : Promise.resolve(refused('cloud-request-invalid')),
    act: (action) => {
      const target = actionBinding(action)
      return target === null ? Promise.resolve(refused('cloud-request-invalid')) : call(target.path, { method: 'POST', body: target.body }, target.parse, 'required')
    },
    uploadFile: async (input) => {
      const checked = validateStoreUploadFile(input)
      if (!checked.ok) return refused(checked.code)
      const token = deps.accessToken()
      if (token === null || token === '') return refused('cloud-signed-out')
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      const account = await resolveAccount()
      if ('code' in account) return refused(account.code)
      const mp = buildStoreMultipartBody(checked)
      return send('/api/desktop/store/files', { method: 'POST', rawBody: mp.body, extraHeaders: { 'content-type': mp.contentTypeHeader } }, parseUploadedStoreFile, token, generation, account.id)
    },
    uploadFiles: async (files) => {
      const batch = validateStoreUploadBatch(files)
      if (!batch.ok) return refused(batch.code)
      const token = deps.accessToken()
      if (token === null || token === '') return refused('cloud-signed-out')
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      const account = await resolveAccount()
      if ('code' in account) return refused(account.code)
      const uploaded: DesktopStoreUploadedFile[] = []
      for (const item of batch.items) {
        const mp = buildStoreMultipartBody(item)
        const outcome = await send('/api/desktop/store/files', { method: 'POST', rawBody: mp.body, extraHeaders: { 'content-type': mp.contentTypeHeader } }, parseUploadedStoreFile, token, generation, account.id)
        if (outcome.state !== 'read') return outcome
        uploaded.push(outcome.data)
      }
      return { state: 'read', data: { files: uploaded, fileIds: uploaded.map((f) => f.id) } }
    },
    getAccessPlan: async (planCode, options) => {
      if (!ACCESS_PLAN_CODE_RE.test(planCode)) return refused('cloud-request-invalid')
      const auth = await prepareScopedTarget(options?.billingAccountId)
      if (!auth.ok) return refused(auth.code)
      const rawOutcome = await send(`/api/desktop/store/access-plans/${planCode}`, { method: 'GET' }, (b) => (isRecord(b) ? b : null), auth.token, auth.generation, auth.accountId)
      if (rawOutcome.state !== 'read') return rawOutcome
      const now = options?.nowMs ?? deps.nowMs?.()
      return verifyAndParsePulledAccessPlan(rawOutcome.data, { requestedPlanCode: planCode, expectedAccountId: auth.accountId, ...(now === undefined ? {} : { nowMs: now }) })
    },
    getAccessPlanArtifact: async (planCode, slug, options) => {
      if (!ACCESS_PLAN_CODE_RE.test(planCode) || !ACCESS_PLAN_ARTIFACT_SLUG_RE.test(slug)) return refused('cloud-request-invalid')
      const auth = await prepareScopedTarget(options?.billingAccountId)
      if (!auth.ok) return refused(auth.code)
      return send(
        `/api/desktop/store/access-plans/${planCode}/artifacts/${encodeURIComponent(slug)}`,
        { method: 'GET', maxBodyBytes: DESKTOP_STORE_MAX_ARTIFACT_BYTES },
        (body) => parseAccessPlanArtifactResponse(planCode, body),
        auth.token, auth.generation, auth.accountId,
      )
    },
    reportAccessPlanReceipt: async (planCode, receipt, options) => {
      if (!ACCESS_PLAN_CODE_RE.test(planCode)) return refused('cloud-request-invalid')
      const validated = validateAccessReceiptReportRequest(receipt)
      if (validated === null) return refused('cloud-request-invalid')
      const auth = await prepareScopedTarget(options?.billingAccountId)
      if (!auth.ok) return refused(auth.code)
      const outcome = await send(
        `/api/desktop/store/access-plans/${planCode}/receipt`,
        { method: 'POST', body: validated, extraHeaders: { 'idempotency-key': validated.idempotency_key } },
        parseDesktopAccessReceiptReportResponse, auth.token, auth.generation, auth.accountId,
      )
      return outcome.state === 'read' && outcome.data.plan_code !== planCode ? refused('cloud-response-invalid') : outcome
    },
    bindMatter: (runId, matterRef, clientRequestId) => {
      if (!RUN_ID.test(runId) || typeof matterRef !== 'string') return Promise.resolve(refused('cloud-request-invalid'))
      const normalizedRef = matterRef.trim()
      if (!DESKTOP_STORE_MATTER_REF_RE.test(normalizedRef)) return Promise.resolve(refused('INVALID_MATTER_REF'))
      if (clientRequestId !== undefined && !UUID.test(clientRequestId)) return Promise.resolve(refused('cloud-request-invalid'))
      return call(
        `/api/desktop/store/runs/${runId}/bind-matter`,
        {
          method: 'POST',
          body: {
            matter_ref: normalizedRef,
            ...(clientRequestId === undefined ? {} : { client_request_id: clientRequestId }),
          },
        },
        parseMatterEnvelope,
        'required',
      )
    },
    confirmMatterReceipt: (runId, decision = 'accept', clientRequestId) => {
      if (!RUN_ID.test(runId)) return Promise.resolve(refused('cloud-request-invalid'))
      if (decision !== 'accept' && decision !== 'reject') return Promise.resolve(refused('cloud-request-invalid'))
      if (clientRequestId !== undefined && !UUID.test(clientRequestId)) return Promise.resolve(refused('cloud-request-invalid'))
      return call(
        `/api/desktop/store/runs/${runId}/confirm-matter-receipt`,
        {
          method: 'POST',
          body: {
            decision,
            ...(clientRequestId === undefined ? {} : { client_request_id: clientRequestId }),
          },
        },
        parseMatterEnvelope,
        'required',
      )
    },
  }
}

/** Build wire JSON strictly within `Sage-2.0/backend/store_web.py:128-134` allowed payload keys. */
function buildQuoteWirePayload(action: CloudCommerceStoreQuoteAction): Record<string, unknown> | null {
  const workflow = canonicalizeStoreWorkflowSlug(action.workflow ?? 'user-sentiment-analysis')
  if (!WORKFLOW_SLUG.test(workflow)) return null
  const wire: Record<string, unknown> = { workflow, lang: action.lang === 'en' ? 'en' : 'zh' }
  if (action.productRef !== undefined) {
    const ref = action.productRef.trim()
    if (ref === '' || ref.length > 512) return null
    wire.product_ref = ref
  } else if (workflow === 'user-sentiment-analysis' || workflow === 'voc-nps-estimation') {
    return null
  }
  if (action.days !== undefined) {
    if (action.days !== 30 && action.days !== 90) return null
    wire[workflow === 'data-collect' ? 'days' : 'review_window_days'] = action.days
  }
  if (action.category !== undefined) {
    const category = action.category.trim()
    if (category === '' || category.length > 120) return null
    wire.category = category
  }
  if (action.fileIds !== undefined) {
    if (action.fileIds.length === 0 || action.fileIds.length > MAX_UNITS) return null
    wire.file_ids = action.fileIds.map((id) => id.trim())
  }
  if (action.diagnosisInput !== undefined) {
    if (!isRecord(action.diagnosisInput)) return null
    wire.diagnosis_input = action.diagnosisInput
  }
  if (action.maxRecords !== undefined) {
    if (!Number.isSafeInteger(action.maxRecords) || action.maxRecords < 1 || action.maxRecords > 500) return null
    wire.max_records = action.maxRecords
  }
  if (action.query !== undefined) {
    const query = action.query.trim()
    if (query === '' || query.length > 200) return null
    wire.query = query
  }
  if (action.platform !== undefined) {
    const platform = action.platform.trim()
    if (platform === '' || platform.length > 40) return null
    wire.platform = platform
  }
  if (action.categoryScope !== undefined) {
    const categoryScope = action.categoryScope.trim()
    if (categoryScope === '' || categoryScope.length > 200) return null
    wire.category_scope = categoryScope
  }
  if (action.competitorRefs !== undefined) {
    if (action.competitorRefs.length > 5) return null
    wire.competitor_refs = action.competitorRefs.map((ref) => ref.trim())
  }
  if (action.inputs !== undefined) {
    if (!isRecord(action.inputs)) return null
    wire.inputs = action.inputs
  }
  return wire
}

/** A typed action never carries a URL, token or account selector; account stays in main memory. */
function actionBinding(action: DesktopStoreAction): { readonly path: string; readonly body: unknown; readonly parse: (body: unknown) => unknown } | null {
  if (action.action === 'store-estimate') {
    if (action.productRef.trim() === '' || action.productRef.length > 512) return null
    return { path: '/api/desktop/store/sentiment/estimate', body: { product_ref: action.productRef.trim(), review_window_days: action.days }, parse: (b) => (isRecord(b) ? parseEstimate(b.estimate) : null) }
  }
  if (action.action === 'store-quote') {
    const wire = buildQuoteWirePayload(action)
    return wire === null ? null : { path: '/api/desktop/store/quotes', body: wire, parse: (b) => (isRecord(b) ? parseQuote(b.quote) : null) }
  }
  if (action.action === 'store-start') {
    return QUOTE_ID.test(action.quoteId) ? { path: '/api/desktop/store/runs', body: { quote_id: action.quoteId }, parse: (b) => (isRecord(b) ? parseRun(b.run) : null) } : null
  }
  if (action.action === 'store-cancel') {
    return RUN_ID.test(action.runId) ? { path: `/api/desktop/store/runs/${action.runId}/cancel`, body: {}, parse: (b) => (isRecord(b) ? parseRun(b.run) : null) } : null
  }
  if (action.action === 'store-accept') {
    return RUN_ID.test(action.runId) ? { path: `/api/desktop/store/runs/${action.runId}/accept`, body: {}, parse: (b) => (isRecord(b) ? parseRun(b.run) : null) } : null
  }
  if (action.action === 'store-appeal') {
    const reason = action.reason.trim()
    if (!RUN_ID.test(action.runId) || reason === '' || reason.length > STORE_APPEAL_MAX_REASON_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(reason)) return null
    let item: string | undefined
    if (action.item !== undefined) {
      const trimmedItem = action.item.trim()
      if (trimmedItem.length > STORE_APPEAL_MAX_ITEM_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(trimmedItem)) return null
      if (trimmedItem !== '') item = trimmedItem
    }
    let units: readonly string[] | undefined
    if (action.units !== undefined) {
      if (action.units.length === 0 || action.units.length > MAX_UNITS) return null
      if (action.units.some((u) => typeof u !== 'string' || u.trim() === '' || u.trim().length > 120)) return null
      units = action.units.map((u) => u.trim())
    }
    return {
      path: `/api/desktop/store/runs/${action.runId}/appeal`,
      body: { reason, ...(item === undefined ? {} : { item }), ...(units === undefined ? {} : { units }) },
      parse: (b) => (isRecord(b) ? parseRun(b.run) : null),
    }
  }
  if (action.action === 'store-appeal-supplement') {
    const note = action.note.trim()
    if (!RUN_ID.test(action.runId) || note.length > STORE_APPEAL_MAX_REASON_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(note)) return null
    const fileIds = action.fileIds?.map((id) => id.trim())
    if (fileIds !== undefined && (fileIds.length === 0 || fileIds.length > 5 || fileIds.some((id) => !UUID.test(id)))) return null
    if (note === '' && fileIds === undefined) return null
    return {
      path: `/api/desktop/store/runs/${action.runId}/materials`,
      body: { note, ...(fileIds === undefined ? {} : { file_ids: fileIds }) },
      parse: (b) => (isRecord(b) ? parseRun(b.run) : null),
    }
  }
  if (action.action === 'store-retry') {
    if (!RUN_ID.test(action.runId)) return null
    if (action.lang !== undefined && action.lang !== 'zh' && action.lang !== 'en') return null
    return {
      path: `/api/desktop/store/runs/${action.runId}/retry`,
      body: action.lang === undefined ? {} : { lang: action.lang },
      parse: (b) => (isRecord(b) ? parseQuote(b.quote) : null),
    }
  }
  if (!UUID.test(action.draftId)) return null
  return { path: `/api/desktop/store/drafts/${action.draftId}/${action.format}`, body: {}, parse: parseDraftExport }
}
