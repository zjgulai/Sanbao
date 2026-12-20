import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSessionSendIdempotencyLedger } from '../src/appservice/session-send-idempotency.js'
import {
  createBusinessMatter,
  enterEvidence,
  projectBusinessMatter,
  recordDecision,
  requestClarification,
  startAttempt,
  type ActionPolicy,
} from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { createOperationReceiptStore } from '../src/main/extensions/operation-receipt-store.js'
import { createDraftStore } from '../src/main/matter/draft-store.js'
import {
  createSessionChannel,
  pendingSessionBindingsJournalPath,
} from '../src/main/session/session-channel.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { createSessionPromptDispatchPort, sessionRequestIdForAttempt } from '../src/main/session/session-prompt-dispatch.js'
import { runStartupOrphanRecovery } from '../src/main/session/startup-orphan-recovery.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { OBSERVED } from './support/session-prompt-dispatch-fixtures.js'

const cleanups = useCleanupStack()

async function makeTempSageEnv(prefix: string) {
  const container = await mkdtemp(join(await realpath(tmpdir()), `sage-f2-03-${prefix}-`))
  cleanups.push(() => rm(container, { recursive: true, force: true }))
  const root = join(container, 'SageRoot')
  const home = join(container, 'Home')
  await mkdir(home, { mode: 0o700, recursive: true })
  await mkdir(join(root, 'sessions'), { mode: 0o700, recursive: true })
  await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
  const paths = resolveSagePaths({ home, root, platform: process.platform })
  return { container, root, home, paths }
}

function buildAdmittedSendProviders(input: {
  readonly matterRefs: readonly string[]
  readonly onDispatch: (req: { readonly matterRef: string; readonly text: string; readonly mode?: 'queue' | 'steer'; readonly excludeMemoryForTurn?: boolean }) => Promise<
    | { readonly kind: 'accepted'; readonly sessionId: string; readonly requestId: string; readonly mode: 'queue' | 'steer' }
    | { readonly kind: 'refused'; readonly code: string }
  >
  readonly allowPrecheck?: boolean
}) {
  let activeMatter = input.matterRefs[0] ?? 'matter:f2-default'
  return (correlation = 'caller:f2-03') => createUnavailableFirstService(null, {
    protectedEffectCorrelation: () => correlation,
    protectedEffectPorts: {
      verifyCaller: async () =>
        input.allowPrecheck === false
          ? { state: 'denied' as const }
          : { state: 'allowed' as const, value: { bindingRef: correlation } },
      resolveActiveContext: async ({ intent, caller }) => {
        if (intent.candidate.kind === 'matter' && input.matterRefs.includes(intent.candidate.matterRef)) {
          activeMatter = intent.candidate.matterRef
        }
        return {
          state: 'allowed' as const,
          value: {
            scope: 'request' as const,
            callerBindingRef: caller.bindingRef,
            sessionRef: 'identity-session:1',
            matterRef: activeMatter,
            revisionRef: 'revision:1',
            generation: '1',
          },
        }
      },
      matchCandidate: async ({ intent }) =>
        intent.candidate.kind === 'matter' && input.matterRefs.includes(intent.candidate.matterRef)
          ? { state: 'allowed' as const, value: { candidateRef: intent.candidate.matterRef } }
          : { state: 'denied' as const },
      resolveIdentityPolicy: async () => ({
        state: 'allowed' as const,
        value: { decisionRef: 'decision:1', actorScopeRef: 'actor:owner' },
      }),
      resolveTarget: async () => ({
        state: 'allowed' as const,
        value: { targetRef: 'target:1' },
      }),
      resolveCompatibility: async () => ({
        state: 'allowed' as const,
        value: { evaluationRef: 'eval:1', outcome: 'equivalent' as const },
      }),
      resolveRegistry: async () => ({
        state: 'allowed' as const,
        value: { mappingRef: 'mapping:1' },
      }),
      preflight: async () => ({
        state: 'allowed' as const,
        value: { preflightRef: 'preflight:1' },
      }),
      persist: async () => ({
        state: 'allowed' as const,
        value: { operationRef: 'op:1', dispatchRef: 'disp:1' },
      }),
      dispatch: async ({ intent, context }) => {
        const res = await input.onDispatch({
          matterRef: context.matterRef,
          text: String(intent.payload.text ?? ''),
          ...(intent.payload.mode === 'steer' || intent.payload.mode === 'queue' ? { mode: intent.payload.mode } : {}),
          ...(typeof intent.payload.excludeMemoryForTurn === 'boolean'
            ? { excludeMemoryForTurn: intent.payload.excludeMemoryForTurn }
            : {}),
        })
        if (res.kind === 'refused') {
          return { state: 'refused' as const, code: res.code }
        }
        return {
          state: 'receipt' as const,
          receiptRef: `receipt:${res.requestId}`,
          detail: {
            kind: 'session-send-accepted' as const,
            sessionId: res.sessionId,
            requestId: res.requestId,
            mode: res.mode,
          },
        }
      },
    },
  })
}

