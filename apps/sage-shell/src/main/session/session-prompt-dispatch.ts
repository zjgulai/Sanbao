/** T05-mid step 10 (ADR-0289): the dispatch step — the only place the admitted chain may call
 *  the real session effect. B batch stage 3 (ADR-0317 D4): the step now serves all seven
 *  registered session-control operations, not just `session.send`.
 *
 *  Order of operations (application-service-boundary item 10):
 *  1. the per-operation cheap guards (payload shape, handler presence) — every answer here is
 *     not-dispatched: the effect provably did not run, so the kernel maps it back to the
 *     retryable admission-unavailable;
 *  2. the shared step-9/10 re-verification (context / identity session / frame / store-validated
 *     revision digest / current revision / live runtime-effective observation);
 *  3. the cheap real ports re-run for this instant: target, registry and preflight are invoked
 *     again and their refs must equal the admitted ones — a moved target, mapping or roster
 *     answers stale before anything reaches a handler. Full resolver re-observation stays with
 *     the registered host-lifecycle invalidation ticket (ADR-0284/0286).
 *  4. only then the real handler call. Results normalize to: a determinate success -> receipt
 *     (detail carries the exact route-facing facts), a determinate refusal -> refused with the
 *     handler's own code, and everything uncertain -> outcome-unknown. No retry happens here;
 *     the renderer's no-retry rule for protected-effect-outcome-unknown stays intact.
 *
 *  For `session.send`, a deterministic refusal after persistence records an `attempt-failed`
 *  event for the same attempt; an uncertain channel outcome keeps it open and never replays the
 *  dispatch. Every other operation owns no attempt (ADR-0548): its persisted record is the
 *  `session-op-recorded` marker, and dispatch writes nothing to the matter stream for it.
 */
import type { ProtectedEffectAdmissionPorts } from '../../appservice/protected-effect-admission.js'
import { failAttempt } from '../../domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../../domain/business-matter-codec.js'
import type { ApprovalAnswerOutcome, ApprovalGrantScope, ApprovalWithdrawOutcome, QueueItemOutcome, ScheduleWriteOutcome, SessionChannelStatus, SessionSendOutcome } from '../../appservice/contracts.js'
import { parseKnowledgeSelectionIntent, type KnowledgeSelectionIntent } from '../../domain/evo-contracts.js'
import { ACTION_AUTHORITY_TABLE } from '../authority/action-authority-table.js'
import { PROVABLY_NOT_SENT_BRIDGE_CODES } from './session-channel.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'
import { verifyAdmittedFactsStillHold, type SessionPromptReverifyReads } from './session-prompt-reverify.js'

export type SessionSendPort = (
  request: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly text: string
    readonly mode?: 'queue' | 'steer'
    /** ADR-0296 D5: the caller-minted channel request id (the host log's `source.rpcId`). */
    readonly requestId?: string
    readonly agentPreset?: string
    readonly knowledgeSelection?: KnowledgeSelectionIntent
    readonly excludeMemoryForTurn?: boolean
  },
) => Promise<SessionSendOutcome>

/** The channel facts a send-admission decision needs, including the channel's own named cause.
 *
 *  `code` was missing here, so `readSendState` had nowhere to put the cause it had just read and
 *  every downstream refusal answered a generic `unavailable` with `retryable: true` — for a
 *  corrupt bindings table, which no retry can ever fix (ADR-0392 D5/D6). */
export type SessionSendState = Pick<SessionChannelStatus, 'state' | 'execution' | 'paused' | 'pending' | 'queue'> & {
  /** The channel's named read failure; null when the read succeeded. */
  readonly code?: string | null
}

/** P0-A2 permits only an idle first queue send. A malformed or partial read is unavailable. */
export function isIdleFirstSend(status: SessionSendState | undefined): boolean {
  if (typeof status?.code === 'string' && status.code.startsWith('pending-store-')) return false
  if (status?.state === 'no-session') return status.execution === 'idle' && status.paused === false
    && Array.isArray(status.pending) && status.pending.length === 0
  return status?.state === 'read' && status.execution === 'idle' && status.paused === false
    && Array.isArray(status.pending) && status.pending.length === 0
    && status.queue?.state === 'read' && Array.isArray(status.queue.occurrences)
    // ADR-0576: a `context` occurrence is a runtime notice (for example the policy change a
    // `/permission` command enqueues). The next turn consumes it; it never blocks the send
    // that would start that turn. Queued and steering user inputs still do.
    && status.queue.occurrences.every((item) => item.position === 'context')
}

