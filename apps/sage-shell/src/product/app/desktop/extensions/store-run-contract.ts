/**
 * T-W4-02 & Wave F3 (TKT-F3-02 / TKT-F3-03): Store presentation & wire parsing contract.
 *
 * Pure parsing and wording only. The panel never invents an estimate, a sample
 * count, a charge or an appeal window: every fact comes from the main process,
 * and an unreadable field renders as an explicit unavailable state.
 */

import { isNonEmptyString, isRecord, isSafeCount } from '../../../../base/record.js'
import {
  normalizeQuoteBlockReason,
  type BillingAccountEntry,
  type QuoteBlockReason,
} from '../../../../domain/billing-account-state.js'

export const STORE_APPEAL_REASON_MAX_LENGTH = 1000
export const STORE_IMAGE_MAX_BATCH = 20
export const STORE_IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const SYNTHETIC_BENCHMARK_ASIN = 'SYN0000101' as const
export const SYNTHETIC_BENCHMARK_PRODUCT_URL = 'https://www.amazon.com/dp/SYN0000101' as const
export const DRAFT_LOCKED_TOOLTIP = '等待律衡合规复核通过后解锁复制与导出' as const

export const STORE_APPEAL_ISSUE_CATEGORIES = [
  '判定偏差',
  '依据引用错误',
  '识别遗漏',
  '计费争议',
  '其他',
] as const

export type StoreAppealIssueCategory = (typeof STORE_APPEAL_ISSUE_CATEGORIES)[number]

export const CONTENT_REVIEW_CATEGORIES = [
  '吸奶器',
  '婴幼儿',
  '家纺',
  '家居',
  '喂养',
  '服纺',
  '护肤',
  '孕产',
  '快消',
] as const

const UI_TO_BACKEND_WORKFLOW: Readonly<Record<string, string>> = {
  'industrial-content-audit': 'content-review',
  'industrial-content-review': 'content-review',
  'product-storyboard': 'storyboard',
  'external-data-collection': 'data-collect',
  'viral-video-replication': 'viral-remake',
}

const BACKEND_TO_UI_WORKFLOW: Readonly<Record<string, string>> = {
  'content-review': 'industrial-content-audit',
  'industrial-content-review': 'industrial-content-audit',
  storyboard: 'product-storyboard',
  'data-collect': 'external-data-collection',
  'viral-remake': 'viral-video-replication',
}

export function canonicalStoreWorkflowSlug(slug: string): string {
  const trimmed = slug.trim()
  return Object.hasOwn(UI_TO_BACKEND_WORKFLOW, trimmed) ? UI_TO_BACKEND_WORKFLOW[trimmed]! : trimmed
}

export function desktopUiWorkflowSlug(slug: string): string {
  const trimmed = slug.trim()
  return Object.hasOwn(BACKEND_TO_UI_WORKFLOW, trimmed) ? BACKEND_TO_UI_WORKFLOW[trimmed]! : trimmed
}

export function isContentReviewWorkflow(slug: string): boolean {
  return canonicalStoreWorkflowSlug(slug) === 'content-review'
}

export function isSentimentWorkflow(slug: string): boolean {
  return canonicalStoreWorkflowSlug(slug) === 'user-sentiment-analysis'
}

export type StoreSampleTier = 'ok' | 'low' | 'insufficient'

export type StoreEstimate =
  | { readonly state: 'ok'; readonly estimatedReviews: number; readonly tier: StoreSampleTier; readonly suggest90Days: boolean }
  | { readonly state: 'unavailable' | 'unknown' }

export type StoreDeliverableKind = 'report' | 'reviews' | 'topics' | 'audit_xlsx'

export interface StoreQuoteFundingView {
  readonly scope: 'account' | 'business_member' | 'business_shared'
  readonly available: number | null
  readonly seat: number | null
  readonly shared: number | null
  readonly capUsed: number | null
  readonly capLimit: number | null
  readonly capReached: boolean
  readonly seatless: boolean
}

export interface StoreQuoteFormInput {
  readonly workflow?: string
  readonly productRef?: string
  readonly days?: 30 | 90
  readonly category?: string
  readonly fileIds?: readonly string[]
  readonly imageCount?: number
  readonly estimatedReviews?: number
  readonly diagnosisInput?: Readonly<Record<string, unknown>>
  readonly lang?: 'zh' | 'en'
  readonly maxRecords?: number
  readonly query?: string
  readonly platform?: string
  readonly categoryScope?: string
  readonly competitorRefs?: readonly string[]
}

export interface StoreQuoteView {
  readonly quoteId: string
  readonly workflow: string
  readonly summary: string
  readonly unitPrice: number
  readonly maxCredits: number
  readonly beta: boolean
  readonly blocked: boolean
  readonly blockReason?: QuoteBlockReason | string | null
  readonly quoteBlockReason?: QuoteBlockReason | null
  readonly category?: string
  readonly units?: number
  readonly trialUnits?: number
  readonly paidUnits?: number
  readonly listMax?: number
  readonly estimatedCredits?: number
  readonly expiresAt?: string | null
  readonly expired?: boolean
  readonly needsConfirm?: boolean
  readonly confirmUrl?: string | null
  readonly funding?: StoreQuoteFundingView | null
}

