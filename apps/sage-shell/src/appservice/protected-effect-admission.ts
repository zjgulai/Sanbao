/**
 * AUTH-02A: fail-closed admission for session-core protected effects.
 *
 * The kernel is deliberately independent from transport and composition. It only admits a
 * dispatch after fresh, request-scoped facts have passed in a fixed order. Provider failures are
 * collapsed to stable product states; provider errors and authority objects never reach callers.
 */

import { SAGE_STATIC_REFUSAL_CODES } from '../product/contracts.js'
import type { ApprovalReceiptView } from './contracts.js'
import type {
  CompatibilityEvaluationEvidenceV1,
  CompatibilityEvaluationHistoricalMatrixV1,
} from '../security/compatibility-evaluation-evidence.js'
import { isRecord } from '../base/record.js'

export interface SessionCoreProtectedEffectIntent {
  readonly family: 'session-core'
  readonly requestId: string
  readonly operation: string
  /** Never carries a revision. Revision freshness comes only from main-owned active context. */
  readonly candidate: SessionCoreProtectedEffectCandidate
  readonly payload: Readonly<Record<string, unknown>>
}

/**
 * What the request claims the effect is about. The kernel can only prove shape and agreement; it
 * cannot resolve ownership, because the stores live in main. `active-session` therefore asserts
 * nothing about *which* session, and `side-chat` names its subject so main's candidate port can
 * answer the ownership question against the fresh scope (ADR-0389).
 */
export type SessionCoreProtectedEffectCandidate =
  | { readonly kind: 'active-session' }
  | { readonly kind: 'matter'; readonly matterRef: string }
  | { readonly kind: 'side-chat'; readonly sideChatId: string }

export interface RequestScopedActiveContext {
  readonly scope: 'request'
  readonly callerBindingRef: string
  readonly sessionRef: string
  readonly matterRef: string
  readonly revisionRef: string
  readonly generation: string
}

export interface CallerAdmissionFact {
  readonly bindingRef: string
}

export interface FreshIdentityPolicyFact {
  readonly decisionRef: string
  readonly actorScopeRef: string
}

export interface MatchedCandidateFact {
  readonly candidateRef: string
}

export interface TrustedTargetFact {
  readonly targetRef: string
}

export interface EquivalentCompatibilityFact {
  readonly evaluationRef: string
  readonly outcome: 'equivalent'
  /** The sealed evaluation evidence this admission actually used (ADR-0288). Optional in the
   *  admission contract — probes and pre-evidence ports may omit it — but the persist step
   *  refuses to write without it. The shape guard stays lenient; validation is the codec's job. */
  readonly evidence?: CompatibilityEvaluationEvidenceV1
  /** T19 (ADR-0490): the exact historical matrix bytes the admission resolved against.
   *  Required when `evidence.matrixArtifact.matrixId` names an artifact outside the shipped
   *  publication (the generation-local overlay) — the persist step cannot re-derive those
   *  bytes from the shipped bundle, so the compat step carries them. */
  readonly historicalMatrix?: CompatibilityEvaluationHistoricalMatrixV1
}

export interface ApprovedRegistryFact {
  readonly mappingRef: string
}

export interface FreshPreflightFact {
  readonly preflightRef: string
}

export interface ProtectedEffectPersistenceFact {
  readonly operationRef: string
  readonly dispatchRef: string
}

export type ProtectedEffectStepResult<T> =
  | { readonly state: 'allowed'; readonly value: T }
  /** P0-5-T2a: a step may name *why* it is unavailable so a specific cause (e.g.
   *  `policy-provider-unavailable`) survives all the way to the route instead of collapsing
   *  into the generic `protected-effect-unavailable`. Omitted by steps that have no more
   *  specific answer — the generic code remains the default. */
  | { readonly state: 'unavailable'; readonly code?: string }
  | { readonly state: 'denied'; readonly code?: string }
  | { readonly state: 'stale' }

interface AdmissionRequestBase {
  readonly intent: SessionCoreProtectedEffectIntent
  readonly correlation: string
}

interface CallerBoundRequest extends AdmissionRequestBase {
  readonly caller: CallerAdmissionFact
}

interface ContextBoundRequest extends CallerBoundRequest {
  readonly context: RequestScopedActiveContext
}