/** ADR-0296 D5: the channel request id is DERIVED from the attempt identity (service-issued,
 *  unique per attempt) — no second identity to mint, persist or reconcile against. The host
 *  session log's `source.rpcId` can be re-derived from the matter record at any time. */
export function sessionRequestIdForAttempt(attemptId: string): string {
  return `req-${attemptId.replace(/^attempt:/u, '')}`
}

/** B batch stage 3: the six session-control handlers, each the product's own real implementation.
 *  Every port is optional: a missing handler keeps exactly its own operation not-dispatched. */
export type ApprovalAnswerPort = (request: {
  readonly matterRef: string
  readonly requestId: string
  readonly outcome: 'allowed-once' | 'rejected'
  readonly grantScopes?: readonly ApprovalGrantScope[]
  readonly capabilityLease?: boolean
}) => Promise<ApprovalAnswerOutcome>

export type ApprovalWithdrawPort = (request: {
  readonly matterRef: string
  readonly requestId: string
}) => Promise<ApprovalWithdrawOutcome>

export type PendingUpdatePort = (
  request: { readonly action: 'edit', readonly itemId: string, readonly text: string }
  | { readonly action: 'remove', readonly itemId: string },
  matterRef: string,
) => { readonly ok: boolean, readonly code?: string }

export type QueueItemUpdatePort = (
  request: { readonly action: 'edit', readonly itemId: string, readonly text: string }
  | { readonly action: 'remove', readonly itemId: string },
  matterRef: string,
) => QueueItemOutcome | Promise<QueueItemOutcome>

/** T18: the two dsh-schedule management writes — the same shapes the composition route hands
 *  `options.scheduleCreate`/`scheduleDelete`. Create takes the validated request record
 *  verbatim (the satellite wrapper strips action/matterRef and builds the selector); delete
 *  names the catalog-listed row. */
export type ScheduleCreatePort = (
  request: Record<string, unknown>,
  admittedMatterRef?: string,
) => Promise<ScheduleWriteOutcome>

export type ScheduleDeletePort = (
  request: { readonly matterRef: string, readonly sessionId: string, readonly id: string },
) => Promise<ScheduleWriteOutcome>

export interface SessionPromptDispatchOptions extends SessionPromptReverifyReads {
  readonly attempts: SessionPromptAttemptStorePort
  /** The real channel adapter — the product's existing session-send port. */
  readonly sessionSend: SessionSendPort
  /** ADR-0296 D4: the durable note for an outcome-unknown dispatch (best-effort, never throws). */
  readonly recordDispatchUnknown: (request: {
    readonly matterRef: string
    readonly attemptId: string
  }) => Promise<void>
  /** Main-owned channel state read immediately before sending; absent fails closed. */
  readonly readSendState?: (matterRef: string) => Promise<SessionSendState | undefined>
  /** Trusted time for a deterministic pre-dispatch failure event. */
  readonly now?: () => string
  /** The same cheap real ports the admission chain ran; re-invoked at this instant. */
  readonly resolveTarget: NonNullable<ProtectedEffectAdmissionPorts['resolveTarget']>
  readonly resolveRegistry: NonNullable<ProtectedEffectAdmissionPorts['resolveRegistry']>
  readonly preflight: NonNullable<ProtectedEffectAdmissionPorts['preflight']>
  /** The matter's trusted workspace path (default link), or undefined while unresolvable. */
  readonly readWorkspaceRoot: (matterRef: string) => string | undefined
  /** B batch (ADR-0317 D4): the six session-control handlers (see the port types above). */
  readonly approvalAnswer?: ApprovalAnswerPort
  readonly approvalWithdraw?: ApprovalWithdrawPort
  readonly pendingUpdate?: PendingUpdatePort
  readonly queueItemUpdate?: QueueItemUpdatePort
  /** T18: the schedule management writes — they conclude inside their own request, like the
   *  queue/pending siblings. */
  readonly scheduleCreate?: ScheduleCreatePort
  readonly scheduleDelete?: ScheduleDeletePort
}

