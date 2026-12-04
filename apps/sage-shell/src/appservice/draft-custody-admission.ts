/** L1-C (ADR-0323): the draft-custody admission family — the third protected-effect family.
 *
 *  Drafts live in the Sage-owned custody store; the four commands (create / update / cancel /
 *  reconcile) are local writes with no capability steps. Active-session requests keep the
 *  five-step profile; device-draft requests bind the login session and frame without inventing
 *  an active matter. Both share the kernel's checks. The reconcile answer is itself a determinate
 *  receipt: settled / failed / unknown are the custodian's own verdicts, carried in the detail.
 */
import type { DraftReconcileOutcome, DraftStatus } from './contracts.js'
import {
  checkStep,
  isActiveContext,
  isCallerFact,
  isIdentityPolicyFact,
  isMatchedCandidateFact,
  isRef,
  type CallerAdmissionFact,
  type FreshIdentityPolicyFact,
  type MatchedCandidateFact,
  type ProtectedEffectAdmissionFailure,
  type ProtectedEffectAdmissionStep,
  type ProtectedEffectStepResult,
  type RequestScopedActiveContext,
} from './protected-effect-admission.js'
import { isRecord } from '../base/record.js'

export type DraftCustodyOperation =
  | 'draft.create'
  | 'draft.update'
  | 'draft.reconcile'

/** B2 (D2): the confirmation pipeline's operations. They ride the SAME front closures and the
 *  same device-draft candidate shape as the custody family, but they have no dispatch — the
 *  precheck only decides whether the route may proceed to prepare/convert. */
export type DraftConversionOperation =
  | 'draft.prepare-confirm'
  | 'draft.convert'
  | 'draft.kickoff-plan'

/** B2: every operation the draft family's front steps can admit, custody and conversion alike. */
export type DraftFamilyOperation = DraftCustodyOperation | DraftConversionOperation

interface DraftCustodyIntentBase {
  readonly family: 'draft-custody'
  readonly requestId: string
  readonly payload: Readonly<Record<string, unknown>>
}

export type DraftCustodyIntent = DraftCustodyIntentBase & (
  | { readonly operation: DraftCustodyOperation; readonly candidate: { readonly kind: 'active-session' } }
  | { readonly operation: 'draft.create'; readonly candidate: { readonly kind: 'device-draft'; readonly draftId?: never } }
  | { readonly operation: Exclude<DraftCustodyOperation, 'draft.create'>; readonly candidate: { readonly kind: 'device-draft'; readonly draftId: string } }
  | { readonly operation: DraftConversionOperation; readonly candidate: { readonly kind: 'device-draft'; readonly draftId: string } }
)

/** Device-local custody has no matter, revision or workspace authority. */
export interface RequestScopedDeviceDraftContext {
  readonly scope: 'device-draft'
  readonly callerBindingRef: string
  readonly sessionRef: string
  readonly frameGeneration: number
}

export type DraftCustodyContext = RequestScopedActiveContext | RequestScopedDeviceDraftContext

export interface DeviceDraftFrameFact {
  readonly generation: number
  readonly ready: true
  readonly contaminated: false
}

export function isDeviceDraftId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && /^draft[-:][a-zA-Z0-9_-]+$/u.test(value)
}

export function isDraftCustodyCandidate(intent: DraftCustodyIntent): boolean {
  if (!['draft.create', 'draft.update', 'draft.reconcile', 'draft.prepare-confirm', 'draft.convert', 'draft.kickoff-plan'].includes(intent.operation)) return false
  const candidate: unknown = intent.candidate
  if (!isRecord(candidate)) return false
  if (candidate.kind === 'active-session') return Object.keys(candidate).length === 1
  if (candidate.kind !== 'device-draft') return false
  if (intent.operation === 'draft.create') return Object.keys(candidate).length === 1 && intent.payload.draftId === undefined
  return Object.keys(candidate).length === 2 && isDeviceDraftId(candidate.draftId)
    && candidate.draftId === intent.payload.draftId
}

function isDeviceDraftContext(value: unknown): value is RequestScopedDeviceDraftContext {
  return isRecord(value) && Object.keys(value).length === 4 && value.scope === 'device-draft'
    && isRef(value.callerBindingRef) && isRef(value.sessionRef)
    && Number.isSafeInteger(value.frameGeneration) && Number(value.frameGeneration) >= 0
}

function isDeviceDraftFrame(value: unknown): value is DeviceDraftFrameFact {
  return isRecord(value) && value.ready === true && value.contaminated === false
    && Number.isSafeInteger(value.generation) && Number(value.generation) >= 0
}

export type DraftCustodyDispatchDetail =
  | { readonly kind: 'draft-created', readonly status: DraftStatus }
  | { readonly kind: 'draft-updated', readonly draftId: string, readonly status: DraftStatus }
  | { readonly kind: 'draft-reconciled', readonly draftId: string, readonly outcome: DraftReconcileOutcome }