function seedRunningMatter(
  store: ReturnType<typeof openBusinessMatterEventStore>,
  input: {
    readonly matterId: string
    readonly attemptId: string
    readonly startedAt: string
    readonly actionPolicies: readonly ActionPolicy[]
    readonly actionScopes: readonly string[]
  },
) {
  const created = enterEvidence(
    createBusinessMatter({
      matterId: input.matterId,
      eventId: `${input.matterId}:created`,
      occurredAt: '2026-12-20T10:00:00.000Z',
      goal: `Task for ${input.matterId}`,
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    }),
    {
      eventId: `${input.matterId}:rev-1`,
      occurredAt: '2026-12-20T10:01:00.000Z',
      revisionId: 'revision:1',
      changeReason: 'initial evidence',
      scope: 'governed session scope',
      permissionBoundary: 'local root boundary',
      dataDestination: 'configured model endpoint',
      evidence: [{ evidenceId: 'ev:1', source: 'user-input', observedAt: '2026-12-20T10:00:30.000Z', status: 'supported' }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [...input.actionPolicies],
    },
  )
  let ready = created
  const decisionIds: string[] = []
  for (const [idx, scope] of input.actionScopes.entries()) {
    const policy = input.actionPolicies.find((item) => item.actionScope === scope)
    if (policy?.requiresDecision === true) {
      const decisionId = `decision:${input.matterId}:${String(idx)}`
      decisionIds.push(decisionId)
      ready = requestClarification(ready, {
        eventId: `${input.matterId}:clarify-${String(idx)}`,
        occurredAt: '2026-12-20T10:01:15.000Z',
        revisionId: 'revision:1',
        actionScope: scope,
        reason: 'require operator approval for external mutation',
      })
      ready = recordDecision(ready, {
        eventId: `${input.matterId}:decision-${String(idx)}`,
        occurredAt: '2026-12-20T10:01:30.000Z',
        decisionId,
        revisionId: 'revision:1',
        actionScope: scope,
        outcome: 'approved',
        actor: { kind: 'human', roleRef: 'role:owner' },
        reason: 'operator approved external action',
      })
    }
  }
  const running = startAttempt(ready, {
    eventId: `${input.matterId}:attempt-start`,
    occurredAt: input.startedAt,
    attemptId: input.attemptId,
    revisionId: 'revision:1',
    actionScopes: [...input.actionScopes],
    decisionIds,
    executionSnapshot: {
      provider: { identity: 'provider:local', version: '0.2.1', digest: 'sha256:a' },
      model: { identity: 'model:local', version: '0.2.1', digest: 'sha256:b' },
      agent: { identity: 'agent:local', version: '0.2.1', digest: 'sha256:c' },
      preset: { identity: 'preset:local', version: '0.2.1', digest: 'sha256:d' },
      capabilities: [],
    },
    compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:e', reason: 'pinned' },
    observedTurnEndEdge: '4:completed',
  })
  const appended = store.append({
    matterId: input.matterId,
    expectedVersion: { kind: 'not-exists' },
    appendId: `seed:${input.matterId}`,
    events: encodeBusinessMatterEvents(running).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    })),
  })
  expect(appended.kind).toBe('appended')
}

