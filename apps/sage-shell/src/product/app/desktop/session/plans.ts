import { nonEmpty } from '../../../../base/non-empty.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { parseActionCostEstimate, type ActionCostEstimate } from '../../../../base/action-cost-estimate.js'

/**
 * The plan deliverable family: `POST /.sage/plans` with three write acts — create / accept /
 * prepare-step (`route-skeleton.ts:806-820`, request grammar `route-skeleton.ts:1875`).
 *
 * The fourth act (execute-step) is deliberately not exported. Main wires
 * `planExecuteStep: plans.executeStep` but `createPlans` receives no `executeStep` dep
 * (`main/index.ts:1106`, `main/session/plans.ts:225-229`), so a confirmed step can only answer
 * not-ready `step-execution-unavailable`. Offering it here would be a button that cannot run.
 *
 * Two semantics the surface must not blur (`contracts.ts:408-453`):
 *
 * 1. `accept` records a receipt of the deliverable — `state: 'accepted'` plus `acceptedAt` on the
 *    plan view — and dispatches nothing. A successful accept is not an execution.
 * 2. `prepare-step` mints one confirmation card whose `effect` is `'not-yet-happened'`; it does
 *    not run the step either. Only that card's own id can gate the (unwired) execution.
 *
 * Write-route honesty: these providers mutate main's in-memory plan store. A transport failure,
 * a non-transport non-2xx, or a 200 body whose shape is not recognised is `unknown`, never
 * `refused` — main may have already recorded the create/accept or minted the card. A `refused`
 * would tell the user nothing happened when something may have.
 *
 * Determinate refusals keep the service's own `code`:
 *   - the route's business answer `{state:'refused', code}` (e.g. `plan-not-found`,
 *     `step-not-ready`, `step-premise-unknown`);
 *   - the request-grammar 400 `invalid-plan-request`, and the pre-dispatch transport verdicts;
 *   - the identity gate's `{code, stage:'identity', retryable, correlation}` (no `state` field),
 *     which proves the handler never ran and maps to `refused(code)`, not `unknown`.
 */

const PATHS = {
  plans: '/.sage/plans',
} as const

/** The route's own 400 code (`route-skeleton.ts:814`), reused for a locally rejected request. */
const INVALID = 'invalid-plan-request'
/** Only used when a `{state:'refused'}` body carries no code at all; the service's code always wins. */
const REFUSED_WITHOUT_CODE = 'request-refused'

/** Mirrors `parsePlanRequest` bounds (`route-skeleton.ts:1875`). */
export const PLAN_REF_MAX_LENGTH = 256
export const PLAN_TITLE_MAX_LENGTH = 200
export const PLAN_STEP_MAX_COUNT = 12
export const PLAN_STEP_TITLE_MAX_LENGTH = 200

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: INVALID,
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

/**
 * `action-confirmations.ts:35` `ActionConfirmationCard`, field for field. The card is a record of
 * what was prepared, not of what happened: `effect` is always `'not-yet-happened'`.
 */
export interface DesktopPlanStepCard {
  readonly confirmationId: string
  readonly preparedAt: string
  readonly target: { readonly matterRef: string, readonly revisionRef: string }
  readonly action: { readonly type: string, readonly scope: 'matter' | 'revision' }
  readonly resources: readonly {
    readonly kind: 'execution-environment'
    readonly ref: string | null
    readonly state: 'selected' | 'not-selected'
  }[]
  readonly prerequisites: readonly {
    readonly name: 'execution-environment'
    readonly state: 'met' | 'unknown'
    readonly note: 'environment-chosen' | 'no-environment-chosen'
  }[]
  readonly costEstimate: ActionCostEstimate
  readonly effect: 'not-yet-happened'
}

/** create and accept share `PlanOutcome` (`contracts.ts:451`). `ok` keeps the service's `planId`
 *  and the refreshed status, so the new/accepted plan is readable without a second round trip. */