export type DraftCustodyDispatchResult =
  | { readonly state: 'receipt', readonly receiptRef: string, readonly detail: DraftCustodyDispatchDetail }
  | { readonly state: 'refused', readonly code: string }
  | { readonly state: 'not-dispatched' }
  | { readonly state: 'outcome-unknown' }

export interface DraftCustodyAdmissionPorts {
  readonly verifyCaller?: (
    request: { readonly intent: DraftCustodyIntent, readonly correlation: string },
  ) => Promise<ProtectedEffectStepResult<CallerAdmissionFact>>
  readonly resolveActiveContext?: (
    request: { readonly intent: DraftCustodyIntent, readonly correlation: string, readonly caller: CallerAdmissionFact },
  ) => Promise<ProtectedEffectStepResult<RequestScopedActiveContext>>
  readonly matchCandidate?: (
    request: {
      readonly intent: DraftCustodyIntent
      readonly correlation: string
      readonly caller: CallerAdmissionFact
      readonly context: RequestScopedActiveContext
    },
  ) => Promise<ProtectedEffectStepResult<MatchedCandidateFact>>
  readonly resolveDeviceDraftContext?: (
    request: { readonly intent: DraftCustodyIntent, readonly correlation: string, readonly caller: CallerAdmissionFact },
  ) => Promise<ProtectedEffectStepResult<RequestScopedDeviceDraftContext>>
  readonly matchDeviceDraftCandidate?: (
    request: {
      readonly intent: DraftCustodyIntent
      readonly correlation: string
      readonly caller: CallerAdmissionFact
      readonly context: RequestScopedDeviceDraftContext
    },
  ) => Promise<ProtectedEffectStepResult<MatchedCandidateFact>>
  readonly resolveFrame?: (
    request: {
      readonly intent: DraftCustodyIntent
      readonly correlation: string
      readonly caller: CallerAdmissionFact
      readonly context: RequestScopedDeviceDraftContext
      readonly identityPolicy: FreshIdentityPolicyFact
    },
  ) => Promise<ProtectedEffectStepResult<DeviceDraftFrameFact>>
  readonly resolveIdentityPolicy?: (
    request: {
      readonly intent: DraftCustodyIntent
      readonly correlation: string
      readonly caller: CallerAdmissionFact
      readonly context: DraftCustodyContext
      /** Absent on the conversion-precheck path, where this step runs BEFORE `candidate-match`
       *  (ADR-0351 reorder, 2026-10-16) so that a missing grant refuses before the device draft
       *  store is read. Present on the custody path, which still matches the candidate first. */
      readonly candidate?: MatchedCandidateFact
    },
  ) => Promise<ProtectedEffectStepResult<FreshIdentityPolicyFact>>
  readonly dispatch?: (
    request: {
      readonly intent: DraftCustodyIntent
      readonly correlation: string
      readonly caller: CallerAdmissionFact
      readonly context: DraftCustodyContext
      readonly candidate: MatchedCandidateFact
      readonly identityPolicy: FreshIdentityPolicyFact
    },
  ) => Promise<DraftCustodyDispatchResult>
}

export type DraftCustodyAdmissionResult =
  | {
      readonly state: 'dispatched'
      readonly correlation: string
      readonly receiptRef: string
      readonly detail: DraftCustodyDispatchDetail
    }
  | { readonly state: 'refused', readonly correlation: string, readonly code: string }
  | ProtectedEffectAdmissionFailure

type PreDispatchFailureState = 'unavailable' | 'denied' | 'stale'

function failure(
  state: PreDispatchFailureState,
  stage: ProtectedEffectAdmissionStep,
  correlation: string,
  /** P0-5-T2a: the step's own named cause, when it produced one. */
  code?: string,
): ProtectedEffectAdmissionFailure {
  if (state === 'unavailable') {
    return { state, code: code ?? 'protected-effect-unavailable', stage, retryable: true, correlation }
  }
  if (state === 'stale') {
    return { state, code: 'protected-effect-stale', stage, retryable: false, correlation }
  }
  return { state, code: code ?? 'protected-effect-denied', stage, retryable: false, correlation }
}

function isDraftStatus(value: unknown): value is DraftStatus {
  if (!isRecord(value)) return false
  if (value.state !== 'unlocked' && value.state !== 'locked' && value.state !== 'unavailable') return false
  return Array.isArray(value.drafts)
}

function isDraftReconcileOutcome(value: unknown): value is DraftReconcileOutcome {
  if (!isRecord(value)) return false
  if (!isRef(value.draftId)) return false
  if (value.state === 'settled') return isRef(value.matterRef)
  if (value.state === 'unknown' || value.state === 'failed') return isRef(value.code)
  return false
}