interface CandidateBoundRequest extends ContextBoundRequest {
  readonly candidateMatch: MatchedCandidateFact
}

interface IdentityBoundRequest extends CandidateBoundRequest {
  readonly identityPolicy: FreshIdentityPolicyFact
}

interface TargetBoundRequest extends IdentityBoundRequest {
  readonly target: TrustedTargetFact
}

interface CompatibilityBoundRequest extends TargetBoundRequest {
  readonly compatibility: EquivalentCompatibilityFact
}

interface RegistryBoundRequest extends CompatibilityBoundRequest {
  readonly registry: ApprovedRegistryFact
}

interface PreflightBoundRequest extends RegistryBoundRequest {
  readonly preflight: FreshPreflightFact
}

export interface ProtectedEffectDispatchRequest extends AdmissionRequestBase {
  readonly context: RequestScopedActiveContext
  readonly target: TrustedTargetFact
  readonly compatibility: EquivalentCompatibilityFact
  readonly registry: ApprovedRegistryFact
  readonly preflight: FreshPreflightFact
  readonly operationRef: string
  readonly dispatchRef: string
}

export type SessionCoreDispatchDetail =
  | {
      /** The session channel accepted the prompt (ADR-0289). */
      readonly kind: 'session-send-accepted'
      readonly sessionId: string
      readonly requestId: string
      readonly mode: 'queue' | 'steer'
      readonly agentPreset?: string | null
    }
  | {
      /** The channel held the text as a 待继续 item; the send did not reach the inbox. */
      readonly kind: 'session-send-deferred'
      readonly itemId: string
    }
  // B batch (ADR-0317): the session-control receipts — one per operation, each carrying the
  // identity the route answered on (never a bare "ok"). Stage 3: the approval receipts carry
  // the full route-facing receipt view the handler produced (the route maps it 1:1 and never
  // re-reads or re-derives it).
  | { readonly kind: 'approval-answer-recorded', readonly requestId: string, readonly receipt: ApprovalReceiptView }
  | { readonly kind: 'approval-withdraw-recorded', readonly requestId: string, readonly receipt: ApprovalReceiptView }
  | { readonly kind: 'pending-edited', readonly itemId: string }
  | { readonly kind: 'pending-removed', readonly itemId: string }
  | { readonly kind: 'queue-edited', readonly itemId: string }
  | { readonly kind: 'queue-removed', readonly itemId: string }
  // T18: the schedule receipts carry the store's own returned facts — the route maps them
  // 1:1 into ScheduleWriteOutcome and never re-invokes the provider (approval stage-3 pattern).
  | {
      readonly kind: 'schedule-created'
      readonly record: {
        readonly id: string
        readonly kind: string
        readonly title: string
        /** The service's committed UTC target; '' while the upstream answer left it empty. */
        readonly scheduledAt: string
      }
    }
  | { readonly kind: 'schedule-deleted', readonly id: string }

export type ProtectedEffectDispatchResult =
  | { readonly state: 'receipt'; readonly receiptRef: string; readonly detail?: SessionCoreDispatchDetail }
  | {
      /** A determinate refusal from the adapter itself — the effect did not run. */
      readonly state: 'refused'
      readonly code: string
    }
  | {
      /** A pre-call guard refused: the effect provably did not run and the caller may retry
       *  through a fresh admission (ADR-0289). */
      readonly state: 'not-dispatched'
    }
  | { readonly state: 'outcome-unknown' }