export interface StoreDeliverableView {
  readonly kind: StoreDeliverableKind
  readonly filename: string
  readonly size: number
  readonly url: string | null
}

export type StoreRunState = 'queued' | 'running' | 'delivered' | 'failed' | 'cancelled'

export type StoreAppealStatus = 'appealing' | 'appeal_approved' | 'appeal_rejected'

export interface StoreAppealView {
  readonly number: string
  readonly state: 'open' | 'decided'
  readonly status: StoreAppealStatus
  readonly units: readonly string[]
  readonly item: string
  readonly reason: string
  readonly createdAt: string | null
  readonly decisions: Readonly<Record<string, 'upheld' | 'rejected'>> | null
  readonly decisionReason: string
  readonly decidedAt: string | null
  readonly refundCredits: number
}

export interface StoreRunUnitSummaryView {
  readonly total: number
  readonly delivered: number
  readonly reviewed: number
  readonly cancelled: number
  readonly failed: number
}

export interface StoreReviewItemLocationView {
  readonly kind: 'text_span' | 'image_region' | 'unknown'
  readonly quote: string
  readonly region: string
  readonly filePath: string
  readonly startLine: number | null
  readonly endLine: number | null
  readonly revisionId: string
}

export interface StoreReviewItemView {
  readonly itemNo: string
  readonly category: string
  readonly categoryLabelZh: string
  readonly verdict: 'not_compliant' | 'cannot_judge' | 'compliant'
  readonly ruleCode: string
  readonly explanationZh: string
  readonly suggestionZh: string
  readonly location: StoreReviewItemLocationView
}

export interface StoreRunUnitRowView {
  readonly position: number
  readonly unitId: string
  readonly filename: string
  readonly state: string
  readonly reason: string
  readonly billable: boolean
  readonly free: boolean
  readonly verdictBadge: 'not_compliant' | 'cannot_judge' | 'compliant' | 'in_progress'
  readonly counts: { readonly notCompliant: number; readonly cannotJudge: number }
  readonly items: readonly StoreReviewItemView[]
  readonly inputUrl: string | null
  readonly annotationUrl: string | null
}

export interface StoreWorkspaceMaterializedFileView {
  readonly artifactId: string
  readonly kind: string
  readonly filename: string
  readonly relativePath: string
  readonly size: number
  readonly sha256: string
}

export interface StoreOccurrenceRefInput {
  readonly filePath: string
  readonly revisionId: string
  readonly startLine: number
  readonly endLine: number
  readonly exactQuote: string
}

export interface StoreOccurrenceReplacementView {
  readonly draftId: string
  readonly runId: string
  readonly proposalId: string
  readonly filePath: string
  readonly basedRevisionId: string
  readonly newRevisionId: string | null
  readonly status: 'awaiting_revision_receipt' | 'confirmed'
}

export interface StoreRunView {
  readonly runId: string
  readonly workflow?: string
  readonly workflowNameZh?: string
  readonly state: StoreRunState
  readonly sampleSize: number | null
  readonly sampleTier: StoreSampleTier | null
  readonly failureCode: string
  readonly charged: number
  readonly beta: boolean
  readonly appealDeadline: string | null
  readonly deliverables: readonly StoreDeliverableView[]
  readonly progress?: { readonly done: number; readonly total: number } | null
  readonly units?: number
  readonly trialUnits?: number
  readonly unitPrice?: number
  readonly reserved?: number
  readonly maxCredits?: number
  readonly listCharge?: number
  readonly refunded?: number
  readonly releasedCredits?: number
  readonly billableUnits?: number
  readonly freeUnits?: number
  readonly deliveredUnits?: number
  readonly cancelRequested?: boolean
  readonly acceptedAt?: string | null
  readonly canCancel?: boolean
  readonly canAccept?: boolean
  readonly canAppeal?: boolean
  readonly unitRowsSummary?: StoreRunUnitSummaryView | null
  readonly unitRows?: readonly StoreRunUnitRowView[]
  readonly summaryCsv?: { readonly zh: string | null; readonly en: string | null } | null
  readonly workspaceFiles?: readonly StoreWorkspaceMaterializedFileView[]
  readonly appeal?: StoreAppealView | null
  readonly appealStatus?: StoreAppealStatus | null
}

export interface StoreSignupReceiptView {
  readonly workflow: string
  readonly uiSlug: string
  readonly registered: boolean
  readonly notify: boolean
  readonly createdAt: string
  readonly syncState: 'synced' | 'queued_local'
  readonly receiptText: string
}

export interface StoreDynamicWorkflowEntry {
  readonly slug: string
  readonly uiSlug: string
  readonly status: 'listed' | 'preparing'
  readonly nameZh: string
  readonly nameEn: string
  readonly runnable: boolean
  readonly unitPrice: number | null
  readonly trialAvailable?: boolean
  readonly signup: StoreSignupReceiptView | null
}

export interface StoreCatalogSnapshotView {
  readonly cacheState: 'live' | 'stale'
  readonly authenticated: boolean
  readonly accountId: string | null
  readonly productUpdates: boolean | null
  readonly lastSyncedAt: string | null
  readonly errorCode: string | null
  readonly items: readonly StoreDynamicWorkflowEntry[]
}