export function isDraftCustodyDispatchDetail(value: unknown): value is DraftCustodyDispatchDetail {
  if (!isRecord(value)) return false
  if (value.kind === 'draft-created') return isDraftStatus(value.status)
  if (value.kind === 'draft-updated') {
    return isRef(value.draftId) && isDraftStatus(value.status)
  }
  if (value.kind === 'draft-reconciled') {
    return isRef(value.draftId) && isDraftReconcileOutcome(value.outcome) && value.outcome.draftId === value.draftId
  }
  return false
}

/** Evaluate exactly one draft-custody attempt. Never retries; a dispatch throw is the
 *  conservative unknown. Absent ports always fail closed. */
export async function admitDraftCustodyEffect(input: {
  readonly intent: DraftCustodyIntent
  readonly correlation: string
  readonly ports: DraftCustodyAdmissionPorts
}): Promise<DraftCustodyAdmissionResult> {
  const { intent, correlation, ports } = input

  const callerStep = await checkStep(ports.verifyCaller, { intent, correlation }, isCallerFact)
  if (!callerStep.ok) return failure(callerStep.state, 'caller', correlation, callerStep.code)
  const caller: CallerAdmissionFact = { bindingRef: callerStep.value.bindingRef }

  if (!isDraftCustodyCandidate(intent)) return failure('stale', 'candidate-match', correlation)

  let context: DraftCustodyContext
  if (intent.candidate.kind === 'device-draft') {
    const step = await checkStep(ports.resolveDeviceDraftContext, { intent, correlation, caller }, isDeviceDraftContext)
    if (!step.ok) return failure(step.state, 'context', correlation)
    context = {
      scope: 'device-draft',
      callerBindingRef: step.value.callerBindingRef,
      sessionRef: step.value.sessionRef,
      frameGeneration: step.value.frameGeneration,
    }
  } else {
    const step = await checkStep(ports.resolveActiveContext, { intent, correlation, caller }, isActiveContext)
    if (!step.ok) return failure(step.state, 'context', correlation)
    context = {
      scope: 'request',
      callerBindingRef: step.value.callerBindingRef,
      sessionRef: step.value.sessionRef,
      matterRef: step.value.matterRef,
      revisionRef: step.value.revisionRef,
      generation: step.value.generation,
    }
  }
  if (context.callerBindingRef !== caller.bindingRef) return failure('denied', 'context', correlation)

  const candidateStep = context.scope === 'device-draft'
    ? await checkStep(ports.matchDeviceDraftCandidate, { intent, correlation, caller, context }, isMatchedCandidateFact)
    : await checkStep(ports.matchCandidate, { intent, correlation, caller, context }, isMatchedCandidateFact)
  if (!candidateStep.ok) return failure(candidateStep.state, 'candidate-match', correlation, candidateStep.code)
  const candidate: MatchedCandidateFact = { candidateRef: candidateStep.value.candidateRef }

  const identityStep = await checkStep(
    ports.resolveIdentityPolicy,
    { intent, correlation, caller, context, candidate },
    isIdentityPolicyFact,
  )
  if (!identityStep.ok) return failure(identityStep.state, 'identity-policy', correlation, identityStep.code)
  const identityPolicy: FreshIdentityPolicyFact = {
    decisionRef: identityStep.value.decisionRef,
    actorScopeRef: identityStep.value.actorScopeRef,
  }

  if (context.scope === 'device-draft') {
    const frameStep = await checkStep(
      ports.resolveFrame,
      { intent, correlation, caller, context, identityPolicy },
      isDeviceDraftFrame,
    )
    if (!frameStep.ok) return failure(frameStep.state, 'frame', correlation, frameStep.code)
    if (frameStep.value.generation !== context.frameGeneration) return failure('stale', 'frame', correlation)
  }

  if (ports.dispatch === undefined) return failure('unavailable', 'dispatch', correlation)
  let dispatchResult: unknown
  try {
    dispatchResult = await ports.dispatch({ intent, correlation, caller, context, candidate, identityPolicy })
  } catch {
    return {
      state: 'outcome-unknown',
      code: 'protected-effect-outcome-unknown',
      stage: 'dispatch',
      retryable: false,
      correlation,
    }
  }

  if (isRecord(dispatchResult) && dispatchResult.state === 'refused' && isRef(dispatchResult.code)) {
    return { state: 'refused', correlation, code: dispatchResult.code }
  }
  if (isRecord(dispatchResult) && dispatchResult.state === 'not-dispatched') {
    return failure('unavailable', 'dispatch', correlation)
  }
  if (
    !isRecord(dispatchResult)
    || dispatchResult.state !== 'receipt'
    || !isRef(dispatchResult.receiptRef)
    || !isDraftCustodyDispatchDetail(dispatchResult.detail)
  ) {
    return {
      state: 'outcome-unknown',
      code: 'protected-effect-outcome-unknown',
      stage: 'dispatch',
      retryable: false,
      correlation,
    }
  }
  return {
    state: 'dispatched',
    correlation,
    receiptRef: dispatchResult.receiptRef,
    detail: dispatchResult.detail,
  }
}