export type DesktopPlanOutcome =
  | { readonly kind: 'ok'; readonly planId: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/** prepare-step answers `PlanStepOutcome` (`contracts.ts:432`): a card, or a named refusal. */
export type DesktopPlanStepOutcome =
  | { readonly kind: 'prepared'; readonly planId: string; readonly stepNo: number; readonly card: DesktopPlanStepCard }
  | { readonly kind: 'refused'; readonly planId: string; readonly stepNo: number; readonly code: string }
  | { readonly kind: 'unknown' }

function isPlanRef(value: unknown): value is string {
  return nonEmpty(value) && value.length <= PLAN_REF_MAX_LENGTH
}

function isStepNo(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= PLAN_STEP_MAX_COUNT
}

/** The identity gate answers before the handler runs and carries no `state` (`main/index.ts:1616`).
 *  It is determinate: mapping it to `unknown` would imply a write may have happened.
 *
 *  The projection-read denial shape (`{state:'unavailable'|'denied'|'stale', code:'projection-read-*',
 *  stage, retryable, correlation}`) is recognised too. `/.sage/plans` does not ride
 *  `runProjectionRead` today, but if admission ever fronts it, the denial is likewise determinate:
 *  the provider never ran. */
function determinateRefusal(value: Record<string, unknown>): string | null {
  if (value.stage === 'identity') return nonEmpty(value.code) ? value.code : 'identity-refresh-unavailable'
  if (nonEmpty(value.stage)
    && (value.state === 'unavailable' || value.state === 'denied' || value.state === 'stale')
    && nonEmpty(value.code)) return value.code
  if (value.state === 'refused') return nonEmpty(value.code) ? value.code : REFUSED_WITHOUT_CODE
  return null
}

function parseCard(value: unknown): DesktopPlanStepCard | null {
  if (!isRecord(value)) return null
  const confirmationId = value.confirmationId
  const preparedAt = value.preparedAt
  if (!nonEmpty(confirmationId) || !nonEmpty(preparedAt)) return null

  const target = value.target
  if (!isRecord(target)) return null
  const targetMatterRef = target.matterRef
  const targetRevisionRef = target.revisionRef
  if (!nonEmpty(targetMatterRef) || !nonEmpty(targetRevisionRef)) return null

  const action = value.action
  if (!isRecord(action)) return null
  const actionType = action.type
  const actionScope = action.scope
  if (!nonEmpty(actionType)) return null
  if (actionScope !== 'matter' && actionScope !== 'revision') return null

  if (!Array.isArray(value.resources) || !Array.isArray(value.prerequisites)) return null

  const resources: Array<DesktopPlanStepCard['resources'][number]> = []
  for (const candidate of value.resources) {
    if (!isRecord(candidate) || candidate.kind !== 'execution-environment') return null
    const ref = candidate.ref
    const resourceState = candidate.state
    if (ref !== null && !nonEmpty(ref)) return null
    if (resourceState !== 'selected' && resourceState !== 'not-selected') return null
    resources.push({ kind: 'execution-environment', ref, state: resourceState })
  }

  const prerequisites: Array<DesktopPlanStepCard['prerequisites'][number]> = []
  for (const candidate of value.prerequisites) {
    if (!isRecord(candidate) || candidate.name !== 'execution-environment') return null
    const prerequisiteState = candidate.state
    const prerequisiteNote = candidate.note
    if (prerequisiteState !== 'met' && prerequisiteState !== 'unknown') return null
    if (prerequisiteNote !== 'environment-chosen' && prerequisiteNote !== 'no-environment-chosen') return null
    prerequisites.push({ name: 'execution-environment', state: prerequisiteState, note: prerequisiteNote })
  }

  const costEstimate = parseActionCostEstimate(value.costEstimate)
  if (costEstimate === null) return null
  if (value.effect !== 'not-yet-happened') return null

  return {
    confirmationId,
    preparedAt,
    target: { matterRef: targetMatterRef, revisionRef: targetRevisionRef },
    action: { type: actionType, scope: actionScope },
    resources,
    prerequisites,
    costEstimate,
    effect: 'not-yet-happened',
  }
}

/**
 * Validate a create/accept answer (`PlanOutcome`) field by field. Any deviation is `unknown`:
 * the write may have landed even though the answer is unreadable.
 */
export function classifyPlanOutcome(input: unknown): DesktopPlanOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const refusal = determinateRefusal(input)
  if (refusal !== null) return { kind: 'refused', code: refusal }
  if (input.state !== 'ok') return { kind: 'unknown' }
  const planId = input.planId
  if (!nonEmpty(planId)) return { kind: 'unknown' }
  return { kind: 'ok', planId }
}

/**
 * Validate a prepare-step answer (`PlanStepOutcome`). The request is the fallback for the refusal
 * identity fields: the identity gate and an unrecognised refusal body carry none, but the refusal
 * still belongs to this exact request.
 */
export function classifyPlanStepOutcome(
  input: unknown,
  request: { readonly planId: string, readonly stepNo: number },
): DesktopPlanStepOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const refusal = determinateRefusal(input)
  if (refusal !== null) {
    const responsePlanId = input.planId
    const responseStepNo = input.stepNo
    return {
      kind: 'refused',
      planId: nonEmpty(responsePlanId) ? responsePlanId : request.planId,
      stepNo: isStepNo(responseStepNo) ? responseStepNo : request.stepNo,
      code: refusal,
    }
  }
  if (input.state !== 'prepared') return { kind: 'unknown' }
  const planId = input.planId
  const stepNo = input.stepNo
  if (!nonEmpty(planId) || !isStepNo(stepNo)) return { kind: 'unknown' }
  const card = parseCard(input.card)
  if (card === null) return { kind: 'unknown' }
  return { kind: 'prepared', planId, stepNo, card }
}

/**
 * POST and reduce the transport layer to three cases. Transport refusals are those the route
 * answers before the provider runs; everything else that is not a 2xx is `unknown` because the
 * write may already have executed.
 */
