/**
 * T-W4-02: user-sentiment-analysis presentation contract.
 *
 * Pure parsing and wording only. The panel never invents an estimate, a sample
 * count, a charge or an appeal window: every fact comes from the main process,
 * and an unreadable field renders as an explicit unavailable state.
 */

import { isRecord } from '../../../../base/record.js'
import type { QuoteBlockReason } from '../../../../domain/billing-account-state.js'

export type StoreSampleTier = 'ok' | 'low' | 'insufficient'

export type StoreEstimate =
  | { readonly state: 'ok'; readonly estimatedReviews: number; readonly tier: StoreSampleTier; readonly suggest90Days: boolean }
  | { readonly state: 'unavailable' | 'unknown' }

export type StoreDeliverableKind = 'report' | 'reviews' | 'topics'

export interface StoreQuoteView {
  readonly quoteId: string
  readonly workflow: string
  readonly summary: string
  readonly unitPrice: number
  readonly maxCredits: number
  readonly beta: boolean
  readonly blocked: boolean
  readonly blockReason?: QuoteBlockReason | string | null
}

export interface StoreDeliverableView {
  readonly kind: StoreDeliverableKind
  readonly filename: string
  readonly size: number
  readonly url: string | null
}

export type StoreRunState = 'queued' | 'running' | 'delivered' | 'failed' | 'cancelled'

export interface StoreRunView {
  readonly runId: string
  readonly state: StoreRunState
  readonly sampleSize: number | null
  readonly sampleTier: StoreSampleTier | null
  readonly failureCode: string
  readonly charged: number
  readonly beta: boolean
  readonly appealDeadline: string | null
  readonly deliverables: readonly StoreDeliverableView[]
}

export const DELIVERABLE_LABELS: Readonly<Record<StoreDeliverableKind, string>> = {
  report: '情绪与主题报告',
  reviews: '评论明细 CSV',
  topics: '主题编码表 CSV',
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

export function parseEstimate(input: unknown): StoreEstimate {
  if (!isRecord(input)) return { state: 'unavailable' }
  if (input.state === 'unavailable' || input.state === 'unknown') return { state: input.state }
  if (input.state !== 'ok') return { state: 'unavailable' }
  const count = input.estimated_reviews
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return { state: 'unavailable' }
  if (!isTier(input.tier)) return { state: 'unavailable' }
  return { state: 'ok', estimatedReviews: count, tier: input.tier, suggest90Days: input.suggest_90_days === true }
}

export function parseDeliverable(input: unknown): StoreDeliverableView | null {
  if (!isRecord(input)) return null
  const kind = input.kind
  if (kind !== 'report' && kind !== 'reviews' && kind !== 'topics') return null
  if (typeof input.filename !== 'string' || input.filename === '') return null
  if (typeof input.size !== 'number' || !Number.isSafeInteger(input.size) || input.size < 0) return null
  const url = typeof input.url === 'string' && input.url !== '' ? input.url : null
  return { kind, filename: input.filename, size: input.size, url }
}

export function parseRun(input: unknown): StoreRunView | null {
  if (!isRecord(input)) return null
  const state = input.state
  if (state !== 'queued' && state !== 'running' && state !== 'delivered' && state !== 'failed' && state !== 'cancelled') return null
  if (typeof input.run_id !== 'string' || input.run_id === '') return null
  const sampleSize = typeof input.sample_size === 'number' && Number.isSafeInteger(input.sample_size) && input.sample_size >= 0
    ? input.sample_size
    : null
  const sampleTier = isTier(input.sample_tier) ? input.sample_tier : null
  if (!Array.isArray(input.deliverables)) return null
  const deliverables: StoreDeliverableView[] = []
  for (const entry of input.deliverables) {
    const item = parseDeliverable(entry)
    if (item === null) return null
    deliverables.push(item)
  }
  return {
    runId: input.run_id,
    state,
    sampleSize,
    sampleTier,
    failureCode: typeof input.failure_code === 'string' ? input.failure_code : '',
    charged: typeof input.charged === 'number' && Number.isSafeInteger(input.charged) && input.charged >= 0 ? input.charged : 0,
    beta: input.beta === true,
    appealDeadline: typeof input.appeal_deadline === 'string' ? input.appeal_deadline : null,
    deliverables,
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
  if (size === null) return null
  if (size <= 29) {
    return {
      tone: 'insufficient',
      title: '样本不足 · 未计费',
      detail: `这次只拿到 ${String(size)} 条有效 Amazon 评论（少于 30 条），额度已全额解冻。可以一键放宽到近 90 天重试。`,
    }
  }
  if (size <= 49) {
    return {
      tone: 'low',
      title: '样本偏少',
      detail: `这次拿到 ${String(size)} 条有效 Amazon 评论（30–49 条），结论可用但置信度有限；报告里已标出样本偏少。`,
    }
  }
  return { tone: 'ok', title: '样本充足', detail: `有效 Amazon 评论 ${String(size)} 条，达到正常交付档。` }
}

export function chargeText(run: StoreRunView): string {
  if (run.beta) return run.charged === 0 ? '内测期间不收费' : `内测期间不收费（账单 ${String(run.charged)} credits）`
  if (run.charged === 0) return run.sampleTier === 'insufficient' ? '未计费' : '0 credits'
  return `${String(run.charged)} credits`
}

export function appealOpen(run: StoreRunView, now: Date): boolean {
  if (run.state !== 'delivered' || run.appealDeadline === null) return false
  const deadline = Date.parse(run.appealDeadline)
  return Number.isFinite(deadline) && deadline > now.getTime()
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
    if (!isRecord(entry) || typeof entry.draft_id !== 'string' || entry.draft_id === '') return null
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
