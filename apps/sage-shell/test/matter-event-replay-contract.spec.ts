import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  BusinessMatterError,
  createBusinessMatter,
  enterEvidence,
  markDispatchUnknown,
  projectBusinessMatter,
  recordArtifact,
  recordDecision,
  recordOutcomeReview,
  recordReceipt,
  requestClarification,
  revokeDecision,
  startAttempt,
  type CompatibilityDecision,
  type ExecutionSnapshot,
} from '../src/domain/business-matter.js'
import {
  evaluateCapabilitySevenDimGate,
  type CapabilitySevenDimVector,
} from '../src/security/capability-registry.js'

// D-68/D-85/D-86/D-87 (W1-07): Consumer test reads the shared contract home AND executes real
// `projectBusinessMatter` + `evaluateCapabilitySevenDimGate` runtime conformance tests (abolishing
// the legacy 29-line flag-echo mock). Multi-case control-plane RG-03/06/07 stay honestly labeled
// `wave3_control_plane_pending`.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const SCHEMA = join(CONTRACTS_DIR, 'sage-matter-event-replay-v1.schema.json')
const FIXTURES = join(CONTRACTS_DIR, 'fixtures/matter-event-replay/contract.fixtures.json')
const available = existsSync(SCHEMA) && existsSync(FIXTURES)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !available) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing matter-event-replay contracts at ${CONTRACTS_DIR}`)
}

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
  readonly rt_gate_bundles: {
    readonly gates: readonly { readonly rt_id: string; readonly expected_blocking_code: string }[]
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
  readonly canonical_matter_lifecycle_states: readonly string[]
  readonly case_stage_states: readonly string[]
  readonly canonical_case_stage_states: readonly string[]
  readonly case_exception_states: readonly string[]
  readonly governance_event_types: readonly string[]
  readonly orchestration_event_types: readonly string[]
  readonly replay_error_codes: readonly string[]
  readonly replay_gates: readonly ReplayGateSpec[]
  readonly $defs: Record<string, unknown>
}

const RESPONSIBLE = { kind: 'human' as const, roleRef: 'role:brand-owner' }
const OTHER_HUMAN = { kind: 'human' as const, roleRef: 'role:unauthorized-operator' }
const EQUIVALENT: CompatibilityDecision = {
  outcome: 'equivalent',
  matrixId: 'matrix:rg-runtime-v1',
  reason: 'Pinned compatible runtime environment.',
}
const SNAPSHOT: ExecutionSnapshot = {
  provider: { identity: 'provider:local', version: '1.0.0', digest: 'sha256:p1' },
  model: { identity: 'model:sage', version: '1.0.0', digest: 'sha256:m1' },
  agent: { identity: 'agent:AGT-006', version: '1.0.0', digest: 'sha256:a1' },
  preset: { identity: 'preset:voc', version: '1.0.0', digest: 'sha256:pr1' },
  capabilities: [{ identity: 'capability:voc-insight', version: '1.0.0', digest: 'sha256:c1' }],
}

function buildDeliveredMatterForRuntimeGate(requiresDecision = false) {
  let matter = createBusinessMatter({
    matterId: 'matter:rg01-runtime',
    eventId: 'ev:1',
    occurredAt: '2026-12-21T01:00:00Z',
    goal: 'Validate real BusinessMatter replay invariants (RG-01/04/05).',
    responsibleParty: RESPONSIBLE,
  })
  matter = enterEvidence(matter, {
    eventId: 'ev:2',
    occurredAt: '2026-12-21T01:01:00Z',
    revisionId: 'rev:1',
    changeReason: 'Initial boundary',
    scope: 'Controlled cross-border compliance draft',
    permissionBoundary: 'read-only external, local draft write',
    dataDestination: 'local workspace',
    evidence: [{ evidenceId: 'e:1', source: 'fixture:voc', observedAt: '2026-12-21T00:59:00Z', status: 'supported' }],
    unknowns: [],
    options: ['Draft compliant listing revision'],
    dependencies: [{ dependencyId: 'dep:rules', status: 'ready' }],
    experienceRefs: [],
    actionPolicies: [
      {
        actionScope: 'listing.draft',
        effectClass: requiresDecision ? 'external-write' : 'local-write',
        requiresDecision,
      },
    ],
  })
  return matter
}

describe.skipIf(!available)('matter-event-replay v1.2 shared fixtures & real runtime conformance (Sage consumer)', () => {
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures

  it('[schema-conformance] pins Epoch v1.2 contract version, 29 events, 9+1 matter states, STG-01..08 & RT-01..05', () => {
    expect(fixtures.contract).toBe('sage-matter-event-replay-v1')
    expect(fixtures.contract_version).toBe('1.2')
    expect(schema.contract_version).toBe('1.2')
    for (const name of REQUIRED_DEFS) expect(schema.$defs[name], `missing $defs.${name}`).toBeDefined()
    expect([...schema.event_types].sort()).toEqual([...EVENT_TYPES].sort())
    expect(schema.matter_lifecycle_states).toHaveLength(9)
    expect(schema.canonical_matter_lifecycle_states).toHaveLength(10)
    expect(schema.case_stage_states).toHaveLength(8)
    expect(schema.canonical_case_stage_states).toEqual(['STG-01', 'STG-02', 'STG-03', 'STG-04', 'STG-05', 'STG-06', 'STG-07', 'STG-08'])
    expect(schema.case_exception_states).toEqual(['none', 'waiting', 'rework_required', 'frozen'])
    expect(schema.governance_event_types).toHaveLength(9)
    expect(schema.orchestration_event_types).toHaveLength(5)
    expect(
      new Set([...schema.event_types, ...schema.governance_event_types, ...schema.orchestration_event_types]).size,
    ).toBe(29)
    expect(schema.replay_gates.map((g) => g.gate_id)).toEqual(['RG-01', 'RG-02', 'RG-03', 'RG-04', 'RG-05', 'RG-06', 'RG-07'])
    expect(fixtures.rt_gate_bundles.gates.map((g) => g.rt_id)).toEqual(['RT-01', 'RT-02', 'RT-03', 'RT-04', 'RT-05'])
  })

  it('[runtime-conformance][RG-01 + F3 mutation] real projectBusinessMatter separates delivery receipt from outcome review', () => {
    let matter = buildDeliveredMatterForRuntimeGate(false)

    // F3 Negative Mutation 1: attempting outcome review BEFORE delivery receipt must throw invalid-transition
    expect(() =>
      recordOutcomeReview(matter, {
        eventId: 'ev:bad-early-review',
        occurredAt: '2026-12-21T01:02:00Z',
        verdict: 'met',
        reviewer: RESPONSIBLE,
        goalStatement: 'Shortcut attempt',
        targetValue: '10%',
        observedValue: '12%',
        attribution: 'controlled-comparison',
        evidence: [{ evidenceId: 'ev-o1', source: 'report', observedAt: '2026-12-21T01:01:30Z', status: 'supported' }],
      }),
    ).toThrow(BusinessMatterError)

    matter = startAttempt(matter, {
      eventId: 'ev:3',
      occurredAt: '2026-12-21T01:02:00Z',
      attemptId: 'att:1',
      revisionId: 'rev:1',
      actionScopes: ['listing.draft'],
      decisionIds: [],
      executionSnapshot: SNAPSHOT,
      compatibility: EQUIVALENT,
    })
    matter = recordArtifact(matter, {
      eventId: 'ev:4',
      occurredAt: '2026-12-21T01:03:00Z',
      artifactId: 'art:1',
      attemptId: 'att:1',
      kind: 'listing-draft',
      locator: 'workspace://drafts/listing.md',
      digest: 'sha256:draft1',
    })
    matter = recordReceipt(matter, {
      eventId: 'ev:5',
      occurredAt: '2026-12-21T01:04:00Z',
      receiptId: 'rcpt:1',
      artifactId: 'art:1',
      verdict: 'accepted',
      actor: RESPONSIBLE,
      reason: 'Deliverable meets draft acceptance checklist.',
      evidenceRefs: ['e:1'],
    })

    // F3 Core Invariant: receipt-recorded(accepted) NEVER promotes matter outcome to outcome-reviewed-met!
    const afterReceipt = projectBusinessMatter(matter)
    expect(afterReceipt.conclusion).toBe('delivery-accepted')
    expect(afterReceipt.outcome).toBe('delivered-observing')
    expect(afterReceipt.outcomeReviews).toHaveLength(0)

    // F3 Negative Mutation 2: unauthorized reviewer cannot sign outcome review
    expect(() =>
      recordOutcomeReview(matter, {
        eventId: 'ev:bad-reviewer',
        occurredAt: '2026-12-21T02:00:00Z',
        verdict: 'met',
        reviewer: OTHER_HUMAN,
        goalStatement: 'Unauthorized close',
        targetValue: '10%',
        observedValue: '12%',
        attribution: 'controlled-comparison',
        evidence: [{ evidenceId: 'ev-o2', source: 'report', observedAt: '2026-12-21T01:59:00Z', status: 'supported' }],
      }),
    ).toThrow(BusinessMatterError)

    // Positive RG-01 closure: responsible party completes observation review -> outcome-reviewed-met
    matter = recordOutcomeReview(matter, {
      eventId: 'ev:6',
      occurredAt: '2026-12-21T03:00:00Z',
      verdict: 'met',
      reviewer: RESPONSIBLE,
      goalStatement: 'Reduce listing rejection rate',
      targetValue: '<= 2%',
      observedValue: '0.8%',
      attribution: 'controlled-comparison',
      evidence: [{ evidenceId: 'ev-o3', source: 'post-launch-audit', observedAt: '2026-12-21T02:55:00Z', status: 'supported' }],
    })
    const reviewed = projectBusinessMatter(matter)
    expect(reviewed.outcome).toBe('outcome-reviewed-met')
    expect(reviewed.outcomeReviews).toHaveLength(1)
  })

  it('[runtime-conformance][RT-01 / RG-02] real evaluateCapabilitySevenDimGate blocks any unmet light', () => {
    const rg02 = fixtures.rg_gate_bundles.valid_gate_replays.find((b) => b.gate_id === 'RG-02')
    expect(rg02?.runtime_gate_7d).toBeDefined()
    const passEval = evaluateCapabilitySevenDimGate(rg02!.runtime_gate_7d!)
    expect(passEval.ok && passEval.value.allPassed).toBe(true)

    const negRg02 = fixtures.rg_gate_bundles.invalid_gate_replays.find((b) => b.gate_id === 'RG-02')
    expect(negRg02?.semantic_violation.runtime_gate_7d).toBeDefined()
    const failEval = evaluateCapabilitySevenDimGate(negRg02!.semantic_violation.runtime_gate_7d)
    expect(!failEval.ok || !failEval.value.allPassed).toBe(true)
  })

  it('[runtime-conformance][RG-04 + RG-05] real BusinessMatter blocks blind retry after unknown_timeout and execution after decision revocation', () => {
    // RG-04: unknown dispatch blocks starting another attempt without reconciliation/closure
    let m4 = buildDeliveredMatterForRuntimeGate(false)
    m4 = startAttempt(m4, {
      eventId: 'ev:m4-start',
      occurredAt: '2026-12-21T01:02:00Z',
      attemptId: 'att:m4-1',
      revisionId: 'rev:1',
      actionScopes: ['listing.draft'],
      decisionIds: [],
      executionSnapshot: SNAPSHOT,
      compatibility: EQUIVALENT,
    })
    m4 = markDispatchUnknown(m4, {
      eventId: 'ev:m4-unknown',
      occurredAt: '2026-12-21T01:03:00Z',
      attemptId: 'att:m4-1',
      reason: 'External connector timeout; remote state unconfirmed.',
    })
    expect(projectBusinessMatter(m4).attempts[0]?.dispatchUnknown).toBe(true)
    expect(() =>
      startAttempt(m4, {
        eventId: 'ev:m4-blind-retry',
        occurredAt: '2026-12-21T01:04:00Z',
        attemptId: 'att:m4-2',
        revisionId: 'rev:1',
        actionScopes: ['listing.draft'],
        decisionIds: [],
        executionSnapshot: SNAPSHOT,
        compatibility: EQUIVALENT,
      }),
    ).toThrow(BusinessMatterError)

    // RG-05: revoking decision immediately blocks subsequent attempt dispatch
    let m5 = buildDeliveredMatterForRuntimeGate(true)
    m5 = requestClarification(m5, {
      eventId: 'ev:m5-clarify',
      occurredAt: '2026-12-21T01:01:30Z',
      revisionId: 'rev:1',
      actionScope: 'listing.draft',
      reason: 'Requires explicit human authorization for external write boundary.',
    })
    m5 = recordDecision(m5, {
      eventId: 'ev:m5-dec',
      occurredAt: '2026-12-21T01:02:00Z',
      decisionId: 'dec:1',
      revisionId: 'rev:1',
      actionScope: 'listing.draft',
      outcome: 'approved',
      actor: RESPONSIBLE,
      reason: 'Approved controlled write.',
      expiresAt: '2026-12-22T01:02:00Z',
    })
    m5 = revokeDecision(m5, {
      eventId: 'ev:m5-revoke',
      occurredAt: '2026-12-21T01:03:00Z',
      decisionId: 'dec:1',
      reason: 'Emergency halt before dispatch.',
    })
    expect(() =>
      startAttempt(m5, {
        eventId: 'ev:m5-post-revoke',
        occurredAt: '2026-12-21T01:04:00Z',
        attemptId: 'att:m5-1',
        revisionId: 'rev:1',
        actionScopes: ['listing.draft'],
        decisionIds: ['dec:1'],
        executionSnapshot: SNAPSHOT,
        compatibility: EQUIVALENT,
      }),
    ).toThrow(BusinessMatterError)
  })

  it('[schema-conformance · wave3_control_plane_pending] validates RG-01..RG-07 golden export structures without toy mocks', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    const gateSpecs = new Map(schema.replay_gates.map((g) => [g.gate_id, g]))
    const seenGates = new Set<string>()
    const traversedMatterStates = new Set<string>()
    const traversedCaseStages = new Set<string>()
    const traversedGovEvents = new Set<string>()

    for (const item of fixtures.valid_exports) {
      const record = item.record
      expect(record.schema_version).toBe('1.0')
      expect(pattern.test(record.matter_ref), item.id).toBe(true)
      const ids = new Set<string>()
      record.stream.forEach((event, index) => {
        expect(event.stream_version, item.id).toBe(index + 1)
        expect(ids.has(event.event_id), item.id).toBe(false)
        ids.add(event.event_id)
        expect(schema.event_types, item.id).toContain(event.event_type)
      })
    }

    for (const bundle of fixtures.rg_gate_bundles.valid_gate_replays) {
      const spec = gateSpecs.get(bundle.gate_id)
      expect(spec, bundle.gate_id).toBeDefined()
      seenGates.add(bundle.gate_id)
      expect(pattern.test(bundle.matter_ref), bundle.bundle_id).toBe(true)
      expect(bundle.gate_verdict).toEqual({ status: 'passed', blocking_error_code: null })
      for (const s of bundle.matter_states_traversed) traversedMatterStates.add(s)
      for (const s of bundle.case_stages_traversed) traversedCaseStages.add(s)
      const eventTypes = new Set<string>()
      bundle.events.forEach((ev, idx) => {
        expect(ev.stream_version, bundle.bundle_id).toBe(idx + 1)
        eventTypes.add(ev.event_type)
        if (ev.event_layer === 'matter_core') {
          expect(schema.event_types, bundle.bundle_id).toContain(ev.event_type)
        } else {
          expect(schema.governance_event_types, bundle.bundle_id).toContain(ev.event_type)
          traversedGovEvents.add(ev.event_type)
        }
      })
      for (const reqCore of spec!.required_core_events) expect(eventTypes.has(reqCore), bundle.bundle_id).toBe(true)
      for (const reqGov of spec!.required_governance_events) expect(eventTypes.has(reqGov), bundle.bundle_id).toBe(true)
    }

    expect(seenGates.size).toBe(7)
    expect([...traversedMatterStates].sort()).toEqual([...schema.matter_lifecycle_states].sort())
    expect([...traversedCaseStages].sort()).toEqual([...schema.case_stage_states].sort())
    expect([...traversedGovEvents].sort()).toEqual([...schema.governance_event_types].sort())

    // Honest coverage check for multi-case control-plane negative fixtures (RG-03/06/07 full runtime moves to Wave 3)
    const validIds = new Set(fixtures.rg_gate_bundles.valid_gate_replays.map((b) => b.bundle_id))
    for (const neg of fixtures.rg_gate_bundles.invalid_gate_replays) {
      const spec = gateSpecs.get(neg.gate_id)
      expect(spec, neg.id).toBeDefined()
      expect(validIds.has(neg.base_bundle_id), neg.id).toBe(true)
      expect(spec!.blocking_error_codes, neg.id).toContain(neg.expected_blocking_code)
      expect(schema.replay_error_codes, neg.id).toContain(neg.expected_blocking_code)
    }
  })

  it('matter_ref and invalid export fixture invariants hold', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    for (const item of fixtures.matter_ref_cases) {
      expect(pattern.test(item.value), JSON.stringify(item.value)).toBe(item.valid)
    }
    const bases = new Set(fixtures.valid_exports.map((item) => item.id))
    for (const item of fixtures.invalid_exports) {
      expect(bases.has(item.base), item.id).toBe(true)
      expect(item.mutations.length, item.id).toBeGreaterThan(0)
      expect(item.expect).toBe('fail')
    }
  })
})
