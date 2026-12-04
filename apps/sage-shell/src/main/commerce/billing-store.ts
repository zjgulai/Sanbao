/**
 * Local billing-estimate domain (Figma S064/S066, DB-3, Q-L1).
 *
 *   $SAGE_ROOT/billing/records.json     (0600) — generated BillingRecord snapshots
 *   $SAGE_ROOT/billing/price-book.json  (0600) — user-editable unit prices
 *
 * Q-L1 approved 本地推算: no third-party billing, no payment provider. A record is an
 * ESTIMATE computed from real device-local ledgers — never a claim of vendor billing:
 *
 *   flow-run            matters/flow-runs.json      recordedAt
 *   review-report       matters/review-reports.json  createdAt
 *   outcome-evaluation  matters/outcomes.json        evaluatedAt
 *   playbook-run        playbooks/runs.json          startedAt
 *
 * `billing-generate` counts those events inside a `YYYY-MM` period and prices them
 * with the price book; regenerating a period replaces its single record (an estimate
 * is a snapshot, not an invoice). `price-book-update` edits unit prices only — the
 * unit set is closed because each unit names one real ledger.
 *
 * An absent file is an honest empty/default read; a malformed file is `unavailable`,
 * never an empty list and never a zero amount.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { BILLING_UNIT_LABELS, type BillingBreakdownLine, type BillingPriceBook, type BillingPriceBookUnit, type BillingUnit, type BillingWriteRequest } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export type { BillingBreakdownLine, BillingPriceBook, BillingPriceBookUnit, BillingUnit } from '../../appservice/contracts.js'
export { BILLING_UNIT_LABELS } from '../../appservice/contracts.js'

export const BILLING_RECORDS_SCHEMA = 'sage.billing.records.v1'
export const BILLING_PRICE_BOOK_SCHEMA = 'sage.billing.price-book.v1'

export const BILLING_UNITS = ['flow-run', 'review-report', 'outcome-evaluation', 'playbook-run'] as const satisfies readonly BillingUnit[]

export interface BillingRecord {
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

export type BillingRead =
  | { readonly state: 'read', readonly records: readonly BillingRecord[], readonly priceBook: BillingPriceBook, readonly capturedAt: string }
  | { readonly state: 'unavailable' }

export type BillingWriteOutcome =
  | { readonly state: 'saved', readonly entity: 'billing', readonly id: string, readonly savedAt: string }
  | { readonly state: 'rejected', readonly code: string, readonly message: string }
  | { readonly state: 'unavailable' }

export function billingRecordsPath(root: string): string {
  return join(root, DATA_FILES.billingRecords)
}

export function billingPriceBookPath(root: string): string {
  return join(root, DATA_FILES.billingPriceBook)
}

const SAFE_RECORD_ID = /^BILL-[A-Za-z0-9]{8}$/u
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/u
const MAX_RECORDS = 120
const MAX_UNIT_PRICE = 1_000_000

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function defaultPriceBook(): BillingPriceBook {
  return {
    currency: 'CNY',
    units: BILLING_UNITS.map((unit) => ({ unit, unitPrice: 0 })),
  }
}

function parsePriceBook(value: unknown): BillingPriceBook | null {
  if (!isRecord(value) || value.schemaVersion !== BILLING_PRICE_BOOK_SCHEMA) return null
  if (typeof value.currency !== 'string' || value.currency === '' || value.currency.length > 8) return null
  if (!Array.isArray(value.units)) return null
  const units: BillingPriceBookUnit[] = []
  for (const item of value.units) {
    if (!isRecord(item)) return null
    if (typeof item.unit !== 'string' || !BILLING_UNITS.includes(item.unit as BillingUnit)) return null
    if (typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice)
      || item.unitPrice < 0 || item.unitPrice > MAX_UNIT_PRICE) return null
    units.push({ unit: item.unit as BillingUnit, unitPrice: item.unitPrice })
  }
  return { currency: value.currency, units }
}

function parseBreakdown(value: unknown): BillingBreakdownLine[] | null {
  if (!Array.isArray(value)) return null
  const lines: BillingBreakdownLine[] = []
  for (const item of value) {
    if (!isRecord(item)) return null
    const { unit, label, count, unitPrice, amount } = item
    if (typeof unit !== 'string' || !BILLING_UNITS.includes(unit as BillingUnit)) return null
    if (typeof label !== 'string' || label === '' || label.length > 40) return null
    if (!Number.isSafeInteger(count) || (count as number) < 0) return null
    if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice)) return null
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return null
    lines.push({ unit: unit as BillingUnit, label, count: count as number, unitPrice, amount })
  }
  return lines
}

function parseRecord(value: unknown): BillingRecord | null {
  if (!isRecord(value)) return null
  const { recordId, period, estimated, status, currency, amount, sourceBreakdown, generatedAt, createdAt, updatedAt } = value
  if (typeof recordId !== 'string' || !SAFE_RECORD_ID.test(recordId)) return null
  if (typeof period !== 'string' || !PERIOD.test(period)) return null
  if (estimated !== true || status !== 'estimated') return null
  if (typeof currency !== 'string' || currency === '' || currency.length > 8) return null
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null
  const breakdown = parseBreakdown(sourceBreakdown)
  if (breakdown === null) return null
  if (!isIso(generatedAt) || !isIso(createdAt) || !isIso(updatedAt)) return null
  return {
    recordId, period, estimated: true, status: 'estimated', currency, amount,
    sourceBreakdown: breakdown, generatedAt, createdAt, updatedAt,
  }
}

function readJsonFile<T>(filePath: string, parse: (value: unknown) => T | null, fallback: T | null): T | 'unavailable' | 'absent' {
  if (!existsSync(filePath)) return 'absent'
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    const value = parse(parsed)
    return value === null ? 'unavailable' : value
  } catch {
    return 'unavailable'
  }
}

function writeJsonFile(filePath: string, payload: unknown): boolean {
  return writeAtomicJson0600(filePath, payload).ok
}

function readPriceBook(root: string): BillingPriceBook | 'unavailable' {
  const result = readJsonFile(billingPriceBookPath(root), parsePriceBook, null)
  if (result === 'unavailable') return 'unavailable'
  return result === 'absent' ? defaultPriceBook() : result
}

export function readBillingStore(root: string): BillingRead {
  const recordsResult = readJsonFile<{ readonly records: BillingRecord[] }>(billingRecordsPath(root), (value) => {
    if (!isRecord(value) || value.schemaVersion !== BILLING_RECORDS_SCHEMA || !Array.isArray(value.records)) return null
    const records: BillingRecord[] = []
    for (const item of value.records) {
      const record = parseRecord(item)
      if (record === null) return null
      records.push(record)
    }
    return { records }
  }, null)
  if (recordsResult === 'unavailable') return { state: 'unavailable' }
  const priceBook = readPriceBook(root)
  if (priceBook === 'unavailable') return { state: 'unavailable' }
  const records = recordsResult === 'absent' ? [] : recordsResult.records
  return { state: 'read', records, priceBook, capturedAt: new Date().toISOString() }
}

// --- usage aggregation -------------------------------------------------------

function readTimestamped(root: string, relativePath: string, field: string, idField: string): readonly { readonly id: string, readonly at: string }[] {
  const filePath = join(root, ...relativePath.split('/'))
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!isRecord(item)) return []
      const id = item[idField]
      const at = item[field]
      return typeof id === 'string' && isIso(at) ? [{ id, at }] : []
    })
  } catch {
    return []
  }
}

const USAGE_SOURCES: Readonly<Record<BillingUnit, { readonly path: string, readonly field: string, readonly idField: string }>> = {
  'flow-run': { path: 'matters/flow-runs.json', field: 'recordedAt', idField: 'runId' },
  'review-report': { path: 'matters/review-reports.json', field: 'createdAt', idField: 'reportId' },
  'outcome-evaluation': { path: 'matters/outcomes.json', field: 'evaluatedAt', idField: 'outcomeId' },
  'playbook-run': { path: 'playbooks/runs.json', field: 'startedAt', idField: 'runRef' },
}

/** `YYYY-MM` → [start, end) ISO instants in UTC. */
function periodRange(period: string): { readonly start: string, readonly end: string } | null {
  if (!PERIOD.test(period)) return null
  const [year, month] = period.split('-').map(Number)
  const start = new Date(Date.UTC(year!, month! - 1, 1))
  const end = new Date(Date.UTC(year!, month!, 1))
  return { start: start.toISOString(), end: end.toISOString() }
}

