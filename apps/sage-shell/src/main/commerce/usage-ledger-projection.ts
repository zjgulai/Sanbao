/** Wave U3.5 + Wave V1-Desktop (ADR-0718): Pure projection helper for `GET /.sage/cloud-commerce?resource=usage-ledger`. */
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import type { CloudBilling, CloudUsageItem, CloudUsagePage } from './cloud-commerce-client.js'

const MAX_USAGE_PAGES = 10

export type UsageLedgerProjectedKind = 'charge' | 'refund' | 'release' | 'reserve' | 'trial'

export interface ProjectedUsageLedgerEntry {
  readonly entryId: string
  readonly referenceNo: string
  readonly occurredAt: string
  readonly title: string
  readonly detail: string
  readonly kind: UsageLedgerProjectedKind
  readonly statusLabel: string
  readonly creditsDelta: number | null
  readonly creditsDisplay: string
  readonly runId?: string
}

export interface ProjectedUsageLedgerSnapshot {
  readonly summary: {
    readonly periodLabel: string
    readonly accountLabel: string
    readonly spentCredits: number | null
    readonly reservedCredits: number | null
    readonly refundedCredits: number | null
    readonly availableCredits: number | null
    readonly syncComplete: boolean
  }
  readonly entries: readonly ProjectedUsageLedgerEntry[]
  readonly nextOffset: number | null
  readonly syncedAt: string
}

export type AccountBoundLedgerReader = (
  request: { readonly resource: 'billing' } | { readonly resource: 'usage'; readonly offset: number },
) => Promise<
  | { readonly state: 'read'; readonly data: unknown }
  | { readonly state: 'refused'; readonly code: string; readonly retryAfterSeconds?: number | null }
>

function toFiniteNumber(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const num = Number(raw.replaceAll(',', '').trim())
  return Number.isFinite(num) ? num : null
}

function isAppealRefundGrant(item: CloudUsageItem): boolean {
  if (item.kind !== 'grant') return false
  return item.reason === 'appeal_refund'
    || (typeof item.sourceKey === 'string' && item.sourceKey.startsWith('store-appeal:'))
    || (item.source === 'purchased' && item.orderId === null)
}

function projectUsageItem(item: CloudUsageItem): ProjectedUsageLedgerEntry | null {
  const appealGrant = isAppealRefundGrant(item)
  if ((item.kind === 'grant' && !appealGrant) || item.kind === 'unknown') return null
  const qty = toFiniteNumber(item.quantity)
  const qtyAbs = qty === null ? null : Math.abs(qty)
  const qtyText = qtyAbs === null ? '—' : qtyAbs.toLocaleString('en-US')
  const occurredAt = item.occurredAt.slice(0, 16).replace('T', ' ') || item.occurredAt
  const referenceNo = sanitizeSellerOutputText(
    item.appealNumber ?? item.runId ?? item.sourceKey ?? item.reservationId ?? item.orderId ?? item.batchId ?? item.id,
  ) || item.id
  const detail = item.source === 'subscription' ? '订阅周期额度' : item.source === 'purchased' ? '加购额度包' : ''
  const runMeta = typeof item.runId === 'string' && item.runId !== '' ? { runId: item.runId } : {}
  if (item.kind === 'settle') {
    return {
      entryId: item.id, referenceNo, occurredAt, detail, ...runMeta,
      kind: 'charge', statusLabel: '已结算', title: '工作流任务额度结算',
      creditsDelta: qtyAbs === null ? null : -qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `-${qtyText} credits`,
    }
  }
  if (item.kind === 'reserve' || item.kind === 'freeze') {
    return {
      entryId: item.id, referenceNo, occurredAt, detail, ...runMeta,
      kind: 'reserve', statusLabel: '预留中', title: '运行中额度预留',
      creditsDelta: qtyAbs === null ? null : -qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `预留 ${qtyText} credits`,
    }
  }
  if (item.kind === 'refund' || item.kind === 'appeal_refund' || appealGrant) {
    return {
      entryId: item.id, referenceNo, occurredAt, detail, ...runMeta,
      kind: 'refund', statusLabel: '已退回',
      title: item.kind === 'appeal_refund' || appealGrant ? '申诉退款退回' : '额度退回',
      creditsDelta: qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `+${qtyText} credits`,
    }
  }
  return {
    entryId: item.id, referenceNo, occurredAt, detail, ...runMeta,
    kind: 'release', statusLabel: '预留解冻', title: '预留额度解冻',
    creditsDelta: qtyAbs,
    creditsDisplay: qtyAbs === null ? '—' : `解冻 ${qtyText} credits`,
  }
}

export async function readCloudUsageLedger(
  readAccountBound: AccountBoundLedgerReader,
  startOffset = 0,
): Promise<{ readonly state: 'read'; readonly data: ProjectedUsageLedgerSnapshot } | { readonly state: 'refused'; readonly code: string; readonly retryAfterSeconds?: number | null }> {
  const billingOutcome = await readAccountBound({ resource: 'billing' })
  if (billingOutcome.state !== 'read') return billingOutcome

  const entries: ProjectedUsageLedgerEntry[] = []
  let appealRefundTotal = 0
  let offset = startOffset
  let nextOffset: number | null = null
  for (let pageIndex = 0; pageIndex < MAX_USAGE_PAGES; pageIndex += 1) {
    const usageOutcome = await readAccountBound({ resource: 'usage', offset })
    if (usageOutcome.state !== 'read') return usageOutcome
    const usage = usageOutcome.data as CloudUsagePage
    for (const item of usage.items) {
      const projected = projectUsageItem(item)
      if (projected === null) continue
      entries.push(projected)
      if (projected.kind === 'refund' && projected.creditsDelta !== null) {
        appealRefundTotal += projected.creditsDelta
      }
    }
    if (usage.nextOffset === null || usage.nextOffset <= offset) {
      nextOffset = null
      break
    }
    nextOffset = usage.nextOffset
    offset = usage.nextOffset
  }

  const billing = billingOutcome.data as CloudBilling
  const activeSub = billing.subscriptions.find((sub) => sub.status === 'active') ?? billing.subscriptions[0]
  const periodLabel = activeSub?.periodStart && activeSub?.periodEnd
    ? `${activeSub.periodStart.slice(0, 10)} 至 ${activeSub.periodEnd.slice(0, 10)}`
    : '当前计费周期'
  const accountLabel = sanitizeSellerOutputText(
    billing.accountContext?.tenantName || billing.account.displayName || '当前计费账户',
  )
  const billingRefunded = toFiniteNumber(billing.credits.refunded)
  const refundedCredits = billingRefunded === null && appealRefundTotal === 0
    ? null
    : Math.max(billingRefunded ?? 0, appealRefundTotal)
  const syncedAt = (billing.syncedAt ?? billing.lastSyncedAt ?? new Date().toISOString()).slice(0, 16).replace('T', ' ')

  return {
    state: 'read',
    data: {
      summary: {
        periodLabel,
        accountLabel,
        spentCredits: toFiniteNumber(billing.credits.consumed),
        reservedCredits: toFiniteNumber(billing.credits.reserved),
        refundedCredits,
        availableCredits: toFiniteNumber(billing.credits.available),
        syncComplete: nextOffset === null,
      },
      entries,
      nextOffset,
      syncedAt,
    },
  }
}