/** The same upper bound every real text handler enforces (session-channel / pending-inputs).
 *  A longer text answers not-dispatched instead of letting a store silently truncate. */
const MAX_TEXT = 16_384
const MAX_GRANT_SCOPES = 16
const GRANT_SCOPES = ['matter', 'workspace', 'file', 'connector'] as const
const GRANT_TOOL_CLASSES = ['readonly', 'feedback', 'write', 'all'] as const

/** B03 / MKB-07: re-validate grant scopes at the dispatch boundary — the admission payload is
 *  `Record<string, unknown>`, so the route parser's guarantees do not reach this far.
 *  Undefined input stays undefined (no scopes); a present-but-malformed list refuses the
 *  whole dispatch rather than silently dropping part of the user's decision. */
function parseDispatchGrantScopes(value: unknown): readonly ApprovalGrantScope[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > MAX_GRANT_SCOPES) return undefined
  const scopes: ApprovalGrantScope[] = []
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const record = entry as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.length < 4 || keys.length > 5
      || !keys.every((key) => ['scope', 'ref', 'allowedOnce', 'expiresAt', 'toolClass'].includes(key))) return undefined
    if (typeof record.scope !== 'string' || !(GRANT_SCOPES as readonly string[]).includes(record.scope)) return undefined
    if (typeof record.ref !== 'string' || record.ref.trim() === '' || record.ref.length > 512) return undefined
    if (typeof record.allowedOnce !== 'boolean') return undefined
    if (record.expiresAt !== null && (typeof record.expiresAt !== 'string' || record.expiresAt === '')) return undefined
    const toolClass = record.toolClass
    if (toolClass !== undefined) {
      if (record.scope !== 'connector') return undefined
      if (typeof toolClass !== 'string' || !(GRANT_TOOL_CLASSES as readonly string[]).includes(toolClass)) return undefined
    }
    scopes.push({
      scope: record.scope as ApprovalGrantScope['scope'],
      ref: record.ref,
      allowedOnce: record.allowedOnce,
      expiresAt: record.expiresAt as string | null,
      ...(toolClass === undefined ? {} : { toolClass: toolClass as NonNullable<ApprovalGrantScope['toolClass']> }),
    })
  }
  return scopes
}

function isRefString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096
}

/** The per-operation guards, evaluated before any re-verification cost. Returns the validated
 *  facts or undefined: every undefined answer becomes not-dispatched at the call site. */
type PreparedDispatch =
  | { readonly op: 'session.send', readonly text: string, readonly mode: 'queue' | 'steer' | undefined, readonly agentPreset: string | undefined, readonly knowledgeSelection?: KnowledgeSelectionIntent, readonly excludeMemoryForTurn?: boolean }
  | { readonly op: 'session.approval.answer', readonly requestId: string, readonly outcome: 'allowed-once' | 'rejected', readonly grantScopes?: readonly ApprovalGrantScope[], readonly capabilityLease?: boolean }
  | { readonly op: 'session.approval.withdraw', readonly requestId: string }
  | { readonly op: 'session.pending.edit', readonly itemId: string, readonly text: string }
  | { readonly op: 'session.pending.remove', readonly itemId: string }
  | { readonly op: 'session.queue.edit', readonly itemId: string, readonly text: string }
  | { readonly op: 'session.queue.remove', readonly itemId: string }
  | { readonly op: 'schedule.create', readonly request: Readonly<Record<string, unknown>> }
  | { readonly op: 'schedule.delete', readonly sessionId: string, readonly id: string }

