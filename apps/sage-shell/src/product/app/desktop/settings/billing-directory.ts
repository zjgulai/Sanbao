/** Renderer-side contract for the billing route (`/.sage/billing`, Figma S064/S066,
 *  DB-3, Q-L1). The wire shapes mirror `src/main/commerce/billing-store.ts` records; main owns
 *  persistence, this module owns only the read/write side the 用量与账单 page consumes.
 *  Records are LOCAL ESTIMATES computed from device-local ledgers — never vendor
 *  invoices, and no payment provider exists in this build. */

import { type BillingBreakdownLine, type BillingPriceBook } from '../../../../appservice/contracts.js'

export type { BillingBreakdownLine, BillingPriceBook, BillingPriceBookUnit, BillingUnit } from '../../../../appservice/contracts.js'
export { BILLING_UNIT_LABELS } from '../../../../appservice/contracts.js'

export interface BillingRecordEntry {
  readonly recordId: string
  readonly period: string
  readonly estimated: true
  readonly status: 'estimated'
  readonly currency: string
  readonly amount: number
  readonly sourceBreakdown: readonly BillingBreakdownLine[]
  readonly generatedAt: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type BillingReadResult =
  | { readonly state: 'read', readonly records: readonly BillingRecordEntry[], readonly priceBook: BillingPriceBook, readonly capturedAt?: string }
  | { readonly state: 'unavailable', readonly code?: string }

export async function fetchBilling(): Promise<BillingReadResult> {
  try {
    const response = await fetch('/.sage/billing')
    const body = await response.json() as { state?: string, code?: string, records?: unknown, priceBook?: unknown, capturedAt?: string } & Record<string, unknown>
    return body.state === 'read' && Array.isArray(body.records) && typeof body.priceBook === 'object' && body.priceBook !== null
      ? {
          state: 'read',
          records: body.records as readonly BillingRecordEntry[],
          priceBook: body.priceBook as BillingPriceBook,
          ...(typeof body.capturedAt === 'string' ? { capturedAt: body.capturedAt } : {}),
        }
      : { state: 'unavailable', ...(typeof body.code === 'string' ? { code: body.code } : {}) }
  } catch {
    return { state: 'unavailable' }
  }
}

export async function postBilling(body: Record<string, unknown>): Promise<{ readonly state: string, readonly id?: string, readonly code?: string, readonly message?: string }> {
  const response = await fetch('/.sage/billing', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as { state: string, id?: string, code?: string, message?: string }
}
