import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { BillingWriteRequest } from '../src/appservice/contracts.js'
import {
  BILLING_PRICE_BOOK_SCHEMA,
  BILLING_RECORDS_SCHEMA,
  billingPriceBookPath,
  billingRecordsPath,
  mutateBillingStore,
  readBillingStore,
} from '../src/main/commerce/billing-store.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-billing-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function seedUsage(dir: string): void {
  mkdirSync(join(dir, 'matters'), { recursive: true })
  mkdirSync(join(dir, 'playbooks'), { recursive: true })
  const inPeriod = '2026-11-05T10:00:00.000Z'
  const outPeriod = '2026-10-05T10:00:00.000Z'
  writeFileSync(join(dir, 'matters', 'flow-runs.json'), JSON.stringify([
    { runId: 'flr-1', flowId: 'wf-1', ownerExpertIds: ['AGT-015'], handoffContract: '', failurePolicy: 'completed-with-failures', recordedAt: inPeriod },
    { runId: 'flr-2', flowId: 'wf-1', ownerExpertIds: ['AGT-019'], handoffContract: '', failurePolicy: 'completed-with-failures', recordedAt: outPeriod },
  ]), 'utf8')
  writeFileSync(join(dir, 'matters', 'review-reports.json'), JSON.stringify([
    { reportId: 'RPT-1', matterId: 'm', artifactId: null, verdict: 'pass', expertIds: [], createdAt: inPeriod, updatedAt: inPeriod },
    { reportId: 'RPT-2', matterId: 'm', artifactId: null, verdict: 'pass', expertIds: [], createdAt: inPeriod, updatedAt: inPeriod },
  ]), 'utf8')
  writeFileSync(join(dir, 'matters', 'outcomes.json'), JSON.stringify([
    { outcomeId: 'out-1', verdict: 'ok', maxIterations: 1, evaluatedAt: inPeriod },
  ]), 'utf8')
  writeFileSync(join(dir, 'playbooks', 'runs.json'), JSON.stringify([
    { runRef: 'run-1', playbookRef: 'pb-1', playbookName: '巡检', stepCount: 3, startedAt: inPeriod },
  ]), 'utf8')
}

const savedId = (outcome: ReturnType<typeof mutateBillingStore>): string => {
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('unreachable')
  return outcome.id
}

describe('billing store', () => {
  it('reads absent stores as honest empty records plus the default price book', () => {
    const read = readBillingStore(root())
    expect(read.state).toBe('read')
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.records).toEqual([])
    expect(read.priceBook.units).toHaveLength(4)
    expect(read.priceBook.units.every((unit) => unit.unitPrice === 0)).toBe(true)
  })

  it('generates a period estimate from the real usage ledgers × price book', () => {
    const dir = root()
    seedUsage(dir)
    mutateBillingStore(dir, { kind: 'price-book-update', units: [
      { unit: 'flow-run', unitPrice: 2 },
      { unit: 'review-report', unitPrice: 1.5 },
      { unit: 'outcome-evaluation', unitPrice: 0.5 },
      { unit: 'playbook-run', unitPrice: 3 },
    ] })
    const id = savedId(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-11' }))
    expect(id).toMatch(/^BILL-[A-Z0-9]{8}$/u)
    const read = readBillingStore(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.records).toHaveLength(1)
    const record = read.records[0]!
    expect(record.period).toBe('2026-11')
    expect(record.estimated).toBe(true)
    expect(record.status).toBe('estimated')
    const byUnit = new Map(record.sourceBreakdown.map((line) => [line.unit, line]))
    expect(byUnit.get('flow-run')).toMatchObject({ count: 1, unitPrice: 2, amount: 2 })
    expect(byUnit.get('review-report')).toMatchObject({ count: 2, unitPrice: 1.5, amount: 3 })
    expect(byUnit.get('outcome-evaluation')).toMatchObject({ count: 1, unitPrice: 0.5, amount: 0.5 })
    expect(byUnit.get('playbook-run')).toMatchObject({ count: 1, unitPrice: 3, amount: 3 })
    expect(record.amount).toBe(8.5)
    expect(record.currency).toBe('CNY')
    // October's flow run must not leak into November.
    const oct = savedId(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-10' }))
    expect(oct).not.toBe(id)
    const read2 = readBillingStore(dir)
    if (read2.state !== 'read') throw new Error('unreachable')
    const octRecord = read2.records.find((item) => item.period === '2026-10')
    expect(octRecord?.sourceBreakdown.find((line) => line.unit === 'flow-run')?.count).toBe(1)
    expect(octRecord?.amount).toBe(2)
  })

  it('regenerating a period replaces its single record and keeps the id', () => {
    const dir = root()
    seedUsage(dir)
    const first = savedId(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-11' }))
    const second = savedId(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-11' }))
    expect(second).toBe(first)
    const read = readBillingStore(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.records).toHaveLength(1)
    expect(read.records[0]?.recordId).toBe(first)
  })

  it('rejects an invalid period and out-of-range prices at the parser/store boundary', () => {
    const dir = root()
    expect(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-13' } as BillingWriteRequest))
      .toMatchObject({ state: 'rejected', code: 'billing-period-invalid' })
    expect(mutateBillingStore(dir, { kind: 'price-book-update', units: [{ unit: 'flow-run', unitPrice: -1 }] }))
      .toMatchObject({ state: 'rejected' })
  })

  it('reports unavailable on malformed store files instead of an empty read', () => {
    const dir = root()
    mkdirSync(join(dir, 'billing'), { recursive: true })
    writeFileSync(billingRecordsPath(dir), '{not json', 'utf8')
    expect(readBillingStore(dir)).toEqual({ state: 'unavailable' })
    writeFileSync(billingRecordsPath(dir), JSON.stringify({ schemaVersion: 'bogus', records: [] }), 'utf8')
    expect(readBillingStore(dir)).toEqual({ state: 'unavailable' })
    writeFileSync(billingRecordsPath(dir), JSON.stringify({ schemaVersion: BILLING_RECORDS_SCHEMA, records: [{ recordId: 'bad' }] }), 'utf8')
    expect(readBillingStore(dir)).toEqual({ state: 'unavailable' })
    writeFileSync(billingPriceBookPath(dir), JSON.stringify({ schemaVersion: 'bogus' }), 'utf8')
    writeFileSync(billingRecordsPath(dir), JSON.stringify({ schemaVersion: BILLING_RECORDS_SCHEMA, records: [] }), 'utf8')
    expect(readBillingStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateBillingStore(dir, { kind: 'billing-generate', period: '2026-11' })).toEqual({ state: 'unavailable' })
  })

  it('price-book round-trips through the file and survives a fresh read', () => {
    const dir = root()
    mutateBillingStore(dir, { kind: 'price-book-update', units: [{ unit: 'flow-run', unitPrice: 4.25 }] })
    const raw = JSON.parse(readFileSync(billingPriceBookPath(dir), 'utf8'))
    expect(raw.schemaVersion).toBe(BILLING_PRICE_BOOK_SCHEMA)
    const read = readBillingStore(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.priceBook.units.find((unit) => unit.unit === 'flow-run')?.unitPrice).toBe(4.25)
    expect(read.priceBook.units.find((unit) => unit.unit === 'review-report')?.unitPrice).toBe(0)
  })
})
