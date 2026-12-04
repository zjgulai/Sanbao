/**
 * 十步链的单测半：三套各自独立的桩，不碰真实 HTTP 与真实数据根。
 *
 * 端到端半在 session-prompt-dispatch-e2e.spec.ts。两者共用 MATTER_ID/REVISION_ID
 * （见 support/session-prompt-dispatch-fixtures.ts），其余夹具各自持有。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { admitProtectedEffect } from '../src/appservice/protected-effect-admission.js'
import { createSessionPromptDispatchPort } from '../src/main/session/session-prompt-dispatch.js'
import { createBusinessMatter, enterEvidence, startAttempt } from '../src/domain/business-matter.js'
import { MATTER_ID, OBSERVED, REVISION_ID } from './support/session-prompt-dispatch-fixtures.js'

const CONTEXT = {
  scope: 'request' as const,
  callerBindingRef: 'caller:session-core',
  sessionRef: 'session:active',
  matterRef: MATTER_ID,
  revisionRef: REVISION_ID,
  generation: '7',
}
const EVIDENCE = { revisionDigest: `sha256:${'d'.repeat(64)}`, attemptId: 'attempt:sage.dispatch-fixture-1' }

function activeMatter() {
  const created = enterEvidence(createBusinessMatter({
    matterId: MATTER_ID,
    eventId: `${MATTER_ID}:created`,
    occurredAt: '2026-10-10T00:00:00Z',
    goal: 'Dispatch one request.',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  }), {
    eventId: `${MATTER_ID}:revision`, occurredAt: '2026-10-10T00:01:00Z',
    revisionId: REVISION_ID, changeReason: 'x', scope: 'x', permissionBoundary: 'x', dataDestination: 'x',
    evidence: [{ evidenceId: 'e1', source: 'user-selection', observedAt: '2026-10-10T00:00:30Z', status: 'supported' }],
    unknowns: [], options: [], dependencies: [], experienceRefs: [],
    actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
  })
  return startAttempt(created, {
    eventId: `${MATTER_ID}:attempt`, occurredAt: '2026-10-10T00:02:00Z',
    attemptId: EVIDENCE.attemptId, revisionId: REVISION_ID, actionScopes: ['session.prompt'], decisionIds: [],
    executionSnapshot: {
      provider: { identity: 'provider:local', version: '1', digest: 'sha256:x' },
      model: { identity: 'model:local', version: '1', digest: 'sha256:x' },
      agent: { identity: 'agent:local', version: '1', digest: 'sha256:x' },
      preset: { identity: 'preset:local', version: '1', digest: 'sha256:x' },
      capabilities: [],
    },
    compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
    observedTurnEndEdge: null,
  })
}

function dispatchHarness(options: {
  readonly text?: unknown
  readonly sessionSend?: unknown
  readonly recordDispatchUnknown?: unknown
  readonly appendRevision?: unknown
  readonly readMatter?: unknown
  readonly readSendState?: (() => unknown) | null
  readonly readContext?: () => unknown
  readonly readWorkspaceRoot?: (matterRef: string) => string | undefined
  readonly targetRef?: string
  readonly registryRef?: string
  readonly preflightRef?: string
  readonly operation?: string
  readonly payload?: Readonly<Record<string, unknown>>
  readonly approvalAnswer?: unknown
  readonly approvalWithdraw?: unknown
  readonly pendingUpdate?: unknown
  readonly queueItemUpdate?: unknown
  readonly scheduleCreate?: unknown
  readonly scheduleDelete?: unknown
}) {
  const sessionSend = (options.sessionSend ?? vi.fn(async () => ({
    state: 'accepted' as const,
    sessionId: 'session:sage.e2e',
    requestId: 'req-sage.dispatch-fixture-1',
    mode: 'queue' as const,
  }))) as never
  const recordDispatchUnknown = (options.recordDispatchUnknown ?? vi.fn(async () => undefined)) as never
  const appendRevision = (options.appendRevision ?? vi.fn(() => ({ kind: 'appended' as const }))) as never
  const readMatter = (options.readMatter ?? vi.fn(() => ({ matter: activeMatter(), version: 3 }))) as never
  const readSendState = (options.readSendState ?? (() => ({ state: 'no-session', execution: 'idle', paused: false, pending: [] }))) as never
  // The control handlers default to spies; a test that omits one exercises the unwired path.
  const approvalAnswer = (options.approvalAnswer ?? vi.fn(async () => ({ state: 'refused' as const, code: 'not-configured' }))) as never
  const approvalWithdraw = (options.approvalWithdraw ?? vi.fn(async () => ({ state: 'refused' as const, code: 'not-configured' }))) as never
  const pendingUpdate = (options.pendingUpdate ?? vi.fn(() => ({ ok: false as const, code: 'not-configured' }))) as never
  const queueItemUpdate = (options.queueItemUpdate ?? vi.fn(async () => ({ state: 'refused' as const, code: 'not-configured' }))) as never
  const scheduleCreate = (options.scheduleCreate ?? vi.fn(async () => ({ state: 'refused' as const, code: 'not-configured' }))) as never
  const scheduleDelete = (options.scheduleDelete ?? vi.fn(async () => ({ state: 'refused' as const, code: 'not-configured' }))) as never
  const port = createSessionPromptDispatchPort({
    sessionSend: sessionSend as never,
    recordDispatchUnknown: recordDispatchUnknown as never,
    now: () => '2026-10-12T00:00:00Z',
    resolveTarget: vi.fn(async () => ({ state: 'allowed' as const, value: { targetRef: options.targetRef ?? 'target:admitted' } })) as never,
    resolveRegistry: vi.fn(async () => ({ state: 'allowed' as const, value: { mappingRef: options.registryRef ?? 'mapping:admitted' } })) as never,
    preflight: vi.fn(async () => ({ state: 'allowed' as const, value: { preflightRef: options.preflightRef ?? 'urn:sage:preflight:v1:admitted' } })) as never,
    readWorkspaceRoot: options.readWorkspaceRoot ?? (() => '/trusted/workspace'),
    ...(options.readSendState === null ? {} : { readSendState }),
    readContext: (options.readContext ?? (() => ({
      sessionRef: 'session:active',
      matterRef: MATTER_ID,
      revisionRef: REVISION_ID,
      contextGeneration: 7,
      frameGeneration: 7,
    }))) as never,
    readIdentitySession: (() => ({ sessionRef: 'session:active' })) as never,
    readFrame: (() => ({ generation: 7, ready: true, contaminated: false })) as never,
    runtimeEffective: (() => OBSERVED) as never,
    attempts: {
      strictRehydrate: () => ({ matter: {} as never, current: true, version: 3 }),
      revisionDigest: () => EVIDENCE.revisionDigest,
      readMatter,
      appendRevision,
    } as never,
    ...(options.approvalAnswer === undefined ? {} : { approvalAnswer: approvalAnswer as never }),
    ...(options.approvalWithdraw === undefined ? {} : { approvalWithdraw: approvalWithdraw as never }),
    ...(options.pendingUpdate === undefined ? {} : { pendingUpdate: pendingUpdate as never }),
    ...(options.queueItemUpdate === undefined ? {} : { queueItemUpdate: queueItemUpdate as never }),
    ...(options.scheduleCreate === undefined ? {} : { scheduleCreate: scheduleCreate as never }),
    ...(options.scheduleDelete === undefined ? {} : { scheduleDelete: scheduleDelete as never }),
  })
  const request = {
    intent: {
      family: 'session-core',
      requestId: 'dispatch-fixture-1',
      operation: options.operation ?? 'session.send',
      candidate: { kind: 'matter', matterRef: MATTER_ID },
      payload: options.payload ?? { text: options.text ?? 'run', mode: 'queue' },
    },
    correlation: 'caller:session-core',
    context: CONTEXT,
    target: { targetRef: 'target:admitted' },
    compatibility: { evaluationRef: 'urn:sage:compatibility-evaluation:v1:fixture', outcome: 'equivalent', evidence: EVIDENCE },
    registry: { mappingRef: 'mapping:admitted' },
    preflight: { preflightRef: 'urn:sage:preflight:v1:admitted' },
    operationRef: 'operation:sage.dispatch-fixture-1',
    dispatchRef: 'dispatch:sage.dispatch-fixture-1',
  } as never
  return {
    port,
    sessionSend: sessionSend as unknown as ReturnType<typeof vi.fn>,
    recordDispatchUnknown: recordDispatchUnknown as unknown as ReturnType<typeof vi.fn>,
    appendRevision: appendRevision as unknown as ReturnType<typeof vi.fn>,
    readMatter: readMatter as unknown as ReturnType<typeof vi.fn>,
    readSendState: readSendState as unknown as ReturnType<typeof vi.fn>,
    approvalAnswer: approvalAnswer as unknown as ReturnType<typeof vi.fn>,
    approvalWithdraw: approvalWithdraw as unknown as ReturnType<typeof vi.fn>,
    pendingUpdate: pendingUpdate as unknown as ReturnType<typeof vi.fn>,
    queueItemUpdate: queueItemUpdate as unknown as ReturnType<typeof vi.fn>,
    scheduleCreate: scheduleCreate as unknown as ReturnType<typeof vi.fn>,
    scheduleDelete: scheduleDelete as unknown as ReturnType<typeof vi.fn>,
    request,
  }
}

describe('the real dispatch step (ADR-0289)', () => {
  it('calls the channel only after every guard and normalizes accepted and deferred outcomes', async () => {
    const accepted = dispatchHarness({})
    expect(await accepted.port(accepted.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-send:req-sage.dispatch-fixture-1',
      detail: {
        kind: 'session-send-accepted',
        sessionId: 'session:sage.e2e',
        requestId: 'req-sage.dispatch-fixture-1',
        mode: 'queue',
      },
    })
    expect(accepted.sessionSend).toHaveBeenCalledTimes(1)
    expect(accepted.sessionSend).toHaveBeenCalledWith({
      matterRef: MATTER_ID,
      workspaceRoot: '/trusted/workspace',
      text: 'run',
      mode: 'queue',
      // ADR-0296 D5: the channel request id derives from the attempt identity, not a second mint.
      requestId: 'req-sage.dispatch-fixture-1',
    })

    const deferred = dispatchHarness({
      sessionSend: vi.fn(async () => ({ state: 'deferred' as const, itemId: 'queue-item:1' })),
    })
    expect(await deferred.port(deferred.request)).toEqual({ state: 'refused', code: 'session-send-deferred' })
    expect(deferred.appendRevision).toHaveBeenCalledWith(expect.objectContaining({
      appendId: `session-send-failed:${EVIDENCE.attemptId}`,
      events: [expect.objectContaining({ eventType: 'attempt-failed' })],
    }))
  })

  it('normalizes a determinate channel refusal and everything uncertain honestly', async () => {
    const refused = dispatchHarness({
      sessionSend: vi.fn(async () => ({ state: 'refused' as const, code: 'session-channel-closed' })),
    })
    expect(await refused.port(refused.request)).toEqual({ state: 'refused', code: 'session-channel-closed' })
    expect(refused.appendRevision).toHaveBeenCalledWith(expect.objectContaining({ events: [expect.objectContaining({ eventType: 'attempt-failed' })] }))

    const thrown = dispatchHarness({
      sessionSend: vi.fn(async () => { throw new Error('probe') }),
    })
    expect(await thrown.port(thrown.request)).toEqual({ state: 'outcome-unknown' })
    // ADR-0296 D4: the unknown is durable before it is answered — the marker recorder saw the
    // attempt; the determinate and accepted cases above recorded nothing.
    expect(thrown.recordDispatchUnknown).toHaveBeenCalledWith({
      matterRef: MATTER_ID,
      attemptId: 'attempt:sage.dispatch-fixture-1',
    })
    expect(thrown.recordDispatchUnknown).toHaveBeenCalledTimes(1)
    expect(refused.recordDispatchUnknown).not.toHaveBeenCalled()
  })

  it('closes a created-but-unrecorded Session or provably-unsent bridge error as a failed Attempt (TB-02)', async () => {
    const harness = dispatchHarness({
      sessionSend: vi.fn(async () => ({ state: 'unknown' as const, code: 'session-binding-outcome-unknown' as const })),
    })

    expect(await harness.port(harness.request)).toEqual({ state: 'refused', code: 'session-binding-outcome-unknown' })
    expect(harness.recordDispatchUnknown).not.toHaveBeenCalled()
    expect(harness.appendRevision).toHaveBeenCalledWith(expect.objectContaining({
      appendId: `session-send-failed:${EVIDENCE.attemptId}`,
      events: [expect.objectContaining({ eventType: 'attempt-failed' })],
    }))

    const notReady = dispatchHarness({
      sessionSend: vi.fn(async () => { throw Object.assign(new Error('not ready'), { code: 'bridge-host-not-ready' }) }),
    })
    expect(await notReady.port(notReady.request)).toEqual({ state: 'refused', code: 'bridge-host-not-ready' })
    expect(notReady.recordDispatchUnknown).not.toHaveBeenCalled()
    expect(notReady.appendRevision).toHaveBeenCalledTimes(1)
  })

  it('fails closed on a second idle read that is executing or paused before reaching the channel', async () => {
    for (const state of [
      { state: 'read', execution: 'executing', paused: false, pending: [], queue: { state: 'read', occurrences: [] } },
      { state: 'read', execution: 'idle', paused: true, pending: [], queue: { state: 'read', occurrences: [] } },
      { state: 'read', execution: 'idle', paused: false, pending: [], queue: { state: 'read', occurrences: [{ queueItemId: 'x' }] } },
    ] as const) {
      const harness = dispatchHarness({ readSendState: () => state })
      expect(await harness.port(harness.request)).toEqual({ state: 'refused', code: 'session-send-not-idle' })
      expect(harness.sessionSend).not.toHaveBeenCalled()
      expect(harness.appendRevision).toHaveBeenCalledWith(expect.objectContaining({ events: [expect.objectContaining({ eventType: 'attempt-failed' })] }))
    }
    const steer = dispatchHarness({ payload: { text: 'run', mode: 'steer' } })
    expect(await steer.port(steer.request)).toEqual({ state: 'refused', code: 'session-send-not-idle' })
    expect(steer.sessionSend).not.toHaveBeenCalled()
    const unwired = dispatchHarness({ readSendState: null })
    expect(await unwired.port(unwired.request)).toEqual({ state: 'refused', code: 'session-send-not-idle' })
    expect(unwired.sessionSend).not.toHaveBeenCalled()

    for (const [state, code] of [
      [{ state: 'unavailable' as const, execution: 'idle' as const, paused: false, pending: [], queue: { state: 'unavailable' as const, occurrences: [] }, code: 'session-bindings-unreadable' }, 'session-bindings-unreadable'],
      [{ state: 'no-session' as const, execution: 'idle' as const, paused: false, pending: [], queue: { state: 'unavailable' as const, occurrences: [] }, code: 'pending-store-auth-failed' }, 'pending-store-auth-failed'],
    ] as const) {
      const harness = dispatchHarness({ readSendState: () => state })
      expect(await harness.port(harness.request)).toEqual({ state: 'refused', code })
      expect(harness.sessionSend).not.toHaveBeenCalled()
    }
  })

  it('does not dispatch without the main-owned channel state read', async () => {
    const attempt = dispatchHarness({ readSendState: null })
    expect(await attempt.port(attempt.request)).toEqual({ state: 'refused', code: 'session-send-not-idle' })
    expect(attempt.sessionSend).not.toHaveBeenCalled()
    expect(attempt.appendRevision).toHaveBeenCalledWith(expect.objectContaining({ events: [expect.objectContaining({ eventType: 'attempt-failed' })] }))
  })

  it('records a failed Attempt for deterministic refusals and deferred sends', async () => {
    for (const sessionSend of [
      vi.fn(async () => ({ state: 'refused' as const, code: 'session-channel-closed' })),
      vi.fn(async () => ({ state: 'deferred' as const, itemId: 'pending:1' })),
    ]) {
      const harness = dispatchHarness({ sessionSend })
      const result = await harness.port(harness.request)
      expect(result.state).toBe('refused')
      expect(harness.appendRevision).toHaveBeenCalledWith(expect.objectContaining({ matterId: MATTER_ID, events: [expect.objectContaining({ eventType: 'attempt-failed' })] }))
    }
  })

  it('does not accept a channel receipt for another rpcId', async () => {
    const harness = dispatchHarness({ sessionSend: vi.fn(async () => ({
      state: 'accepted' as const, sessionId: 'session:sage.e2e', requestId: 'req-other', mode: 'queue' as const,
    })) })
    expect(await harness.port(harness.request)).toEqual({ state: 'outcome-unknown' })
    expect(harness.recordDispatchUnknown).toHaveBeenCalledWith({ matterRef: MATTER_ID, attemptId: EVIDENCE.attemptId })
    expect(harness.appendRevision).not.toHaveBeenCalled()
  })

  it('refuses to call the channel when the state read races into execution', async () => {
    const harness = dispatchHarness({ readSendState: () => ({ state: 'read', execution: 'executing', paused: false, pending: [], queue: { state: 'read', occurrences: [] } }) })
    expect(await harness.port(harness.request)).toEqual({ state: 'refused', code: 'session-send-not-idle' })
    expect(harness.sessionSend).not.toHaveBeenCalled()
    expect(harness.appendRevision).toHaveBeenCalledTimes(1)
  })

  it('keeps an uncommitted deterministic refusal unknown and blocks a normal retry', async () => {
    const harness = dispatchHarness({
      sessionSend: vi.fn(async () => ({ state: 'refused' as const, code: 'session-channel-closed' })),
      appendRevision: vi.fn(() => ({ kind: 'storage-busy' as const })),
    })
    expect(await harness.port(harness.request)).toEqual({ state: 'outcome-unknown' })
    expect(harness.recordDispatchUnknown).toHaveBeenCalledTimes(1)
    expect(harness.sessionSend).toHaveBeenCalledTimes(1)
  })

  it('answers not-dispatched when the admitted evidence carries no attempt identity', async () => {
    const harness = dispatchHarness({})
    const request = {
      ...(harness.request as Record<string, unknown>),
      compatibility: { evaluationRef: 'urn:sage:compatibility-evaluation:v1:fixture', outcome: 'equivalent', evidence: { revisionDigest: EVIDENCE.revisionDigest } },
    } as never
    expect(await harness.port(request)).toEqual({ state: 'not-dispatched' })
    expect(harness.sessionSend).not.toHaveBeenCalled()
    expect(harness.recordDispatchUnknown).not.toHaveBeenCalled()
  })

  it('answers not-dispatched before the channel when any guard or re-run drifts', async () => {
    const cases = [
      { name: 'context moved', harness: () => dispatchHarness({ readContext: () => ({ sessionRef: 'session:active', matterRef: MATTER_ID, revisionRef: REVISION_ID, contextGeneration: 8, frameGeneration: 7 }) }) },
      { name: 'target moved', harness: () => dispatchHarness({ targetRef: 'target:other' }) },
      { name: 'registry moved', harness: () => dispatchHarness({ registryRef: 'mapping:other' }) },
      { name: 'roster moved', harness: () => dispatchHarness({ preflightRef: 'urn:sage:preflight:v1:other' }) },
      { name: 'workspace unresolvable', harness: () => dispatchHarness({ readWorkspaceRoot: () => undefined }) },
      { name: 'payload invalid', harness: () => dispatchHarness({ text: '' }) },
    ]
    for (const item of cases) {
      const harness = item.harness()
      expect(await harness.port(harness.request), item.name).toEqual(item.name === 'workspace unresolvable'
        ? { state: 'refused', code: 'session-workspace-unavailable' }
        : item.name === 'payload invalid'
          ? { state: 'refused', code: 'session-text-invalid' }
          : { state: 'refused', code: 'session-send-stale' })
      expect(harness.sessionSend, item.name).not.toHaveBeenCalled()
    }
  })
})

describe('the session-control operations dispatch through their own handlers (ADR-0317 stage 3)', () => {
  const receipt = {
    requestId: 'approval:9',
    state: 'accepted' as const,
    outcome: 'allowed-once' as const,
    submittedAt: '2026-10-11T12:00:00Z',
    code: null,
    verifyOnly: false,
  }

  it('dispatches the approval answer and withdraw with the handler receipt inside the detail', async () => {
    const answer = dispatchHarness({
      operation: 'session.approval.answer',
      payload: { requestId: 'approval:9', outcome: 'allowed-once' },
      approvalAnswer: vi.fn(async () => ({ state: 'recorded' as const, receipt })),
    })
    expect(await answer.port(answer.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-approval-answer:approval:9',
      detail: { kind: 'approval-answer-recorded', requestId: 'approval:9', receipt },
    })
    expect(answer.approvalAnswer).toHaveBeenCalledWith({ matterRef: MATTER_ID, requestId: 'approval:9', outcome: 'allowed-once' })
    // ADR-0548: a control operation owns no attempt — dispatch writes nothing to the matter
    // stream for it, and the channel port and the send-only durable note are never touched.
    expect(answer.appendRevision).not.toHaveBeenCalled()
    expect(answer.sessionSend).not.toHaveBeenCalled()
    expect(answer.recordDispatchUnknown).not.toHaveBeenCalled()

    const withdraw = dispatchHarness({
      operation: 'session.approval.withdraw',
      payload: { requestId: 'approval:9' },
      approvalWithdraw: vi.fn(async () => ({ state: 'recorded' as const, receipt: { ...receipt, outcome: 'withdrawn' as const } })),
    })
    expect(await withdraw.port(withdraw.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-approval-withdraw:approval:9',
      detail: { kind: 'approval-withdraw-recorded', requestId: 'approval:9', receipt: { ...receipt, outcome: 'withdrawn' } },
    })
    expect(withdraw.approvalWithdraw).toHaveBeenCalledWith({ matterRef: MATTER_ID, requestId: 'approval:9' })

    // A determinate handler refusal passes its own code; a throw is the conservative unknown.
    // Neither writes an attempt event: there is no control attempt to fail or to mark.
    const refused = dispatchHarness({
      operation: 'session.approval.answer',
      payload: { requestId: 'approval:9', outcome: 'rejected' },
      approvalAnswer: vi.fn(async () => ({ state: 'refused' as const, code: 'approval-not-pending' })),
    })
    expect(await refused.port(refused.request)).toEqual({ state: 'refused', code: 'approval-not-pending' })
    expect(refused.appendRevision).not.toHaveBeenCalled()

    const thrown = dispatchHarness({
      operation: 'session.approval.withdraw',
      payload: { requestId: 'approval:9' },
      approvalWithdraw: vi.fn(async () => { throw new Error('probe') }),
    })
    expect(await thrown.port(thrown.request)).toEqual({ state: 'outcome-unknown' })
    expect(thrown.recordDispatchUnknown).not.toHaveBeenCalled()
    expect(thrown.appendRevision).not.toHaveBeenCalled()
  })

  it('dispatches the pending and queue edits/removals with named receipts', async () => {
    const edit = dispatchHarness({
      operation: 'session.pending.edit',
      payload: { itemId: 'pending:1', text: 'new text' },
      pendingUpdate: vi.fn(() => ({ ok: true as const })),
    })
    expect(await edit.port(edit.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-pending-edit:pending:1',
      detail: { kind: 'pending-edited', itemId: 'pending:1' },
    })
    // The handler receives the trusted matter ref, never the renderer's.
    expect(edit.pendingUpdate).toHaveBeenCalledWith({ action: 'edit', itemId: 'pending:1', text: 'new text' }, MATTER_ID)

    const remove = dispatchHarness({
      operation: 'session.pending.remove',
      payload: { itemId: 'pending:2' },
      pendingUpdate: vi.fn(() => ({ ok: true as const })),
    })
    expect(await remove.port(remove.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-pending-remove:pending:2',
      detail: { kind: 'pending-removed', itemId: 'pending:2' },
    })

    // A frozen item is a determinate refusal; a code-less refusal keeps its own stable name.
    const frozen = dispatchHarness({
      operation: 'session.pending.edit',
      payload: { itemId: 'pending:1', text: 'new text' },
      pendingUpdate: vi.fn(() => ({ ok: false as const, code: 'item-frozen' })),
    })
    expect(await frozen.port(frozen.request)).toEqual({ state: 'refused', code: 'item-frozen' })
    const codeless = dispatchHarness({
      operation: 'session.pending.remove',
      payload: { itemId: 'pending:1' },
      pendingUpdate: vi.fn(() => ({ ok: false as const })),
    })
    expect(await codeless.port(codeless.request)).toEqual({ state: 'refused', code: 'session-pending-update-refused' })
    expect(codeless.appendRevision).not.toHaveBeenCalled()

    const queueEdit = dispatchHarness({
      operation: 'session.queue.edit',
      payload: { itemId: 'queue:1', text: 'new text' },
      queueItemUpdate: vi.fn(async () => ({ state: 'ok' as const })),
    })
    expect(await queueEdit.port(queueEdit.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-queue-edit:queue:1',
      detail: { kind: 'queue-edited', itemId: 'queue:1' },
    })
    expect(queueEdit.queueItemUpdate).toHaveBeenCalledWith({ action: 'edit', itemId: 'queue:1', text: 'new text' }, MATTER_ID)

    const queueRemove = dispatchHarness({
      operation: 'session.queue.remove',
      payload: { itemId: 'queue:2' },
      queueItemUpdate: vi.fn(async () => ({ state: 'ok' as const })),
    })
    expect(await queueRemove.port(queueRemove.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:session-queue-remove:queue:2',
      detail: { kind: 'queue-removed', itemId: 'queue:2' },
    })
    expect(queueRemove.queueItemUpdate).toHaveBeenCalledWith({ action: 'remove', itemId: 'queue:2' }, MATTER_ID)

    const gone = dispatchHarness({
      operation: 'session.queue.remove',
      payload: { itemId: 'queue:2' },
      queueItemUpdate: vi.fn(async () => ({ state: 'refused' as const, code: 'queue-item-not-found' })),
    })
    expect(await gone.port(gone.request)).toEqual({ state: 'refused', code: 'queue-item-not-found' })
  })

  it('keeps an unwired handler and every malformed payload not-dispatched', async () => {
    const unwired = [
      dispatchHarness({ operation: 'session.approval.answer', payload: { requestId: 'approval:9', outcome: 'allowed-once' } }),
      dispatchHarness({ operation: 'session.approval.withdraw', payload: { requestId: 'approval:9' } }),
      dispatchHarness({ operation: 'session.pending.edit', payload: { itemId: 'pending:1', text: 'x' } }),
      dispatchHarness({ operation: 'session.queue.remove', payload: { itemId: 'queue:1' } }),
    ]
    for (const harness of unwired) {
      expect(await harness.port(harness.request)).toEqual({ state: 'not-dispatched' })
    }

    const malformed = [
      dispatchHarness({ operation: 'session.approval.answer', payload: { requestId: '', outcome: 'allowed-once' }, approvalAnswer: vi.fn() }),
      dispatchHarness({ operation: 'session.approval.answer', payload: { requestId: 'approval:9', outcome: 'maybe' }, approvalAnswer: vi.fn() }),
      dispatchHarness({ operation: 'session.approval.withdraw', payload: {}, approvalWithdraw: vi.fn() }),
      dispatchHarness({ operation: 'session.pending.edit', payload: { itemId: 'pending:1', text: '' }, pendingUpdate: vi.fn() }),
      dispatchHarness({ operation: 'session.pending.remove', payload: { itemId: 7 }, pendingUpdate: vi.fn() }),
      dispatchHarness({ operation: 'session.queue.edit', payload: { itemId: 'queue:1', text: 'x'.repeat(16_385) }, queueItemUpdate: vi.fn() }),
      dispatchHarness({ operation: 'session.unknown.op', payload: {}, approvalAnswer: vi.fn() }),
    ]
    for (const harness of malformed) {
      expect(await harness.port(harness.request)).toEqual({ state: 'not-dispatched' })
    }
    for (const harness of malformed) {
      expect(harness.approvalAnswer).not.toHaveBeenCalled()
      expect(harness.approvalWithdraw).not.toHaveBeenCalled()
      expect(harness.pendingUpdate).not.toHaveBeenCalled()
      expect(harness.queueItemUpdate).not.toHaveBeenCalled()
    }
  })

  it('keeps the drift re-checks in force for the control operations', async () => {
    const targetMoved = dispatchHarness({
      operation: 'session.pending.edit',
      payload: { itemId: 'pending:1', text: 'new text' },
      pendingUpdate: vi.fn(() => ({ ok: true as const })),
      targetRef: 'target:other',
    })
    expect(await targetMoved.port(targetMoved.request)).toEqual({ state: 'not-dispatched' })
    expect(targetMoved.pendingUpdate).not.toHaveBeenCalled()

    const contextMoved = dispatchHarness({
      operation: 'session.queue.remove',
      payload: { itemId: 'queue:1' },
      queueItemUpdate: vi.fn(async () => ({ state: 'ok' as const })),
      readContext: () => ({ sessionRef: 'session:active', matterRef: MATTER_ID, revisionRef: REVISION_ID, contextGeneration: 8, frameGeneration: 7 }),
    })
    expect(await contextMoved.port(contextMoved.request)).toEqual({ state: 'not-dispatched' })
    expect(contextMoved.queueItemUpdate).not.toHaveBeenCalled()
  })
})

describe('the schedule management writes dispatch through their own ports (T18 / ADR-0489)', () => {
  it('dispatches create with the admitted matter ref and returns the store record in the detail', async () => {
    const record = { id: 'sched:1', kind: 'after', title: 'T', scheduledAt: '2026-10-12T01:00:00Z' }
    const create = dispatchHarness({
      operation: 'schedule.create',
      payload: { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P', after_seconds: 60 },
      scheduleCreate: vi.fn(async () => ({ state: 'created' as const, record })),
    })
    expect(await create.port(create.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:schedule-create:sched:1',
      detail: { kind: 'schedule-created', record },
    })
    // The port receives the validated record verbatim plus the ADMITTED matter ref — never a
    // renderer-supplied identity.
    expect(create.scheduleCreate).toHaveBeenCalledWith(
      { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P', after_seconds: 60 },
      MATTER_ID,
    )
    // ADR-0548: like the queue/pending siblings, a schedule write owns no attempt to close.
    expect(create.appendRevision).not.toHaveBeenCalled()
    expect(create.sessionSend).not.toHaveBeenCalled()
    expect(create.recordDispatchUnknown).not.toHaveBeenCalled()
  })

  it('dispatches delete and answers with the deleted id', async () => {
    const del = dispatchHarness({
      operation: 'schedule.delete',
      payload: { action: 'delete', matterRef: MATTER_ID, sessionId: 'session:1', id: 'sched:9' },
      scheduleDelete: vi.fn(async () => ({ state: 'deleted' as const, id: 'sched:9' })),
    })
    expect(await del.port(del.request)).toEqual({
      state: 'receipt',
      receiptRef: 'receipt:schedule-delete:sched:9',
      detail: { kind: 'schedule-deleted', id: 'sched:9' },
    })
    expect(del.scheduleDelete).toHaveBeenCalledWith({ matterRef: MATTER_ID, sessionId: 'session:1', id: 'sched:9' })
    expect(del.appendRevision).not.toHaveBeenCalled()
  })

  it('splits determinate refusals from uncertain answers honestly', async () => {
    const refused = dispatchHarness({
      operation: 'schedule.create',
      payload: { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P' },
      scheduleCreate: vi.fn(async () => ({ state: 'refused' as const, code: 'schedule-no-session' })),
    })
    expect(await refused.port(refused.request)).toEqual({ state: 'refused', code: 'schedule-no-session' })
    expect(refused.appendRevision).not.toHaveBeenCalled()
    expect(refused.recordDispatchUnknown).not.toHaveBeenCalled()

    // `session-bindings-unreadable` is the one provably pre-call unavailable: the store never
    // reached the bridge, so refused is the honest verdict rather than outcome-unknown.
    const bindings = dispatchHarness({
      operation: 'schedule.delete',
      payload: { action: 'delete', matterRef: MATTER_ID, sessionId: 'session:1', id: 'sched:1' },
      scheduleDelete: vi.fn(async () => ({ state: 'unavailable' as const, code: 'session-bindings-unreadable' })),
    })
    expect(await bindings.port(bindings.request)).toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(bindings.recordDispatchUnknown).not.toHaveBeenCalled()

    // Every other `unavailable` is post-call-uncertain — the row may or may not exist — so the
    // answer is outcome-unknown. ADR-0548: there is no attempt to mark, so nothing is written.
    const uncertain = dispatchHarness({
      operation: 'schedule.delete',
      payload: { action: 'delete', matterRef: MATTER_ID, sessionId: 'session:1', id: 'sched:1' },
      scheduleDelete: vi.fn(async () => ({ state: 'unavailable' as const, code: 'schedule-unrecognised' })),
    })
    expect(await uncertain.port(uncertain.request)).toEqual({ state: 'outcome-unknown' })
    expect(uncertain.recordDispatchUnknown).not.toHaveBeenCalled()

    const thrown = dispatchHarness({
      operation: 'schedule.create',
      payload: { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P' },
      scheduleCreate: vi.fn(async () => { throw new Error('probe') }),
    })
    expect(await thrown.port(thrown.request)).toEqual({ state: 'outcome-unknown' })
    expect(thrown.recordDispatchUnknown).not.toHaveBeenCalled()
  })

  it('keeps unwired handlers and malformed payloads not-dispatched', async () => {
    const unwired = [
      dispatchHarness({ operation: 'schedule.create', payload: { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P' } }),
      dispatchHarness({ operation: 'schedule.delete', payload: { action: 'delete', matterRef: MATTER_ID, sessionId: 's', id: 'i' } }),
    ]
    for (const harness of unwired) {
      expect(await harness.port(harness.request)).toEqual({ state: 'not-dispatched' })
    }

    const malformed = [
      // create: wrong action / missing prompt
      dispatchHarness({ operation: 'schedule.create', payload: { action: 'create', matterRef: MATTER_ID, title: 'T' }, scheduleCreate: vi.fn() }),
      dispatchHarness({ operation: 'schedule.create', payload: { action: 'delete', matterRef: MATTER_ID, title: 'T', prompt: 'P' }, scheduleCreate: vi.fn() }),
      // delete: empty sessionId / missing id
      dispatchHarness({ operation: 'schedule.delete', payload: { action: 'delete', matterRef: MATTER_ID, sessionId: '', id: 'i' }, scheduleDelete: vi.fn() }),
      dispatchHarness({ operation: 'schedule.delete', payload: { action: 'delete', matterRef: MATTER_ID, sessionId: 's' }, scheduleDelete: vi.fn() }),
    ]
    for (const harness of malformed) {
      expect(await harness.port(harness.request)).toEqual({ state: 'not-dispatched' })
      expect(harness.scheduleCreate).not.toHaveBeenCalled()
      expect(harness.scheduleDelete).not.toHaveBeenCalled()
    }
  })

  it('keeps the drift re-checks in force for the schedule writes', async () => {
    const targetMoved = dispatchHarness({
      operation: 'schedule.create',
      payload: { action: 'create', matterRef: MATTER_ID, title: 'T', prompt: 'P' },
      scheduleCreate: vi.fn(async () => ({ state: 'created' as const, record: { id: 'sched:1', kind: 'after', title: 'T', scheduledAt: '' } })),
      targetRef: 'target:other',
    })
    expect(await targetMoved.port(targetMoved.request)).toEqual({ state: 'not-dispatched' })
    expect(targetMoved.scheduleCreate).not.toHaveBeenCalled()
  })
})

describe('the kernel passes the receipt detail and the determinate refusal through', () => {
  const persistSaw: unknown[] = []
  afterEach(() => { persistSaw.length = 0 })
  function chain(dispatch: unknown) {
    return {
      verifyCaller: async () => ({ state: 'allowed' as const, value: { bindingRef: 'caller:session-core' } }),
      resolveActiveContext: async () => ({
        state: 'allowed' as const,
        value: { ...CONTEXT, callerBindingRef: 'caller:session-core' },
      }),
      matchCandidate: async () => ({ state: 'allowed' as const, value: { candidateRef: 'matter:active' } }),
      resolveIdentityPolicy: async () => ({ state: 'allowed' as const, value: { decisionRef: 'decision:fixture', actorScopeRef: 'actor:local' } }),
      resolveTarget: async () => ({ state: 'allowed' as const, value: { targetRef: 'target:admitted' } }),
      resolveCompatibility: async () => ({
        state: 'allowed' as const,
        value: { evaluationRef: 'urn:sage:compatibility-evaluation:v1:fixture', outcome: 'equivalent' as const, evidence: EVIDENCE },
      }),
      resolveRegistry: async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:admitted' } }),
      preflight: async () => ({ state: 'allowed' as const, value: { preflightRef: 'urn:sage:preflight:v1:admitted' } }),
      persist: async (request: { readonly compatibility: { readonly evidence?: unknown } }) => {
        persistSaw.push(request.compatibility.evidence)
        return { state: 'allowed' as const, value: { operationRef: 'operation:1', dispatchRef: 'dispatch:1' } }
      },
      dispatch,
    } as never
  }
  const call = (dispatch: unknown) => admitProtectedEffect({
    intent: {
      family: 'session-core',
      requestId: 'kernel-fixture-1',
      operation: 'session.send',
      candidate: { kind: 'matter', matterRef: MATTER_ID },
      payload: { text: 'run' },
    },
    correlation: 'caller:session-core',
    ports: chain(dispatch),
  })

  it('keeps receipt + detail, refused-by-code, not-dispatched and unknown distinct', async () => {
    expect(await call(async () => ({
      state: 'receipt',
      receiptRef: 'receipt:session-send:channel:1',
      detail: { kind: 'session-send-accepted', sessionId: 'session:sage.e2e', requestId: 'channel:1', mode: 'queue' },
    }))).toMatchObject({
      state: 'dispatched',
      receiptRef: 'receipt:session-send:channel:1',
      detail: { kind: 'session-send-accepted', sessionId: 'session:sage.e2e' },
    })

    // The admitted evidence must survive the seam (ADR-0288): the persist step writes it.
    expect(persistSaw.at(-1)).toMatchObject({ revisionDigest: EVIDENCE.revisionDigest })

    expect(await call(async () => ({ state: 'refused', code: 'session-channel-closed' })))
      .toMatchObject({ state: 'refused', code: 'session-channel-closed' })

    expect(await call(async () => ({ state: 'not-dispatched' })))
      .toMatchObject({ state: 'unavailable', code: 'protected-effect-unavailable', retryable: true, stage: 'dispatch' })

    expect(await call(async () => ({ state: 'outcome-unknown' })))
      .toMatchObject({ state: 'outcome-unknown', code: 'protected-effect-outcome-unknown' })

    // A malformed detail is the conservative unknown, never a partial receipt.
    expect(await call(async () => ({
      state: 'receipt',
      receiptRef: 'receipt:session-send:channel:1',
      detail: { kind: 'session-send-accepted', sessionId: 'session:sage.e2e' },
    }))).toMatchObject({ state: 'outcome-unknown' })
  })
})