export const DELIVERABLE_LABELS: Readonly<Record<StoreDeliverableKind, string>> = {
  report: '情绪与主题报告',
  reviews: '评论明细 CSV',
  topics: '主题编码表 CSV',
  audit_xlsx: 'Excel 审核汇总表',
}

const REVIEW_CATEGORY_ZH: Readonly<Record<string, string>> = {
  legal: '法务合规',
  wording: '措辞',
  platform: '平台规则',
  design: '设计常识',
  na_culture: '北美文化',
}

export const EXPERT_HANDOFFS = [
  { insight: '选品机会', expertId: 'AGT-022', expertName: '觅位' },
  { insight: '品牌叙事', expertId: 'AGT-030', expertName: '叙事' },
  { insight: '竞品对照', expertId: 'AGT-039', expertName: '同行' },
  { insight: '评论回声', expertId: 'AGT-038', expertName: '回声' },
  { insight: '市场方向', expertId: 'AGT-021', expertName: '北辰' },
] as const

function isTier(value: unknown): value is StoreSampleTier {
  return value === 'ok' || value === 'low' || value === 'insufficient'
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/u.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
  }
  return null
}

function parseFunding(input: unknown): StoreQuoteFundingView | null {
  if (!isRecord(input)) return null
  const scope = input.scope === 'business_shared' || input.scope === 'business_member' ? input.scope : 'account'
  const available = parseNonNegativeNumber(input.available)
  const seat = parseNonNegativeNumber(input.seat)
  const shared = parseNonNegativeNumber(input.shared)
  const cap = isRecord(input.cap) ? input.cap : null
  const capUsed = cap === null ? null : parseNonNegativeNumber(cap.used)
  const capLimit = cap === null ? null : parseNonNegativeNumber(cap.limit)
  const capReached = cap !== null && cap.reached === true
  return {
    scope,
    available,
    seat,
    shared,
    capUsed,
    capLimit,
    capReached,
    seatless: input.seatless === true,
  }
}

export function parseQuote(input: unknown): StoreQuoteView | null {
  if (!isRecord(input)) return null
  const { quote_id: quoteId, workflow, summary, unit_price: unitPrice, max_credits: maxCredits, beta } = input
  if (!isNonEmptyString(quoteId) || typeof workflow !== 'string' || typeof summary !== 'string') return null
  if (typeof unitPrice !== 'number' || typeof maxCredits !== 'number' || typeof beta !== 'boolean') return null
  const rawBlocked = input.blocked
  const blocked = rawBlocked === true || (typeof rawBlocked === 'string' && rawBlocked !== '')
  const rawBlockReason = isNonEmptyString(input.quoteBlockReason)
    ? input.quoteBlockReason
    : isNonEmptyString(input.block_reason)
      ? input.block_reason
      : typeof rawBlocked === 'string' && rawBlocked !== ''
        ? rawBlocked
        : null
  const normalizedReason = rawBlockReason === null ? null : normalizeQuoteBlockReason(rawBlockReason)
  const funding = parseFunding(input.funding)
  return {
    quoteId,
    workflow,
    summary,
    unitPrice,
    maxCredits,
    beta,
    blocked,
    ...(rawBlockReason !== null ? { blockReason: normalizedReason ?? rawBlockReason } : {}),
    quoteBlockReason: normalizedReason,
    ...(typeof input.category === 'string' && input.category !== '' ? { category: input.category } : {}),
    ...(isSafeCount(input.units) ? { units: input.units } : {}),
    ...(isSafeCount(input.trial_units) ? { trialUnits: input.trial_units } : {}),
    ...(isSafeCount(input.paid_units) ? { paidUnits: input.paid_units } : {}),
    ...(typeof input.list_max === 'number' && input.list_max >= 0 ? { listMax: input.list_max } : {}),
    ...(typeof input.estimated_credits === 'number' && input.estimated_credits >= 0 ? { estimatedCredits: input.estimated_credits } : {}),
    ...(typeof input.expires_at === 'string' && input.expires_at !== '' ? { expiresAt: input.expires_at } : {}),
    ...(typeof input.expired === 'boolean' ? { expired: input.expired } : {}),
    ...(typeof input.needs_confirm === 'boolean' ? { needsConfirm: input.needs_confirm } : {}),
    ...(typeof input.confirm_url === 'string' && input.confirm_url !== '' ? { confirmUrl: input.confirm_url } : {}),
    ...(funding !== null ? { funding } : {}),
  }
}

export function resolveEffectiveQuoteBlockReason(
  quote: StoreQuoteView,
  activeAccount?: BillingAccountEntry | null,
): QuoteBlockReason | null {
  if (!quote.blocked || quote.beta) return null
  const explicit = quote.quoteBlockReason ?? normalizeQuoteBlockReason(quote.blockReason)
  if (explicit !== null && explicit !== 'personal_balance_insufficient') return explicit
  const funding = quote.funding
  if (funding?.capReached === true) return 'member_shared_cap_reached'
  if (funding?.seatless === true) return 'enterprise_no_shared_seat'
  if (funding?.scope === 'business_member') return 'member_enterprise_balance_insufficient'
  if (funding?.scope === 'business_shared') return 'admin_enterprise_balance_insufficient'
  if (activeAccount?.kind === 'enterprise') {
    return activeAccount.role === 'member'
      ? 'member_enterprise_balance_insufficient'
      : 'admin_enterprise_balance_insufficient'
  }
  return explicit ?? 'personal_balance_insufficient'
}