/** Every optional port is a runtime dependency: absence always fails closed. */
export interface ProtectedEffectAdmissionPorts {
  readonly verifyCaller?: (
    request: AdmissionRequestBase,
  ) => Promise<ProtectedEffectStepResult<CallerAdmissionFact>>
  readonly resolveActiveContext?: (
    request: CallerBoundRequest,
  ) => Promise<ProtectedEffectStepResult<RequestScopedActiveContext>>
  readonly matchCandidate?: (
    request: ContextBoundRequest,
  ) => Promise<ProtectedEffectStepResult<MatchedCandidateFact>>
  readonly resolveIdentityPolicy?: (
    request: CandidateBoundRequest,
  ) => Promise<ProtectedEffectStepResult<FreshIdentityPolicyFact>>
  readonly resolveTarget?: (
    request: IdentityBoundRequest,
  ) => Promise<ProtectedEffectStepResult<TrustedTargetFact>>
  readonly resolveCompatibility?: (
    request: TargetBoundRequest,
  ) => Promise<ProtectedEffectStepResult<EquivalentCompatibilityFact>>
  readonly resolveRegistry?: (
    request: CompatibilityBoundRequest,
  ) => Promise<ProtectedEffectStepResult<ApprovedRegistryFact>>
  readonly preflight?: (
    request: RegistryBoundRequest,
  ) => Promise<ProtectedEffectStepResult<FreshPreflightFact>>
  readonly persist?: (
    request: PreflightBoundRequest,
  ) => Promise<ProtectedEffectStepResult<ProtectedEffectPersistenceFact>>
  readonly dispatch?: (request: ProtectedEffectDispatchRequest) => Promise<ProtectedEffectDispatchResult>
}

export type ProtectedEffectAdmissionStep =
  | 'caller'
  | 'context'
  | 'candidate-match'
  | 'identity-policy'
  | 'frame'
  | 'target'
  | 'compatibility'
  | 'registry'
  | 'preflight'
  | 'persistence'
  | 'dispatch'

export type ProtectedEffectAdmissionFailure =
  | {
      readonly state: 'unavailable'
      /** P0-5-T2a: a step's own named cause (e.g. `policy-provider-unavailable`) when it gave one;
       *  the generic `protected-effect-unavailable` otherwise. */
      readonly code: 'protected-effect-unavailable' | (string & {})
      readonly stage: ProtectedEffectAdmissionStep
      /** `true` for a missing prerequisite (ask again once it exists); `false` when the same
       *  facts can only produce the same answer (see STATIC_REFUSAL_CODES). */
      readonly retryable: boolean
      readonly correlation: string
    }
  | {
      readonly state: 'denied'
      readonly code: 'protected-effect-denied' | (string & {})
      readonly stage: ProtectedEffectAdmissionStep
      readonly retryable: false
      readonly correlation: string
    }
  | {
      readonly state: 'stale'
      readonly code: 'protected-effect-stale'
      readonly stage: ProtectedEffectAdmissionStep
      readonly retryable: false
      readonly correlation: string
    }
  | {
      readonly state: 'outcome-unknown'
      readonly code: 'protected-effect-outcome-unknown'
      readonly stage: 'dispatch'
      readonly retryable: false
      readonly correlation: string
    }

export interface ProtectedEffectAdmissionAccepted {
  readonly state: 'dispatched'
  readonly correlation: string
  readonly operationRef: string
  readonly receiptRef: string
  /** Family-declared receipt detail for the caller-facing outcome (ADR-0289); absent means the
   *  receipt carries no further caller detail (conservative mapping at the route). */
  readonly detail?: SessionCoreDispatchDetail
}

export interface ProtectedEffectAdmissionRefusedAfterDispatch {
  readonly state: 'refused'
  readonly correlation: string
  readonly code: string
}

export type ProtectedEffectAdmissionResult =
  | ProtectedEffectAdmissionAccepted
  | ProtectedEffectAdmissionRefusedAfterDispatch
  | ProtectedEffectAdmissionFailure

type PreDispatchFailureState = 'unavailable' | 'denied' | 'stale'

type CheckedStep<T> =
  | { readonly ok: true; readonly value: T }
  /** P0-5-T2a: `code` carries a step's own named cause through to the failure constructor.
   *  Absent = the generic `protected-effect-*` code for that state. */
  | { readonly ok: false; readonly state: PreDispatchFailureState; readonly code?: string }

