import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  ACCESS_PLAN_SEAT_ID_RE,
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  type AccessPlanItemWire,
  type AccessPlanSanbaoBucketLabel,
} from '../src/domain/access-plan-contracts.js'
import { createAccessPlanCoordinator } from '../src/main/commerce/access-plan-coordinator.js'
import { isAccessPlanItemCompatible } from '../src/main/commerce/access-plan-item-mounters.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import {
  computeFrozenPlanDigest,
  parseDesktopAccessReceiptReportResponse,
  validateAccessReceiptReportRequest,
  verifyAndParsePulledAccessPlan,
} from '../src/main/commerce/desktop-store-access-plan.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

// D-68/D-74/D-86: consumer test reads the shared contract home so Sage and Store pin one fixture set.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const PLAN_SCHEMA = join(CONTRACTS_DIR, 'sage-access-plan-v1.schema.json')
const PLAN_FIXTURES = join(CONTRACTS_DIR, 'fixtures/access-plan/contract.fixtures.json')
const RECEIPT_SCHEMA = join(CONTRACTS_DIR, 'sage-access-receipt-v1.schema.json')
const RECEIPT_FIXTURES = join(CONTRACTS_DIR, 'fixtures/access-receipt/contract.fixtures.json')
const CAPABILITY_BINDING = join(CONTRACTS_DIR, 'bindings/capability-binding.v1.json')
const SEAT_BINDINGS = join(CONTRACTS_DIR, 'bindings/seat-bindings.v1.json')
const available = existsSync(PLAN_SCHEMA) && existsSync(PLAN_FIXTURES)
  && existsSync(RECEIPT_SCHEMA) && existsSync(RECEIPT_FIXTURES)
  && existsSync(CAPABILITY_BINDING) && existsSync(SEAT_BINDINGS)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !available) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing access-plan/receipt contracts at ${CONTRACTS_DIR}`)
}

const FIVE_SANBAO_BUCKETS: readonly AccessPlanSanbaoBucketLabel[] = [
  '工作流',
  '专家',
  '知识中心',
  '扩展',
  '自动化',
]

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
type PlanSchemaLike = {
  readonly contract_version: string
  readonly seat_id_pattern: string
  readonly refusal_codes: readonly { readonly code: string }[]
  readonly $defs: {
    readonly SanbaoBucket: { readonly enum: readonly string[] }
    readonly SeatId: { readonly pattern: string }
    readonly ExplicitGapEngineInterface: { readonly pattern: string }
    readonly KnownSemanticEngineInterface: { readonly enum: readonly string[] }
  }
}
type ReceiptSchemaLike = {
  readonly contract_version: string
  readonly refusal_codes: readonly { readonly code: string }[]
}
type CapabilityBindingDoc = {
  readonly entries: readonly {
    readonly binding_id: string
    readonly seat_ids: readonly string[]
    readonly sanbao_bucket?: string
  }[]
}
type SeatBindingsDoc = {
  readonly seat_id_pattern: string
  readonly primary_join_key: string
  readonly seats: readonly { readonly seat_id: string }[]
  readonly cold_start_bundles: readonly {
    readonly bundle_id: string
    readonly required_seat_ids: readonly string[]
    readonly optional_seat_ids: readonly string[]
    readonly readonly_oversight_seat_ids: readonly string[]
  }[]
}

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

function rehashPayloadIfPresent(record: Record<string, unknown>): Record<string, unknown> {
  const copy = clone(record)
  const envelope = copy.envelope
  if (typeof envelope !== 'object' || envelope === null || !('payload' in envelope)) return copy
  const digest = computeFrozenPlanDigest((envelope as Record<string, unknown>).payload)
  if (digest === null) return copy
  ;(envelope as Record<string, unknown>).payload_sha256 = digest
  const hint = copy.verification_hint
  if (typeof hint === 'object' && hint !== null && 'expected_payload_sha256' in hint) {
    const rawExpected = (hint as Record<string, unknown>).expected_payload_sha256
    if (typeof rawExpected === 'string' && /^[0-9a-f]{64}$/u.test(rawExpected)) {
      ;(hint as Record<string, unknown>).expected_payload_sha256 = digest
    }
  }
  return copy
}

describe.skipIf(!available)('access-plan / access-receipt v1 shared fixtures (Sage consumer)', () => {
  const planSchema = JSON.parse(readFileSync(PLAN_SCHEMA, 'utf8')) as PlanSchemaLike
  const planFixtures = JSON.parse(readFileSync(PLAN_FIXTURES, 'utf8')) as PlanFixtures
  const receiptSchema = JSON.parse(readFileSync(RECEIPT_SCHEMA, 'utf8')) as ReceiptSchemaLike
  const receiptFixtures = JSON.parse(readFileSync(RECEIPT_FIXTURES, 'utf8')) as ReceiptFixtures
  const capabilityBinding = JSON.parse(readFileSync(CAPABILITY_BINDING, 'utf8')) as CapabilityBindingDoc
  const seatBindings = JSON.parse(readFileSync(SEAT_BINDINGS, 'utf8')) as SeatBindingsDoc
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
    for (const code of [
      'ACCESS_PLAN_NOT_FOUND',
      'ACCOUNT_MISMATCH',
      'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED',
      'CLAIM_TICKET_EXPIRED',
      'INVALID_CLAIM_TICKET',
      'PLAN_SNAPSHOT_MISMATCH',
      'EXPLICIT_GAP_NOT_MOUNTABLE',
      'ACCOUNT_CONTEXT_REQUIRED',
      'PROVISIONING_RATE_LIMITED',
      'access-plan-partial-blocked',
    ]) {
      expect(planCodes.has(code), `missing plan refusal code ${code}`).toBe(true)
    }
    const receiptCodes = new Set(receiptSchema.refusal_codes.map((row) => row.code))
    for (const code of [
      'IDEMPOTENCY_CONFLICT',
      'PLAN_DIGEST_MISMATCH',
      'PLAN_SNAPSHOT_MISMATCH',
      'PLAN_ALREADY_FINALIZED',
      'INVALID_RECEIPT_ITEM',
      'INCOMPLETE_RECEIPT_ITEMS',
      'ACCOUNT_CONTEXT_REQUIRED',
      'access-plan-partial-blocked',
    ]) {
      expect(receiptCodes.has(code), `missing receipt refusal code ${code}`).toBe(true)
    }
  })

  it('aligns 5 desktop SanbaoBucket categories across schema, golden fixture mapping, and item parser', () => {
    expect(planSchema.$defs.SanbaoBucket.enum).toEqual(FIVE_SANBAO_BUCKETS)
    const partialFixture = planFixtures.valid_pulls.find((row) => row.id === 'pull-partial-blocked')
    expect(partialFixture).toBeDefined()
    const parsed = verifyAndParsePulledAccessPlan(partialFixture!.record, {
      requestedPlanCode: String(partialFixture!.record.plan_code),
      expectedAccountId: String(partialFixture!.record.account_id),
      nowMs,
    })
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return
    for (const bucket of FIVE_SANBAO_BUCKETS) {
      expect(parsed.data.envelope.payload.sanbao_resource_mapping[bucket].length, `bucket ${bucket}`).toBeGreaterThan(0)
    }

    for (const bucket of FIVE_SANBAO_BUCKETS) {
      const candidate = rehashPayloadIfPresent(
        mutate(planFixtures.valid_pulls[0]!.record, [
          { op: 'set', path: ['envelope', 'payload', 'items', 0, 'sanbao_bucket'], value: bucket },
        ]),
      )
      const outcome = verifyAndParsePulledAccessPlan(candidate, {
        requestedPlanCode: String(candidate.plan_code),
        expectedAccountId: String(candidate.account_id),
        nowMs,
      })
      expect(outcome.state, `bucket ${bucket} should parse`).toBe('read')
    }
  })

  it('enforces immutable SeatId MGT-001..003 / AGT-001..050 across schema, bindings, and parser', () => {
    expect(planSchema.seat_id_pattern).toBe('^(MGT-00[1-3]|AGT-0(0[1-9]|[1-4][0-9]|50))$')
    expect(planSchema.$defs.SeatId.pattern).toBe(planSchema.seat_id_pattern)
    expect(seatBindings.seat_id_pattern).toBe(planSchema.seat_id_pattern)
    expect(seatBindings.primary_join_key).toBe('seat_id')
    const schemaRx = new RegExp(planSchema.seat_id_pattern)

    const validBoundaryIds = [
      'MGT-001',
      'MGT-002',
      'MGT-003',
      ...Array.from({ length: 50 }, (_, idx) => `AGT-${String(idx + 1).padStart(3, '0')}`),
    ]
    for (const sid of validBoundaryIds) {
      expect(schemaRx.test(sid), `schema accept ${sid}`).toBe(true)
      expect(ACCESS_PLAN_SEAT_ID_RE.test(sid), `consumer accept ${sid}`).toBe(true)
    }
    for (const bad of ['MGT-000', 'MGT-004', 'AGT-000', 'AGT-051', 'AGT-100', 'specialist-seat-01', 'specialist-seat-30']) {
      expect(schemaRx.test(bad), `schema reject ${bad}`).toBe(false)
      expect(ACCESS_PLAN_SEAT_ID_RE.test(bad), `consumer reject ${bad}`).toBe(false)
    }

    for (const entry of capabilityBinding.entries) {
      for (const sid of entry.seat_ids) {
        expect(ACCESS_PLAN_SEAT_ID_RE.test(sid), `${entry.binding_id}:${sid}`).toBe(true)
      }
    }
    for (const seat of seatBindings.seats) {
      expect(ACCESS_PLAN_SEAT_ID_RE.test(seat.seat_id), seat.seat_id).toBe(true)
    }
    expect(seatBindings.cold_start_bundles.map((b) => b.required_seat_ids.length)).toEqual([5, 5, 6])
    for (const bundle of seatBindings.cold_start_bundles) {
      for (const sid of [
        ...bundle.required_seat_ids,
        ...bundle.optional_seat_ids,
        ...bundle.readonly_oversight_seat_ids,
      ]) {
        expect(ACCESS_PLAN_SEAT_ID_RE.test(sid), `${bundle.bundle_id}:${sid}`).toBe(true)
      }
    }
  })

  it('accepts mountable semantic engine interfaces while blocking gap-*-v1 placeholders', () => {
    const schemaGapRx = new RegExp(planSchema.$defs.ExplicitGapEngineInterface.pattern)
    const sampleBaseItem: AccessPlanItemWire = {
      slug: 'sample-item',
      asset_kind: 'workflow',
      pinned_version: '1.2.0',
      capability_standard_version: '1.2.0',
      engine_interface_version: 'mcp-review-v1',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '工作流',
      required_connectors: [],
    }
    for (const iface of planSchema.$defs.KnownSemanticEngineInterface.enum) {
      expect(schemaGapRx.test(iface), `${iface} must not match gap regex`).toBe(false)
      expect(EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(iface), `${iface} consumer gap regex`).toBe(false)
      expect(
        isAccessPlanItemCompatible({ ...sampleBaseItem, engine_interface_version: iface }),
        `isAccessPlanItemCompatible(${iface})`,
      ).toBe(true)
    }

    for (const gapIface of ['gap-skill-v1', 'gap-connector-v1', 'gap-workbench-v1.0']) {
      expect(schemaGapRx.test(gapIface), `schema gap match ${gapIface}`).toBe(true)
      expect(EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(gapIface), `consumer gap match ${gapIface}`).toBe(true)
      expect(isAccessPlanItemCompatible({ ...sampleBaseItem, engine_interface_version: gapIface })).toBe(false)

      const rehashedGap = rehashPayloadIfPresent(
        mutate(planFixtures.valid_pulls[0]!.record, [
          { op: 'set', path: ['envelope', 'payload', 'items', 0, 'engine_interface_version'], value: gapIface },
        ]),
      )
      const parsed = verifyAndParsePulledAccessPlan(rehashedGap, {
        requestedPlanCode: String(rehashedGap.plan_code),
        expectedAccountId: String(rehashedGap.account_id),
        nowMs,
      })
      expect(parsed).toEqual({ state: 'refused', code: 'EXPLICIT_GAP_NOT_MOUNTABLE' })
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

  it.each(planFixtures.invalid_pulls)('refuses invalid pull $id (raw tamper and re-hashed payload)', (item) => {
    const base = planFixtures.valid_pulls.find((row) => row.id === item.base)
    expect(base, `unknown base ${item.base}`).toBeDefined()
    const record = mutate(base!.record, item.mutations)
    const rawParsed = verifyAndParsePulledAccessPlan(record, {
      requestedPlanCode: String(base!.record.plan_code),
      expectedAccountId: String(base!.record.account_id),
      nowMs,
    })
    expect(rawParsed.state).toBe('refused')

    const rehashedParsed = verifyAndParsePulledAccessPlan(rehashPayloadIfPresent(record), {
      requestedPlanCode: String(base!.record.plan_code),
      expectedAccountId: String(base!.record.account_id),
      nowMs,
    })
    expect(rehashedParsed.state).toBe('refused')
  })

  it('locks imported automation disabled and blocks run-now when pull-partial-blocked mounts as partial_blocked', async () => {
    const partialFixture = planFixtures.valid_pulls.find((row) => row.id === 'pull-partial-blocked')
    expect(partialFixture).toBeDefined()
    const parsed = verifyAndParsePulledAccessPlan(partialFixture!.record, {
      requestedPlanCode: String(partialFixture!.record.plan_code),
      expectedAccountId: String(partialFixture!.record.account_id),
      nowMs,
    })
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return

    const baseTmp = mkdtempSync(join(tmpdir(), 'sage-ap-contract-pb-'))
    const paths = resolveSagePaths({ home: join(baseTmp, 'home'), platform: 'darwin', root: join(baseTmp, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    try {
      let seq = 0
      let executedCount = 0
      const nextId = () => `ap-c-${String(++seq).padStart(4, '0')}`
      const receiptQueue = createAccessPlanReceiptQueue({
        sageRoot: paths.root,
        nowMs: () => nowMs,
        reportReceipt: async (planCode, req) => {
          expect(validateAccessReceiptReportRequest(req)).not.toBeNull()
          return {
            state: 'read',
            data: {
              plan_code: planCode,
              plan_state: 'partial_blocked',
              idempotent_replay: false,
              receipt: {
                receipt_id: '44444444-4444-4444-8444-444444444444',
                overall_state: 'partial_blocked',
                retained_safe_components: req.retained_safe_components,
                host_instance_id: req.host_instance_id,
                host_version: req.host_version,
                plan_sha256: req.plan_sha256,
                items: req.items,
                reported_at: req.reported_at,
                created_at: req.reported_at,
              },
            },
          }
        },
      })
      const playbookStore = createPlaybookStore({
        filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
        runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
        now: () => '2026-12-18T08:30:00.000Z',
        nextId: () => `pb-${nextId()}`,
        isRunBlocked: (pb) => receiptQueue.isPlaybookBlocked(pb),
      })
      const automationStore = createAutomationStore({
        definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
        runsFile: join(paths.root, DATA_FILES.automationRuns),
        now: () => '2026-12-18T08:30:00.000Z',
        nextId,
        randomKey: () => Buffer.alloc(32, 0x51),
        checkAccessPlanBlock: (def) => receiptQueue.isAutomationBlocked(def),
        execute: async (pbRef) => {
          executedCount += 1
          return { ok: true as const, runRef: `run-${pbRef}` }
        },
      })
      const coordinator = createAccessPlanCoordinator({
        paths,
        playbookStore,
        automationStore,
        receiptQueue,
        hostInstanceId: 'host-contract-pb',
        hostVersion: '0.2.11',
        nowMs: () => nowMs,
        mountExtensionPackage: () => ({ state: 'staged-restart-required', restartRequired: true }),
      })

      const mounted = await coordinator.confirmAndMount({
        planCode: parsed.data.plan_code,
        expectedFrozenPlanDigest: parsed.data.frozenPlanDigest,
        pulledPlan: parsed.data,
        retainSafeComponents: true,
        enableAutomationsWhenReady: true,
        specs: {
          knowledgeBases: {
            'shopify-policy-pack': {
              name: 'Shopify 官方政策包',
              ownershipScope: 'sage_pack',
              entries: [{ title: '退换货合规条款', content: '30 天无理由退货窗口核验标准。' }],
            },
          },
        },
      })
      expect(mounted.ok).toBe(true)
      if (!mounted.ok) return
      expect(mounted.summary.overallState).toBe('partial_blocked')
      expect(mounted.summary.automations).toHaveLength(1)
      expect(mounted.summary.automations[0]).toMatchObject({
        workflowSlug: 'content-review',
        enabled: false,
        lockedByPartialBlock: true,
      })

      const savedDef = automationStore.read()?.definitions[0]
      expect(savedDef).toBeDefined()
      expect(savedDef!.enabled).toBe(false)
      expect(savedDef!.nextRunAt).toBeNull()
      expect(automationStore.writeRequest({ operation: 'run-now', definitionId: savedDef!.definitionId })).toEqual({
        state: 'refused',
        code: 'access-plan-partial-blocked',
      })
      expect(automationStore.writeRequest({ operation: 'enable', definitionId: savedDef!.definitionId })).toEqual({
        state: 'refused',
        code: 'access-plan-partial-blocked',
      })
      expect(executedCount).toBe(0)
    } finally {
      rmSync(baseTmp, { recursive: true, force: true })
    }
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
