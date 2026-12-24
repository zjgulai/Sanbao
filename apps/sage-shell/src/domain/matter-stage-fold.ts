/**
 * Wave H3-Desktop (ADR-0710 D4 / D-88.4 / RT-029): deterministic, typed projection of
 * Epoch 1.4 constitutional matter states and case stages onto desktop shell state.
 *
 * Canonical sources read-only from `sage-matter-event-replay-v1.schema.json`:
 *  - `canonical_matter_lifecycle_states` (10 enum entries; the 9 constitutional states are
 *    projected here. Legacy read-only `legacy_delivery_completed` is excluded from the main
 *    table and rejected fail-closed by the 9-state entry; it has a separate explicitly
 *    read-only projection `foldLegacyMatterForRead()`).
 *  - `canonical_case_stage_states` (`STG-01..STG-08`).
 *  - `case_exception_states` (`none | waiting | rework_required | frozen`).
 *
 * Lossy projection guarantees (explicit, documented, not a domain equivalence claim):
 *  1. `CanonicalMatterState` (9) -> `BusinessMatterStage` (6) × `BusinessMatterOutcome`:
 *     the mapping is many-to-one. `delivered_observing`, `outcome_reviewed_met`,
 *     `outcome_reviewed_missed`, `closed_with_obligations`, and `fully_settled` all share
 *     `artifact-receipt`; they are distinguished only by `BusinessMatterOutcome` and the
 *     constitutional state, not by `BusinessMatterStage` alone.
 *  2. `clarification` and `failed-retry` are exception overlays, not base mappings:
 *     `case_exception_state = waiting` deterministically projects stage to `clarification`;
 *     `rework_required` deterministically projects stage to `failed-retry`; `frozen` keeps
 *     the base stage and sets `blocked: true` without inventing a new desktop stage.
 *  3. Review outcomes and closed/settled states are NOT execution failures:
 *     `outcome_reviewed_missed`, `closed_with_obligations`, `fully_settled`, and `reopened`
 *     keep their D-88.4 base stage and never collapse to `failed-retry` unless an explicit
 *     `rework_required` exception is supplied. `outcome_reviewed_missed` + `rework_required`
 *     still preserves outcome `outcome-reviewed-missed`.
 *  4. `CaseStageState` (8 `STG-01..08`) -> `DomainTicketState` (4):
 *     many-to-one (`STG-02/03 -> confirmed`, `STG-04/05/06 -> running`, `STG-07/08 -> ended`).
 *     Base end reasons are `null` for `STG-01..06` and `succeeded` for `STG-07/08`. Conditional
 *     terminal branches in D-88.4 (`STG-03` `executor-unbound`, `STG-05` `rejected`, `STG-06`
 *     `succeeded`/`failed`) depend on explicit runtime facts and are documented per entry rather
 *     than inferred from the stage string alone. Outcome review belongs to the matter layer and
 *     never rewrites ticket end state.
 *  5. `legacy_delivery_completed` is a historical read-only projection only
 *     (`TR-D87-LEGACY-STATE-PROJECTION`, sunset 2027-06-30): `foldLegacyMatterForRead()` returns
 *     the fixed read-only marker (`readOnly: true`, `writable: false`), and new writes remain
 *     forbidden.
 *  6. These tables are a one-way projection surface for desktop compatibility; they do not
 *     assert equivalence between desktop enums and constitutional enums, and they do not create
 *     a second authority for replay state or duplicate target enum arrays.
 *
 * Runtime boundary:
 *  - Pure, deterministic, no I/O, no clock, no randomness.
 *  - Every runtime string is validated by exact membership (no trimming/coercion/case folding);
 *    invalid values throw `MatterStageFoldError` fail-closed.
 *  - `domain/` may only import `base/` (ADR-0549 layer rule), so `DomainTicketState` and
 *    `DomainTicketEndReason` below are structural literal mirrors of `src/main/domain/types.ts`.
 */
import { freezeDeep } from '../base/freeze.js'
import type { BusinessMatterOutcome, BusinessMatterStage } from './business-matter.js'

/** The 9 Epoch 1.4 constitutional matter states, excluding legacy `legacy_delivery_completed`. */
export const CANONICAL_MATTER_STATES = Object.freeze([
  'draft',
  'initiated',
  'in_progress',
  'delivered_observing',
  'outcome_reviewed_met',
  'outcome_reviewed_missed',
  'closed_with_obligations',
  'fully_settled',
  'reopened',
] as const)

export type CanonicalMatterState = typeof CANONICAL_MATTER_STATES[number]