function prepareDispatch(
  operation: string,
  payload: Readonly<Record<string, unknown>>,
): PreparedDispatch | undefined {
  switch (operation) {
    case 'session.send': {
      const text = payload.text
      if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT) return undefined
      const mode = payload.mode
      if (mode !== undefined && mode !== 'queue' && mode !== 'steer') return undefined
      const agentPreset = payload.agentPreset
      if (agentPreset !== undefined && (typeof agentPreset !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(agentPreset))) return undefined
      const knowledgeSelection = payload.knowledgeSelection === undefined
        ? undefined
        : parseKnowledgeSelectionIntent(payload.knowledgeSelection)
      if (payload.knowledgeSelection !== undefined && knowledgeSelection === null) return undefined
      if (payload.excludeMemoryForTurn !== undefined && typeof payload.excludeMemoryForTurn !== 'boolean') return undefined
      return {
        op: 'session.send',
        text,
        mode,
        agentPreset,
        ...(knowledgeSelection === undefined || knowledgeSelection === null ? {} : { knowledgeSelection }),
        ...(payload.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: payload.excludeMemoryForTurn }),
      }
    }
    case 'session.approval.answer': {
      const requestId = payload.requestId
      if (!isRefString(requestId)) return undefined
      const outcome = payload.outcome
      if (outcome !== 'allowed-once' && outcome !== 'rejected') return undefined
      const grantScopes = parseDispatchGrantScopes(payload.grantScopes)
      if (payload.grantScopes !== undefined && grantScopes === undefined) return undefined
      if (payload.capabilityLease !== undefined && typeof payload.capabilityLease !== 'boolean') return undefined
      return { op: 'session.approval.answer', requestId, outcome, ...(grantScopes === undefined ? {} : { grantScopes }), ...(payload.capabilityLease === true ? { capabilityLease: true } : {}) }
    }
    case 'session.approval.withdraw': {
      const requestId = payload.requestId
      if (!isRefString(requestId)) return undefined
      return { op: 'session.approval.withdraw', requestId }
    }
    case 'session.pending.edit':
    case 'session.queue.edit': {
      const itemId = payload.itemId
      if (!isRefString(itemId)) return undefined
      const text = payload.text
      if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT) return undefined
      return operation === 'session.pending.edit'
        ? { op: 'session.pending.edit', itemId, text }
        : { op: 'session.queue.edit', itemId, text }
    }
    case 'session.pending.remove':
    case 'session.queue.remove': {
      const itemId = payload.itemId
      if (!isRefString(itemId)) return undefined
      return operation === 'session.pending.remove'
        ? { op: 'session.pending.remove', itemId }
        : { op: 'session.queue.remove', itemId }
    }
    case 'schedule.create': {
      // The route parser already proved the closed create shape; the guard here re-proves only
      // the two facts this port consumes — every other field rides the record verbatim into
      // the schedule port (title/prompt/selector semantics are the store's own named refusals).
      if (payload.action !== 'create') return undefined
      if (typeof payload.title !== 'string' || typeof payload.prompt !== 'string') return undefined
      return { op: 'schedule.create', request: payload }
    }
    case 'schedule.delete': {
      if (payload.action !== 'delete') return undefined
      const sessionId = payload.sessionId
      const id = payload.id
      if (!isRefString(sessionId) || !isRefString(id)) return undefined
      return { op: 'schedule.delete', sessionId, id }
    }
    default:
      return undefined
  }
}