describe('TKT-F2-03: main send x-sage-client-request-id idempotency deduplication', () => {
  it('coalesces concurrent in-flight retries with identical x-sage-client-request-id into 1 LLM call and 1 credit charge', async () => {
    const { root } = await makeTempSageEnv('inflight-dedup')
    const idempotency = createSessionSendIdempotencyLedger({
      storageDir: join(root, 'sessions'),
      now: () => '2026-12-20T12:00:00.000Z',
    })
    cleanups.push(() => idempotency.close())

    let llmRequestCount = 0
    let creditReservationCount = 0
    let releaseTurn!: () => void
    const turnGate = new Promise<void>((resolve) => { releaseTurn = resolve })

    const makeProviders = buildAdmittedSendProviders({
      matterRefs: ['matter:dedup-1', 'matter:dedup-2'],
      onDispatch: async () => {
        llmRequestCount += 1
        creditReservationCount += 1
        await turnGate
        return {
          kind: 'accepted',
          sessionId: 'session:main-1',
          requestId: `req-turn-${String(llmRequestCount)}`,
          mode: 'queue',
        }
      },
    })

    const buildRequest = (clientRequestId: string, matterRef = 'matter:dedup-1', text = '分析 SYN0000101 转化表现') =>
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': clientRequestId,
        },
        body: JSON.stringify({
          matterRef,
          workspaceRoot: '/workspace/synthetic',
          text,
          mode: 'queue',
          excludeMemoryForTurn: true,
        }),
      })

    // Fire 3 concurrent requests across separate per-request provider instances (mirroring protocol.handle).
    const p1 = handleSageServiceRequest(buildRequest('cid-reconnect-001'), {
      callerBinding: { correlation: 'caller:1' },
      providers: makeProviders('caller:1'),
      sessionSendIdempotency: idempotency,
    })
    const p2 = handleSageServiceRequest(buildRequest('cid-reconnect-001'), {
      callerBinding: { correlation: 'caller:2' },
      providers: makeProviders('caller:2'),
      sessionSendIdempotency: idempotency,
    })
    const p3 = handleSageServiceRequest(buildRequest('cid-reconnect-001'), {
      callerBinding: { correlation: 'caller:3' },
      providers: makeProviders('caller:3'),
      sessionSendIdempotency: idempotency,
    })

    // While still in-flight, reusing the same clientRequestId for a DIFFERENT matterRef is refused immediately.
    const conflictWhileInFlight = await handleSageServiceRequest(
      buildRequest('cid-reconnect-001', 'matter:dedup-2'),
      {
        callerBinding: { correlation: 'caller:conflict' },
        providers: makeProviders('caller:conflict'),
        sessionSendIdempotency: idempotency,
      },
    )
    expect(await conflictWhileInFlight.json()).toEqual({
      state: 'refused',
      code: 'idempotency-key-conflict',
    })

    releaseTurn()
    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    const [b1, b2, b3] = await Promise.all([r1.json(), r2.json(), r3.json()])

    expect(llmRequestCount).toBe(1)
    expect(creditReservationCount).toBe(1)
    expect(b1).toEqual({
      state: 'accepted',
      sessionId: 'session:main-1',
      requestId: 'req-turn-1',
      mode: 'queue',
    })
    expect(b2).toEqual(b1)
    expect(b3).toEqual(b1)
  })

  it('deduplicates sequential retries across process restart from persistent SQLite ledger without second LLM call', async () => {
    const { root } = await makeTempSageEnv('persisted-dedup')
    const sessionsDir = join(root, 'sessions')

    let llmRequestCount = 0
    let creditReservationCount = 0
    const seenExcludeMemoryFlags: boolean[] = []

    const makeProviders = buildAdmittedSendProviders({
      matterRefs: ['matter:persist-1', 'matter:persist-2'],
      onDispatch: async (req) => {
        llmRequestCount += 1
        creditReservationCount += 1
        if (req.excludeMemoryForTurn !== undefined) seenExcludeMemoryFlags.push(req.excludeMemoryForTurn)
        return {
          kind: 'accepted',
          sessionId: 'session:persisted-99',
          requestId: `req-durable-${String(llmRequestCount)}`,
          mode: 'queue',
        }
      },
    })

    const firstBootLedger = createSessionSendIdempotencyLedger({
      storageDir: sessionsDir,
      now: () => '2026-12-20T12:05:00.000Z',
    })
    const initialRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-durable-777',
        },
        body: JSON.stringify({
          matterRef: 'matter:persist-1',
          workspaceRoot: '/workspace/synthetic',
          text: '核对 SYN0000101 库存周转天数',
          mode: 'queue',
          excludeMemoryForTurn: true,
        }),
      }),
      {
        callerBinding: { correlation: 'caller:boot-1' },
        providers: makeProviders('caller:boot-1'),
        sessionSendIdempotency: firstBootLedger,
      },
    )
    const initialBody = await initialRes.json()
    expect(initialBody).toEqual({
      state: 'accepted',
      sessionId: 'session:persisted-99',
      requestId: 'req-durable-1',
      mode: 'queue',
    })
    expect(seenExcludeMemoryFlags).toEqual([true])
    expect(existsSync(join(sessionsDir, 'send-idempotency-v1.sqlite3'))).toBe(true)

    // Close first boot ledger and reopen a brand-new ledger instance (cold restart).
    firstBootLedger.close()
    const secondBootLedger = createSessionSendIdempotencyLedger({
      storageDir: sessionsDir,
      now: () => '2026-12-20T12:10:00.000Z',
    })
    cleanups.push(() => secondBootLedger.close())

    // Replay sequentially via header AND via body idempotencyKey with matching excludeMemoryForTurn.
    const replayHeaderRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-durable-777',
        },
        body: JSON.stringify({
          matterRef: 'matter:persist-1',
          workspaceRoot: '/workspace/synthetic',
          text: '核对 SYN0000101 库存周转天数',
          mode: 'queue',
          excludeMemoryForTurn: true,
        }),
      }),
      {
        callerBinding: { correlation: 'caller:boot-2' },
        providers: makeProviders('caller:boot-2'),
        sessionSendIdempotency: secondBootLedger,
      },
    )
    expect(await replayHeaderRes.json()).toEqual(initialBody)

    const replayBodyKeyRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          matterRef: 'matter:persist-1',
          workspaceRoot: '/workspace/synthetic',
          text: '核对 SYN0000101 库存周转天数',
          mode: 'queue',
          excludeMemoryForTurn: true,
          idempotencyKey: 'cid-durable-777',
        }),
      }),
      {
        callerBinding: { correlation: 'caller:boot-2b' },
        providers: makeProviders('caller:boot-2b'),
        sessionSendIdempotency: secondBootLedger,
      },
    )
    expect(await replayBodyKeyRes.json()).toEqual(initialBody)
    expect(llmRequestCount).toBe(1)
    expect(creditReservationCount).toBe(1)

    // Reusing the same clientRequestId with flipped excludeMemoryForTurn (`false` vs `true`) deterministically refuses.
    const mismatchExcludeMemoryRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-durable-777',
        },
        body: JSON.stringify({
          matterRef: 'matter:persist-1',
          workspaceRoot: '/workspace/synthetic',
          text: '核对 SYN0000101 库存周转天数',
          mode: 'queue',
          excludeMemoryForTurn: false,
        }),
      }),
      {
        callerBinding: { correlation: 'caller:mismatch-mem' },
        providers: makeProviders('caller:mismatch-mem'),
        sessionSendIdempotency: secondBootLedger,
      },
    )
    expect(await mismatchExcludeMemoryRes.json()).toEqual({
      state: 'refused',
      code: 'idempotency-key-conflict',
    })

    // Session-indexed lookup confirms durable indexing.
    expect(secondBootLedger.listBySession('session:persisted-99')).toHaveLength(1)
    expect(secondBootLedger.listByMatter('matter:persist-1')[0]?.requestId).toBe('req-durable-1')

    // Reusing persisted clientRequestId for a different matterRef deterministically refuses.
    const mismatchMatterRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-durable-777',
        },
        body: JSON.stringify({
          matterRef: 'matter:persist-2',
          workspaceRoot: '/workspace/synthetic',
          text: '核对 SYN0000101 库存周转天数',
          mode: 'queue',
        }),
      }),
      {
        callerBinding: { correlation: 'caller:mismatch' },
        providers: makeProviders('caller:mismatch'),
        sessionSendIdempotency: secondBootLedger,
      },
    )
    expect(await mismatchMatterRes.json()).toEqual({
      state: 'refused',
      code: 'idempotency-key-conflict',
    })
    expect(llmRequestCount).toBe(1)
  })

  it('validates malformed header/body clientRequestId, preserves zero-write on denied precheck, and allows retry after transient pre-dispatch refusal', async () => {
    const { root } = await makeTempSageEnv('validation-zerowrite')
    const sessionsDir = join(root, 'sessions')
    const deniedLedger = createSessionSendIdempotencyLedger({ storageDir: sessionsDir })
    cleanups.push(() => deniedLedger.close())

    const deniedProviders = buildAdmittedSendProviders({
      matterRefs: ['matter:z1'],
      allowPrecheck: false,
      onDispatch: async () => ({ kind: 'accepted', sessionId: 's', requestId: 'r', mode: 'queue' }),
    })

    // Conflicting header and body clientRequestId -> 400 invalid-session-request.
    const badMismatch = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-header-a',
        },
        body: JSON.stringify({
          matterRef: 'matter:z1',
          workspaceRoot: '/w',
          text: 'hello',
          clientRequestId: 'cid-body-b',
        }),
      }),
      { callerBinding: { correlation: 'caller:bad' }, providers: deniedProviders('caller:bad'), sessionSendIdempotency: deniedLedger },
    )
    expect(badMismatch.status).toBe(400)

    // Denied precheck -> zero SQLite file written on disk (P0-5-T2b).
    const deniedRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-denied-1',
        },
        body: JSON.stringify({
          matterRef: 'matter:z1',
          workspaceRoot: '/w',
          text: 'hello',
        }),
      }),
      { callerBinding: { correlation: 'caller:denied' }, providers: deniedProviders('caller:denied'), sessionSendIdempotency: deniedLedger },
    )
    expect(await deniedRes.json()).toMatchObject({ state: 'refused' })
    expect(existsSync(join(sessionsDir, 'send-idempotency-v1.sqlite3'))).toBe(false)

    // Transient pre-dispatch refusal (`runtime-inventory-pending`) does not lock out subsequent retry with same clientRequestId.
    let attempt = 0
    const retryProviders = buildAdmittedSendProviders({
      matterRefs: ['matter:z1'],
      onDispatch: async () => {
        attempt += 1
        if (attempt === 1) return { kind: 'refused', code: 'runtime-inventory-pending' }
        return { kind: 'accepted', sessionId: 'session:warm', requestId: 'req-warm-1', mode: 'queue' }
      },
    })
    const liveLedger = createSessionSendIdempotencyLedger({ storageDir: sessionsDir })
    cleanups.push(() => liveLedger.close())

    const makeRetryReq = () =>
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-cold-retry-1',
        },
        body: JSON.stringify({ matterRef: 'matter:z1', workspaceRoot: '/w', text: '首条消息' }),
      })

    const firstTry = await handleSageServiceRequest(makeRetryReq(), {
      callerBinding: { correlation: 'caller:warm' },
      providers: retryProviders('caller:warm'),
      sessionSendIdempotency: liveLedger,
    })
    expect(await firstTry.json()).toEqual({ state: 'refused', code: 'runtime-inventory-pending' })

    const secondTry = await handleSageServiceRequest(makeRetryReq(), {
      callerBinding: { correlation: 'caller:warm' },
      providers: retryProviders('caller:warm'),
      sessionSendIdempotency: liveLedger,
    })
    expect(await secondTry.json()).toEqual({
      state: 'accepted',
      sessionId: 'session:warm',
      requestId: 'req-warm-1',
      mode: 'queue',
    })
  })

  it('forwards excludeMemoryForTurn end-to-end through real createSessionPromptDispatchPort to options.sessionSend', async () => {
    const matterRef = 'matter:real-dispatch-mem'
    const attemptId = 'attempt:real-dispatch-mem-1'
    const revisionDigest = `sha256:${'e'.repeat(64)}`
    const expectedReqId = sessionRequestIdForAttempt(attemptId)

    const sessionSendCalls: Array<Record<string, unknown>> = []
    const sessionSendSpy = vi.fn(async (req: Record<string, unknown>) => {
      sessionSendCalls.push(req)
      return {
        state: 'accepted' as const,
        sessionId: 'session:real-dispatch-1',
        requestId: expectedReqId,
        mode: 'queue' as const,
      }
    })

    const created = enterEvidence(
      createBusinessMatter({
        matterId: matterRef,
        eventId: `${matterRef}:created`,
        occurredAt: '2026-12-20T10:00:00.000Z',
        goal: 'Verify excludeMemoryForTurn across dispatch seam',
        responsibleParty: { kind: 'human', roleRef: 'role:owner' },
      }),
      {
        eventId: `${matterRef}:rev-1`,
        occurredAt: '2026-12-20T10:01:00.000Z',
        revisionId: 'revision:1',
        changeReason: 'initial',
        scope: 'governed',
        permissionBoundary: 'local',
        dataDestination: 'model',
        evidence: [{ evidenceId: 'ev:1', source: 'user-input', observedAt: '2026-12-20T10:00:30.000Z', status: 'supported' }],
        unknowns: [],
        options: [],
        dependencies: [],
        experienceRefs: [],
        actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
      },
    )
    const active = startAttempt(created, {
      eventId: `${matterRef}:attempt`,
      occurredAt: '2026-12-20T10:02:00.000Z',
      attemptId,
      revisionId: 'revision:1',
      actionScopes: ['session.prompt'],
      decisionIds: [],
      executionSnapshot: {
        provider: { identity: 'provider:local', version: '1', digest: 'sha256:1' },
        model: { identity: 'model:local', version: '1', digest: 'sha256:1' },
        agent: { identity: 'agent:local', version: '1', digest: 'sha256:1' },
        preset: { identity: 'preset:sage-default', version: '1', digest: 'sha256:1' },
        capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:1', reason: 'ok' },
      observedTurnEndEdge: null,
    })

    const realDispatchPort = createSessionPromptDispatchPort({
      sessionSend: sessionSendSpy as never,
      recordDispatchUnknown: vi.fn(async () => undefined),
      now: () => '2026-12-20T10:03:00.000Z',
      resolveTarget: async () => ({ state: 'allowed' as const, value: { targetRef: 'target:1' } }),
      resolveRegistry: async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:1' } }),
      preflight: async () => ({ state: 'allowed' as const, value: { preflightRef: 'preflight:1' } }),
      readWorkspaceRoot: () => '/workspace/synthetic',
      readSendState: async () => ({ state: 'no-session', execution: 'idle', paused: false, pending: [] }) as never,
      readContext: (() => ({
        sessionRef: 'identity-session:1',
        matterRef,
        revisionRef: 'revision:1',
        contextGeneration: 1,
        frameGeneration: 1,
      })) as never,
      readIdentitySession: (() => ({ sessionRef: 'identity-session:1' })) as never,
      readFrame: (() => ({ generation: 1, ready: true, contaminated: false })) as never,
      runtimeEffective: (() => OBSERVED) as never,
      attempts: {
        strictRehydrate: () => ({ matter: active, current: true, version: 3 }),
        revisionDigest: () => revisionDigest,
        readMatter: () => ({ matter: active, version: 3 }),
        appendRevision: () => ({ kind: 'appended' as const }),
      } as never,
    })

    const providers = createUnavailableFirstService(null, {
      protectedEffectCorrelation: () => 'caller:real-dispatch',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed' as const, value: { bindingRef: 'caller:real-dispatch' } }),
        resolveActiveContext: async ({ caller }) => ({
          state: 'allowed' as const,
          value: {
            scope: 'request' as const,
            callerBindingRef: caller.bindingRef,
            sessionRef: 'identity-session:1',
            matterRef,
            revisionRef: 'revision:1',
            generation: '1',
          },
        }),
        matchCandidate: async ({ intent }) =>
          intent.candidate.kind === 'matter' && intent.candidate.matterRef === matterRef
            ? { state: 'allowed' as const, value: { candidateRef: matterRef } }
            : { state: 'denied' as const },
        resolveIdentityPolicy: async () => ({ state: 'allowed' as const, value: { decisionRef: 'decision:1', actorScopeRef: 'actor:owner' } }),
        resolveTarget: async () => ({ state: 'allowed' as const, value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({
          state: 'allowed' as const,
          value: { evaluationRef: 'eval:1', outcome: 'equivalent' as const, evidence: { revisionDigest, attemptId } },
        }),
        resolveRegistry: async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed' as const, value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed' as const, value: { operationRef: 'op:1', dispatchRef: 'disp:1' } }),
        dispatch: realDispatchPort,
      },
    })

    const res = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sage-client-request-id': 'cid-real-dispatch-mem-1',
        },
        body: JSON.stringify({
          matterRef,
          workspaceRoot: '/workspace/synthetic',
          text: '本轮忽略历史记忆直接核算',
          mode: 'queue',
          excludeMemoryForTurn: true,
        }),
      }),
      { callerBinding: { correlation: 'caller:real-dispatch' }, providers },
    )
    expect(await res.json()).toEqual({
      state: 'accepted',
      sessionId: 'session:real-dispatch-1',
      requestId: expectedReqId,
      mode: 'queue',
    })
    expect(sessionSendCalls).toHaveLength(1)
    expect(sessionSendCalls[0]).toMatchObject({
      matterRef,
      workspaceRoot: '/workspace/synthetic',
      text: '本轮忽略历史记忆直接核算',
      mode: 'queue',
      excludeMemoryForTurn: true,
      requestId: expectedReqId,
    })
  })
})