export function parseEstimate(input: unknown): StoreEstimate {
  if (!isRecord(input)) return { state: 'unavailable' }
  if (input.state === 'unavailable' || input.state === 'unknown') return { state: input.state }
  if (input.state !== 'ok') return { state: 'unavailable' }
  const count = input.estimated_reviews
  if (!isSafeCount(count)) return { state: 'unavailable' }
  if (!isTier(input.tier)) return { state: 'unavailable' }
  return { state: 'ok', estimatedReviews: count, tier: input.tier, suggest90Days: input.suggest_90_days === true }
}

export function parseDeliverable(input: unknown): StoreDeliverableView | null {
  if (!isRecord(input)) return null
  const kind = input.kind
  if (kind !== 'report' && kind !== 'reviews' && kind !== 'topics' && kind !== 'audit_xlsx') return null
  if (!isNonEmptyString(input.filename)) return null
  if (!isSafeCount(input.size)) return null
  const url = isNonEmptyString(input.url) ? input.url : null
  return { kind, filename: input.filename, size: input.size, url }
}

export function validateSelectedImageHeader(
  filename: string,
  size: number,
  headerBytes: Uint8Array,
): { readonly ok: true; readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } | { readonly ok: false; readonly message: string } {
  const lower = filename.trim().toLowerCase()
  const extMime = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
      ? 'image/jpeg'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : null
  if (extMime === null) return { ok: false, message: `「${filename}」格式不支持，仅支持 PNG、JPG、WEBP 图片。` }
  if (size <= 0) return { ok: false, message: `「${filename}」是空文件。` }
  if (size > STORE_IMAGE_MAX_BYTES) return { ok: false, message: `「${filename}」超过 20 MB 单文件大小上限。` }
  const isPng = headerBytes.byteLength >= 8
    && headerBytes[0] === 0x89 && headerBytes[1] === 0x50 && headerBytes[2] === 0x4e && headerBytes[3] === 0x47
    && headerBytes[4] === 0x0d && headerBytes[5] === 0x0a && headerBytes[6] === 0x1a && headerBytes[7] === 0x0a
  const isJpeg = headerBytes.byteLength >= 3
    && headerBytes[0] === 0xff && headerBytes[1] === 0xd8 && headerBytes[2] === 0xff
  const isWebp = headerBytes.byteLength >= 12
    && headerBytes[0] === 0x52 && headerBytes[1] === 0x49 && headerBytes[2] === 0x46 && headerBytes[3] === 0x46
    && headerBytes[8] === 0x57 && headerBytes[9] === 0x45 && headerBytes[10] === 0x42 && headerBytes[11] === 0x50
  const magicMime = isPng ? 'image/png' : isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : null
  if (magicMime === null || magicMime !== extMime) {
    return { ok: false, message: `「${filename}」文件头与图片扩展名不一致或已损坏。` }
  }
  return { ok: true, mimeType: magicMime }
}

function isAppealStatus(value: unknown): value is StoreAppealStatus {
  return value === 'appealing' || value === 'appeal_approved' || value === 'appeal_rejected'
}

function parseAppeal(input: unknown, fallbackStatus: StoreAppealStatus | null): StoreAppealView | null {
  if (!isRecord(input)) return null
  const state = input.state === 'decided' ? 'decided' : input.state === 'open' ? 'open' : null
  if (state === null) return null
  const number = isNonEmptyString(input.number) ? input.number : 'A-PENDING'
  const units = Array.isArray(input.units)
    ? input.units.filter((u): u is string => typeof u === 'string' && u !== '')
    : []
  const item = typeof input.item === 'string' ? input.item : ''
  const reason = typeof input.reason === 'string' ? input.reason : ''
  const createdAt = isNonEmptyString(input.created_at) ? input.created_at : null
  const decidedAt = isNonEmptyString(input.decided_at) ? input.decided_at : null
  const decisionReason = typeof input.decision_reason === 'string' ? input.decision_reason : ''
  const refundCredits = isSafeCount(input.refund_credits) ? input.refund_credits : 0
  let decisions: Readonly<Record<string, 'upheld' | 'rejected'>> | null = null
  let hasUpheld = false
  if (isRecord(input.decisions)) {
    const map: Record<string, 'upheld' | 'rejected'> = {}
    for (const [k, v] of Object.entries(input.decisions)) {
      if (v === 'upheld' || v === 'rejected') {
        map[k] = v
        if (v === 'upheld') hasUpheld = true
      }
    }
    decisions = map
  }
  const status: StoreAppealStatus = fallbackStatus
    ?? (state === 'open'
      ? 'appealing'
      : refundCredits > 0 || hasUpheld
        ? 'appeal_approved'
        : 'appeal_rejected')
  return {
    number,
    state,
    status,
    units,
    item,
    reason,
    createdAt,
    decisions,
    decisionReason,
    decidedAt,
    refundCredits,
  }
}