/** The 8 canonical case stages (`STG-01..STG-08`). */
export const CASE_STAGE_STATES = Object.freeze([
  'STG-01',
  'STG-02',
  'STG-03',
  'STG-04',
  'STG-05',
  'STG-06',
  'STG-07',
  'STG-08',
] as const)

export type CaseStageState = typeof CASE_STAGE_STATES[number]

/** Case-level exception overlay; orthogonal to the stage enum. */
export const CASE_EXCEPTION_STATES = Object.freeze([
  'none',
  'waiting',
  'rework_required',
  'frozen',
] as const)

export type CaseExceptionState = typeof CASE_EXCEPTION_STATES[number]

/** Legacy v1 read-only state; excluded from the 9-state main table and rejected by its fold. */
export const LEGACY_DELIVERY_COMPLETED_STATE = 'legacy_delivery_completed' as const

/** Transition marker for the historical read-only projection. */
export const LEGACY_MATTER_READ_ONLY_REASON = 'TR-D87-LEGACY-STATE-PROJECTION' as const

/** Structural mirror of desktop `DomainTicketState` (`src/main/domain/types.ts`). */
type DomainTicketState = 'pending' | 'confirmed' | 'running' | 'ended'

/** Structural mirror of desktop `DomainTicketEndReason` (`src/main/domain/types.ts`). */
type DomainTicketEndReason = 'succeeded' | 'failed' | 'rejected' | 'executor-unbound'

export type MatterStageFoldErrorCode =
  | 'invalid-matter-state'
  | 'invalid-case-stage'
  | 'invalid-case-exception-state'

export class MatterStageFoldError extends Error {
  readonly code: MatterStageFoldErrorCode
  readonly value: unknown

  constructor(code: MatterStageFoldErrorCode, value: unknown, message: string) {
    super(message)
    this.name = 'MatterStageFoldError'
    this.code = code
    this.value = value
  }
}

function describeInvalidValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null) return 'null'
  return typeof value
}

const CANONICAL_MATTER_STATE_SET: ReadonlySet<string> = new Set(CANONICAL_MATTER_STATES)
const CASE_STAGE_STATE_SET: ReadonlySet<string> = new Set(CASE_STAGE_STATES)
const CASE_EXCEPTION_STATE_SET: ReadonlySet<string> = new Set(CASE_EXCEPTION_STATES)

export function isCanonicalMatterState(value: unknown): value is CanonicalMatterState {
  return typeof value === 'string' && CANONICAL_MATTER_STATE_SET.has(value)
}

export function isCaseStageState(value: unknown): value is CaseStageState {
  return typeof value === 'string' && CASE_STAGE_STATE_SET.has(value)
}

export function isCaseExceptionState(value: unknown): value is CaseExceptionState {
  return typeof value === 'string' && CASE_EXCEPTION_STATE_SET.has(value)
}

export function assertCanonicalMatterState(value: unknown): asserts value is CanonicalMatterState {
  if (!isCanonicalMatterState(value)) {
    throw new MatterStageFoldError(
      'invalid-matter-state',
      value,
      `Invalid canonical matter state ${describeInvalidValue(value)}; expected one of the 9 Epoch 1.4 canonical states (legacy_delivery_completed is excluded).`,
    )
  }
}

export function assertCaseStageState(value: unknown): asserts value is CaseStageState {
  if (!isCaseStageState(value)) {
    throw new MatterStageFoldError(
      'invalid-case-stage',
      value,
      `Invalid case stage ${describeInvalidValue(value)}; expected STG-01..STG-08.`,
    )
  }
}

export function assertCaseExceptionState(value: unknown): asserts value is CaseExceptionState {
  if (!isCaseExceptionState(value)) {
    throw new MatterStageFoldError(
      'invalid-case-exception-state',
      value,
      `Invalid case exception state ${describeInvalidValue(value)}; expected none, waiting, rework_required, or frozen.`,
    )
  }
}

export interface MatterStateFoldEntry {
  readonly stage: BusinessMatterStage
  readonly outcome: BusinessMatterOutcome
  readonly projectionNote: string
}

/**
 * D-88.4 / RT-029 base projection table from the 9 constitutional matter states to
 * `BusinessMatterStage` × `BusinessMatterOutcome`. Exception overlays are applied separately
 * by `foldCanonicalMatterStage`.
 */
