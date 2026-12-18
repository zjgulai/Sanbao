import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  evaluateCapabilitySevenDimGate,
  type CapabilitySevenDimVector,
} from '../src/security/capability-registry.js'

// D-68/D-85/D-86: consumer test reads the shared contract home so Sage and Store pin one replay schema.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const SCHEMA = join(CONTRACTS_DIR, 'sage-matter-event-replay-v1.schema.json')
const FIXTURES = join(CONTRACTS_DIR, 'fixtures/matter-event-replay/contract.fixtures.json')
const available = existsSync(SCHEMA) && existsSync(FIXTURES)

// Mirrors Sage apps/sage-shell/src/domain/business-matter.ts BusinessMatterEvent union.
const EVENT_TYPES = [
  'matter-created',
  'revision-entered',
  'clarification-requested',
  'decision-recorded',
  'session-op-recorded',
  'decision-revoked',
  'attempt-started',
  'attempt-failed',
  'attempt-succeeded',
  'attempt-dispatch-unknown',
  'revision-reconfirmed',
  'artifact-recorded',
  'receipt-recorded',
  'matter-outcome-reviewed',
  'matter-stopped',
]
const REQUIRED_DEFS = [
  'MatterExport',
  'MatterEventEnvelope',
  'ObservationTimer',
  'OutcomeReviewRecord',
  'ReplayValidation',
  'IdempotencyKey',
  'MatterRef',
  'GateReplayBundle',
]

type ExportRecord = {
  readonly schema_version: string
  readonly matter_ref: string
  readonly stream: readonly {
    readonly stream_version: number
    readonly event_id: string
    readonly event_type: string
    readonly payload: unknown
  }[]
}
type GateReplayEvent = {
  readonly stream_version: number
  readonly event_id: string
  readonly event_layer: 'matter_core' | 'case_and_governance'
  readonly event_type: string
  readonly payload: Record<string, unknown>
}
type ValidGateReplayBundle = {
  readonly schema_version: string
  readonly gate_id: string
  readonly bundle_id: string
  readonly matter_ref: string
  readonly case_ref: string
  readonly matter_states_traversed: readonly string[]
  readonly case_stages_traversed: readonly string[]
  readonly runtime_gate_7d?: CapabilitySevenDimVector
  readonly events: readonly GateReplayEvent[]
  readonly gate_verdict: { readonly status: string; readonly blocking_error_code: string | null }
}
type InvalidGateReplayBundle = {
  readonly id: string
  readonly gate_id: string
  readonly violation: string
  readonly base_bundle_id: string
  readonly semantic_violation: Record<string, unknown>
  readonly expected_blocking_code: string
}
type Fixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly matter_ref_cases: readonly { readonly value: string; readonly valid: boolean }[]
  readonly valid_exports: readonly { readonly id: string; readonly record: ExportRecord }[]
  readonly invalid_exports: readonly {
    readonly id: string
    readonly base: string
    readonly mutations: readonly unknown[]
    readonly expect: string
  }[]
  readonly rg_gate_bundles: {
    readonly valid_gate_replays: readonly ValidGateReplayBundle[]
    readonly invalid_gate_replays: readonly InvalidGateReplayBundle[]
  }
}
type ReplayGateSpec = {
  readonly gate_id: string
  readonly required_matter_states: readonly string[]
  readonly required_case_stages: readonly string[]
  readonly required_core_events: readonly string[]
  readonly required_governance_events: readonly string[]
  readonly blocking_error_codes: readonly string[]
}
type Schema = {
  readonly contract_version: string
  readonly matter_ref_pattern: string
  readonly event_types: readonly string[]
  readonly matter_lifecycle_states: readonly string[]
  readonly case_stage_states: readonly string[]
  readonly governance_event_types: readonly string[]
  readonly replay_error_codes: readonly string[]
  readonly replay_gates: readonly ReplayGateSpec[]
  readonly $defs: Record<string, unknown>
}

