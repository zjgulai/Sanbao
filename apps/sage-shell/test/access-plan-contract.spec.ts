import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  parseDesktopAccessReceiptReportResponse,
  validateAccessReceiptReportRequest,
  verifyAndParsePulledAccessPlan,
} from '../src/main/commerce/desktop-store-access-plan.js'

// D-68/D-74/D-86: consumer test reads the shared contract home so Sage and Store pin one fixture set.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const PLAN_SCHEMA = join(CONTRACTS_DIR, 'sage-access-plan-v1.schema.json')
const PLAN_FIXTURES = join(CONTRACTS_DIR, 'fixtures/access-plan/contract.fixtures.json')
const RECEIPT_SCHEMA = join(CONTRACTS_DIR, 'sage-access-receipt-v1.schema.json')
const RECEIPT_FIXTURES = join(CONTRACTS_DIR, 'fixtures/access-receipt/contract.fixtures.json')
const available = existsSync(PLAN_SCHEMA) && existsSync(PLAN_FIXTURES)
  && existsSync(RECEIPT_SCHEMA) && existsSync(RECEIPT_FIXTURES)

type Mutation = {
  readonly op: 'set' | 'remove'
  readonly path: readonly (string | number)[]
  readonly value?: unknown
}
type FixtureCase = {
  readonly id: string
  readonly base?: string
  readonly mutations?: readonly Mutation[]
}
type PlanFixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly valid_pulls: readonly (FixtureCase & { readonly record: Record<string, unknown> })[]
  readonly invalid_pulls: readonly (FixtureCase & { readonly base: string; readonly mutations: readonly Mutation[] })[]
}
type ReceiptFixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly valid_requests: readonly (FixtureCase & { readonly record: Record<string, unknown> })[]
  readonly valid_responses: readonly (FixtureCase & { readonly record: Record<string, unknown> })[]
  readonly invalid_requests: readonly (FixtureCase & { readonly base: string; readonly mutations: readonly Mutation[] })[]
  readonly invalid_responses: readonly (FixtureCase & { readonly base: string; readonly mutations: readonly Mutation[] })[]
}
type SchemaLike = { readonly contract_version: string; readonly refusal_codes: readonly { readonly code: string }[] }

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function mutate(base: Record<string, unknown>, mutations: readonly Mutation[]): Record<string, unknown> {
  const record = clone(base)
  for (const mutation of mutations) {
    let current: any = record
    for (const key of mutation.path.slice(0, -1)) current = current[key as keyof typeof current]
    const last = mutation.path[mutation.path.length - 1]
    if (mutation.op === 'set') current[last] = mutation.value
    else delete current[last]
  }
  return record
}

describe.skipIf(!available)('access-plan / access-receipt v1 shared fixtures (Sage consumer)', () => {
  const planSchema = JSON.parse(readFileSync(PLAN_SCHEMA, 'utf8')) as SchemaLike
  const planFixtures = JSON.parse(readFileSync(PLAN_FIXTURES, 'utf8')) as PlanFixtures
  const receiptSchema = JSON.parse(readFileSync(RECEIPT_SCHEMA, 'utf8')) as SchemaLike
  const receiptFixtures = JSON.parse(readFileSync(RECEIPT_FIXTURES, 'utf8')) as ReceiptFixtures
  const nowMs = Date.parse('2026-12-18T08:30:00Z')

  it('pins the same contract versions as the shared contracts', () => {
    expect(planFixtures.contract).toBe('sage-access-plan-v1')
    expect(receiptFixtures.contract).toBe('sage-access-receipt-v1')
    expect(planFixtures.contract_version).toBe('1.0')
    expect(receiptFixtures.contract_version).toBe('1.0')
    expect(planSchema.contract_version).toBe(planFixtures.contract_version)
    expect(receiptSchema.contract_version).toBe(receiptFixtures.contract_version)
  })

  it('declares the Store refusal codes used by the desktop AccessPlan flow', () => {
    const planCodes = new Set(planSchema.refusal_codes.map((row) => row.code))
    for (const code of ['ACCESS_PLAN_NOT_FOUND', 'ACCOUNT_MISMATCH', 'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED', 'CLAIM_TICKET_EXPIRED', 'INVALID_CLAIM_TICKET']) {
      expect(planCodes.has(code), `missing plan refusal code ${code}`).toBe(true)
    }
    const receiptCodes = new Set(receiptSchema.refusal_codes.map((row) => row.code))
    for (const code of ['IDEMPOTENCY_CONFLICT', 'PLAN_DIGEST_MISMATCH', 'PLAN_ALREADY_FINALIZED', 'INVALID_RECEIPT_ITEM', 'INCOMPLETE_RECEIPT_ITEMS']) {
      expect(receiptCodes.has(code), `missing receipt refusal code ${code}`).toBe(true)
    }
  })

  it.each(planFixtures.valid_pulls)('accepts valid pull $id', (item) => {
    const parsed = verifyAndParsePulledAccessPlan(item.record, {
      requestedPlanCode: String(item.record.plan_code),
      expectedAccountId: String(item.record.account_id),
      nowMs,
    })
    expect(parsed.state).toBe('read')
  })

  it.each(planFixtures.invalid_pulls)('refuses invalid pull $id', (item) => {
    const base = planFixtures.valid_pulls.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    const record = mutate(base!.record, item.mutations)
    const parsed = verifyAndParsePulledAccessPlan(record, {
      requestedPlanCode: String(base!.record.plan_code),
      expectedAccountId: String(base!.record.account_id),
      nowMs,
    })
    expect(parsed.state).toBe('refused')
  })

  it.each(receiptFixtures.valid_requests)('accepts valid receipt request $id', (item) => {
    expect(validateAccessReceiptReportRequest(item.record as never)).not.toBeNull()
  })

  it.each(receiptFixtures.invalid_requests)('rejects invalid receipt request $id', (item) => {
    const base = receiptFixtures.valid_requests.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    expect(validateAccessReceiptReportRequest(mutate(base!.record, item.mutations) as never)).toBeNull()
  })

  it.each(receiptFixtures.valid_responses)('parses valid receipt response $id', (item) => {
    expect(parseDesktopAccessReceiptReportResponse(item.record)).not.toBeNull()
  })

  it.each(receiptFixtures.invalid_responses)('rejects invalid receipt response $id', (item) => {
    const base = receiptFixtures.valid_responses.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    expect(parseDesktopAccessReceiptReportResponse(mutate(base!.record, item.mutations))).toBeNull()
  })
})

if (!available) {
  console.warn(`[access-plan-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
