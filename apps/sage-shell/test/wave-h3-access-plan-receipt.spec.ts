import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import type { AccessReceiptReportRequestWire } from '../src/domain/access-plan-contracts.js'
import {
  computeFrozenPlanDigest,
  computeWirePayloadSha256,
  parseDesktopAccessReceiptReportResponse,
  resolveHostSignatureVerificationState,
  validateAccessReceiptReportRequest,
  validateStoreExecutionScope,
  verifyAndParsePulledAccessPlan,
} from '../src/main/commerce/desktop-store-access-plan.js'

const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const PLAN_FIXTURES_PATH = join(CONTRACTS_DIR, 'fixtures/access-plan/contract.fixtures.json')
const RECEIPT_FIXTURES_PATH = join(CONTRACTS_DIR, 'fixtures/access-receipt/contract.fixtures.json')
const fixturesAvailable = existsSync(PLAN_FIXTURES_PATH) && existsSync(RECEIPT_FIXTURES_PATH)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !fixturesAvailable) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED: missing access-plan/receipt fixtures at ${CONTRACTS_DIR}`)
}

const NOW_MS = Date.parse('2026-12-18T08:30:00Z')
const PLAN_CODE = 'AP-20261218-H314'
const RECEIPT_FULL_DIGEST = '188ac3e4556017107743e47ec935221df74e0eebac2d6ccaeb22c245a2844c7c'

type Mutation = {
  readonly op: 'set' | 'remove'
  readonly path: readonly (string | number)[]
  readonly value?: unknown
}

type FixtureCase = {
  readonly id: string
  readonly base?: string
  readonly mutations?: readonly Mutation[]
  readonly record?: Record<string, unknown>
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

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function recomputePlanDigests(record: Record<string, any>): void {
  const digest = computeWirePayloadSha256(record.envelope.payload)
  if (digest === null) return
  record.envelope.payload_sha256 = digest
  if (typeof record.envelope.wire_payload_sha256 === 'string') {
    record.envelope.wire_payload_sha256 = digest
  }
  record.verification_hint.expected_payload_sha256 = digest
  if (typeof record.verification_hint.expected_wire_payload_sha256 === 'string') {
    record.verification_hint.expected_wire_payload_sha256 = digest
  }
}

function mutate(base: Record<string, unknown>, mutations: readonly Mutation[]): Record<string, any> {
  const record = cloneJson(base) as Record<string, any>
  for (const mutation of mutations) {
    let current: any = record
    for (const key of mutation.path.slice(0, -1)) current = current[key as keyof typeof current]
    const last = mutation.path[mutation.path.length - 1]
    if (mutation.op === 'set') current[last] = mutation.value
    else delete current[last]
  }
  return record
}

function rehashFixtureRecord(record: Record<string, any>): Record<string, any> {
  const copy = cloneJson(record)
  const hex64 = /^[0-9a-f]{64}$/u
  if (copy.envelope !== undefined && copy.envelope !== null && copy.envelope.payload !== undefined) {
    const digest = computeFrozenPlanDigest(copy.envelope.payload)
    if (digest !== null) {
      if (typeof copy.envelope.payload_sha256 === 'string' && hex64.test(copy.envelope.payload_sha256)) {
        copy.envelope.payload_sha256 = digest
      }
      if (typeof copy.envelope.wire_payload_sha256 === 'string' && hex64.test(copy.envelope.wire_payload_sha256)) {
        copy.envelope.wire_payload_sha256 = digest
      }
      if (
        typeof copy.verification_hint?.expected_payload_sha256 === 'string'
        && hex64.test(copy.verification_hint.expected_payload_sha256)
      ) {
        copy.verification_hint.expected_payload_sha256 = digest
      }
      if (
        typeof copy.verification_hint?.expected_wire_payload_sha256 === 'string'
        && hex64.test(copy.verification_hint.expected_wire_payload_sha256)
      ) {
        copy.verification_hint.expected_wire_payload_sha256 = digest
      }
    }
  }
  return copy
}

function parsePull(record: Record<string, any>) {
  return verifyAndParsePulledAccessPlan(record, {
    requestedPlanCode: String(record.plan_code),
    expectedAccountId: String(record.account_id),
    nowMs: NOW_MS,
  })
}

function makeReceiptRequest(planSha256: string, overrides: Readonly<Record<string, unknown>> = {}): AccessReceiptReportRequestWire {
  return {
    idempotency_key: 'receipt-h3-0001',
    host_instance_id: 'host-h3-01',
    host_version: '0.3.0',
    plan_sha256: planSha256,
    retain_safe_components: true,
    retained_safe_components: true,
    reported_at: '2026-12-18T09:00:00Z',
    host_key_id: 'host-key-001',
    items: [
      {
        slug: 'content-review',
        asset_kind: 'workflow',
        required: true,
        state: 'succeeded',
        retained_safe: true,
        reason_code: '',
        message: '',
      },
    ],
    ...overrides,
  } as AccessReceiptReportRequestWire
}

function makeReceiptResponse(
  planSha256: string,
  receiptOverrides: Readonly<Record<string, unknown>> = {},
): Record<string, any> {
  return {
    plan_code: PLAN_CODE,
    plan_state: 'succeeded',
    idempotent_replay: false,
    receipt: {
      receipt_id: '33333333-3333-4333-8333-333333333333',
      overall_state: 'succeeded',
      retained_safe_components: true,
      host_instance_id: 'host-h3-01',
      host_version: '0.3.0',
      plan_sha256: planSha256,
      items: [
        {
          slug: 'content-review',
          asset_kind: 'workflow',
          required: true,
          state: 'succeeded',
          retained_safe: true,
          reason_code: '',
          message: '',
        },
      ],
      reported_at: '2026-12-18T09:00:00Z',
      created_at: '2026-12-18T09:00:01Z',
      ...receiptOverrides,
    },
  }
}

describe('Wave H3 Epoch 1.4: AccessReceipt host_key_id / host_signature rules', () => {
  it('validates host_key_id and host_signature bounds on receipt requests', () => {
    const valid = makeReceiptRequest(RECEIPT_FULL_DIGEST)
    expect(validateAccessReceiptReportRequest(valid)).not.toBeNull()
    expect(validateAccessReceiptReportRequest(makeReceiptRequest(RECEIPT_FULL_DIGEST, {
      host_signature: 's'.repeat(256),
      host_key_id: 'host-key-001',
    }))).not.toBeNull()
    expect(validateAccessReceiptReportRequest(makeReceiptRequest(RECEIPT_FULL_DIGEST, { host_key_id: '' }))).toBeNull()
    expect(validateAccessReceiptReportRequest(makeReceiptRequest(RECEIPT_FULL_DIGEST, { host_key_id: 'k'.repeat(65) }))).toBeNull()
    expect(validateAccessReceiptReportRequest(makeReceiptRequest(RECEIPT_FULL_DIGEST, { host_key_id: 42 } as never))).toBeNull()
    expect(validateAccessReceiptReportRequest(makeReceiptRequest(RECEIPT_FULL_DIGEST, {
      host_signature: 's'.repeat(257),
    }))).toBeNull()
  })

  it('parses host_signature_verification_state, enforces host_key_id for verified, and defaults absent state to unverified', () => {
    const unverified = makeReceiptResponse(RECEIPT_FULL_DIGEST, {
      host_key_id: 'host-key-001',
      host_signature_verification_state: 'unverified',
    })
    const parsedUnverified = parseDesktopAccessReceiptReportResponse(unverified)
    expect(parsedUnverified).not.toBeNull()
    expect(parsedUnverified?.receipt.host_key_id).toBe('host-key-001')
    expect(resolveHostSignatureVerificationState(parsedUnverified!.receipt)).toBe('unverified')

    const absent = makeReceiptResponse(RECEIPT_FULL_DIGEST)
    const parsedAbsent = parseDesktopAccessReceiptReportResponse(absent)
    expect(parsedAbsent).not.toBeNull()
    expect(resolveHostSignatureVerificationState(parsedAbsent!.receipt)).toBe('unverified')

    const verified = makeReceiptResponse(RECEIPT_FULL_DIGEST, {
      host_key_id: 'host-key-001',
      host_signature_verification_state: 'verified',
    })
    const parsedVerified = parseDesktopAccessReceiptReportResponse(verified)
    expect(parsedVerified).not.toBeNull()
    expect(resolveHostSignatureVerificationState(parsedVerified!.receipt)).toBe('verified')

    const verifiedWithoutKey = makeReceiptResponse(RECEIPT_FULL_DIGEST, {
      host_signature_verification_state: 'verified',
    })
    expect(parseDesktopAccessReceiptReportResponse(verifiedWithoutKey)).toBeNull()

    const badState = makeReceiptResponse(RECEIPT_FULL_DIGEST, {
      host_key_id: 'host-key-001',
      host_signature_verification_state: 'trusted',
    })
    expect(parseDesktopAccessReceiptReportResponse(badState)).toBeNull()

    // Never treat a missing-state receipt carrying a key as verified.
    expect(resolveHostSignatureVerificationState({ host_key_id: 'host-key-001' })).toBe('unverified')
  })

  it('accepts all 5 receipt overall_state values and rejects unknown/extra fields on responses', () => {
    for (const state of ['succeeded', 'failed', 'pending', 'unknown', 'partial_blocked']) {
      const parsed = parseDesktopAccessReceiptReportResponse(
        makeReceiptResponse(RECEIPT_FULL_DIGEST, { overall_state: state }),
      )
      expect(parsed?.receipt.overall_state, state).toBe(state)
    }
    expect(parseDesktopAccessReceiptReportResponse(
      makeReceiptResponse(RECEIPT_FULL_DIGEST, { overall_state: 'degraded' }),
    )).toBeNull()
    expect(parseDesktopAccessReceiptReportResponse({
      ...makeReceiptResponse(RECEIPT_FULL_DIGEST),
      unknown_field: true,
    })).toBeNull()
    expect(parseDesktopAccessReceiptReportResponse(
      makeReceiptResponse(RECEIPT_FULL_DIGEST, { ghost_receipt_field: true }),
    )).toBeNull()
    expect(validateAccessReceiptReportRequest({
      ...makeReceiptRequest(RECEIPT_FULL_DIGEST),
      ghost_request_field: true,
    } as never)).toBeNull()
  })
})

describe.skipIf(!fixturesAvailable)('Wave H3 Epoch 1.4 shared fixtures (Sage consumer)', () => {
  const planFixtures = JSON.parse(readFileSync(PLAN_FIXTURES_PATH, 'utf8')) as PlanFixtures
  const receiptFixtures = JSON.parse(readFileSync(RECEIPT_FIXTURES_PATH, 'utf8')) as ReceiptFixtures

  it('pins Epoch 1.4 fixture contract versions', () => {
    expect(planFixtures.contract).toBe('sage-access-plan-v1')
    expect(receiptFixtures.contract).toBe('sage-access-receipt-v1')
    expect(planFixtures.contract_version).toBe('1.4')
    expect(receiptFixtures.contract_version).toBe('1.4')
  })

  it.each(planFixtures.valid_pulls)('accepts Epoch 1.4 valid pull $id with valid StoreExecutionScope and canonical wire digest', (item) => {
    const parsed = parsePull(item.record)
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return
    const envelope = item.record.envelope as Record<string, any>
    const hint = item.record.verification_hint as Record<string, any>
    expect(parsed.data.frozenPlanDigest).toBe(envelope.payload_sha256)
    expect(parsed.data.frozenPlanDigest).toBe(envelope.wire_payload_sha256)
    expect(parsed.data.frozenPlanDigest).toBe(hint.expected_payload_sha256)
    expect(parsed.data.frozenPlanDigest).toBe(hint.expected_wire_payload_sha256)
    expect(validateStoreExecutionScope(envelope.payload.operating_scope)).not.toBeNull()
    expect(parsed.data.envelope.wire_payload_sha256).toBe(envelope.wire_payload_sha256)
    expect(parsed.data.verification_hint.expected_wire_payload_sha256).toBe(hint.expected_wire_payload_sha256)
  })

  it('recomputes fixture payload/wire digest including seat_id and rejects a seat_id-stripped double hash', () => {
    const partial = planFixtures.valid_pulls.find((row) => row.id === 'pull-partial-blocked')
    expect(partial).toBeDefined()
    const envelope = partial!.record.envelope as Record<string, any>
    const digest = computeWirePayloadSha256(envelope.payload)!
    expect(digest).toBe(envelope.payload_sha256)
    expect(digest).toBe(envelope.wire_payload_sha256)

    const strippedPayload = cloneJson(envelope.payload)
    const seatIds = strippedPayload.items
      .map((item: Record<string, unknown>) => item.seat_id)
      .filter((seatId: unknown) => typeof seatId === 'string')
    expect(seatIds.length).toBeGreaterThan(0)
    for (const item of strippedPayload.items) delete item.seat_id
    const strippedDigest = computeWirePayloadSha256(strippedPayload)!
    expect(strippedDigest).not.toBe(digest)

    const attacked = cloneJson(partial!.record)
    attacked.envelope.payload_sha256 = strippedDigest
    attacked.envelope.wire_payload_sha256 = strippedDigest
    attacked.verification_hint.expected_payload_sha256 = strippedDigest
    attacked.verification_hint.expected_wire_payload_sha256 = strippedDigest
    expect(parsePull(attacked)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })
  })

  it('accepts automation_slot on the 5th Sanbao bucket (自动化) and rejects non-boolean values', () => {
    const partial = planFixtures.valid_pulls.find((row) => row.id === 'pull-partial-blocked')
    expect(partial).toBeDefined()
    const record = cloneJson(partial!.record) as Record<string, any>
    record.envelope.payload.items[0].automation_slot = true
    recomputePlanDigests(record)
    const parsed = parsePull(record)
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return
    expect(parsed.data.envelope.payload.items[0]?.automation_slot).toBe(true)
    expect(parsed.data.envelope.payload.sanbao_resource_mapping['自动化'].length).toBeGreaterThan(0)
    expect(parsed.data.envelope.payload.logical_plan_bridge?.authority_ref).toBe('store.sagegogo.com')

    const badRecord = cloneJson(partial!.record) as Record<string, any>
    badRecord.envelope.payload.items[0].automation_slot = 'true'
    recomputePlanDigests(badRecord)
    expect(parsePull(badRecord)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it.each(planFixtures.invalid_pulls)('refuses Epoch 1.4 invalid pull $id (raw tamper and re-hashed payload)', (item) => {
    const base = planFixtures.valid_pulls.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    const record = mutate(base!.record, item.mutations)
    expect(parsePull(record).state).toBe('refused')
    expect(parsePull(rehashFixtureRecord(record)).state).toBe('refused')
  })

  it.each(receiptFixtures.valid_requests)('accepts Epoch 1.4 valid receipt request $id', (item) => {
    const validated = validateAccessReceiptReportRequest(item.record as never)
    expect(validated).not.toBeNull()
    if (item.id === 'request-full') {
      expect(validated?.host_key_id).toBe('host-key-001')
    }
  })

  it.each(receiptFixtures.invalid_requests)('rejects Epoch 1.4 invalid receipt request $id', (item) => {
    const base = receiptFixtures.valid_requests.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    expect(validateAccessReceiptReportRequest(mutate(base!.record, item.mutations) as never)).toBeNull()
  })

  it.each(receiptFixtures.valid_responses)('parses Epoch 1.4 valid receipt response $id', (item) => {
    const parsed = parseDesktopAccessReceiptReportResponse(item.record)
    expect(parsed).not.toBeNull()
    if (item.id === 'response-succeeded') {
      expect(parsed?.receipt.host_key_id).toBe('host-key-001')
      expect(parsed?.receipt.host_signature_verification_state).toBe('unverified')
      expect(resolveHostSignatureVerificationState(parsed!.receipt)).toBe('unverified')
    }
    if (item.id === 'response-partial-replay') {
      expect(parsed?.receipt.host_key_id).toBeUndefined()
      expect(resolveHostSignatureVerificationState(parsed!.receipt)).toBe('unverified')
    }
  })

  it.each(receiptFixtures.invalid_responses)('rejects Epoch 1.4 invalid receipt response $id', (item) => {
    const base = receiptFixtures.valid_responses.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    expect(parseDesktopAccessReceiptReportResponse(mutate(base!.record, item.mutations))).toBeNull()
  })
})

if (!fixturesAvailable) {
  console.warn(`[wave-h3-access-plan-receipt] fixture suite skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