function parseUnitSummary(input: unknown, rawUnitRows: unknown): StoreRunUnitSummaryView | null {
  if (isRecord(input) && isSafeCount(input.total) && isSafeCount(input.delivered)) {
    return {
      total: input.total,
      delivered: input.delivered,
      reviewed: isSafeCount(input.reviewed) ? input.reviewed : input.delivered,
      cancelled: isSafeCount(input.cancelled) ? input.cancelled : 0,
      failed: isSafeCount(input.failed) ? input.failed : 0,
    }
  }
  if (!Array.isArray(rawUnitRows)) return null
  let total = 0
  let delivered = 0
  let reviewed = 0
  let cancelled = 0
  let failed = 0
  for (const row of rawUnitRows) {
    if (!isRecord(row)) continue
    total += 1
    if (row.state === 'reviewed') {
      reviewed += 1
      delivered += 1
    } else if (row.state === 'no_content') {
      delivered += 1
    } else if (row.state === 'cancelled') {
      cancelled += 1
    } else if (row.state === 'failed' || row.state === 'rejected') {
      failed += 1
    }
  }
  return { total, delivered, reviewed, cancelled, failed }
}

function localizedText(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (isRecord(raw)) return typeof raw.zh === 'string' ? raw.zh : (typeof raw.en === 'string' ? raw.en : '')
  return ''
}

function parseUnitRowsView(rawUnitRows: unknown): readonly StoreRunUnitRowView[] | undefined {
  if (!Array.isArray(rawUnitRows)) return undefined
  const out: StoreRunUnitRowView[] = []
  for (let idx = 0; idx < rawUnitRows.length; idx += 1) {
    const row = rawUnitRows[idx]
    if (!isRecord(row) || typeof row.state !== 'string') continue
    const position = isSafeCount(row.position) && row.position >= 1 ? row.position : idx + 1
    const unitId = isNonEmptyString(row.unit_id) ? row.unit_id : String(position)
    const filename = isNonEmptyString(row.filename) ? row.filename : `image-${String(position)}.png`
    const billable = row.billable === undefined
      ? row.state !== 'no_content' && row.state !== 'failed' && row.state !== 'rejected'
      : row.billable === true
    const free = row.free === true
    const items: StoreReviewItemView[] = []
    if (Array.isArray(row.items)) {
      for (let j = 0; j < row.items.length; j += 1) {
        const it = row.items[j]
        if (!isRecord(it)) continue
        const verdict = it.verdict === 'not_compliant' || it.verdict === 'cannot_judge' || it.verdict === 'compliant'
          ? it.verdict
          : 'cannot_judge'
        const category = typeof it.category === 'string' ? it.category : 'platform'
        const ruleCode = isNonEmptyString(it.rule_code)
          ? it.rule_code
          : isRecord(it.rule_ref)
            ? (isNonEmptyString(it.rule_ref.control_code) ? it.rule_ref.control_code : (isNonEmptyString(it.rule_ref.rule_key) ? it.rule_ref.rule_key : ''))
            : ''
        const explanationZh = isNonEmptyString(it.explanation_zh) ? it.explanation_zh : localizedText(it.explanation)
        const suggestionZh = isNonEmptyString(it.suggestion_zh) ? it.suggestion_zh : localizedText(it.suggestion)
        const loc = isRecord(it.location) ? it.location : null
        const locKind = loc?.kind === 'text_span' || loc?.kind === 'image_region' ? loc.kind : 'unknown'
        const startLine = loc !== null && isSafeCount(loc.start_line) && loc.start_line >= 1 ? loc.start_line : null
        const endLine = loc !== null && isSafeCount(loc.end_line) && loc.end_line >= 1 ? loc.end_line : startLine
        items.push({
          itemNo: typeof it.item_no === 'string' || typeof it.item_no === 'number' ? String(it.item_no) : String(j + 1),
          category,
          categoryLabelZh: REVIEW_CATEGORY_ZH[category] ?? category,
          verdict,
          ruleCode,
          explanationZh,
          suggestionZh,
          location: {
            kind: locKind,
            quote: loc !== null && typeof loc.quote === 'string' ? loc.quote : '',
            region: loc !== null && typeof loc.region === 'string' ? loc.region : '',
            filePath: loc !== null && typeof loc.file_path === 'string' ? loc.file_path : '',
            startLine,
            endLine,
            revisionId: loc !== null && typeof loc.revision_id === 'string' ? loc.revision_id : '',
          },
        })
      }
    }
    const countsObj = isRecord(row.counts) ? row.counts : null
    const notCompliant = countsObj !== null && isSafeCount(countsObj.not_compliant)
      ? countsObj.not_compliant
      : items.filter((i) => i.verdict === 'not_compliant').length
    const cannotJudge = countsObj !== null && isSafeCount(countsObj.cannot_judge)
      ? countsObj.cannot_judge
      : items.filter((i) => i.verdict === 'cannot_judge').length
    const verdictBadge: StoreRunUnitRowView['verdictBadge'] = (row.state === 'queued' || row.state === 'reviewing' || row.state === 'pending')
      ? 'in_progress'
      : notCompliant > 0
        ? 'not_compliant'
        : (!billable || row.state === 'no_content' || cannotJudge > 0)
          ? 'cannot_judge'
          : 'compliant'
    out.push({
      position,
      unitId,
      filename,
      state: row.state,
      reason: typeof row.reason === 'string' ? row.reason : '',
      billable,
      free,
      verdictBadge,
      counts: { notCompliant, cannotJudge },
      items,
      inputUrl: isNonEmptyString(row.input_url) ? row.input_url : null,
      annotationUrl: isNonEmptyString(row.annotation_url) ? row.annotation_url : null,
    })
  }
  return out
}