describe('TKT-F2-03: startup orphan dispatch recovery & pre-bind session journal durability', () => {
  it('durably journals pre-binding session IDs across a crash before bindings.json commit and recovers on boot without duplicate session/create', async () => {
    const { paths } = await makeTempSageEnv('prebind-journal')
    const bindingsFile = join(paths.root, DATA_FILES.sessionsBindings)

    let createCalls = 0
    // Simulate `bindings.json` temporarily blocked as a directory right after `session/create` returns.
    const crashWindowBridge = vi.fn(async (endpoint: string) => {
      if (endpoint === 'session/create') {
        createCalls += 1
        mkdirSync(bindingsFile, { recursive: true })
        return { ok: true, result: { sessionId: 'session:journaled-42' } }
      }
      return { ok: true, result: { accepted: true } }
    })

    const crashedChannel = createSessionChannel(crashWindowBridge, {
      bindingsFile,
      now: () => '2026-12-20T11:58:00.000Z',
      nextId: () => '1',
      streamCall: async () => ({ ok: true, result: {} }),
    })

    const preCrashOutcome = await crashedChannel.send({
      matterRef: 'matter:prebind-crash',
      workspaceRoot: '/workspace/synthetic',
      text: '崩溃前首条消息',
    })
    expect(preCrashOutcome).toEqual({ state: 'unknown', code: 'session-binding-outcome-unknown' })
    expect(createCalls).toBe(1)

    // Verify durable `.journal` captured the Host sessionId on disk.
    const journalPath = pendingSessionBindingsJournalPath(bindingsFile)
    expect(existsSync(journalPath)).toBe(true)
    expect(JSON.parse(readFileSync(journalPath, 'utf8'))).toEqual({
      'matter:prebind-crash': 'session:journaled-42',
    })

    // Clear the transient directory obstacle and simulate a cold reboot running startup orphan recovery.
    await rm(bindingsFile, { recursive: true, force: true })
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())

    const report = await runStartupOrphanRecovery({
      paths,
      attempts,
      processStartedAt: '2026-12-20T12:00:00.000Z',
      now: () => '2026-12-20T12:00:01.000Z',
    })
    expect(report.recoveredBindingsCount).toBe(1)
    expect(JSON.parse(readFileSync(bindingsFile, 'utf8'))).toEqual({
      'matter:prebind-crash': 'session:journaled-42',
    })

    // A brand-new SessionChannel in the rebooted process reuses `session:journaled-42` with ZERO new `session/create`.
    const rebootBridge = vi.fn(async (endpoint: string) => {
      if (endpoint === 'session/create') {
        createCalls += 1
        return { ok: true, result: { sessionId: 'session:unexpected-duplicate' } }
      }
      return { ok: true, result: { accepted: true } }
    })
    const rebootChannel = createSessionChannel(rebootBridge, {
      bindingsFile,
      now: () => '2026-12-20T12:00:02.000Z',
      nextId: () => '2',
      streamCall: async () => ({ ok: true, result: {} }),
    })
    const postRebootSend = await rebootChannel.send({
      matterRef: 'matter:prebind-crash',
      workspaceRoot: '/workspace/synthetic',
      text: '重启后继续对话',
    })
    expect(postRebootSend).toMatchObject({
      state: 'accepted',
      sessionId: 'session:journaled-42',
    })
    expect(createCalls).toBe(1)
  })

  it('converges read-only dialogue/generation & sub-runs to interrupted and unknown external side-effect dispatches to timeout_unknown (结果待核对) with zero auto-resend', async () => {
    const { paths } = await makeTempSageEnv('cold-boot-orphan-scan')

    // 1. Seed BusinessMatter event store with two crashed pre-boot running attempts:
    //    - `matter:chat-readonly`: ordinary dialogue/generation (`session.prompt`)
    //    - `matter:ext-write`: external store inventory mutation (`store.inventory.adjust`, external-write)
    const eventStore = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 64,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 100,
      clock: () => '2026-12-20T11:50:00.000Z',
    })
    cleanups.push(() => eventStore.close())

    seedRunningMatter(eventStore, {
      matterId: 'matter:chat-readonly',
      attemptId: 'attempt:chat-readonly-1',
      startedAt: '2026-12-20T11:55:00.000Z',
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
      actionScopes: ['session.prompt'],
    })
    seedRunningMatter(eventStore, {
      matterId: 'matter:ext-write',
      attemptId: 'attempt:ext-write-1',
      startedAt: '2026-12-20T11:56:00.000Z',
      actionPolicies: [
        { actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false },
        { actionScope: 'store.inventory.adjust', effectClass: 'external-write', requiresDecision: true },
      ],
      actionScopes: ['store.inventory.adjust'],
    })
    // Also seed a dialogue matter whose Host session fold had an open mutating connector tool call + two sub-runs!
    seedRunningMatter(eventStore, {
      matterId: 'matter:tool-midflight',
      attemptId: 'attempt:tool-midflight-1',
      startedAt: '2026-12-20T11:57:00.000Z',
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
      actionScopes: ['session.prompt'],
    })

    // Bind Host sessions via durable pre-bind journal (reconciled automatically during boot scan).
    const bindingsFile = join(paths.root, DATA_FILES.sessionsBindings)
    mkdirSync(dirname(bindingsFile), { recursive: true, mode: 0o700 })
    const seedChannelBridge = vi.fn(async (_ep: string, args: readonly unknown[]) => {
      const arg = (args[0] ?? {}) as { readonly cwd?: string }
      const sid = arg.cwd === '/w/chat'
        ? 'session:chat-1'
        : arg.cwd === '/w/ext'
          ? 'session:ext-1'
          : 'session:tool-1'
      return { ok: true, result: { sessionId: sid } }
    })
    const seedChannel = createSessionChannel(seedChannelBridge, {
      bindingsFile,
      now: () => '2026-12-20T11:54:00.000Z',
      nextId: () => 'seed',
      streamCall: async () => ({ ok: true, result: {} }),
    })
    await seedChannel.ensureSession('matter:chat-readonly', '/w/chat')
    await seedChannel.ensureSession('matter:ext-write', '/w/ext')
    await seedChannel.ensureSession('matter:tool-midflight', '/w/tool')

    // 2. Seed a draft conversion stuck in `dispatching` and an extension operation receipt stuck in `pending`.
    const drafts = createDraftStore({
      draftsDir: paths.draftsDir,
      now: () => '2026-12-20T11:53:00.000Z',
      nextId: () => 'draft-orphan-1',
      randomKey: () => Buffer.alloc(32, 7),
    })
    drafts.create('创建跨境选品任务 SYN0000101', true)
    const listed = drafts.list(true)
    expect(listed.state).toBe('ready')
    const draftId = listed.state === 'ready' ? listed.drafts[0]!.draftId : ''
    drafts.update(draftId, { fields: { goal: '选品分析', deliverable: '分析报告', responsibility: '运营负责人' } }, true)
    drafts.beginAttempt(draftId, 'corr-orphan-1')
    drafts.markDispatched(draftId, 'corr-orphan-1')

    const receiptsFile = join(paths.root, DATA_FILES.extensionsOperationReceipts)
    mkdirSync(dirname(receiptsFile), { recursive: true, mode: 0o700 })
    const receiptStore = createOperationReceiptStore({
      filePath: receiptsFile,
      now: () => '2026-12-20T11:52:00.000Z',
    })
    receiptStore.record({
      operationId: 'op-connector-save-1',
      targetType: 'mcp',
      targetRef: 'inventory-connector',
      steps: [
        { operationId: 'op-connector-save-1', stepKey: 'save_connection', state: 'succeeded', retryableSingleStep: false },
        { operationId: 'op-connector-save-1', stepKey: 'verify_auth', state: 'pending', retryableSingleStep: true },
      ],
    })

    // 3. Open LedgerSqliteStore and mock Host `session/page` (with streaming read-only chat, open mutating tool call, and 2 running sub-runs).
    const ledger = openLedgerSqliteStore({ sageRoot: paths.root })
    cleanups.push(() => ledger.close())

    let promptResendCount = 0
    const cancelledSessions: string[] = []
    const callBridge = vi.fn(async (endpoint: string, args: readonly unknown[]) => {
      if (endpoint === 'session/prompt') {
        promptResendCount += 1
        return { ok: true, result: { accepted: true } }
      }
      if (endpoint === 'session/cancel') {
        const sid = ((args[0] ?? {}) as { readonly sessionId?: string }).sessionId
        if (sid !== undefined) cancelledSessions.push(sid)
        return { ok: true, result: {} }
      }
      if (endpoint === 'session/page') {
        const sid = ((args[0] ?? {}) as { readonly sessionId?: string }).sessionId
        if (sid === 'session:chat-1') {
          return {
            ok: true,
            result: {
              sessionId: sid,
              hasMore: false,
              records: [
                { type: 'event', event: { type: 'turn/start', seq: 5, data: { turn: 2 } } },
                { type: 'event', event: { type: 'assistant/message', seq: 6, data: { turn: 2, message: { content: [{ type: 'text', text: '正在生成只读分析草稿...' }] } } } },
              ],
            },
          }
        }
        if (sid === 'session:tool-1') {
          return {
            ok: true,
            result: {
              sessionId: sid,
              hasMore: false,
              records: [
                { type: 'event', event: { type: 'turn/start', seq: 5, data: { turn: 2 } } },
                {
                  type: 'event',
                  event: {
                    type: 'tool/call',
                    seq: 6,
                    data: { turn: 2, callId: 'call-sub-ro', name: 'subagent', arguments: {} },
                  },
                },
                {
                  type: 'event',
                  event: {
                    type: 'tool/result',
                    seq: 7,
                    data: {
                      turn: 2,
                      message: { callId: 'call-sub-ro', content: [{ type: 'text', text: JSON.stringify({ kind: 'activation', subagentId: 'subsession_readonly_1' }) }] },
                    },
                  },
                },
                {
                  type: 'event',
                  event: {
                    type: 'tool/call',
                    seq: 8,
                    data: { turn: 2, callId: 'call-sub-mut', name: 'subagent', arguments: {} },
                  },
                },
                {
                  type: 'event',
                  event: {
                    type: 'tool/result',
                    seq: 9,
                    data: {
                      turn: 2,
                      message: { callId: 'call-sub-mut', content: [{ type: 'text', text: JSON.stringify({ kind: 'activation', subagentId: 'subsession_extwrite_2' }) }] },
                    },
                  },
                },
              ],
            },
          }
        }
        if (sid === 'subsession_readonly_1') {
          return {
            ok: true,
            result: {
              sessionId: sid,
              hasMore: false,
              records: [
                { type: 'event', event: { type: 'turn/start', seq: 1, data: { turn: 1 } } },
                { type: 'event', event: { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [{ type: 'text', text: '子代理只读检索中' }] } } } },
              ],
            },
          }
        }
        if (sid === 'subsession_extwrite_2') {
          return {
            ok: true,
            result: {
              sessionId: sid,
              hasMore: false,
              records: [
                { type: 'event', event: { type: 'turn/start', seq: 1, data: { turn: 1 } } },
                {
                  type: 'event',
                  event: {
                    type: 'tool/call',
                    seq: 2,
                    data: { turn: 1, callId: 'call-mut-1', name: 'connector.publish_listing', arguments: { sku: 'SYN0000101' } },
                  },
                },
              ],
            },
          }
        }
        return { ok: true, result: { sessionId: sid, hasMore: false, records: [] } }
      }
      return { ok: false, code: 'unsupported' }
    })

    const attempts = createSessionPromptAttemptStore({
      sagePaths: paths,
      clock: () => '2026-12-20T12:00:05.000Z',
    })
    cleanups.push(() => attempts.close())

    const bootLogs: string[] = []
    const report = await runStartupOrphanRecovery({
      paths,
      attempts,
      ledger,
      drafts,
      signedIn: () => true,
      callBridge,
      processStartedAt: '2026-12-20T12:00:00.000Z',
      now: () => '2026-12-20T12:00:05.000Z',
      writeLog: (line) => { bootLogs.push(line) },
    })

    // Strict invariant: NEVER blind auto-resend!
    expect(promptResendCount).toBe(0)

    // Read-only dialogue matter converged to `interrupted` without `dispatchUnknown`.
    const chatItem = report.items.find((item) => item.kind === 'matter-attempt' && item.matterRef === 'matter:chat-readonly')
    expect(chatItem).toMatchObject({
      convergedTo: 'interrupted',
      statusLabel: '已中断',
      previousState: 'streaming',
      dispatchUnknownRecorded: false,
      autoResend: false,
    })
    const chatLoaded = eventStore.load('matter:chat-readonly')
    expect(chatLoaded.kind).toBe('loaded')
    if (chatLoaded.kind === 'loaded') {
      const proj = projectBusinessMatter(chatLoaded.matter)
      expect(proj.activeAttemptId).toBeUndefined()
      expect(proj.attempts[0]?.dispatchUnknown).toBeUndefined()
      expect(proj.attempts[0]?.terminationReason).toContain('interrupted')
    }

    // External side-effect matters converged to `timeout_unknown` (`结果待核对`) with `attempt-dispatch-unknown` recorded!
    for (const extMatterId of ['matter:ext-write', 'matter:tool-midflight']) {
      const extItem = report.items.find((item) => item.kind === 'matter-attempt' && item.matterRef === extMatterId)
      expect(extItem).toMatchObject({
        convergedTo: 'timeout_unknown',
        statusLabel: '结果待核对',
        dispatchUnknownRecorded: true,
        autoResend: false,
      })
      const extLoaded = eventStore.load(extMatterId)
      expect(extLoaded.kind).toBe('loaded')
      if (extLoaded.kind === 'loaded') {
        expect(extLoaded.matter.events.some((ev) => ev.type === 'attempt-dispatch-unknown')).toBe(true)
        const proj = projectBusinessMatter(extLoaded.matter)
        expect(proj.activeAttemptId).toBeUndefined()
        expect(proj.attempts[0]?.dispatchUnknown).toBe(true)
        expect(proj.attempts[0]?.terminationReason).toContain('结果待核对')
        expect(proj.attempts[0]?.terminationReason).toContain('timeout_unknown')
      }
    }

    // Sub-runs converged independently: read-only -> `interrupted`, external write -> `timeout_unknown`.
    expect(report.items.find((item) => item.kind === 'sub-run' && item.targetId === 'subsession_readonly_1')).toMatchObject({
      convergedTo: 'interrupted',
      statusLabel: '已中断',
      autoResend: false,
    })
    expect(report.items.find((item) => item.kind === 'sub-run' && item.targetId === 'subsession_extwrite_2')).toMatchObject({
      convergedTo: 'timeout_unknown',
      statusLabel: '结果待核对',
      autoResend: false,
    })
    expect(cancelledSessions).toContain('subsession_readonly_1')
    expect(cancelledSessions).toContain('subsession_extwrite_2')

    // Draft conversion `dispatching` -> `unknown` (`timeout_unknown`), OperationReceipt `pending` -> `unknown_timeout` (`结果待核对`).
    const afterDrafts = drafts.list(true)
    expect(afterDrafts.state === 'ready' ? afterDrafts.drafts[0]?.attempt?.state : null).toBe('unknown')

    const afterReceipt = receiptStore.get('op-connector-save-1')
    expect(afterReceipt?.steps[1]).toMatchObject({
      stepKey: 'verify_auth',
      state: 'unknown_timeout',
      reasonCode: 'timeout_unknown',
      retryableSingleStep: false,
    })
    expect(afterReceipt?.steps[1]?.retainedObjectSummary).toContain('结果待核对')

    // Recovery audit events persisted in LedgerSqliteStore.
    expect(report.auditEventsRecorded).toBe(report.items.length)
    expect(ledger.listAuditEvents('matter:ext-write').some((ev) => ev.toolOrAction === 'session/startup-orphan-recovery')).toBe(true)
    expect(ledger.listAuditEvents('matter:chat-readonly').some((ev) => ev.toolOrAction === 'session/startup-orphan-recovery')).toBe(true)
    expect(bootLogs.some((line) => line.includes('startup orphan recovery settled'))).toBe(true)
  })
})
