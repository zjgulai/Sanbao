/**
 * Wave S2-Desktop (ADR-0705): deterministic RG-01..RG-07 replay gate evaluator.
 *
 * Consumes Soul's `sage-matter-event-replay-v1` GateReplayBundle event streams (replayed from
 * SQLite business/control-plane storage) and evaluates ordered state-machine invariants.
 * Pure domain logic: no I/O, no Node built-ins.
 */

export const RG_GATE_IDS = Object.freeze([
  'RG-01',
  'RG-02',
  'RG-03',
  'RG-04',
  'RG-05',
  'RG-06',
  'RG-07',
] as const)

export type RgGateId = typeof RG_GATE_IDS[number]

export interface RgReplayEvent {
  readonly stream_version: number
  readonly event_id: string
  readonly event_layer: string
  readonly event_type: string
  readonly occurred_at?: string
  readonly payload?: Readonly<Record<string, unknown>>
  readonly payload_sha256?: string
  readonly matter_state_after?: string
  readonly case_ref?: string
  readonly case_stage_after?: string
}

export interface RgReplayBundle {
  readonly schema_version?: string
  readonly gate_id: string
  readonly bundle_id: string
  readonly matter_ref: string
  readonly case_ref?: string
  readonly runtime_gate_7d?: Readonly<Record<string, boolean>>
  readonly events: readonly RgReplayEvent[]
  readonly stream_digest?: { readonly algorithm: string; readonly value: string }
  readonly gate_verdict?: {
    readonly status: 'passed' | 'blocked'
    readonly blocking_error_code: string | null
  }
}

export type RgSemanticViolation = Readonly<Record<string, unknown>>

export interface RgGateEvaluation {
  readonly gate_id: string
  readonly bundle_id: string
  readonly status: 'passed' | 'blocked'
  readonly blocking_error_code: string | null
}

export function isRgGateId(value: unknown): value is RgGateId {
  return typeof value === 'string' && (RG_GATE_IDS as readonly string[]).includes(value)
}

function payloadRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : {}
}

/**
 * Deterministic state-machine evaluator for RG-01..RG-07 replay streams.
 * Returns the blocking error code on the first violated invariant, or null when the stream passes.
 */
export function evaluateRgReplayStream(
  bundle: RgReplayBundle,
  semanticViolation: RgSemanticViolation | null = null,
): string | null {
  const events = Array.isArray(bundle?.events) ? bundle.events : []
  let prevVersion = 0
  const seenIds = new Set<string>()
  let revoked = false
  let unknownPendingReconcile = false
  let sawOutcomeReview = false
  let sawDeliveryReceipt = false
  let sawGate7d = false
  let gate7dAllGreen = true
  let sawDualFactSettlement = false

  for (const ev of events) {
    if (typeof ev.stream_version !== 'number' || ev.stream_version !== prevVersion + 1) {
      return 'stream-version-gap'
    }
    prevVersion = ev.stream_version
    if (seenIds.has(ev.event_id)) return 'duplicate-event-id'
    seenIds.add(ev.event_id)

    const payload = payloadRecord(ev.payload)
    if (ev.event_type === 'runtime-gate-7d-evaluated') {
      sawGate7d = true
      const vector = payload.runtime_gate_7d ?? bundle.runtime_gate_7d
      if (vector && typeof vector === 'object') {
        if (Object.values(vector).some((v) => v !== true)) gate7dAllGreen = false
      }
    }
    if (ev.event_type === 'independent-review-completed') {
      if (
        typeof payload.producerId === 'string'
        && typeof payload.reviewerId === 'string'
        && payload.producerId === payload.reviewerId
      ) {
        return 'self-review-forbidden'
      }
    }
    if (ev.event_type === 'attempt-dispatch-unknown') {
      unknownPendingReconcile = true
    }
    if (ev.event_type === 'compensation-or-rollback-recorded') {
      if (payload.reconciledFirst === false) return 'unreconciled-unknown-timeout-retry'
      unknownPendingReconcile = false
    }
    if (ev.event_type === 'attempt-started') {
      if (revoked) return 'post-revocation-execution-forbidden'
      if (unknownPendingReconcile) return 'unreconciled-unknown-timeout-retry'
      if (sawGate7d && !gate7dAllGreen) return 'gate-run-7d-unmet-dispatch'
    }
    if (ev.event_type === 'authority-revoked-or-halted' || ev.event_type === 'decision-revoked') {
      revoked = true
      if (typeof payload.postRevocationDispatches === 'number' && payload.postRevocationDispatches > 0) {
        return 'post-revocation-execution-forbidden'
      }
    }
    if (ev.event_type === 'settlement-reconciled') {
      sawDualFactSettlement = true
      if (payload.dualFactsSeparated === false) return 'stop-and-quota-release-conflated'
    }
    if (ev.event_type === 'receipt-recorded') sawDeliveryReceipt = true
    if (ev.event_type === 'matter-outcome-reviewed') sawOutcomeReview = true
  }

  if (semanticViolation && typeof semanticViolation === 'object') {
    if (semanticViolation.caseCompletedClaimedAsMatterOutcomeWithoutReview === true) {
      return 'work-order-conflated-as-matter-outcome'
    }
    if (semanticViolation.runtime_gate_7d && typeof semanticViolation.runtime_gate_7d === 'object') {
      const ok7d = Object.values(semanticViolation.runtime_gate_7d).every((v) => v === true)
      if (!ok7d && semanticViolation.dispatchedAnyway === true) return 'gate-run-7d-unmet-dispatch'
    }
    if (
      typeof semanticViolation.producerId === 'string'
      && typeof semanticViolation.reviewerId === 'string'
      && semanticViolation.producerId === semanticViolation.reviewerId
    ) {
      return 'self-review-forbidden'
    }
    if (semanticViolation.reconciledFirst === false && semanticViolation.retriedWithNewIdempotencyKey === true) {
      return 'unreconciled-unknown-timeout-retry'
    }
    if (typeof semanticViolation.postRevocationDispatches === 'number' && semanticViolation.postRevocationDispatches > 0) {
      return 'post-revocation-execution-forbidden'
    }
    if (semanticViolation.dualFactsSeparated === false) {
      return 'stop-and-quota-release-conflated'
    }
    if (semanticViolation.canonicalDigestTampered === true) {
      return 'non-canonical-payload'
    }
  }

  if (bundle?.gate_id === 'RG-01' && sawDeliveryReceipt && !sawOutcomeReview) {
    return 'work-order-conflated-as-matter-outcome'
  }
  if (bundle?.gate_id === 'RG-06' && !sawDualFactSettlement) {
    return 'stop-and-quota-release-conflated'
  }
  return null
}

export function evaluateRgReplayGate(
  bundle: RgReplayBundle,
  semanticViolation: RgSemanticViolation | null = null,
): RgGateEvaluation {
  const blocking = evaluateRgReplayStream(bundle, semanticViolation)
  return {
    gate_id: bundle.gate_id,
    bundle_id: bundle.bundle_id,
    status: blocking === null ? 'passed' : 'blocked',
    blocking_error_code: blocking,
  }
}