function parseWorkspaceFiles(raw: unknown): readonly StoreWorkspaceMaterializedFileView[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: StoreWorkspaceMaterializedFileView[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !isNonEmptyString(entry.filename) || !isNonEmptyString(entry.relative_path)) continue
    out.push({
      artifactId: isNonEmptyString(entry.artifact_id) ? entry.artifact_id : `store-file-${entry.filename}`,
      kind: isNonEmptyString(entry.kind) ? entry.kind : 'report',
      filename: entry.filename,
      relativePath: entry.relative_path,
      size: isSafeCount(entry.size) ? entry.size : 0,
      sha256: isNonEmptyString(entry.sha256) ? entry.sha256 : '',
    })
  }
  return out
}
export function parseRun(input: unknown): StoreRunView | null {
  if (!isRecord(input)) return null
  const state = input.state
  if (state !== 'queued' && state !== 'running' && state !== 'delivered' && state !== 'failed' && state !== 'cancelled') return null
  if (!isNonEmptyString(input.run_id)) return null
  const sampleSize = isSafeCount(input.sample_size) ? input.sample_size : null
  const sampleTier = isTier(input.sample_tier) ? input.sample_tier : null
  if (!Array.isArray(input.deliverables)) return null
  const deliverables: StoreDeliverableView[] = []
  for (const entry of input.deliverables) {
    const item = parseDeliverable(entry)
    if (item === null) return null
    deliverables.push(item)
  }
  const progress = isRecord(input.progress) && isSafeCount(input.progress.done) && isSafeCount(input.progress.total)
    ? { done: input.progress.done, total: input.progress.total }
    : null
  const explicitAppealStatus = isAppealStatus(input.appeal_status) ? input.appeal_status : null
  const appeal = parseAppeal(input.appeal, explicitAppealStatus)
  const appealStatus = appeal?.status ?? explicitAppealStatus
  const unitRowsSummary = parseUnitSummary(input.unit_rows_summary, input.unit_rows)
  const unitRows = parseUnitRowsView(input.unit_rows)
  const summaryCsv = isRecord(input.summary_csv)
    ? {
        zh: isNonEmptyString(input.summary_csv.zh) ? input.summary_csv.zh : null,
        en: isNonEmptyString(input.summary_csv.en) ? input.summary_csv.en : null,
      }
    : null
  const workspaceFiles = parseWorkspaceFiles(input.workspace_files)
  const acceptedAt = isNonEmptyString(input.accepted_at) ? input.accepted_at : null
  return {
    runId: input.run_id,
    ...(isNonEmptyString(input.workflow) ? { workflow: input.workflow } : {}),
    ...(isNonEmptyString(input.workflow_name_zh) ? { workflowNameZh: input.workflow_name_zh } : {}),
    state,
    sampleSize,
    sampleTier,
    failureCode: typeof input.failure_code === 'string' ? input.failure_code : '',
    charged: isSafeCount(input.charged) ? input.charged : 0,
    beta: input.beta === true,
    appealDeadline: typeof input.appeal_deadline === 'string' ? input.appeal_deadline : null,
    deliverables,
    progress,
    ...(isSafeCount(input.units) ? { units: input.units } : {}),
    ...(isSafeCount(input.trial_units) ? { trialUnits: input.trial_units } : {}),
    ...(typeof input.unit_price === 'number' && input.unit_price >= 0 ? { unitPrice: input.unit_price } : {}),
    ...(isSafeCount(input.reserved) ? { reserved: input.reserved } : {}),
    ...(isSafeCount(input.max_credits) ? { maxCredits: input.max_credits } : {}),
    ...(isSafeCount(input.list_charge) ? { listCharge: input.list_charge } : {}),
    ...(isSafeCount(input.refunded) ? { refunded: input.refunded } : {}),
    ...(isSafeCount(input.released_credits) ? { releasedCredits: input.released_credits } : {}),
    ...(isSafeCount(input.billable_units) ? { billableUnits: input.billable_units } : {}),
    ...(isSafeCount(input.free_units) ? { freeUnits: input.free_units } : {}),
    ...(isSafeCount(input.delivered_units) ? { deliveredUnits: input.delivered_units } : {}),
    ...(typeof input.cancel_requested === 'boolean' ? { cancelRequested: input.cancel_requested } : {}),
    acceptedAt,
    ...(typeof input.can_cancel === 'boolean' ? { canCancel: input.can_cancel } : {}),
    ...(typeof input.can_accept === 'boolean' ? { canAccept: input.can_accept } : {}),
    ...(typeof input.can_appeal === 'boolean' ? { canAppeal: input.can_appeal } : {}),
    unitRowsSummary,
    ...(unitRows === undefined ? {} : { unitRows }),
    ...(summaryCsv === null ? {} : { summaryCsv }),
    ...(workspaceFiles === undefined ? {} : { workspaceFiles }),
    appeal,
    appealStatus,
  }
}