function evaluateReplayGateViolation(violationPayload: Record<string, unknown>): string | null {
  if (violationPayload.caseCompletedClaimedAsMatterOutcomeWithoutReview === true) {
    return 'work-order-conflated-as-matter-outcome'
  }
  if (violationPayload.runtime_gate_7d !== undefined) {
    const gateEval = evaluateCapabilitySevenDimGate(violationPayload.runtime_gate_7d)
    if ((!gateEval.ok || !gateEval.value.allPassed) && violationPayload.dispatchedAnyway === true) {
      return 'gate-run-7d-unmet-dispatch'
    }
  }
  if (
    typeof violationPayload.producerId === 'string'
    && violationPayload.producerId === violationPayload.reviewerId
  ) {
    return 'self-review-forbidden'
  }
  if (violationPayload.reconciledFirst === false && violationPayload.retriedWithNewIdempotencyKey === true) {
    return 'unreconciled-unknown-timeout-retry'
  }
  if (typeof violationPayload.postRevocationDispatches === 'number' && violationPayload.postRevocationDispatches > 0) {
    return 'post-revocation-execution-forbidden'
  }
  if (violationPayload.dualFactsSeparated === false) {
    return 'stop-and-quota-release-conflated'
  }
  if (violationPayload.canonicalDigestTampered === true) {
    return 'non-canonical-payload'
  }
  return null
}