export const MATTER_STATE_FOLD: Readonly<Record<CanonicalMatterState, MatterStateFoldEntry>> = freezeDeep({
  draft: {
    stage: 'created',
    outcome: 'none',
    projectionNote: 'Draft initialized; intake is not yet confirmed.',
  },
  initiated: {
    stage: 'evidence',
    outcome: 'none',
    projectionNote: 'Evidence and boundary confirmation in progress.',
  },
  in_progress: {
    stage: 'running',
    outcome: 'none',
    projectionNote: 'Work order execution/review in progress; waiting exception projects to clarification, rework_required to failed-retry.',
  },
  delivered_observing: {
    stage: 'artifact-receipt',
    outcome: 'delivered-observing',
    projectionNote: 'Delivery receipt recorded and observation period entered; delivery is not outcome attainment.',
  },
  outcome_reviewed_met: {
    stage: 'artifact-receipt',
    outcome: 'outcome-reviewed-met',
    projectionNote: 'Human outcome review met; stage remains artifact-receipt while BusinessMatterOutcome carries the review result.',
  },
  outcome_reviewed_missed: {
    stage: 'artifact-receipt',
    outcome: 'outcome-reviewed-missed',
    projectionNote: 'Human outcome review missed; not an execution failure. Only an explicit rework_required exception projects stage to failed-retry.',
  },
  closed_with_obligations: {
    stage: 'artifact-receipt',
    outcome: 'delivered-observing',
    projectionNote: 'Account closed with remaining obligations; lossy to delivered-observing until obligations are settled.',
  },
  fully_settled: {
    stage: 'artifact-receipt',
    outcome: 'outcome-reviewed-met',
    projectionNote: 'Obligations and settlement completed; lossy to artifact-receipt and outcome-reviewed-met.',
  },
  reopened: {
    stage: 'running',
    outcome: 'none',
    projectionNote: 'Reopened for execution/review; desktop outcome resets to none while event history retains prior review.',
  },
})

export interface CaseStageFoldEntry {
  readonly state: DomainTicketState
  readonly endReason: DomainTicketEndReason | null
  readonly projectionNote: string
}

/**
 * D-88.4 / RT-029 base projection table from `STG-01..STG-08` to `DomainTicketState` ×
 * `DomainTicketEndReason`. Conditional terminal transitions (executor-unbound, rejected,
 * receipt succeeded, execution failed) are explicit runtime facts noted below, not inferred
 * from the stage string alone.
 */
export const CASE_STAGE_FOLD: Readonly<Record<CaseStageState, CaseStageFoldEntry>> = freezeDeep({
  'STG-01': {
    state: 'pending',
    endReason: null,
    projectionNote: 'Intake; must not dispatch before confirmation.',
  },
  'STG-02': {
    state: 'confirmed',
    endReason: null,
    projectionNote: 'Evidence and boundary confirmation; may remain pending while evidence or boundary is unmet.',
  },
  'STG-03': {
    state: 'confirmed',
    endReason: null,
    projectionNote: 'Plan and dispatch; unbound executor is an explicit runtime transition to ended with endReason executor-unbound.',
  },
  'STG-04': {
    state: 'running',
    endReason: null,
    projectionNote: 'Execution in progress.',
  },
  'STG-05': {
    state: 'running',
    endReason: null,
    projectionNote: 'Independent review; waiting/rework_required/frozen are exception overlays. Rejection is an explicit runtime transition to ended with endReason rejected.',
  },
  'STG-06': {
    state: 'running',
    endReason: null,
    projectionNote: 'Delivery and receipt; recorded receipt may transition to ended with endReason succeeded, and execution failure to ended with endReason failed, only on explicit runtime facts.',
  },
  'STG-07': {
    state: 'ended',
    endReason: 'succeeded',
    projectionNote: 'Result observation and matter outcome review; outcome review belongs to BusinessMatterOutcome and does not rewrite ticket end state.',
  },
  'STG-08': {
    state: 'ended',
    endReason: 'succeeded',
    projectionNote: 'Settlement and archive; remaining obligations are carried by matter state closed_with_obligations.',
  },
})

export interface CanonicalMatterStageProjection {
  readonly canonicalState: CanonicalMatterState
  readonly stage: BusinessMatterStage
  readonly outcome: BusinessMatterOutcome
  readonly exceptionState: CaseExceptionState
  readonly blocked: boolean
}

/**
 * Deterministically project a canonical matter state onto desktop `BusinessMatterStage` /
 * `BusinessMatterOutcome`, applying the D-88.4 `case_exception_state` overlay:
 *  - `waiting` -> stage `clarification`
 *  - `rework_required` -> stage `failed-retry`
 *  - `frozen` -> keep base stage, set `blocked: true`
 *  - `none` -> base stage
 * The canonical outcome is always preserved; exceptions never fabricate outcome attainment or
 * erase a recorded review result. Invalid runtime strings fail closed, including legacy
 * `legacy_delivery_completed` (use `foldLegacyMatterForRead()` for the separate read-only view).
 */