function computeEstimate(root: string, period: string, priceBook: BillingPriceBook): BillingRecord | null {
  const range = periodRange(period)
  if (range === null) return null
  const priceOf = new Map(priceBook.units.map((unit) => [unit.unit, unit.unitPrice]))
  const breakdown: BillingBreakdownLine[] = BILLING_UNITS.map((unit) => {
    const source = USAGE_SOURCES[unit]
    const events = readTimestamped(root, source.path, source.field, source.idField)
    const count = events.filter((event) => event.at >= range.start && event.at < range.end).length
    const unitPrice = priceOf.get(unit) ?? 0
    return { unit, label: BILLING_UNIT_LABELS[unit], count, unitPrice, amount: round2(count * unitPrice) }
  })
  const amount = round2(breakdown.reduce((sum, line) => sum + line.amount, 0))
  const now = new Date().toISOString()
  return {
    recordId: `BILL-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
    period, estimated: true, status: 'estimated',
    currency: priceBook.currency, amount, sourceBreakdown: breakdown,
    generatedAt: now, createdAt: now, updatedAt: now,
  }
}

const reject = (code: string, message: string): BillingWriteOutcome => ({ state: 'rejected', code, message })

export function mutateBillingStore(root: string, request: BillingWriteRequest): BillingWriteOutcome {
  const current = readBillingStore(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()

  switch (request.kind) {
    case 'billing-generate': {
      const period = request.period ?? new Date().toISOString().slice(0, 7)
      const estimate = computeEstimate(root, period, current.priceBook)
      if (estimate === null) return reject('billing-period-invalid', '账期格式无效，应为 YYYY-MM。')
      const existing = current.records.find((record) => record.period === period)
      const record: BillingRecord = existing === undefined
        ? estimate
        : { ...estimate, recordId: existing.recordId, createdAt: existing.createdAt, updatedAt: now }
      const records = existing === undefined
        ? [...current.records, record]
        : current.records.map((item) => item.period === period ? record : item)
      if (records.length > MAX_RECORDS) return reject('billing-capacity-exceeded', '账单记录数量超出上限。')
      const payload = { schemaVersion: BILLING_RECORDS_SCHEMA, records }
      if (!writeJsonFile(billingRecordsPath(root), payload)) return { state: 'unavailable' }
      return { state: 'saved', entity: 'billing', id: record.recordId, savedAt: now }
    }
    case 'price-book-update': {
      // The store is the last boundary before disk: re-check what the route parser
      // guarantees so a direct caller cannot persist an invalid price book.
      const seen = new Set<string>()
      for (const item of request.units) {
        if (!BILLING_UNITS.includes(item.unit) || seen.has(item.unit)
          || !Number.isFinite(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > MAX_UNIT_PRICE) {
          return reject('price-book-invalid', '价目表条目无效。')
        }
        seen.add(item.unit)
      }
      const units = BILLING_UNITS.map((unit) => {
        const patch = request.units.find((item) => item.unit === unit)
        const existing = current.priceBook.units.find((item) => item.unit === unit)
        return { unit, unitPrice: patch?.unitPrice ?? existing?.unitPrice ?? 0 }
      })
      const priceBook: BillingPriceBook = { currency: current.priceBook.currency, units }
      const payload = { schemaVersion: BILLING_PRICE_BOOK_SCHEMA, ...priceBook }
      if (!writeJsonFile(billingPriceBookPath(root), payload)) return { state: 'unavailable' }
      return { state: 'saved', entity: 'billing', id: 'price-book', savedAt: now }
    }
  }
}
