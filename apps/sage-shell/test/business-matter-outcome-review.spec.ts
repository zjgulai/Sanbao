import { describe, expect, it } from 'vitest'

import {
  BusinessMatterError,
  createBusinessMatter,
  enterEvidence,
  projectBusinessMatter,
  recordArtifact,
  recordOutcomeReview,
  recordReceipt,
  startAttempt,
  type BusinessMatter,
  type BusinessMatterErrorCode,
  type RecordOutcomeReviewInput,
} from '../src/domain/business-matter.js'
import {
  BusinessMatterCodecError,
  encodeBusinessMatterEvents,
  rehydrateBusinessMatter,
  type BusinessMatterEventEnvelope,
} from '../src/domain/business-matter-codec.js'

/** ADR-0682 / to-spec §2.6: delivery acceptance is not a matter outcome (GAP-01 / CON-06).
 *  Synthetic fixtures only (D-64 / UD-19). */

const OWNER = { kind: 'human' as const, roleRef: 'role:store-owner' }
const SNAPSHOT = {
  provider: { identity: 'provider:p', version: '1', digest: 'sha256:p' },
  model: { identity: 'model:m', version: '1', digest: 'sha256:m' },
  agent: { identity: 'agent:a', version: '1', digest: 'sha256:a' },
  preset: { identity: 'preset:p', version: '1', digest: 'sha256:preset' },
  capabilities: [{ identity: 'capability:c', version: '1', digest: 'sha256:c' }],
}
const EQUIVALENT = { outcome: 'equivalent' as const, matrixId: 'matrix:1', reason: 'Equivalent.' }

function at(minute: number): string {
  return `2026-12-01T00:${String(minute).padStart(2, '0')}:00Z`
}

function revision(matter: BusinessMatter, n: number, minute: number): BusinessMatter {
  return enterEvidence(matter, {
    eventId: `event:revision-${n}`, occurredAt: at(minute), revisionId: `revision:${n}`,
    changeReason: `Revision ${n}.`, scope: 'Raise the margin of the listed bundle.',
    permissionBoundary: 'Draft only.', dataDestination: 'In-memory fixture.',
    evidence: [{ evidenceId: `evidence:brief-${n}`, source: 'fixture:brief', observedAt: at(minute), status: 'supported' }],
    unknowns: [], options: [], dependencies: [], experienceRefs: [],
    actionPolicies: [{ actionScope: 'draft.prepare', effectClass: 'local-write', requiresDecision: false }],
  })
}

/** One revision, one attempt, one artifact and one accepted receipt — a delivery, not an outcome. */
function deliverAccepted(matter: BusinessMatter, n: number, minute: number): BusinessMatter {
  const revised = revision(matter, n, minute)
  const running = startAttempt(revised, {
    eventId: `event:attempt-${n}`, occurredAt: at(minute + 1), attemptId: `attempt:${n}`,
    revisionId: `revision:${n}`, actionScopes: ['draft.prepare'], decisionIds: [],
    executionSnapshot: SNAPSHOT, compatibility: EQUIVALENT,
  })
  const artifact = recordArtifact(running, {
    eventId: `event:artifact-${n}`, occurredAt: at(minute + 2), artifactId: `artifact:${n}`,
    attemptId: `attempt:${n}`, kind: 'pricing-plan', locator: `memory:artifact-${n}`, digest: `sha256:${n}`,
  })
  return recordReceipt(artifact, {
    eventId: `event:receipt-${n}`, occurredAt: at(minute + 3), receiptId: `receipt:${n}`,
    artifactId: `artifact:${n}`, verdict: 'accepted', actor: OWNER,
    reason: 'The pricing plan artifact meets the delivery checklist.', evidenceRefs: [`review:${n}`],
  })
}

function created(): BusinessMatter {
  return createBusinessMatter({
    matterId: 'matter:gap01', eventId: 'event:create', occurredAt: at(0),
    goal: 'Raise the bundle profit margin to 15%.', responsibleParty: OWNER,
  })
}

function reviewInput(minute: number, overrides: Partial<RecordOutcomeReviewInput> = {}): RecordOutcomeReviewInput {
  return {
    eventId: `event:outcome-review-${minute}`, occurredAt: at(minute), verdict: 'missed', reviewer: OWNER,
    goalStatement: 'Bundle profit margin reaches the target.', targetValue: '15%', observedValue: '8%',
    attribution: 'unattributable',
    evidence: [{ evidenceId: `evidence:margin-${minute}`, source: 'fixture:margin-report', observedAt: at(minute), status: 'supported' }],
    ...overrides,
  }
}

