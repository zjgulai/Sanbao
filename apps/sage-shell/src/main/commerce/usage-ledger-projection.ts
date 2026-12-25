/** Wave U3.5: Pure projection helper for `GET /.sage/cloud-commerce?resource=usage-ledger`. */
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import type { CloudBilling, CloudUsageItem, CloudUsagePage } from './cloud-commerce-client.js'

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

function projectUsageItem(item: CloudUsageItem): ProjectedUsageLedgerEntry | null {
  if (item.kind === 'grant' || item.kind === 'unknown') return null
  const qty = toFiniteNumber(item.quantity)
  const qtyAbs = qty === null ? null : Math.abs(qty)
  const qtyText = qtyAbs === null ? '—' : qtyAbs.toLocaleString('en-US')
  const occurredAt = item.occurredAt.slice(0, 16).replace('T', ' ') || item.occurredAt
  const referenceNo = sanitizeSellerOutputText(item.reservationId ?? item.orderId ?? item.batchId ?? item.id) || item.id
  const detail = item.source === 'subscription' ? '订阅周期额度' : item.source === 'purchased' ? '加购额度包' : ''
  if (item.kind === 'settle') {
    return {
      entryId: item.id, referenceNo, occurredAt, detail,
      kind: 'charge', statusLabel: '已结算', title: '工作流任务额度结算',
      creditsDelta: qtyAbs === null ? null : -qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `-${qtyText} credits`,
    }
  }
  if (item.kind === 'reserve' || item.kind === 'freeze') {
    return {
      entryId: item.id, referenceNo, occurredAt, detail,
      kind: 'reserve', statusLabel: '预留中', title: '运行中额度预留',
      creditsDelta: qtyAbs === null ? null : -qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `预留 ${qtyText} credits`,
    }
  }
  if (item.kind === 'refund') {
    return {
      entryId: item.id, referenceNo, occurredAt, detail,
      kind: 'refund', statusLabel: '已退费', title: '额度退回',
      creditsDelta: qtyAbs,
      creditsDisplay: qtyAbs === null ? '—' : `+${qtyText} credits`,
    }
  }
  return {
    entryId: item.id, referenceNo, occurredAt, detail,
    kind: 'release', statusLabel: '已释回', title: '预留额度释回',
    creditsDelta: qtyAbs,
    creditsDisplay: qtyAbs === null ? '—' : `+${qtyText} credits`,
  }
}

export async function readCloudUsageLedger(
  readAccountBound: AccountBoundLedgerReader,
): Promise<{ readonly state: 'read'; readonly data: ProjectedUsageLedgerSnapshot } | { readonly state: 'refused'; readonly code: string; readonly retryAfterSeconds?: number | null }> {
  const billingOutcome = await readAccountBound({ resource: 'billing' })
  if (billingOutcome.state !== 'read') return billingOutcome
  const usageOutcome = await readAccountBound({ resource: 'usage', offset: 0 })
  if (usageOutcome.state !== 'read') return usageOutcome

  const billing = billingOutcome.data as CloudBilling
  const usage = usageOutcome.data as CloudUsagePage
  const activeSub = billing.subscriptions.find((sub) => sub.status === 'active') ?? billing.subscriptions[0]
  const periodLabel = activeSub?.periodStart && activeSub?.periodEnd
    ? `${activeSub.periodStart.slice(0, 10)} 至 ${activeSub.periodEnd.slice(0, 10)}`
    : '当前计费周期'
  const accountLabel = sanitizeSellerOutputText(
    billing.accountContext?.tenantName || billing.account.displayName || '当前计费账户',
  )
  const entries: ProjectedUsageLedgerEntry[] = []
  for (const item of usage.items) {
    const projected = projectUsageItem(item)
    if (projected !== null) entries.push(projected)
  }
  const syncedAt = (billing.syncedAt ?? billing.lastSyncedAt ?? new Date().toISOString()).slice(0, 16).replace('T', ' ')

  return {
    state: 'read',
    data: {
      summary: {
        periodLabel,
        accountLabel,
        spentCredits: toFiniteNumber(billing.credits.consumed),
        reservedCredits: toFiniteNumber(billing.credits.reserved),
        refundedCredits: toFiniteNumber(billing.credits.refunded),
        availableCredits: toFiniteNumber(billing.credits.available),
        syncComplete: true,
      },
      entries,
      syncedAt,
    },
  }
}