export interface StoreCancelSettlementView {
  readonly deliveredCount: number
  readonly chargedCredits: number
  readonly releasedCredits: number
  readonly headline: string
}

/** A07b: partial delivery & unreviewed hold release settlement summary on cancelled runs. */
export function cancelSettlementSummary(run: StoreRunView): StoreCancelSettlementView {
  const deliveredCount = run.deliveredUnits
    ?? run.unitRowsSummary?.delivered
    ?? run.billableUnits
    ?? run.progress?.done
    ?? 0
  const chargedCredits = run.charged
  const heldBaseline = run.maxCredits ?? run.reserved ?? 0
  const releasedCredits = run.releasedCredits ?? Math.max(0, heldBaseline - chargedCredits)
  return {
    deliveredCount,
    chargedCredits,
    releasedCredits,
    headline: `已取消 · 交付 ${String(deliveredCount)} 张 · 未审预留已退回`,
  }
}

export interface SampleNotice {
  readonly tone: 'ok' | 'low' | 'insufficient'
  readonly title: string
  readonly detail: string
}

/** The three sample bands. A null sample is unknown, never "0 reviews". */
export function sampleNotice(run: StoreRunView): SampleNotice | null {
  if (run.state === 'cancelled') return null
  if (run.state === 'failed' && run.failureCode !== 'SAMPLE_INSUFFICIENT') return null
  const size = run.sampleSize
  if (size === null && run.failureCode !== 'SAMPLE_INSUFFICIENT') return null
  if ((size !== null && size <= 29) || run.failureCode === 'SAMPLE_INSUFFICIENT') {
    return {
      tone: 'insufficient',
      title: '样本不足 · 未计费',
      detail: `这次只拿到 ${String(size ?? 0)} 条有效 Amazon 评论（少于 30 条），实扣 0 credits，预留额度 100% 全额解冻退回。可以一键放宽到近 90 天重试。`,
    }
  }
  if (size !== null && size <= 49) {
    return {
      tone: 'low',
      title: '样本偏少',
      detail: `这次拿到 ${String(size)} 条有效 Amazon 评论（30–49 条），结论可用但置信度有限；报告里已标出样本偏少。`,
    }
  }
  return { tone: 'ok', title: '样本充足', detail: `有效 Amazon 评论 ${String(size ?? 50)} 条，达到正常交付档。` }
}

export function chargeText(run: StoreRunView): string {
  if (run.beta) return run.charged === 0 ? '内测期间不收费' : `内测期间不收费（账单 ${String(run.charged)} credits）`
  if (run.charged === 0) return run.sampleTier === 'insufficient' ? '未计费' : '0 credits'
  return `${String(run.charged)} credits`
}

export function appealOpen(run: StoreRunView, now: Date): boolean {
  if (run.state !== 'delivered') return false
  if (run.acceptedAt !== undefined && run.acceptedAt !== null) return false
  if (run.appeal !== undefined && run.appeal !== null) return false
  if (run.appealStatus !== undefined && run.appealStatus !== null) return false
  if (run.canAppeal === false) return false
  if (run.appealDeadline === null) return run.canAppeal === true
  const deadline = Date.parse(run.appealDeadline)
  return Number.isFinite(deadline) && deadline > now.getTime()
}

export function validateAppealInput(input: {
  readonly reason: string
  readonly item?: string
}):
  | { readonly ok: true; readonly reason: string; readonly item: string }
  | { readonly ok: false; readonly message: string } {
  const item = (input.item ?? '').trim()
  if (item.length > 20) {
    return { ok: false, message: '问题分类最多 20 个字。' }
  }
  const rawReason = input.reason
  const trimmed = rawReason.trim()
  if (trimmed === '') {
    return {
      ok: false,
      message: item === '其他' ? '选择「其他」时必须填写申诉理由。' : '请写明申诉理由后再提交。',
    }
  }
  if (rawReason.length > STORE_APPEAL_REASON_MAX_LENGTH || trimmed.length > STORE_APPEAL_REASON_MAX_LENGTH) {
    return { ok: false, message: `申诉理由不能超过 ${String(STORE_APPEAL_REASON_MAX_LENGTH)} 字。` }
  }
  return { ok: true, reason: trimmed, item }
}

/** Copy/export stays locked until a reviewed_ready verdict exists (UI-T18 / A08e). */
export function deliverableDownloadable(
  _run: StoreRunView,
  item: StoreDeliverableView,
  drafts?: readonly StoreDraftView[],
): boolean {
  if (item.url === null) return false
  if (drafts !== undefined && drafts.some((d) => (d.insightKey === item.kind || d.insightKey === 'listing') && !copyUnlocked(d))) {
    return false
  }
  return true
}

export function estimateReminder(estimate: StoreEstimate): string | null {
  if (estimate.state !== 'ok') return null
  if (estimate.estimatedReviews >= 30) return null
  return estimate.suggest90Days
    ? `预计只有 ${String(estimate.estimatedReviews)} 条有效评论（少于 30 条）。建议把时间窗放宽到近 90 天。`
    : `预计只有 ${String(estimate.estimatedReviews)} 条有效评论（少于 30 条）。可能达不到起付样本，运行会按未计费处理。`
}

export type StoreDraftState = 'drafting' | 'lvh_reviewing' | 'reviewed_ready'