function expectDomainError(action: () => unknown, code: BusinessMatterErrorCode): void {
  try {
    action()
  } catch (error) {
    if (!(error instanceof BusinessMatterError)) throw error
    expect(error.code).toBe(code)
    return
  }
  throw new Error(`Expected BusinessMatterError(${code})`)
}

function expectSchemaError(action: () => unknown): void {
  try {
    action()
  } catch (error) {
    if (!(error instanceof BusinessMatterCodecError)) throw error
    expect(error.code).toBe('unsupported-schema')
    return
  }
  throw new Error('Expected BusinessMatterCodecError(unsupported-schema)')
}

/** A stream written by Sage <= 0.2.11: every envelope is v1. The payload bytes are unchanged. */
function asLegacyStream(envelopes: readonly BusinessMatterEventEnvelope[]): BusinessMatterEventEnvelope[] {
  return envelopes.map((envelope) => ({ ...envelope, eventSchemaVersion: 1 }))
}

describe('ADR-0682 delivery acceptance vs matter outcome review', () => {
  it('GAP01-R1 two accepted deliveries never yield met; the owner review records missed (8% < 15%)', () => {
    const steps: BusinessMatter[] = []
    const first = deliverAccepted(created(), 1, 1)
    steps.push(first)
    const second = deliverAccepted(first, 2, 10)
    steps.push(second)
    const reviewed = recordOutcomeReview(second, reviewInput(20))
    steps.push(reviewed)

    for (const step of [...steps, rehydrateBusinessMatter(encodeBusinessMatterEvents(reviewed))]) {
      const state = projectBusinessMatter(step)
      expect(state.outcome).not.toBe('outcome-reviewed-met')
      expect(state.conclusion).not.toBe('completed')
    }
    expect(projectBusinessMatter(first)).toMatchObject({ conclusion: 'delivery-accepted', outcome: 'delivered-observing' })
    expect(projectBusinessMatter(second)).toMatchObject({ conclusion: 'delivery-accepted', outcome: 'delivered-observing' })
    const state = projectBusinessMatter(reviewed)
    expect(state.outcome).toBe('outcome-reviewed-missed')
    expect(state.outcomeReviews).toEqual([{
      eventId: 'event:outcome-review-20', revisionId: 'revision:2', verdict: 'missed', reviewer: OWNER,
      goalStatement: 'Bundle profit margin reaches the target.', targetValue: '15%', observedValue: '8%',
      attribution: 'unattributable',
      evidence: [{ evidenceId: 'evidence:margin-20', source: 'fixture:margin-report', observedAt: at(20), status: 'supported' }],
      reviewedAt: at(20),
    }])
  })

  it('GAP01-R2 a legacy v1 accepted receipt projects legacy-delivery-accepted and cannot be reviewed', () => {
    const envelopes = encodeBusinessMatterEvents(deliverAccepted(created(), 1, 1))
    const legacy = asLegacyStream(envelopes)
    const restored = rehydrateBusinessMatter(legacy)
    const state = projectBusinessMatter(restored)

    expect(state.conclusion).toBe('delivery-accepted')
    expect(state.outcome).toBe('legacy-delivery-accepted')
    expect(state.outcomeReviews).toEqual([])
    expectDomainError(() => recordOutcomeReview(restored, reviewInput(20)), 'invalid-transition')
    // Committed events are never rewritten: re-encoding keeps v1 and the same bytes.
    expect(encodeBusinessMatterEvents(restored)).toEqual(legacy)
  })

  it('GAP01-R3 a non-responsible reviewer is refused and no event is appended', () => {
    const delivered = deliverAccepted(created(), 1, 1)
    const before = delivered.events.length
    expectDomainError(
      () => recordOutcomeReview(delivered, reviewInput(20, { reviewer: { kind: 'human', roleRef: 'role:analyst' } })),
      'receipt-authority',
    )
    expect(delivered.events).toHaveLength(before)
    expect(projectBusinessMatter(delivered).outcomeReviews).toEqual([])
  })

  it('GAP01-R4 a review before any accepted delivery is an invalid transition', () => {
    expectDomainError(() => recordOutcomeReview(created(), reviewInput(20)), 'invalid-transition')
    expectDomainError(() => recordOutcomeReview(revision(created(), 1, 1), reviewInput(20)), 'invalid-transition')
    expect(projectBusinessMatter(created()).outcome).toBe('none')
  })

  it('GAP01-R5 the codec rejects v2 outside the receipt / outcome-review allowlist', () => {
    const reviewed = recordOutcomeReview(deliverAccepted(created(), 1, 1), reviewInput(20))
    const envelopes = encodeBusinessMatterEvents(reviewed)
    for (const index of [0, 1, 2, 3]) {
      const forged = [...envelopes]
      forged[index] = { ...envelopes[index]!, eventSchemaVersion: 2 }
      expectSchemaError(() => rehydrateBusinessMatter(forged))
    }
    const reviewIndex = envelopes.findIndex((envelope) => envelope.eventType === 'matter-outcome-reviewed')
    const v1Review = [...envelopes]
    v1Review[reviewIndex] = { ...envelopes[reviewIndex]!, eventSchemaVersion: 1 }
    expectSchemaError(() => rehydrateBusinessMatter(v1Review))
    expectSchemaError(() => rehydrateBusinessMatter([{ ...envelopes[0]!, eventSchemaVersion: 3 }]))
  })

  it('GAP01-R6 encode -> decode round-trips canonically and carries the legacy flag', () => {
    const reviewed = recordOutcomeReview(deliverAccepted(created(), 1, 1), reviewInput(20, { verdict: 'met', observedValue: '16%' }))
    const envelopes = encodeBusinessMatterEvents(reviewed)
    expect(envelopes.map((envelope) => [envelope.eventType, envelope.eventSchemaVersion])).toEqual([
      ['matter-created', 1], ['revision-entered', 1], ['attempt-started', 1], ['artifact-recorded', 1],
      ['receipt-recorded', 2], ['matter-outcome-reviewed', 2],
    ])
    const restored = rehydrateBusinessMatter(envelopes)
    expect(restored.events).toEqual(reviewed.events)
    expect(encodeBusinessMatterEvents(restored)).toEqual(envelopes)
    expect(projectBusinessMatter(restored)).toEqual(projectBusinessMatter(reviewed))
    expect(projectBusinessMatter(restored).outcome).toBe('outcome-reviewed-met')

    const receiptOf = (matter: BusinessMatter) => matter.events.find((event) => event.type === 'receipt-recorded')
    expect(receiptOf(restored)).toMatchObject({ legacy: false })
    expect(receiptOf(rehydrateBusinessMatter(asLegacyStream(encodeBusinessMatterEvents(deliverAccepted(created(), 1, 1))))))
      .toMatchObject({ legacy: true })
    // The flag is a codec fact, not payload: v1 and v2 receipt payload bytes are identical.
    const receiptBytes = envelopes.find((envelope) => envelope.eventType === 'receipt-recorded')!.payloadBytes
    expect(new TextDecoder().decode(receiptBytes)).not.toContain('legacy')
  })

  it('GAP01-R7 a new revision after the review clears the lock and keeps the outcome', () => {
    const reviewed = recordOutcomeReview(deliverAccepted(created(), 1, 1), reviewInput(20))
    const revised = revision(reviewed, 2, 30)
    const state = projectBusinessMatter(revised)
    expect(state.conclusion).toBeUndefined()
    expect(state.outcome).toBe('outcome-reviewed-missed')
    expect(state.outcomeReviews).toEqual(projectBusinessMatter(reviewed).outcomeReviews)
    expect(state.outcomeReviews).toHaveLength(1)
    // A reviewed outcome is not reviewable again until a new delivery is accepted.
    expectDomainError(() => recordOutcomeReview(revised, reviewInput(40)), 'invalid-transition')
  })

  it('validates the review input without interpreting values as numbers', () => {
    const delivered = deliverAccepted(created(), 1, 1)
    for (const field of ['goalStatement', 'targetValue', 'observedValue'] as const) {
      expectDomainError(() => recordOutcomeReview(delivered, reviewInput(20, { [field]: ' ' })), 'invalid-input')
    }
    expectDomainError(
      () => recordOutcomeReview(delivered, reviewInput(20, { attribution: undefined as never })),
      'invalid-input',
    )
    expectDomainError(() => recordOutcomeReview(delivered, reviewInput(20, { verdict: 'achieved' as never })), 'invalid-input')
    const free = projectBusinessMatter(recordOutcomeReview(delivered, reviewInput(20, { targetValue: '≥ 15 %（毛利）', observedValue: 'n/a' })))
    expect(free.outcomeReviews[0]).toMatchObject({ targetValue: '≥ 15 %（毛利）', observedValue: 'n/a' })
  })
})