async function postPlan(body: Record<string, unknown>):
  Promise<
    | { readonly kind: 'answer'; readonly body: unknown }
    | { readonly kind: 'refused'; readonly code: string }
    | { readonly kind: 'unknown' }
  > {
  try {
    const response = await fetch(PATHS.plans, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    return { kind: 'answer', body: await response.json() }
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Create a draft plan. A locally invalid request never leaves the process — the bounds mirror
 * `parsePlanRequest` exactly, so the service's own refusal codes (`plan-title-invalid`,
 * `plan-steps-invalid`, `plans-full`) stay reserved for answers only the provider can judge.
 */
export async function createDesktopPlan(
  request: { readonly matterRef: string, readonly title: string, readonly steps: readonly string[] },
): Promise<DesktopPlanOutcome> {
  if (!isPlanRef(request.matterRef)) return { kind: 'refused', code: INVALID }
  if (typeof request.title !== 'string' || request.title.trim() === ''
    || request.title.length > PLAN_TITLE_MAX_LENGTH) return { kind: 'refused', code: INVALID }
  if (!Array.isArray(request.steps) || request.steps.length === 0 || request.steps.length > PLAN_STEP_MAX_COUNT) {
    return { kind: 'refused', code: INVALID }
  }
  if (!request.steps.every((step) => typeof step === 'string' && step.length <= PLAN_STEP_TITLE_MAX_LENGTH)) {
    return { kind: 'refused', code: INVALID }
  }
  const posted = await postPlan({ action: 'create', matterRef: request.matterRef, title: request.title, steps: request.steps })
  if (posted.kind !== 'answer') return posted
  return classifyPlanOutcome(posted.body)
}

/**
 * Record acceptance of one plan. This is the receipt half only: the service flips `state` to
 * `accepted`, stamps `acceptedAt`, and dispatches nothing. The refreshed status (carrying that
 * `acceptedAt`) is returned so the surface can show the receipt without a second read.
 */
export async function acceptDesktopPlan(planId: string): Promise<DesktopPlanOutcome> {
  if (!isPlanRef(planId)) return { kind: 'refused', code: INVALID }
  const posted = await postPlan({ action: 'accept', planId })
  if (posted.kind !== 'answer') return posted
  return classifyPlanOutcome(posted.body)
}

export async function updateDesktopPlan(
  request: { readonly planId: string, readonly title: string, readonly steps: readonly string[] },
): Promise<DesktopPlanOutcome> {
  if (!isPlanRef(request.planId)) return { kind: 'refused', code: INVALID }
  if (typeof request.title !== 'string' || request.title.trim() === ''
    || request.title.length > PLAN_TITLE_MAX_LENGTH) return { kind: 'refused', code: INVALID }
  if (!Array.isArray(request.steps) || request.steps.length === 0 || request.steps.length > PLAN_STEP_MAX_COUNT) {
    return { kind: 'refused', code: INVALID }
  }
  if (!request.steps.every((step) => typeof step === 'string' && step.length <= PLAN_STEP_TITLE_MAX_LENGTH)) {
    return { kind: 'refused', code: INVALID }
  }
  const posted = await postPlan({ action: 'update', planId: request.planId, title: request.title, steps: request.steps })
  if (posted.kind !== 'answer') return posted
  return classifyPlanOutcome(posted.body)
}

/**
 * Mint the confirmation card for one ready step. Minting is not execution: the card says
 * `effect: 'not-yet-happened'`, and a not-ready or premise-unknown step refuses before any card
 * exists (`step-not-ready` / `step-premise-unknown`).
 */
export async function prepareDesktopPlanStep(planId: string, stepNo: number): Promise<DesktopPlanStepOutcome> {
  if (!isPlanRef(planId) || !isStepNo(stepNo)) return { kind: 'refused', planId, stepNo, code: INVALID }
  const posted = await postPlan({ action: 'prepare-step', planId, stepNo })
  if (posted.kind === 'refused') return { kind: 'refused', planId, stepNo, code: posted.code }
  if (posted.kind === 'unknown') return { kind: 'unknown' }
  return classifyPlanStepOutcome(posted.body, { planId, stepNo })
}

export type DesktopPlanStepExecuteOutcome =
  | { readonly kind: 'settled'; readonly receiptRef: string }
  | { readonly kind: 'not-ready'; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown'; readonly code?: string }

export async function executeDesktopPlanStep(planId: string, stepNo: number, confirmationId: string): Promise<DesktopPlanStepExecuteOutcome> {
  if (!isPlanRef(planId) || !isStepNo(stepNo) || !isPlanRef(confirmationId)) {
    return { kind: 'refused', code: INVALID }
  }
  const posted = await postPlan({ action: 'execute-step', planId, stepNo, confirmationId })
  if (posted.kind === 'refused') return posted
  if (posted.kind === 'unknown' || !isRecord(posted.body)) return { kind: 'unknown' }
  const b = posted.body
  const refusal = determinateRefusal(b)
  if (refusal !== null) return { kind: 'refused', code: refusal }
  if (b.state === 'settled' && typeof b.receiptRef === 'string' && b.receiptRef !== '') {
    return { kind: 'settled', receiptRef: b.receiptRef }
  }
  if (b.state === 'not-ready') {
    return { kind: 'not-ready', code: typeof b.code === 'string' ? b.code : 'step-execution-unavailable' }
  }
  return { kind: 'unknown', ...(typeof b.code === 'string' ? { code: b.code } : {}) }
}
