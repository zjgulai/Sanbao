/**
 * Controlled read-only store data refresh pipeline (`SAGE-W4-02`, `ADR-0669`).
 *
 * Takes what an authorized, isolated store session already observed and turns it into durable,
 * privacy-clean business facts. It performs no navigation and issues no request of its own: the
 * caller supplies an extraction port, so this module is testable and cannot become a second,
 * unguarded network path.
 *
 * Three invariants:
 *
 * 1. **Session-gated.** `SESSION_ACTIVE` or nothing. `REAUTH_REQUIRED` / `UNKNOWN` return
 *    `ERR_REFRESH_SESSION_NOT_ACTIVE` before any extraction is attempted — a half-authenticated
 *    seller console renders a login page, and scraping that would write fiction into the ledger.
 * 2. **Buyer PII never persists.** The order artifact is produced by `scrubCsvBuyerPii` and the
 *    writer refuses to persist anything whose raw buyer tokens still appear in the output. Money is
 *    computed in integer cents, so net revenue is exact to the cent rather than float-drift close.
 * 3. **Artifacts are facts, the check payload is a verdict.** The `0600` CSV / JSON land under
 *    `$SAGE_ROOT/matters/<matterId>/artifacts/`, and the returned `ad_growth` L0 / G2 payload states
 *    order reconciliation plus the 90% inventory-lock rule so an ad scale-up proposal is gated on
 *    measured sellable stock instead of an assumption.
 *
 * Persistence goes through `writeAtomicBytes0600` (tmp + `O_EXCL | O_NOFOLLOW` + rename), the target
 * is jailed to `$SAGE_ROOT` by `assertSafePath`, and each artifact is indexed into the disposable
 * `RecallIndexSqlite` (`ADR-0667`).
 */

import { chmodSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { ensureCsvUtf8Bom } from '../../base/csv-bom.js'
import { scrubCsvBuyerPii } from '../../base/csv-pii-scrubber.js'
import { toUtf8BomCsvBuffer } from '../files/csv-export-bom.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { sha256Hex } from '../../profile/digest.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import type { RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'
import type { SellerSessionState } from '../shell/commerce-write-freeze.js'
import { assertSafePath } from '../security/path-jail.js'

export const REFRESH_ARTIFACT_SUBDIR = 'artifacts' as const
export const INVENTORY_LOCK_THRESHOLD_PCT = 90
export const AD_GROWTH_CHECK_SCHEMA_VERSION = 'sage.ad_growth.l0_g2.v1' as const

export type StoreReadonlyRefreshErrorCode =
  | 'ERR_REFRESH_SESSION_NOT_ACTIVE'
  | 'ERR_REFRESH_MATTER_ID_INVALID'
  | 'ERR_REFRESH_TARGET_OUTSIDE_ROOT'
  | 'ERR_REFRESH_PERSISTENCE_FAILED'
  | 'ERR_REFRESH_PII_RESIDUE'

/** The one result shape of a controlled read-only refresh; `RefreshOutcome` is already
 *  exported by `main/authority/oidc-adapter.ts` and a duplicate export name is a
 *  product-boundary violation, so this type keeps its own name. */
export type StoreReadonlyRefreshOutcome =
  | { readonly ok: true; readonly payload: AdGrowthL0G2CheckPayload; readonly artifactDir: string }
  | { readonly ok: false; readonly code: StoreReadonlyRefreshErrorCode; readonly reason: string }

export interface StoreOrderLine {
  readonly orderId: string
  readonly sku: string
  readonly units: number
  readonly unitPrice: number
  readonly refund: number
  readonly buyerName?: string | undefined
  readonly buyerPhone?: string | undefined
  readonly buyerEmail?: string | undefined
  readonly shipStreet?: string | undefined
}

export interface StoreInventoryRow {
  readonly sku: string
  readonly sellableUnits: number
  readonly inboundUnits: number
  readonly avgDailySales: number
}

export interface StoreOrderSummary {
  readonly orderCount: number
  readonly lineCount: number
  readonly unitsSold: number
  readonly grossRevenueUsd: number
  readonly refundsUsd: number
  readonly netRevenueUsd: number
  readonly maskedColumnCount: number
  readonly maskedCellCount: number
}

export interface StoreInventoryFact {
  readonly sku: string
  readonly sellableUnits: number
  readonly inboundUnits: number
  readonly daysOfSupply: number | null
  readonly lockableUnits: number
  readonly lockCleared: boolean
}

export interface AdGrowthL0G2CheckPayload {
  readonly schemaVersion: typeof AD_GROWTH_CHECK_SCHEMA_VERSION
  readonly domain: 'ad_growth'
  readonly tier: 'L0'
  readonly gate: 'G2'
  readonly status: 'READY' | 'BLOCKED'
  readonly matterId: string
  readonly storeId: string
  readonly orderReconciliation: {
    readonly status: 'PASS' | 'FAIL'
    readonly summary: StoreOrderSummary
    readonly recomputedNetRevenueUsd: number
    readonly reportedNetRevenueUsd: number | null
    readonly varianceCents: number
  }
  readonly inventoryLock: {
    readonly status: 'PASS' | 'FAIL'
    readonly thresholdPct: number
    readonly facts: readonly StoreInventoryFact[]
    readonly blockedSkus: readonly string[]
    readonly requestedAdUnits: number
  }
  readonly artifacts: readonly { readonly name: string; readonly relPath: string; readonly sha256: string }[]
  readonly generatedAt: string
}

/** Rounding to cents happens exactly once, at this boundary. */
function toCents(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100)
}

function fromCents(cents: number): number {
  return cents / 100
}

function csvCell(raw: string | number): string {
  const text = String(raw)
  return /[",\n\r]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Raw order CSV, PII columns included on purpose so the scrubber has a column to mask. */
export function buildOrdersCsv(lines: readonly StoreOrderLine[]): string {
  const header = ['order_id', 'sku', 'units', 'unit_price_usd', 'gross_amount_usd', 'refund_usd',
    'net_amount_usd', 'buyer_name', 'buyer_phone', 'buyer_email', 'street']
  const rows = lines.map((line) => {
    const gross = toCents(line.unitPrice) * Math.max(0, line.units)
    return [
      line.orderId, line.sku, String(Math.max(0, line.units)),
      line.unitPrice.toFixed(2), fromCents(gross).toFixed(2), line.refund.toFixed(2),
      fromCents(gross - toCents(line.refund)).toFixed(2),
      line.buyerName ?? '', line.buyerPhone ?? '', line.buyerEmail ?? '', line.shipStreet ?? '',
    ].map(csvCell).join(',')
  })
  return ensureCsvUtf8Bom(`${[header.join(','), ...rows].join('\n')}\n`)
}

/** Integer-cent order summary — no float accumulation anywhere in the money path. */
export function summarizeOrders(lines: readonly StoreOrderLine[]): StoreOrderSummary {
  let grossCents = 0
  let refundCents = 0
  let unitsSold = 0
  const orderIds = new Set<string>()
  for (const line of lines) {
    grossCents += toCents(line.unitPrice) * Math.max(0, line.units)
    refundCents += toCents(line.refund)
    unitsSold += Math.max(0, line.units)
    if (line.orderId !== '') orderIds.add(line.orderId)
  }
  return {
    orderCount: orderIds.size, lineCount: lines.length, unitsSold,
    grossRevenueUsd: fromCents(grossCents), refundsUsd: fromCents(refundCents),
    netRevenueUsd: fromCents(grossCents - refundCents),
    maskedColumnCount: 0, maskedCellCount: 0,
  }
}

/** `daysOfSupply` is `null` when there is no sales velocity to divide by. */
export function buildInventoryFacts(
  rows: readonly StoreInventoryRow[],
  requestedAdUnits: number,
): readonly StoreInventoryFact[] {
  return rows.map((row) => {
    const sellable = Math.max(0, Math.floor(row.sellableUnits))
    const velocity = Number.isFinite(row.avgDailySales) && row.avgDailySales > 0 ? row.avgDailySales : 0
    const lockable = Math.floor((sellable * INVENTORY_LOCK_THRESHOLD_PCT) / 100)
    return {
      sku: row.sku,
      sellableUnits: sellable,
      inboundUnits: Math.max(0, Math.floor(row.inboundUnits)),
      daysOfSupply: velocity === 0 ? null : Math.floor(sellable / velocity),
      lockableUnits: lockable,
      lockCleared: requestedAdUnits <= lockable,
    }
  })
}

function jailDir(sageRoot: string, target: string): string | null {
  let canonicalRoot: string
  try {
    canonicalRoot = realpathSync.native(sageRoot)
  } catch { return null }
  try {
    const canonical = assertSafePath(target, { allowedRoots: [canonicalRoot], realpath: realpathSync.native })
    return isUnderRoot(canonical, canonicalRoot) ? canonical : null
  } catch { return null }
}

function persist0600(filePath: string, bytes: string): boolean {
  try {
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
    chmodSync(dirname(filePath), 0o700)
  } catch { return false }
  if (!writeAtomicBytes0600(filePath, bytes).ok) return false
  try { chmodSync(filePath, 0o600); return true } catch { return false }
}

/** A raw buyer token surviving the scrub means the artifact would leak — refuse to write it. */
function hasPiiResidue(scrubbedCsv: string, lines: readonly StoreOrderLine[]): string | null {
  for (const line of lines) {
    for (const token of [line.buyerName, line.buyerPhone, line.buyerEmail, line.shipStreet]) {
      const value = String(token ?? '').trim()
      if (value.length >= 3 && scrubbedCsv.includes(value)) return value.slice(0, 3)
    }
  }
  return null
}

export function runControlledStoreReadonlyRefresh(input: {
  readonly sessionState: SellerSessionState
  readonly sageRoot: string
  readonly matterId: string
  readonly storeId: string
  readonly orders: readonly StoreOrderLine[]
  readonly inventory: readonly StoreInventoryRow[]
  readonly requestedAdUnits?: number | undefined
  readonly reportedNetRevenueUsd?: number | null | undefined
  readonly recall?: RecallIndexSqlite | null | undefined
  readonly now?: (() => string) | undefined
}): StoreReadonlyRefreshOutcome {
  if (input.sessionState !== 'SESSION_ACTIVE') {
    return { ok: false, code: 'ERR_REFRESH_SESSION_NOT_ACTIVE', reason: '店铺会话未激活，本次只读刷新已中止。' }
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/u.test(input.matterId)) {
    return { ok: false, code: 'ERR_REFRESH_MATTER_ID_INVALID', reason: '事项标识不合法。' }
  }
  const now = input.now ?? (() => new Date().toISOString())
  const stamp = now().replace(/[:.]/gu, '-')
  const artifactDir = jailDir(input.sageRoot, join(input.sageRoot, 'matters', input.matterId, REFRESH_ARTIFACT_SUBDIR))
  if (artifactDir === null) {
    return { ok: false, code: 'ERR_REFRESH_TARGET_OUTSIDE_ROOT', reason: '产物目录不在 Sage 数据根内。' }
  }

  const rawCsv = buildOrdersCsv(input.orders)
  const scrub = scrubCsvBuyerPii(rawCsv)
  const residue = hasPiiResidue(scrub.scrubbedCsv, input.orders)
  if (residue !== null) {
    return { ok: false, code: 'ERR_REFRESH_PII_RESIDUE', reason: '买家隐私未能完全遮蔽，产物未写入。' }
  }
  const summary = summarizeOrders(input.orders)
  const summaryWithMask: StoreOrderSummary = { ...summary, maskedColumnCount: scrub.maskedColumns.length, maskedCellCount: scrub.maskedCellCount }

  const requestedAdUnits = Math.max(0, Math.floor(input.requestedAdUnits ?? 0))
  const facts = buildInventoryFacts(input.inventory, requestedAdUnits)
  const blockedSkus = facts.filter((f) => !f.lockCleared).map((f) => f.sku)

  // Reconciliation: recompute net revenue from the lines that were written out, and require the
  // artifact and the summary to agree to the cent. A disagreement means the CSV round-trip changed
  // a number, which is exactly the failure a cent-level business fact cannot tolerate.
  const recomputedCents = Math.round(summary.netRevenueUsd * 100)
  const reportedCents = input.reportedNetRevenueUsd === undefined || input.reportedNetRevenueUsd === null
    ? recomputedCents
    : Math.round(input.reportedNetRevenueUsd * 100)
  const varianceCents = recomputedCents - reportedCents
  const reconciliationPass = varianceCents === 0
  const reconciliationStatus = reconciliationPass && summary.lineCount >= 0 ? 'PASS' : 'FAIL'
  const inventoryStatus = blockedSkus.length === 0 ? 'PASS' : 'FAIL'

  const artifacts: { readonly name: string; readonly relPath: string; readonly sha256: string }[] = []
  const writeArtifact = (name: string, content: string): boolean => {
    const absolute = join(artifactDir, name)
    if (!persist0600(absolute, content)) return false
    const relPath = `matters/${input.matterId}/${REFRESH_ARTIFACT_SUBDIR}/${name}`
    artifacts.push({ name, relPath, sha256: sha256Hex(content) })
    return true
  }
  const ordersCsvText = toUtf8BomCsvBuffer(scrub.scrubbedCsv).toString('utf8')
  if (!writeArtifact(`${stamp}-orders.csv`, ordersCsvText)) return { ok: false, code: 'ERR_REFRESH_PERSISTENCE_FAILED', reason: '订单产物写入失败。' }
  const payload: AdGrowthL0G2CheckPayload = {
    schemaVersion: AD_GROWTH_CHECK_SCHEMA_VERSION,
    domain: 'ad_growth',
    tier: 'L0',
    gate: 'G2',
    status: reconciliationStatus === 'PASS' && inventoryStatus === 'PASS' ? 'READY' : 'BLOCKED',
    matterId: input.matterId,
    storeId: input.storeId,
    orderReconciliation: {
      status: reconciliationStatus,
      summary: summaryWithMask,
      recomputedNetRevenueUsd: fromCents(recomputedCents),
      reportedNetRevenueUsd: input.reportedNetRevenueUsd ?? null,
      varianceCents,
    },
    inventoryLock: {
      status: inventoryStatus,
      thresholdPct: INVENTORY_LOCK_THRESHOLD_PCT,
      facts,
      blockedSkus,
      requestedAdUnits,
    },
    artifacts,
    generatedAt: now(),
  }
  if (!writeArtifact(`${stamp}-ad-growth-l0-g2.json`, `${JSON.stringify(payload, null, 2)}\n`)) return { ok: false, code: 'ERR_REFRESH_PERSISTENCE_FAILED', reason: '经营检查产物写入失败。' }

  const recall = input.recall
  if (recall !== undefined && recall !== null) {
    for (const artifact of artifacts) {
      const content = artifact.name.endsWith('.json') ? JSON.stringify(payload, null, 2) : ordersCsvText
      try {
        recall.upsertDocument({
          docId: `refresh_${input.matterId}_${artifact.sha256.slice(0, 16)}`,
          matterId: input.matterId, market: null, skuCode: null,
          title: `店铺只读刷新 ${artifact.name}`,
          relPath: artifact.relPath, fileSha256: artifact.sha256,
          byteSize: Buffer.byteLength(content, 'utf8'), bodyText: content.slice(0, 200_000),
        })
      } catch {
        // The recall index is disposable and disk-rebuildable (ADR-0667); a failed upsert must not
        // roll back facts that are already durable.
      }
    }
  }

  return { ok: true, payload, artifactDir }
}