export interface StoreDraftView {
  readonly draftId: string
  readonly insightKey: string
  readonly expertId: string
  readonly state: StoreDraftState
  readonly title: string
  readonly canCopy: boolean
}

export interface StoreHandoffView {
  readonly key: string
  readonly expertId: string
  readonly expertName: string
  readonly label: string
  readonly gated: boolean
}

function isDraftState(value: unknown): value is StoreDraftState {
  return value === 'drafting' || value === 'lvh_reviewing' || value === 'reviewed_ready'
}

export function parseDrafts(input: unknown): { drafts: StoreDraftView[]; handoffs: StoreHandoffView[] } | null {
  if (!isRecord(input) || !Array.isArray(input.drafts) || !Array.isArray(input.handoffs)) return null
  const drafts: StoreDraftView[] = []
  for (const entry of input.drafts) {
    if (!isRecord(entry) || !isNonEmptyString(entry.draft_id)) return null
    if (typeof entry.insight_key !== 'string' || typeof entry.expert_id !== 'string') return null
    if (!isDraftState(entry.state) || typeof entry.title !== 'string') return null
    drafts.push({
      draftId: entry.draft_id, insightKey: entry.insight_key, expertId: entry.expert_id,
      state: entry.state, title: entry.title, canCopy: entry.can_copy === true,
    })
  }
  const handoffs: StoreHandoffView[] = []
  for (const entry of input.handoffs) {
    if (!isRecord(entry) || typeof entry.key !== 'string' || typeof entry.expert_id !== 'string') return null
    if (typeof entry.expert_name !== 'string' || typeof entry.label !== 'string') return null
    handoffs.push({ key: entry.key, expertId: entry.expert_id, expertName: entry.expert_name,
      label: entry.label, gated: entry.gated === true })
  }
  return { drafts, handoffs }
}

/** Copy/export never unlocks on a client claim; the server verdict is the only signal. */
export function copyUnlocked(draft: StoreDraftView): boolean {
  return draft.state === 'reviewed_ready' && draft.canCopy
}

export function parseStoreSignupReceipt(input: unknown, fallbackSlug = ''): StoreSignupReceiptView | null {
  if (!isRecord(input)) return null
  const workflow = isNonEmptyString(input.workflow) ? input.workflow : fallbackSlug
  if (workflow === '') return null
  const uiSlug = isNonEmptyString(input.uiSlug) ? input.uiSlug : desktopUiWorkflowSlug(workflow)
  const syncState = input.syncState === 'queued_local' ? 'queued_local' : 'synced'
  const defaultReceipt = syncState === 'queued_local'
    ? '已记录需求（登录云端账号后自动同步）'
    : '已登记需求 · 上架时通知你'
  const receiptText = isNonEmptyString(input.receiptText) ? input.receiptText : defaultReceipt
  return {
    workflow: canonicalStoreWorkflowSlug(workflow),
    uiSlug,
    registered: input.registered !== false,
    notify: input.notify !== false,
    createdAt: isNonEmptyString(input.created_at) ? input.created_at : '',
    syncState,
    receiptText,
  }
}

export function parseStoreWorkflowsSnapshot(input: unknown): StoreCatalogSnapshotView | null {
  if (!isRecord(input) || !Array.isArray(input.items)) return null
  const cacheState = input.cacheState === 'stale' ? 'stale' : 'live'
  const items: StoreDynamicWorkflowEntry[] = []
  for (const raw of input.items) {
    if (!isRecord(raw) || !isNonEmptyString(raw.slug)) return null
    const status = raw.status === 'listed' ? 'listed' : raw.status === 'preparing' ? 'preparing' : null
    if (status === null) return null
    const slug = canonicalStoreWorkflowSlug(raw.slug)
    const uiSlug = isNonEmptyString(raw.uiSlug) ? raw.uiSlug : desktopUiWorkflowSlug(slug)
    const nameZh = isNonEmptyString(raw.name_zh) ? raw.name_zh : uiSlug
    const nameEn = isNonEmptyString(raw.name_en) ? raw.name_en : uiSlug
    const unitPrice = typeof raw.unit_price === 'number' && Number.isFinite(raw.unit_price) && raw.unit_price >= 0
      ? raw.unit_price
      : null
    const signup = raw.signup !== null && raw.signup !== undefined
      ? parseStoreSignupReceipt(raw.signup, slug)
      : null
    items.push({
      slug,
      uiSlug,
      status,
      nameZh,
      nameEn,
      runnable: raw.runnable === true,
      unitPrice,
      ...(typeof raw.trial_available === 'boolean' ? { trialAvailable: raw.trial_available } : {}),
      signup,
    })
  }
  return {
    cacheState,
    authenticated: input.authenticated === true,
    accountId: isNonEmptyString(input.accountId)
      ? input.accountId
      : isNonEmptyString(input.account_id)
        ? input.account_id
        : null,
    productUpdates: typeof input.productUpdates === 'boolean'
      ? input.productUpdates
      : typeof input.product_updates === 'boolean'
        ? input.product_updates
        : null,
    lastSyncedAt: isNonEmptyString(input.lastSyncedAt) ? input.lastSyncedAt : null,
    errorCode: isNonEmptyString(input.errorCode) ? input.errorCode : null,
    items,
  }
}