export function createSessionPromptDispatchPort(
  options: SessionPromptDispatchOptions,
): NonNullable<ProtectedEffectAdmissionPorts['dispatch']> {
  const failSend = async (matterRef: string, attemptId: string, code: string): Promise<{ state: 'refused', code: string } | { state: 'outcome-unknown' }> => {
    try {
      if (options.now === undefined) return answerUnknown(matterRef, attemptId)
      const read = options.attempts.readMatter(matterRef)
      if (read === undefined || 'denied' in read) return answerUnknown(matterRef, attemptId)
      const next = failAttempt(read.matter, {
        eventId: `attempt-failed:${attemptId}`,
        occurredAt: options.now(),
        attemptId,
        source: 'runtime',
        reason: `发送未执行：${code}`,
        impact: '本次请求没有进入模型；可以发起新的请求。',
      })
      const events = encodeBusinessMatterEvents(next).slice(read.matter.events.length).map((event) => ({
        matterId: event.matterId,
        eventId: event.eventId,
        eventType: event.eventType,
        eventSchemaVersion: event.eventSchemaVersion,
        occurredAt: event.occurredAt,
        payloadBytes: event.payloadBytes.slice(),
      }))
      if (events.length !== 1) return answerUnknown(matterRef, attemptId)
      const append = options.attempts.appendRevision({
        matterId: matterRef,
        expectedVersion: { kind: 'exact', value: read.version },
        appendId: `session-send-failed:${attemptId}`,
        events,
      })
      if (append.kind !== 'appended' && append.kind !== 'replayed') return answerUnknown(matterRef, attemptId)
      return { state: 'refused', code }
    } catch {
      return answerUnknown(matterRef, attemptId)
    }
  }
  const answerUnknown = async (matterRef: string, attemptId: string): Promise<{ state: 'outcome-unknown' }> => {
    await options.recordDispatchUnknown({ matterRef, attemptId })
    return { state: 'outcome-unknown' }
  }
  return async ({ intent, context, target, compatibility, registry, preflight: admittedPreflight }) => {
    if (ACTION_AUTHORITY_TABLE[intent.operation] === undefined) return { state: 'not-dispatched' }

    const evidence = compatibility.evidence
    if (evidence === undefined || typeof evidence.revisionDigest !== 'string') return { state: 'not-dispatched' }
    // ADR-0296 D5: the attempt identity rides the admitted evidence; without it no request id
    // can be derived and the channel call stays not-dispatched (the effect provably did not run).
    if (typeof evidence.attemptId !== 'string' || evidence.attemptId === '') return { state: 'not-dispatched' }

    const prepared = prepareDispatch(intent.operation, intent.payload)
    // ADR-0548: only `session.send` owns an attempt. A control operation has no attempt to mark,
    // so its unknown outcome is answered as unknown and nothing is written.
    const answerUnknownForRequest = (): Promise<{ state: 'outcome-unknown' }> => intent.operation === 'session.send'
      ? answerUnknown(context.matterRef, evidence.attemptId)
      : Promise.resolve({ state: 'outcome-unknown' })
    const failSendForRequest = (code: string) => failSend(context.matterRef, evidence.attemptId, code)
    if (intent.operation === 'session.send') {
      if (intent.payload.mode === 'steer') return failSendForRequest('session-send-not-idle')
      if (prepared === undefined) return failSendForRequest('session-text-invalid')
    }
    if (prepared === undefined) return { state: 'not-dispatched' }

    // Handler presence is a cheap guard too: an unwired operation stays not-dispatched.
    if (prepared.op === 'session.approval.answer' && options.approvalAnswer === undefined) return { state: 'not-dispatched' }
    if (prepared.op === 'session.approval.withdraw' && options.approvalWithdraw === undefined) return { state: 'not-dispatched' }
    if ((prepared.op === 'session.pending.edit' || prepared.op === 'session.pending.remove') && options.pendingUpdate === undefined) {
      return { state: 'not-dispatched' }
    }
    if ((prepared.op === 'session.queue.edit' || prepared.op === 'session.queue.remove') && options.queueItemUpdate === undefined) {
      return { state: 'not-dispatched' }
    }
    if (prepared.op === 'schedule.create' && options.scheduleCreate === undefined) return { state: 'not-dispatched' }
    if (prepared.op === 'schedule.delete' && options.scheduleDelete === undefined) return { state: 'not-dispatched' }

    // After persistence, every pre-call refusal must settle the send Attempt. Uncertain writes
    // keep it open and return outcome-unknown rather than permitting a duplicate prompt.
    const reverified = verifyAdmittedFactsStillHold(options, { context, revisionDigest: evidence.revisionDigest })
    if (!reverified.ok) return intent.operation === 'session.send'
      ? failSendForRequest('session-send-stale') : { state: 'not-dispatched' }

    // The cheap real ports re-run for this instant; ref equality is the freshness test.
    const reTarget = await options.resolveTarget({ intent } as never)
    if (reTarget.state !== 'allowed' || reTarget.value.targetRef !== target.targetRef) return intent.operation === 'session.send'
      ? failSendForRequest('session-send-stale') : { state: 'not-dispatched' }
    const reRegistry = await options.resolveRegistry({ intent } as never)
    if (reRegistry.state !== 'allowed' || reRegistry.value.mappingRef !== registry.mappingRef) return intent.operation === 'session.send'
      ? failSendForRequest('session-send-stale') : { state: 'not-dispatched' }
    const rePreflight = await options.preflight({ intent, target, registry } as never)
    if (rePreflight.state !== 'allowed' || rePreflight.value.preflightRef !== admittedPreflight.preflightRef) {
      return intent.operation === 'session.send' ? failSendForRequest('session-send-stale') : { state: 'not-dispatched' }
    }

    // T18: the schedule writes conclude inside their own request like the queue/pending
    // siblings. An uncertain bridge outcome is answered as unknown and never replayed. The
    // route maps the detail 1:1 and never re-invokes the provider (the approval stage-3 pattern).
    if (prepared.op === 'schedule.create' || prepared.op === 'schedule.delete') {
      const outcome: ScheduleWriteOutcome | undefined = await (async () => {
        try {
          return prepared.op === 'schedule.create'
            ? await options.scheduleCreate?.(prepared.request as Record<string, unknown>, context.matterRef)
            : await options.scheduleDelete?.({ matterRef: context.matterRef, sessionId: prepared.sessionId, id: prepared.id })
        } catch {
          return undefined
        }
      })()
      if (outcome === undefined) return answerUnknownForRequest()
      if (outcome.state === 'created') {
        return {
          state: 'receipt',
          receiptRef: `receipt:schedule-create:${outcome.record.id}`,
          detail: { kind: 'schedule-created', record: outcome.record },
        }
      }
      if (outcome.state === 'deleted') {
        return {
          state: 'receipt',
          receiptRef: `receipt:schedule-delete:${outcome.id}`,
          detail: { kind: 'schedule-deleted', id: outcome.id },
        }
      }
      // The store's two failure states split at this seam: `refused` is a determinate no
      // (validation / not-listed / service codes — the write provably did not land), while
      // `unavailable` names an answer the provider could not give — for every code except the
      // provably pre-call `session-bindings-unreadable`, the upstream row may or may not
      // exist, so the honest verdict is outcome-unknown.
      if (outcome.state === 'refused' || outcome.code === 'session-bindings-unreadable') {
        return { state: 'refused', code: outcome.code }
      }
      return answerUnknownForRequest()
    }

    // The channel may have entered execution since step 9. A rejected dispatch still owns a
    // durable Attempt; settle it as failed before telling the caller it may try a new send.
    if (prepared.op === 'session.send') {
      let sendState: SessionSendState | undefined
      try {
        sendState = await options.readSendState?.(context.matterRef)
      } catch {
        return failSendForRequest('session-send-not-idle')
      }
      if (prepared.mode === 'steer' || !isIdleFirstSend(sendState)) {
        const nonIdleCode = prepared.mode !== 'steer' && typeof sendState?.code === 'string' && sendState.code !== ''
          ? sendState.code
          : 'session-send-not-idle'
        return failSendForRequest(nonIdleCode)
      }
      const workspaceRoot = options.readWorkspaceRoot(context.matterRef)
      if (workspaceRoot === undefined) return failSendForRequest('session-workspace-unavailable')

      let outcome: SessionSendOutcome
      try {
        outcome = await options.sessionSend({
          matterRef: context.matterRef,
          workspaceRoot,
          text: prepared.text,
          ...(prepared.mode === undefined ? {} : { mode: prepared.mode }),
          ...(prepared.agentPreset === undefined ? {} : { agentPreset: prepared.agentPreset }),
          ...(prepared.knowledgeSelection === undefined ? {} : { knowledgeSelection: prepared.knowledgeSelection }),
          ...(prepared.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: prepared.excludeMemoryForTurn }),
          requestId: sessionRequestIdForAttempt(evidence.attemptId),
        })
      } catch (error) {
        const thrownCode = typeof error === 'object' && error !== null && typeof (error as { readonly code?: unknown }).code === 'string'
          ? (error as { readonly code: string }).code
          : undefined
        if (thrownCode !== undefined && PROVABLY_NOT_SENT_BRIDGE_CODES.has(thrownCode)) {
          return failSendForRequest(thrownCode)
        }
        return answerUnknownForRequest()
      }

      if (outcome.state === 'accepted') {
        if (outcome.requestId !== sessionRequestIdForAttempt(evidence.attemptId) || outcome.mode !== 'queue') return answerUnknownForRequest()
        return {
          state: 'receipt',
          receiptRef: `receipt:session-send:${outcome.requestId}`,
          detail: {
            kind: 'session-send-accepted',
            sessionId: outcome.sessionId,
            requestId: outcome.requestId,
            mode: outcome.mode,
            ...(outcome.agentPreset === undefined ? {} : { agentPreset: outcome.agentPreset }),
          },
        }
      }
      if (outcome.state === 'unknown') {
        // Pre-prompt binding write failure occurs before session/prompt is ever called.
        if (outcome.code === 'session-binding-outcome-unknown') {
          return failSendForRequest(outcome.code)
        }
        return answerUnknownForRequest()
      }
      if (outcome.state === 'deferred') return failSendForRequest('session-send-deferred')
      return failSendForRequest(outcome.code)
    }

    if (prepared.op === 'session.approval.answer') {
      const handler = options.approvalAnswer
      if (handler === undefined) return { state: 'not-dispatched' }
      let outcome: ApprovalAnswerOutcome
      try {
        outcome = await handler({
          matterRef: context.matterRef,
          requestId: prepared.requestId,
          outcome: prepared.outcome,
          ...(prepared.grantScopes === undefined ? {} : { grantScopes: prepared.grantScopes }),
          ...(prepared.capabilityLease === true ? { capabilityLease: true } : {}),
        })
      } catch {
        return answerUnknownForRequest()
      }
      if (outcome.state === 'recorded') {
        return {
          state: 'receipt',
          receiptRef: `receipt:session-approval-answer:${prepared.requestId}`,
          detail: { kind: 'approval-answer-recorded', requestId: prepared.requestId, receipt: outcome.receipt },
        }
      }
      return { state: 'refused', code: outcome.code }
    }

    if (prepared.op === 'session.approval.withdraw') {
      const handler = options.approvalWithdraw
      if (handler === undefined) return { state: 'not-dispatched' }
      let outcome: ApprovalWithdrawOutcome
      try {
        outcome = await handler({ matterRef: context.matterRef, requestId: prepared.requestId })
      } catch {
        return answerUnknownForRequest()
      }
      if (outcome.state === 'recorded') {
        return {
          state: 'receipt',
          receiptRef: `receipt:session-approval-withdraw:${prepared.requestId}`,
          detail: { kind: 'approval-withdraw-recorded', requestId: prepared.requestId, receipt: outcome.receipt },
        }
      }
      return { state: 'refused', code: outcome.code }
    }

    if (prepared.op === 'session.pending.edit' || prepared.op === 'session.pending.remove') {
      const handler = options.pendingUpdate
      if (handler === undefined) return { state: 'not-dispatched' }
      let result: { readonly ok: boolean, readonly code?: string }
      try {
        result = handler(
          prepared.op === 'session.pending.edit'
            ? { action: 'edit', itemId: prepared.itemId, text: prepared.text }
            : { action: 'remove', itemId: prepared.itemId },
          context.matterRef,
        )
      } catch {
        return answerUnknownForRequest()
      }
      if (result.ok) {
        return {
          state: 'receipt',
          receiptRef: `receipt:${prepared.op === 'session.pending.edit' ? 'session-pending-edit' : 'session-pending-remove'}:${prepared.itemId}`,
          detail: prepared.op === 'session.pending.edit'
            ? { kind: 'pending-edited', itemId: prepared.itemId }
            : { kind: 'pending-removed', itemId: prepared.itemId },
        }
      }
      // The store answered a determinate refusal; a code-less refusal keeps its own stable name.
      const code = result.code ?? 'session-pending-update-refused'
      return { state: 'refused', code }
    }

    const handler = options.queueItemUpdate
    if (handler === undefined) return { state: 'not-dispatched' }
    let outcome: QueueItemOutcome
    try {
      outcome = await handler(
        prepared.op === 'session.queue.edit'
          ? { action: 'edit', itemId: prepared.itemId, text: prepared.text }
          : { action: 'remove', itemId: prepared.itemId },
        context.matterRef,
      )
    } catch {
      return answerUnknownForRequest()
    }
    if (outcome.state === 'ok') {
      return {
        state: 'receipt',
        receiptRef: `receipt:${prepared.op === 'session.queue.edit' ? 'session-queue-edit' : 'session-queue-remove'}:${prepared.itemId}`,
        detail: prepared.op === 'session.queue.edit'
          ? { kind: 'queue-edited', itemId: prepared.itemId }
          : { kind: 'queue-removed', itemId: prepared.itemId },
      }
    }
    return { state: 'refused', code: outcome.code }
  }
}