export function isRef(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function hasRefs(value: unknown, ...keys: readonly string[]): value is Readonly<Record<string, string>> {
  return isRecord(value) && keys.every((key) => isRef(value[key]))
}

export function isCallerFact(value: unknown): value is CallerAdmissionFact {
  return hasRefs(value, 'bindingRef')
}

export function isActiveContext(value: unknown): value is RequestScopedActiveContext {
  return hasRefs(
    value,
    'callerBindingRef',
    'sessionRef',
    'matterRef',
    'revisionRef',
    'generation',
  ) && value.scope === 'request'
}

export function isIdentityPolicyFact(value: unknown): value is FreshIdentityPolicyFact {
  return hasRefs(value, 'decisionRef', 'actorScopeRef')
}

export function isMatchedCandidateFact(value: unknown): value is MatchedCandidateFact {
  return hasRefs(value, 'candidateRef')
}

function isTargetFact(value: unknown): value is TrustedTargetFact {
  return hasRefs(value, 'targetRef')
}

function isCompatibilityFact(value: unknown): value is EquivalentCompatibilityFact {
  return hasRefs(value, 'evaluationRef') && value.outcome === 'equivalent'
}

function isRegistryFact(value: unknown): value is ApprovedRegistryFact {
  return hasRefs(value, 'mappingRef')
}

function isPreflightFact(value: unknown): value is FreshPreflightFact {
  return hasRefs(value, 'preflightRef')
}

function isPersistenceFact(value: unknown): value is ProtectedEffectPersistenceFact {
  return hasRefs(value, 'operationRef', 'dispatchRef')
}

/** The approval receipt the route answers with: shape-checked here so no malformed receipt can
 *  cross the dispatch seam, and the receipt's own identity must equal the detail's requestId. */
function isApprovalReceiptView(value: unknown): value is ApprovalReceiptView {
  if (!isRecord(value)) return false
  if (!isRef(value.requestId)) return false
  if (value.state !== 'accepted' && value.state !== 'effective' && value.state !== 'lapsed' && value.state !== 'unknown' && value.state !== 'pending_verification') return false
  if (value.outcome !== null && value.outcome !== 'allowed-once' && value.outcome !== 'rejected' && value.outcome !== 'withdrawn') return false
  if (typeof value.submittedAt !== 'string' || value.submittedAt.length === 0) return false
  if (value.code !== null && typeof value.code !== 'string') return false
  if (value.revisionId !== undefined && value.revisionId !== null && typeof value.revisionId !== 'string') return false
  return typeof value.verifyOnly === 'boolean'
}

function isSessionCoreDispatchDetail(value: unknown): value is SessionCoreDispatchDetail {
  if (!isRecord(value)) return false
  if (value.kind === 'session-send-accepted') {
    return isRef(value.sessionId) && isRef(value.requestId)
      && (value.mode === 'queue' || value.mode === 'steer')
      && (value.agentPreset === undefined || value.agentPreset === null || typeof value.agentPreset === 'string')
  }
  if (value.kind === 'session-send-deferred') return isRef(value.itemId)
  if (value.kind === 'approval-answer-recorded' || value.kind === 'approval-withdraw-recorded') {
    return isRef(value.requestId) && isApprovalReceiptView(value.receipt)
      && value.receipt.requestId === value.requestId
  }
  if (value.kind === 'pending-edited' || value.kind === 'pending-removed'
    || value.kind === 'queue-edited' || value.kind === 'queue-removed') return isRef(value.itemId)
  if (value.kind === 'schedule-created') {
    return isRecord(value.record) && isRef(value.record.id) && isRef(value.record.kind)
      && isRef(value.record.title) && typeof value.record.scheduledAt === 'string'
  }
  if (value.kind === 'schedule-deleted') return isRef(value.id)
  return false
}

export async function checkStep<Request, Fact>(
  provider: ((request: Request) => Promise<ProtectedEffectStepResult<Fact>>) | undefined,
  request: Request,
  validates: (value: unknown) => value is Fact,
): Promise<CheckedStep<Fact>> {
  if (provider === undefined) return { ok: false, state: 'unavailable' }
  try {
    const result: unknown = await provider(request)
    if (!isRecord(result)) return { ok: false, state: 'unavailable' }
    if (result.state === 'unavailable' || result.state === 'denied' || result.state === 'stale') {
      // P0-5-T2a: forward the step's own named cause when it gave one, so a specific answer
      // (e.g. `policy-provider-unavailable`) reaches the route instead of being flattened.
      const code = typeof result.code === 'string' && result.code !== '' ? result.code : undefined
      return { ok: false, state: result.state, ...(code === undefined ? {} : { code }) }
    }
    if (result.state !== 'allowed' || !validates(result.value)) {
      return { ok: false, state: 'unavailable' }
    }
    return { ok: true, value: result.value }
  } catch {
    return { ok: false, state: 'unavailable' }
  }
}

function failure(
  state: PreDispatchFailureState,
  stage: ProtectedEffectAdmissionStep,
  correlation: string,
  /** P0-5-T2a: the step's own named cause, when it produced one. */
  code?: string,
): ProtectedEffectAdmissionFailure {
  if (state === 'unavailable') {
    const named = code ?? 'protected-effect-unavailable'
    return { state, code: named, stage, retryable: !SAGE_STATIC_REFUSAL_CODES.has(named), correlation }
  }
  if (state === 'stale') {
    return { state, code: 'protected-effect-stale', stage, retryable: false, correlation }
  }
  return { state, code: code ?? 'protected-effect-denied', stage, retryable: false, correlation }
}

function outcomeUnknown(correlation: string): ProtectedEffectAdmissionFailure {
  return {
    state: 'outcome-unknown',
    code: 'protected-effect-outcome-unknown',
    stage: 'dispatch',
    retryable: false,
    correlation,
  }
}

/**
 * Evaluate exactly one protected-effect attempt. This function never retries dispatch, including
 * when the provider throws or returns a malformed result after invocation.
 */
/**
 * P0-5-T2b: the session family's **front-port precheck**.
 *
 * Why it exists: `sendSessionPrompt` must run two pre-admission repairs (ADR-0293's reconcile and
 * ADR-0290's first-revision prepare). Both read the Sage-owned matter store, and opening that
 * store *creates* `data/business-matter/business-matter-v1.sqlite3` when it does not exist. On a
 * fresh root with no organization policy, that meant a message send wrote a database before any
 * authority step had a chance to refuse it — the "零写" half of P0-5-T2 could not hold.
 *
 * This runs exactly the front ports of `admitProtectedEffect` (caller → context → candidate →
 * identity-policy) and stops. A refusal here is the named, staged answer the route returns, and
 * nothing downstream has been touched. It mirrors `admitDraftConversionPrecheck` (ADR-0351),
 * which solved the identical ordering problem for the draft family.
 *
 * Deliberately *not* a refactor of `admitProtectedEffect`: the front chain is short and the two
 * callers differ in what they do with the facts (this one discards them). Extracting a shared
 * helper would add an indirection whose only customer is this function.
 */
export async function admitSessionCorePrecheck(input: {
  readonly intent: SessionCoreProtectedEffectIntent
  readonly correlation: string
  readonly ports: ProtectedEffectAdmissionPorts
}): Promise<{ readonly state: 'allowed'; readonly context?: RequestScopedActiveContext } | ProtectedEffectAdmissionFailure> {
  const { intent, correlation, ports } = input
  const base: AdmissionRequestBase = { intent, correlation }

  const callerStep = await checkStep(ports.verifyCaller, base, isCallerFact)
  if (!callerStep.ok) return failure(callerStep.state, 'caller', correlation, callerStep.code)
  const caller: CallerAdmissionFact = { bindingRef: callerStep.value.bindingRef }

  const contextStep = await checkStep(ports.resolveActiveContext, { ...base, caller }, isActiveContext)
  if (!contextStep.ok) return failure(contextStep.state, 'context', correlation, contextStep.code)
  const context: RequestScopedActiveContext = {
    scope: 'request',
    callerBindingRef: contextStep.value.callerBindingRef,
    sessionRef: contextStep.value.sessionRef,
    matterRef: contextStep.value.matterRef,
    revisionRef: contextStep.value.revisionRef,
    generation: contextStep.value.generation,
  }
  if (context.callerBindingRef !== caller.bindingRef) return failure('denied', 'context', correlation)

  const intentCandidate: unknown = intent.candidate
  if (!isRecord(intentCandidate)) return failure('stale', 'candidate-match', correlation)
  if (intentCandidate.kind === 'matter') {
    if (!isRef(intentCandidate.matterRef) || intentCandidate.matterRef !== context.matterRef) {
      return failure('stale', 'candidate-match', correlation)
    }
  } else if (intentCandidate.kind === 'side-chat') {
    // ADR-0389: the kernel cannot resolve ownership (the store lives in main), so it proves only
    // that the candidate names a real id AND that the payload executes the same id. Without the
    // equality a check could pass on one id while the effect uses another.
    if (!isRef(intentCandidate.sideChatId) || intent.payload.sideChatId !== intentCandidate.sideChatId) {
      return failure('stale', 'candidate-match', correlation)
    }
  } else if (intentCandidate.kind !== 'active-session') {
    return failure('stale', 'candidate-match', correlation)
  }

  const contextRequest: ContextBoundRequest = { ...base, caller, context }
  const candidateStep = await checkStep(ports.matchCandidate, contextRequest, isMatchedCandidateFact)
  if (!candidateStep.ok) return failure(candidateStep.state, 'candidate-match', correlation, candidateStep.code)
  const candidateMatch: MatchedCandidateFact = { candidateRef: candidateStep.value.candidateRef }

  const identityStep = await checkStep(
    ports.resolveIdentityPolicy,
    { ...contextRequest, candidateMatch },
    isIdentityPolicyFact,
  )
  if (!identityStep.ok) return failure(identityStep.state, 'identity-policy', correlation, identityStep.code)

  return { state: 'allowed', context }
}

export async function admitProtectedEffect(input: {
  readonly intent: SessionCoreProtectedEffectIntent
  readonly correlation: string
  readonly ports: ProtectedEffectAdmissionPorts
}): Promise<ProtectedEffectAdmissionResult> {
  const { intent, correlation, ports } = input
  const base: AdmissionRequestBase = { intent, correlation }

  const callerStep = await checkStep(ports.verifyCaller, base, isCallerFact)
  if (!callerStep.ok) return failure(callerStep.state, 'caller', correlation, callerStep.code)
  const caller: CallerAdmissionFact = { bindingRef: callerStep.value.bindingRef }

  const contextStep = await checkStep(
    ports.resolveActiveContext,
    { ...base, caller },
    isActiveContext,
  )
  if (!contextStep.ok) return failure(contextStep.state, 'context', correlation)
  const context: RequestScopedActiveContext = {
    scope: 'request',
    callerBindingRef: contextStep.value.callerBindingRef,
    sessionRef: contextStep.value.sessionRef,
    matterRef: contextStep.value.matterRef,
    revisionRef: contextStep.value.revisionRef,
    generation: contextStep.value.generation,
  }
  if (context.callerBindingRef !== caller.bindingRef) return failure('denied', 'context', correlation)

  const intentCandidate: unknown = intent.candidate
  if (!isRecord(intentCandidate)) {
    return failure('stale', 'candidate-match', correlation)
  }
  if (intentCandidate.kind === 'matter') {
    if (!isRef(intentCandidate.matterRef) || intentCandidate.matterRef !== context.matterRef) {
      return failure('stale', 'candidate-match', correlation)
    }
  } else if (intentCandidate.kind === 'side-chat') {
    // ADR-0389: the kernel cannot resolve ownership (the store lives in main), so it proves only
    // that the candidate names a real id AND that the payload executes the same id. Without the
    // equality a check could pass on one id while the effect uses another.
    if (!isRef(intentCandidate.sideChatId) || intent.payload.sideChatId !== intentCandidate.sideChatId) {
      return failure('stale', 'candidate-match', correlation)
    }
  } else if (intentCandidate.kind !== 'active-session') {
    return failure('stale', 'candidate-match', correlation)
  }

  const contextRequest: ContextBoundRequest = { ...base, caller, context }
  const candidateStep = await checkStep(
    ports.matchCandidate,
    contextRequest,
    isMatchedCandidateFact,
  )
  if (!candidateStep.ok) return failure(candidateStep.state, 'candidate-match', correlation, candidateStep.code)
  const candidateMatch: MatchedCandidateFact = { candidateRef: candidateStep.value.candidateRef }

  const candidateRequest: CandidateBoundRequest = { ...contextRequest, candidateMatch }
  const identityStep = await checkStep(
    ports.resolveIdentityPolicy,
    candidateRequest,
    isIdentityPolicyFact,
  )
  if (!identityStep.ok) return failure(identityStep.state, 'identity-policy', correlation, identityStep.code)
  const identityPolicy: FreshIdentityPolicyFact = {
    decisionRef: identityStep.value.decisionRef,
    actorScopeRef: identityStep.value.actorScopeRef,
  }

  const identityRequest: IdentityBoundRequest = { ...candidateRequest, identityPolicy }
  const targetStep = await checkStep(ports.resolveTarget, identityRequest, isTargetFact)
  if (!targetStep.ok) return failure(targetStep.state, 'target', correlation)
  const target: TrustedTargetFact = { targetRef: targetStep.value.targetRef }

  const targetRequest: TargetBoundRequest = { ...identityRequest, target }
  const compatibilityStep = await checkStep(
    ports.resolveCompatibility,
    targetRequest,
    isCompatibilityFact,
  )
  if (!compatibilityStep.ok) {
    // The step's own code must survive this seam. Dropping it flattened every specific cause
    // (today `runtime-inventory-pending` / `runtime-inventory-unavailable`) into the generic
    // `protected-effect-unavailable`, and the route then could not say why a send refused.
    return failure(compatibilityStep.state, 'compatibility', correlation, compatibilityStep.code)
  }
  const compatibility: EquivalentCompatibilityFact = {
    evaluationRef: compatibilityStep.value.evaluationRef,
    outcome: 'equivalent',
    // The sealed evidence must survive this seam: the persist step writes exactly these bytes
    // (ADR-0288). Dropping it here made every real send fail closed at persistence — caught by
    // the step-10 end-to-end spec.
    ...(compatibilityStep.value.evidence === undefined ? {} : { evidence: compatibilityStep.value.evidence }),
    // T19 (ADR-0490): the same seam dropped `historicalMatrix` — a generation-local admission
    // then reached persist without its matrix bytes and refused as `unavailable`. Carry it.
    ...(compatibilityStep.value.historicalMatrix === undefined
      ? {}
      : { historicalMatrix: compatibilityStep.value.historicalMatrix }),
  }

  const compatibilityRequest: CompatibilityBoundRequest = {
    ...targetRequest,
    compatibility,
  }
  const registryStep = await checkStep(
    ports.resolveRegistry,
    compatibilityRequest,
    isRegistryFact,
  )
  if (!registryStep.ok) return failure(registryStep.state, 'registry', correlation)
  const registry: ApprovedRegistryFact = { mappingRef: registryStep.value.mappingRef }

  const registryRequest: RegistryBoundRequest = { ...compatibilityRequest, registry }
  const preflightStep = await checkStep(ports.preflight, registryRequest, isPreflightFact)
  if (!preflightStep.ok) return failure(preflightStep.state, 'preflight', correlation)
  const preflight: FreshPreflightFact = { preflightRef: preflightStep.value.preflightRef }

  const preflightRequest: PreflightBoundRequest = { ...registryRequest, preflight }
  const persistenceStep = await checkStep(ports.persist, preflightRequest, isPersistenceFact)
  // The persist step can carry its own named cause (e.g. a store that could not open for a
  // fixable reason). Forwarding it keeps "your data root is wrong" from arriving as a generic
  // retryable unavailable.
  if (!persistenceStep.ok) return failure(persistenceStep.state, 'persistence', correlation, persistenceStep.code)
  const persistence: ProtectedEffectPersistenceFact = {
    operationRef: persistenceStep.value.operationRef,
    dispatchRef: persistenceStep.value.dispatchRef,
  }

  if (ports.dispatch === undefined) return failure('unavailable', 'dispatch', correlation)
  let dispatchResult: unknown
  try {
    dispatchResult = await ports.dispatch({
      ...base,
      context,
      target,
      compatibility,
      registry,
      preflight,
      operationRef: persistence.operationRef,
      dispatchRef: persistence.dispatchRef,
    })
  } catch {
    return outcomeUnknown(correlation)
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
    || (dispatchResult.detail !== undefined && !isSessionCoreDispatchDetail(dispatchResult.detail))
  ) {
    return outcomeUnknown(correlation)
  }
  return {
    state: 'dispatched',
    correlation,
    operationRef: persistence.operationRef,
    receiptRef: dispatchResult.receiptRef,
    ...(dispatchResult.detail === undefined ? {} : { detail: dispatchResult.detail }),
  }
}