describe.skipIf(!available)('matter-event-replay v1 shared fixtures (Sage consumer)', () => {
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures

  it('pins the same contract version as the shared contract', () => {
    expect(fixtures.contract).toBe('sage-matter-event-replay-v1')
    expect(fixtures.contract_version).toBe('1.0')
    expect(schema.contract_version).toBe(fixtures.contract_version)
  })

  it('declares the required record kinds, 15 core events, 9 matter states, 8 case stages, 9 gov events & RG-01..RG-07', () => {
    for (const name of REQUIRED_DEFS) expect(schema.$defs[name], `missing $defs.${name}`).toBeDefined()
    expect([...schema.event_types].sort()).toEqual([...EVENT_TYPES].sort())
    expect(schema.matter_lifecycle_states).toHaveLength(9)
    expect(schema.case_stage_states).toHaveLength(8)
    expect(schema.governance_event_types).toHaveLength(9)
    expect(schema.replay_gates.map((g) => g.gate_id)).toEqual([
      'RG-01',
      'RG-02',
      'RG-03',
      'RG-04',
      'RG-05',
      'RG-06',
      'RG-07',
    ])
    expect(schema.replay_error_codes).toContain('semantic-replay-failed')
    expect(schema.replay_error_codes).toContain('stream-version-gap')
    expect(schema.replay_error_codes).toContain('gate-run-7d-unmet-dispatch')
  })

  it('valid exports are structurally replayable (contiguous versions, unique ids, known types, short matter_ref)', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    for (const item of fixtures.valid_exports) {
      const record = item.record
      expect(record.schema_version).toBe('1.0')
      expect(pattern.test(record.matter_ref), `${item.id}: matter_ref ${record.matter_ref}`).toBe(true)
      expect(record.stream.length).toBeGreaterThan(0)
      const ids = new Set<string>()
      record.stream.forEach((event, index) => {
        expect(event.stream_version, `${item.id}: stream_version`).toBe(index + 1)
        expect(ids.has(event.event_id), `${item.id}: duplicate event_id ${event.event_id}`).toBe(false)
        ids.add(event.event_id)
        expect(schema.event_types, `${item.id}: event_type ${event.event_type}`).toContain(event.event_type)
        expect(typeof event.payload === 'object' && event.payload !== null && !Array.isArray(event.payload)).toBe(true)
      })
    }
  })

  it('validates RG-01..RG-07 dual-layer positive golden replay streams and negative blocking vectors', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    const gateSpecs = new Map(schema.replay_gates.map((g) => [g.gate_id, g]))
    const seenGates = new Set<string>()
    const traversedMatterStates = new Set<string>()
    const traversedCaseStages = new Set<string>()
    const traversedGovEvents = new Set<string>()

    for (const bundle of fixtures.rg_gate_bundles.valid_gate_replays) {
      const spec = gateSpecs.get(bundle.gate_id)
      expect(spec, `missing gate spec ${bundle.gate_id}`).toBeDefined()
      seenGates.add(bundle.gate_id)
      expect(pattern.test(bundle.matter_ref), `${bundle.bundle_id}: matter_ref`).toBe(true)
      expect(bundle.gate_verdict).toEqual({ status: 'passed', blocking_error_code: null })
      if (bundle.runtime_gate_7d !== undefined) {
        const sevenDim = evaluateCapabilitySevenDimGate(bundle.runtime_gate_7d)
        expect(sevenDim.ok && sevenDim.value.allPassed, `${bundle.bundle_id}: 7D gate`).toBe(true)
      }

      for (const s of bundle.matter_states_traversed) traversedMatterStates.add(s)
      for (const s of bundle.case_stages_traversed) traversedCaseStages.add(s)

      const eventIds = new Set<string>()
      const eventTypes = new Set<string>()
      bundle.events.forEach((ev, idx) => {
        expect(ev.stream_version, `${bundle.bundle_id}: stream_version`).toBe(idx + 1)
        expect(eventIds.has(ev.event_id), `${bundle.bundle_id}: duplicate ${ev.event_id}`).toBe(false)
        eventIds.add(ev.event_id)
        eventTypes.add(ev.event_type)
        if (ev.event_layer === 'matter_core') {
          expect(schema.event_types, `${bundle.bundle_id}: core ${ev.event_type}`).toContain(ev.event_type)
        } else {
          expect(schema.governance_event_types, `${bundle.bundle_id}: gov ${ev.event_type}`).toContain(ev.event_type)
          traversedGovEvents.add(ev.event_type)
        }
      })
      for (const reqCore of spec!.required_core_events) {
        expect(eventTypes.has(reqCore), `${bundle.bundle_id}: missing core ${reqCore}`).toBe(true)
      }
      for (const reqGov of spec!.required_governance_events) {
        expect(eventTypes.has(reqGov), `${bundle.bundle_id}: missing gov ${reqGov}`).toBe(true)
      }
    }

    expect(seenGates.size).toBe(7)
    expect([...traversedMatterStates].sort()).toEqual([...schema.matter_lifecycle_states].sort())
    expect([...traversedCaseStages].sort()).toEqual([...schema.case_stage_states].sort())
    expect([...traversedGovEvents].sort()).toEqual([...schema.governance_event_types].sort())

    const validBundleIds = new Set(fixtures.rg_gate_bundles.valid_gate_replays.map((b) => b.bundle_id))
    expect(fixtures.rg_gate_bundles.invalid_gate_replays.length).toBeGreaterThanOrEqual(7)
    for (const neg of fixtures.rg_gate_bundles.invalid_gate_replays) {
      const spec = gateSpecs.get(neg.gate_id)
      expect(spec, `${neg.id}: gate_id`).toBeDefined()
      expect(validBundleIds.has(neg.base_bundle_id), `${neg.id}: base_bundle_id`).toBe(true)
      const blockingCode = evaluateReplayGateViolation(neg.semantic_violation)
      expect(blockingCode, neg.id).toBe(neg.expected_blocking_code)
      expect(spec!.blocking_error_codes, `${neg.id}: declared blocking code`).toContain(blockingCode)
    }
  })

  it('matter_ref cases match the contract pattern', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    for (const item of fixtures.matter_ref_cases) {
      expect(pattern.test(item.value), `matter_ref ${JSON.stringify(item.value)}`).toBe(item.valid)
    }
  })

  it('invalid export fixtures mutate a known base and expect failure', () => {
    const bases = new Set(fixtures.valid_exports.map((item) => item.id))
    for (const item of fixtures.invalid_exports) {
      expect(bases.has(item.base), `${item.id}: unknown base ${item.base}`).toBe(true)
      expect(item.mutations.length, `${item.id}: mutations must be non-empty`).toBeGreaterThan(0)
      expect(item.expect).toBe('fail')
    }
  })
})

if (!available) {
  console.warn(`[matter-event-replay-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