/** B2 (D3): the main-owned precheck the confirmation pipeline runs BEFORE it reads the draft,
 *  mints the card, spends it or opens an Attempt. It evaluates exactly the same front steps as the
 *  custody family (caller → device context → candidate → identity-policy → frame) over the same
 *  ports, and stops without a dispatch. A refusal here is the named, staged answer the route
 *  returns; nothing downstream has been touched.
 *
 *  `layeredOperations` (D2b) adds one extra, separate grant check — used by convert, which needs
 *  the creation grant in addition to its own. It is a second evaluation, not a merged one. */
export async function admitDraftConversionPrecheck(input: {
  readonly intent: DraftCustodyIntent
  readonly correlation: string
  readonly ports: DraftCustodyAdmissionPorts
  readonly layeredOperations?: readonly string[]
}): Promise<{ readonly state: 'allowed' } | ProtectedEffectAdmissionFailure> {
  const { intent, correlation, ports } = input

  const callerStep = await checkStep(ports.verifyCaller, { intent, correlation }, isCallerFact)
  if (!callerStep.ok) return failure(callerStep.state, 'caller', correlation, callerStep.code)
  const caller: CallerAdmissionFact = { bindingRef: callerStep.value.bindingRef }

  if (!isDraftCustodyCandidate(intent)) return failure('stale', 'candidate-match', correlation)

  const contextStep = await checkStep(ports.resolveDeviceDraftContext, { intent, correlation, caller }, isDeviceDraftContext)
  if (!contextStep.ok) return failure(contextStep.state, 'context', correlation, contextStep.code)
  const context: RequestScopedDeviceDraftContext = {
    scope: 'device-draft',
    callerBindingRef: contextStep.value.callerBindingRef,
    sessionRef: contextStep.value.sessionRef,
    frameGeneration: contextStep.value.frameGeneration,
  }
  if (context.callerBindingRef !== caller.bindingRef) return failure('denied', 'context', correlation)

  // ADR-0351 (reordered 2026-10-16): identity-policy AND frame both run BEFORE candidate-match on
  // this path. The device draft store is read and decrypted by the candidate step
  // (app-service.ts:1027 → draft-store.ts:252-284), so only by asking the grant and the frame
  // first does the stated criterion — a missing grant or an unusable frame refuses before any
  // draft is read — actually hold. Neither port consumes the candidate (`resolveFrame` reads only
  // `context`; the identity port reads only `intent`), so nothing is lost by the move.
  // The custody command path (admitDraftCustodyEffect) keeps the original order; only this
  // precheck moved, because only this route made the promise.
  const identityStep = await checkStep(
    ports.resolveIdentityPolicy,
    { intent, correlation, caller, context },
    isIdentityPolicyFact,
  )
  if (!identityStep.ok) return failure(identityStep.state, 'identity-policy', correlation, identityStep.code)
  const identityPolicy: FreshIdentityPolicyFact = {
    decisionRef: identityStep.value.decisionRef,
    actorScopeRef: identityStep.value.actorScopeRef,
  }

  for (const operation of input.layeredOperations ?? []) {
    // The identity port keys off the intent's operation; the layered check reuses that same port
    // for a different registered operation (e.g. create-matter) — a second, independent grant.
    // Both grants are settled before the candidate step, so a missing `create-matter` also
    // refuses before the store is touched.
    const layeredIntent = { ...intent, operation } as unknown as DraftCustodyIntent
    const layeredStep = await checkStep(
      ports.resolveIdentityPolicy,
      { intent: layeredIntent, correlation, caller, context },
      isIdentityPolicyFact,
    )
    if (!layeredStep.ok) return failure(layeredStep.state, 'identity-policy', correlation, layeredStep.code)
  }

  const frameStep = await checkStep(
    ports.resolveFrame,
    { intent, correlation, caller, context, identityPolicy },
    isDeviceDraftFrame,
  )
  if (!frameStep.ok) return failure(frameStep.state, 'frame', correlation, frameStep.code)
  if (frameStep.value.generation !== context.frameGeneration) return failure('stale', 'frame', correlation)

  const candidateStep = await checkStep(ports.matchDeviceDraftCandidate, { intent, correlation, caller, context }, isMatchedCandidateFact)
  if (!candidateStep.ok) return failure(candidateStep.state, 'candidate-match', correlation, candidateStep.code)

  return { state: 'allowed' }
}