export function foldCanonicalMatterStage(
  state: CanonicalMatterState,
  exceptionState: CaseExceptionState = 'none',
): CanonicalMatterStageProjection {
  assertCanonicalMatterState(state)
  assertCaseExceptionState(exceptionState)
  const base = MATTER_STATE_FOLD[state]
  let stage = base.stage
  if (exceptionState === 'waiting') {
    stage = 'clarification'
  } else if (exceptionState === 'rework_required') {
    stage = 'failed-retry'
  }
  return freezeDeep({
    canonicalState: state,
    stage,
    outcome: base.outcome,
    exceptionState,
    blocked: exceptionState === 'frozen',
  })
}

export interface CaseStageTicketProjection {
  readonly stage: CaseStageState
  readonly state: DomainTicketState
  readonly endReason: DomainTicketEndReason | null
  readonly exceptionState: CaseExceptionState
}

/**
 * Deterministically project a canonical case stage (`STG-01..STG-08`) onto desktop
 * `DomainTicketState` / `DomainTicketEndReason`. `case_exception_state` is validated and
 * carried through as an overlay; it does not alter the base 4-state ticket fold or invent
 * terminal end reasons. Invalid runtime strings fail closed.
 */
export function foldCaseStageToTicketState(
  stage: CaseStageState,
  exceptionState: CaseExceptionState = 'none',
): CaseStageTicketProjection {
  assertCaseStageState(stage)
  assertCaseExceptionState(exceptionState)
  const base = CASE_STAGE_FOLD[stage]
  return freezeDeep({
    stage,
    state: base.state,
    endReason: base.endReason,
    exceptionState,
  })
}

export interface LegacyMatterReadOnlyProjection {
  readonly canonicalState: typeof LEGACY_DELIVERY_COMPLETED_STATE
  readonly stage: 'artifact-receipt'
  readonly outcome: 'legacy-delivery-accepted'
  readonly readOnly: true
  readonly writable: false
  readonly reason: typeof LEGACY_MATTER_READ_ONLY_REASON
}

/** Fixed read-only marker for historical v1 legacy delivery projections. */
export const LEGACY_MATTER_READ_ONLY_MARKER = freezeDeep({
  readOnly: true,
  writable: false,
  reason: LEGACY_MATTER_READ_ONLY_REASON,
} as const)

export const LEGACY_MATTER_READ_ONLY_PROJECTION: LegacyMatterReadOnlyProjection = freezeDeep({
  canonicalState: LEGACY_DELIVERY_COMPLETED_STATE,
  stage: 'artifact-receipt',
  outcome: 'legacy-delivery-accepted',
  readOnly: LEGACY_MATTER_READ_ONLY_MARKER.readOnly,
  writable: LEGACY_MATTER_READ_ONLY_MARKER.writable,
  reason: LEGACY_MATTER_READ_ONLY_MARKER.reason,
})

/**
 * Separate historical read-only projection for the v1 `legacy_delivery_completed` state
 * (D-88.4 / `TR-D87-LEGACY-STATE-PROJECTION`). It always projects to
 * `artifact-receipt` / `legacy-delivery-accepted` with a fixed read-only marker
 * (`readOnly: true`, `writable: false`); new writes are forbidden and the 9-state main
 * fold continues to reject this state. Passing any other runtime string fails closed.
 */
export function foldLegacyMatterForRead(
  state: typeof LEGACY_DELIVERY_COMPLETED_STATE = LEGACY_DELIVERY_COMPLETED_STATE,
): LegacyMatterReadOnlyProjection {
  if (typeof state !== 'string' || state !== LEGACY_DELIVERY_COMPLETED_STATE) {
    throw new MatterStageFoldError(
      'invalid-matter-state',
      state,
      `Invalid legacy matter state ${describeInvalidValue(state)}; only legacy_delivery_completed is accepted by the read-only projection.`,
    )
  }
  return LEGACY_MATTER_READ_ONLY_PROJECTION
}

/** Fixed read-only marker guard for historical legacy projections. */
export function isLegacyMatterReadOnlyProjection(value: unknown): value is LegacyMatterReadOnlyProjection {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<LegacyMatterReadOnlyProjection>
  return (
    candidate.canonicalState === LEGACY_DELIVERY_COMPLETED_STATE &&
    candidate.stage === 'artifact-receipt' &&
    candidate.outcome === 'legacy-delivery-accepted' &&
    candidate.readOnly === true &&
    candidate.writable === false &&
    candidate.reason === LEGACY_MATTER_READ_ONLY_REASON
  )
}
