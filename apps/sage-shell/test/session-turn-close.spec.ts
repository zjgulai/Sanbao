/** ADR-0293: turn-end closure — the light `attempt-succeeded` path, the failure mapping, and the
 *  repeat-send unblock, over a real sqlite store. */
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSessionTurnClose } from '../src/main/session/session-turn-close.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import {
  createBusinessMatter,
  enterEvidence,
  markDispatchUnknown as markDispatchUnknownNote,
  projectBusinessMatter,
  recordDecision,
  requestClarification,
  startAttempt,
  succeedAttempt,
} from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const MATTER_ID = 'matter:sage.turn-close-1'
const REVISION_ID = 'revision:1'

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function seeded(root: string, home: string, startAttemptNow: boolean, observedTurnEndEdge: string | null | 'legacy' = null, markDispatchUnknown = false) {
  const paths = resolveSagePaths({ home, root, platform: process.platform })
  const store = openBusinessMatterEventStore({
    sagePaths: paths,
    maxStreamEvents: 32,
    maxPayloadBytes: 64 * 1024,
    busyTimeoutMs: 75,
    clock: () => '2026-10-12T00:00:00.000Z',
  })
  cleanups.push(() => store.close())
  const created = enterEvidence(createBusinessMatter({
    matterId: MATTER_ID,
    eventId: `${MATTER_ID}:created`,
    occurredAt: '2026-10-10T10:00:00Z',
    goal: 'Close the turn.',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  }), {
    eventId: `${MATTER_ID}:revision-1`,
    occurredAt: '2026-10-10T10:01:00Z',
    revisionId: REVISION_ID,
    changeReason: 'x', scope: 'x', permissionBoundary: 'x', dataDestination: 'x',
    evidence: [{ evidenceId: 'e1', source: 'user-selection', observedAt: '2026-10-10T10:00:30Z', status: 'supported' }],
    unknowns: [], options: [], dependencies: [], experienceRefs: [],
    actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
  })
  const withAttempt = startAttemptNow
    ? startAttempt(created, {
        eventId: `${MATTER_ID}:attempt-1`,
        occurredAt: '2026-10-10T10:02:00Z',
        attemptId: 'attempt:sage.close-1',
        revisionId: REVISION_ID,
        actionScopes: ['session.prompt'],
        decisionIds: [],
        executionSnapshot: {
          provider: { identity: 'provider:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
          model: { identity: 'model:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
          agent: { identity: 'agent:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
          preset: { identity: 'preset:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
          capabilities: [],
        },
        compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
        ...(observedTurnEndEdge === 'legacy' ? {} : { observedTurnEndEdge }),
      })
    : created
  const marked = startAttemptNow && markDispatchUnknown
    ? markDispatchUnknownNote(withAttempt, {
        eventId: `${MATTER_ID}:attempt-1-unknown`,
        occurredAt: '2026-10-10T10:02:30Z',
        attemptId: 'attempt:sage.close-1',
      })
    : withAttempt
  const seeded = store.append({
    matterId: MATTER_ID,
    expectedVersion: { kind: 'not-exists' },
    appendId: 'seed:turn-close-1',
    events: encodeBusinessMatterEvents(marked).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    })),
  })
  expect(seeded.kind).toBe('appended')
  return { paths, store }
}

async function temporaryRoot(name: string) {
  const container = await mkdtemp(join(await realpath(tmpdir()), `sage-close-${name}-`))
  const root = join(container, 'Sage')
  const home = join(container, 'home')
  await mkdir(home, { mode: 0o700 })
  await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
  cleanups.push(() => rm(container, { recursive: true, force: true }))
  return { root, home }
}

function pageFor(endSeq: number, kind: string, requestId = 'req-sage.close-1') {
  const turn = endSeq + 1
  return {
    sessionId: 'session:bound',
    hasMore: false,
    records: [
      { type: 'event', event: { type: 'turn/start', seq: endSeq - 3, data: { turn } } },
      { type: 'event', event: { type: 'user/message', seq: endSeq - 2, data: { role: 'user', source: { kind: 'user', rpcId: requestId } } } },
      { type: 'event', event: { type: 'assistant/message', seq: endSeq - 1, data: { turn, message: { content: [{ type: 'text', text: 'durable reply' }] } } } },
      { type: 'event', event: { type: 'turn/end', seq: endSeq, data: { turn, reason: { kind } } } },
    ],
  }
}

function runner(paths: ReturnType<typeof resolveSagePaths>, kind = 'completed') {
  const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
  cleanups.push(() => attempts.close())
  return {
    attempts,
    close: createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }: { readonly throughSeq: number }) => pageFor(throughSeq, kind),
      readPersistedTurnEnd: async () => true,
    }),
  }
}

describe('turn-end closure (ADR-0293)', () => {
  it('closes a completed turn with the light event and unblocks the next attempt in the same revision', async () => {
    const { root, home } = await temporaryRoot('completed')
    const { paths, store } = await seeded(root, home, true)
    const { attempts, close } = runner(paths)

    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })

    const loaded = store.load(MATTER_ID)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    const projection = projectBusinessMatter(loaded.matter)
    expect(projection.activeAttemptId).toBeUndefined()
    expect(projection.attempts.map((attempt) => attempt.status)).toEqual(['succeeded'])
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')

    // The repeat-send path: a NEW attempt may start in the same revision right away.
    const next = startAttempt(loaded.matter, {
      eventId: `${MATTER_ID}:attempt-2`,
      occurredAt: '2026-10-12T00:00:02.000Z',
      attemptId: 'attempt:sage.close-2',
      revisionId: REVISION_ID,
      actionScopes: ['session.prompt'],
      decisionIds: [],
      executionSnapshot: {
        provider: { identity: 'provider:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        model: { identity: 'model:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        agent: { identity: 'agent:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        preset: { identity: 'preset:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
    })
    expect(projectBusinessMatter(next).activeAttemptId).toBe('attempt:sage.close-2')

    // Idempotent: re-observing the same turn end finds no active attempt and appends nothing.
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    const again = attempts.readMatter(MATTER_ID)
    expect(again !== undefined && 'matter' in again && again.matter.events.length).toBe(loaded.matter.events.length)
  })

  it('fires onAdjudicated once per proven close with the matter goal — the notification producer hook', async () => {
    const { root, home } = await temporaryRoot('adjudicated')
    const { paths } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const seen: Array<{ matterRef: string, endKind: string, goal: string, attemptId: string }> = []
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }: { readonly throughSeq: number }) => pageFor(throughSeq, 'completed'),
      readPersistedTurnEnd: async () => true,
      onAdjudicated: (event) => { seen.push(event) },
    })

    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    expect(seen).toEqual([{ matterRef: MATTER_ID, endKind: 'completed', goal: 'Close the turn.', attemptId: 'attempt:sage.close-1' }])

    // Re-observing the same edge finds no active attempt: no second notification.
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    expect(seen).toHaveLength(1)
  })

  it('a throwing onAdjudicated observer never breaks a proven close', async () => {
    const { root, home } = await temporaryRoot('adjudicated-throw')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }: { readonly throughSeq: number }) => pageFor(throughSeq, 'completed'),
      readPersistedTurnEnd: async () => true,
      onAdjudicated: () => { throw new Error('observer blew up') },
    })

    await expect(close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })).resolves.toBe(true)
    const loaded = store.load(MATTER_ID)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).attempts[0]?.status).toBe('succeeded')
  })

  it('maps failure kinds to attempt-failed and leaves blocked or unknown kinds open', async () => {
    const failedRoot = await temporaryRoot('failed')
    const failedCase = await seeded(failedRoot.root, failedRoot.home, true)
    const failed = runner(failedCase.paths, 'error')
    await failed.close({ matterRef: MATTER_ID, endKind: 'error', edge: '3:error' })
    const loadedFailed = failedCase.store.load(MATTER_ID)
    if (loadedFailed.kind !== 'loaded') throw new Error('expected loaded')
    expect(loadedFailed.matter.events.at(-1)?.type).toBe('attempt-failed')
    expect(projectBusinessMatter(loadedFailed.matter).attempts[0]?.status).toBe('failed')

    // TB-01: crash-interrupted turn synthesizes turn/end in memory (no physical persisted turn/end)
    // and must still settle the active attempt as failed so the matter is not permanently locked.
    const interruptedRoot = await temporaryRoot('interrupted')
    const interruptedCase = await seeded(interruptedRoot.root, interruptedRoot.home, true)
    const interruptedAttempts = createSessionPromptAttemptStore({ sagePaths: interruptedCase.paths })
    cleanups.push(() => interruptedAttempts.close())
    const readPersistedInterrupted = vi.fn(async () => false)
    const closeInterrupted = createSessionTurnClose({
      attempts: interruptedAttempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'interrupted'),
      readPersistedTurnEnd: readPersistedInterrupted,
    })
    expect(await closeInterrupted({ matterRef: MATTER_ID, endKind: 'interrupted', edge: '3:interrupted' })).toBe(true)
    expect(readPersistedInterrupted).not.toHaveBeenCalled()
    const loadedInterrupted = interruptedCase.store.load(MATTER_ID)
    if (loadedInterrupted.kind !== 'loaded') throw new Error('expected loaded')
    expect(loadedInterrupted.matter.events.at(-1)?.type).toBe('attempt-failed')
    expect(projectBusinessMatter(loadedInterrupted.matter).activeAttemptId).toBeUndefined()

    for (const kind of ['blocked', 'mystery']) {
      const openRoot = await temporaryRoot(`open-${kind}`)
      const openCase = await seeded(openRoot.root, openRoot.home, true)
      const open = runner(openCase.paths, kind)
      const before = openCase.store.load(MATTER_ID)
      if (before.kind !== 'loaded') throw new Error('expected loaded')
      await open.close({ matterRef: MATTER_ID, endKind: kind, edge: `3:${kind}` })
      const after = openCase.store.load(MATTER_ID)
      if (after.kind !== 'loaded') throw new Error('expected loaded')
      expect(after.matter.events.length, kind).toBe(before.matter.events.length)
      expect(projectBusinessMatter(after.matter).activeAttemptId, kind).toBe('attempt:sage.close-1')
    }
  })

  it('leaves a decision-demanding scope open for the review path (ADR-0295 strategy split)', async () => {
    const { root, home } = await temporaryRoot('review')
    const paths = resolveSagePaths({ home, root, platform: process.platform })
    const store = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 32,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 75,
      clock: () => '2026-10-12T00:00:00.000Z',
    })
    cleanups.push(() => store.close())
    const created = enterEvidence(createBusinessMatter({
      matterId: MATTER_ID,
      eventId: `${MATTER_ID}:created`,
      occurredAt: '2026-10-10T10:00:00Z',
      goal: 'Review-gated turn.',
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    }), {
      eventId: `${MATTER_ID}:revision-1`,
      occurredAt: '2026-10-10T10:01:00Z',
      revisionId: REVISION_ID,
      changeReason: 'x', scope: 'x', permissionBoundary: 'x', dataDestination: 'x',
      evidence: [{ evidenceId: 'e1', source: 'user-input', observedAt: '2026-10-10T10:00:30Z', status: 'supported' }],
      unknowns: [], options: [], dependencies: [], experienceRefs: [],
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: true }],
    })
    const clarifying = requestClarification(created, {
      eventId: `${MATTER_ID}:clarify-1`,
      occurredAt: '2026-10-10T10:01:15Z',
      revisionId: REVISION_ID,
      actionScope: 'session.prompt',
      reason: 'Approve once.',
    })
    const approved = recordDecision(clarifying, {
      eventId: `${MATTER_ID}:decision-1`,
      occurredAt: '2026-10-10T10:01:30Z',
      decisionId: 'decision:1',
      revisionId: REVISION_ID,
      actionScope: 'session.prompt',
      outcome: 'approved',
      actor: { kind: 'human', roleRef: 'role:owner' },
      reason: 'Approve once.',
      expiresAt: undefined,
    })
    const withAttempt = startAttempt(approved, {
      eventId: `${MATTER_ID}:attempt-1`,
      occurredAt: '2026-10-10T10:02:00Z',
      attemptId: 'attempt:sage.close-1',
      revisionId: REVISION_ID,
      actionScopes: ['session.prompt'],
      decisionIds: ['decision:1'],
      executionSnapshot: {
        provider: { identity: 'provider:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        model: { identity: 'model:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        agent: { identity: 'agent:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        preset: { identity: 'preset:local', version: '0.2.1-rc.5', digest: 'sha256:x' },
        capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
      observedTurnEndEdge: null,
    })
    const seededReview = store.append({
      matterId: MATTER_ID,
      expectedVersion: { kind: 'not-exists' },
      appendId: 'seed:turn-close-review-1',
      events: encodeBusinessMatterEvents(withAttempt).map((event) => ({
        matterId: event.matterId,
        eventId: event.eventId,
        eventType: event.eventType,
        eventSchemaVersion: event.eventSchemaVersion,
        occurredAt: event.occurredAt,
        payloadBytes: event.payloadBytes.slice(),
      })),
    })
    expect(seededReview.kind).toBe('appended')

    const { close } = runner(paths, 'error')
    const before = store.load(MATTER_ID)
    if (before.kind !== 'loaded') throw new Error('expected loaded')
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    const afterCompleted = store.load(MATTER_ID)
    if (afterCompleted.kind !== 'loaded') throw new Error('expected loaded')
    expect(afterCompleted.matter.events.length).toBe(before.matter.events.length)
    expect(projectBusinessMatter(afterCompleted.matter).activeAttemptId).toBe('attempt:sage.close-1')

    // A failure still closes honestly — review gating guards the light path only.
    await close({ matterRef: MATTER_ID, endKind: 'error', edge: '4:error' })
    const afterError = store.load(MATTER_ID)
    if (afterError.kind !== 'loaded') throw new Error('expected loaded')
    expect(afterError.matter.events.at(-1)?.type).toBe('attempt-failed')
  })

  it('refuses a stale edge or an attempt with no recorded baseline (ADR-0296 scoping)', async () => {
    // The hole this closes: the fold still shows the edge from BEFORE this attempt started.
    // Observed equal to the baseline, it proves nothing about this attempt's turn.
    const staleRoot = await temporaryRoot('stale-edge')
    const staleCase = await seeded(staleRoot.root, staleRoot.home, true, '7:completed')
    const stale = runner(staleCase.paths)
    const beforeStale = staleCase.store.load(MATTER_ID)
    if (beforeStale.kind !== 'loaded') throw new Error('expected loaded')
    await stale.close({ matterRef: MATTER_ID, endKind: 'completed', edge: '7:completed' })
    const afterStale = staleCase.store.load(MATTER_ID)
    if (afterStale.kind !== 'loaded') throw new Error('expected loaded')
    expect(afterStale.matter.events.length).toBe(beforeStale.matter.events.length)
    expect(projectBusinessMatter(afterStale.matter).activeAttemptId).toBe('attempt:sage.close-1')

    // The same attempt still closes on an edge that IS newer than its baseline.
    await stale.close({ matterRef: MATTER_ID, endKind: 'completed', edge: '8:completed' })
    const afterNew = staleCase.store.load(MATTER_ID)
    if (afterNew.kind !== 'loaded') throw new Error('expected loaded')
    expect(afterNew.matter.events.at(-1)?.type).toBe('attempt-succeeded')

    // A legacy record with no baseline is never auto-closed, whatever the edge says.
    const legacyRoot = await temporaryRoot('legacy-baseline')
    const legacyCase = await seeded(legacyRoot.root, legacyRoot.home, true, 'legacy')
    const legacy = runner(legacyCase.paths)
    await legacy.close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    const afterLegacy = legacyCase.store.load(MATTER_ID)
    if (afterLegacy.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(afterLegacy.matter).activeAttemptId).toBe('attempt:sage.close-1')
  })

  it('closes an attempt marked dispatch-unknown once a newer edge is observed (ADR-0296 D3)', async () => {
    // The ruling: the durable mark changes no closure semantics — an edge newer than the start
    // baseline is evidence about this attempt's turn, whether or not the dispatch was unknown.
    const { root, home } = await temporaryRoot('dispatch-unknown')
    const { paths, store } = await seeded(root, home, true, '9:completed', true)
    const { close } = runner(paths)

    // The stale edge still refuses (the mark is not evidence).
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '9:completed' })
    const afterStale = store.load(MATTER_ID)
    if (afterStale.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(afterStale.matter).activeAttemptId).toBe('attempt:sage.close-1')

    // A new edge closes it like any other attempt.
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '12:completed' })
    const afterClose = store.load(MATTER_ID)
    if (afterClose.kind !== 'loaded') throw new Error('expected loaded')
    expect(afterClose.matter.events.at(-1)?.type).toBe('attempt-succeeded')
    expect(projectBusinessMatter(afterClose.matter).activeAttemptId).toBeUndefined()
  })

  it('accepts current-pin packed assistant chunks between the request and durable reply', async () => {
    const { root, home } = await temporaryRoot('packed-chunks')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const records = [
      { type: 'event', event: { type: 'turn/start', seq: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'step/start', seq: 1, data: { turn: 1, step: 1 } } },
      { type: 'event', event: { type: 'user/message', seq: 2, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } } },
      { type: 'chunks', event: { type: 'chunkrow/text-chunks', seq: 3, time: 1, data: { turn: 1, step: 1, index: 0, texts: ['a', 'b', 'c'], dt: [1, 1] } } },
      { type: 'event', event: { type: 'assistant/message', seq: 6, data: { turn: 1, message: { content: [{ type: 'text', text: 'durable reply' }] } } } },
      { type: 'event', event: { type: 'step/end', seq: 7, data: { turn: 1, step: 1 } } },
      { type: 'event', event: { type: 'turn/end', seq: 8, data: { turn: 1, reason: { kind: 'completed' } } } },
    ]
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async () => ({ sessionId: 'session:bound', records, hasMore: false }),
      readPersistedTurnEnd: async () => true,
    })
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '8:completed' })).toBe(true)
    const loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')
  })

  it('does not close a live-completed turn until the matching end edge is durable', async () => {
    const { root, home } = await temporaryRoot('durable-end-checkpoint')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    let persisted = false
    const readPersistedTurnEnd = vi.fn(async () => persisted)
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'completed'),
      readPersistedTurnEnd,
    })
    const input = { matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' }
    expect(await close(input)).toBe(false)
    let loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
    expect(readPersistedTurnEnd).toHaveBeenCalledWith({ matterRef: MATTER_ID, sessionId: 'session:bound', endSeq: 3, endKind: 'completed' })

    persisted = true
    expect(await close(input)).toBe(true)
    loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')
  })

  it('does not close if the durable checkpoint belongs to a different bound Session', async () => {
    const { root, home } = await temporaryRoot('session-binding-changed')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const readPersistedTurnEnd = vi.fn(async (input: { readonly sessionId: string }) => input.sessionId === 'session:other')
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => ({ ...pageFor(throughSeq, 'completed'), sessionId: 'session:one' }),
      readPersistedTurnEnd,
    })
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })).toBe(false)
    expect(readPersistedTurnEnd).toHaveBeenCalledWith({ matterRef: MATTER_ID, sessionId: 'session:one', endSeq: 3, endKind: 'completed' })
    const loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
  })

  it('requires the same rpcId, turn, and durable assistant content before completing a send', async () => {
    for (const [name, records] of [
      ['other-rpc', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-another' } } },
        { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [{ type: 'text', text: 'reply' }] } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
      ['other-turn', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'assistant/message', seq: 2, data: { turn: 2, message: { content: [{ type: 'text', text: 'reply' }] } } },
        { type: 'turn/end', seq: 3, data: { turn: 2, reason: { kind: 'completed' } } },
      ]],
      ['no-assistant', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
    ] as const) {
      const { root, home } = await temporaryRoot(name)
      const { paths, store } = await seeded(root, home, true, null)
      const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
      cleanups.push(() => attempts.close())
      const close = createSessionTurnClose({
        attempts,
        now: () => '2026-10-12T00:00:01.000Z',
        readDurablePage: async () => ({ sessionId: 'session:bound', records: records.map((event) => ({ type: 'event', event })), hasMore: false }),
        readPersistedTurnEnd: async () => true,
      } as never)

      expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' }), name).toBe(false)
      const loaded = store.load(MATTER_ID)
      if (loaded.kind !== 'loaded') throw new Error('expected loaded')
      expect(projectBusinessMatter(loaded.matter).activeAttemptId, name).toBe('attempt:sage.close-1')
    }
  })

  it('reads older pages to find the same request, and never credits another turn', async () => {
    const { root, home } = await temporaryRoot('backward-pages')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const readDurablePage = vi.fn(async ({ beforeSeq }: { readonly beforeSeq?: number }) => beforeSeq === undefined
      ? { sessionId: 'session:bound', hasMore: true, records: pageFor(8, 'completed').records.slice(2) }
      : { sessionId: 'session:bound', hasMore: false, records: pageFor(8, 'completed').records.slice(0, 2) })
    const close = createSessionTurnClose({ attempts, now: () => '2026-10-12T00:00:01.000Z', readDurablePage, readPersistedTurnEnd: async () => true })
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '8:completed' })).toBe(true)
    expect(readDurablePage).toHaveBeenNthCalledWith(1, { matterRef: MATTER_ID, throughSeq: 8, maxMessages: 200 })
    expect(readDurablePage).toHaveBeenNthCalledWith(2, { matterRef: MATTER_ID, throughSeq: 8, beforeSeq: 7, maxMessages: 200 })
    const loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')
  })

  it('rejects a partial page chain and keeps the Attempt open', async () => {
    const { root, home } = await temporaryRoot('partial-pages')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async () => ({ sessionId: 'session:bound', hasMore: true, records: pageFor(8, 'completed').records.slice(2) }),
      readPersistedTurnEnd: async () => true,
    })
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '8:completed' })).toBe(false)
    const loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
  })

  it('keeps the observer edge retryable when the closure append fails', async () => {
    const { root, home } = await temporaryRoot('append-retry')
    const { paths, store } = await seeded(root, home, true)
    const { attempts } = runner(paths)
    let failAppend = true
    const close = createSessionTurnClose({
      attempts: {
        ...attempts,
        appendRevision: (request) => failAppend ? { kind: 'storage-busy' as const } : attempts.appendRevision(request),
      },
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async () => pageFor(3, 'completed'),
      readPersistedTurnEnd: async () => true,
    })
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })).toBe(false)
    let loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')

    failAppend = false
    expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })).toBe(true)
    loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')
  })

  it('no-ops when no attempt is active or the matter is unknown', async () => {
    const { root, home } = await temporaryRoot('noop')
    const { paths, store } = await seeded(root, home, false)
    const { close } = runner(paths, 'error')
    const before = store.load(MATTER_ID)
    if (before.kind !== 'loaded') throw new Error('expected loaded')
    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })
    await close({ matterRef: 'matter:sage.unknown-1', endKind: 'completed', edge: '3:completed' })
    const after = store.load(MATTER_ID)
    if (after.kind !== 'loaded') throw new Error('expected loaded')
    expect(after.matter.events.length).toBe(before.matter.events.length)
  })

  it('keeps the attempt open without erroring while no durable proof is available, then closes on the same edge', async () => {
    const { root, home } = await temporaryRoot('proof-unavailable')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const input = { matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' }

    // No durable page at all: the persisted-turn-end check is never consulted.
    const afterUnboundPage = vi.fn(async () => true)
    const closeWithoutPage = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async () => undefined,
      readPersistedTurnEnd: afterUnboundPage,
    })
    await expect(closeWithoutPage(input)).resolves.toBe(false)
    expect(afterUnboundPage).not.toHaveBeenCalled()

    // A transient fault in the durability check is not an error, and it proves nothing.
    const transientCheckpoint = vi.fn(async () => { throw new Error('session storage offline') })
    const closeWithTransientCheckpoint = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'completed'),
      readPersistedTurnEnd: transientCheckpoint,
    })
    await expect(closeWithTransientCheckpoint(input)).resolves.toBe(false)

    let loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
    expect(loaded.matter.events.some((event) => event.type === 'attempt-succeeded' || event.type === 'attempt-failed')).toBe(false)

    // The same edge stays retryable: a healthy proof closes it.
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'completed'),
      readPersistedTurnEnd: async () => true,
    })
    await expect(close(input)).resolves.toBe(true)
    loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-succeeded')
  })

  it('keeps a failure kind open until its own durable turn end is proven, then fails on the same edge', async () => {
    const { root, home } = await temporaryRoot('failure-proof')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    let persisted = false
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'error'),
      readPersistedTurnEnd: async () => persisted,
    })
    const input = { matterRef: MATTER_ID, endKind: 'error', edge: '3:error' }

    await expect(close(input)).resolves.toBe(false)
    let loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.some((event) => event.type === 'attempt-failed')).toBe(false)
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')

    persisted = true
    await expect(close(input)).resolves.toBe(true)
    loaded = store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(loaded.matter.events.at(-1)?.type).toBe('attempt-failed')
    expect(projectBusinessMatter(loaded.matter).attempts[0]?.status).toBe('failed')
  })

  it('never succeeds a completed turn without a durable, non-empty, uninterrupted reply after the request', async () => {
    for (const [name, records] of [
      ['whitespace-reply', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [{ type: 'text', text: '   ' }] } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
      ['empty-content', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [] } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
      ['interrupted-reply', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'assistant/message', seq: 2, data: { turn: 1, interrupted: true, message: { content: [{ type: 'text', text: 'partial reply' }] } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
      ['reply-before-request', [
        { type: 'turn/start', seq: 0, data: { turn: 1 } },
        { type: 'assistant/message', seq: 1, data: { turn: 1, message: { content: [{ type: 'text', text: 'reply' }] } } },
        { type: 'user/message', seq: 2, data: { role: 'user', source: { kind: 'user', rpcId: 'req-sage.close-1' } } },
        { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
      ]],
    ] as const) {
      const { root, home } = await temporaryRoot(name)
      const { paths, store } = await seeded(root, home, true, null)
      const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
      cleanups.push(() => attempts.close())
      const close = createSessionTurnClose({
        attempts,
        now: () => '2026-10-12T00:00:01.000Z',
        readDurablePage: async () => ({ sessionId: 'session:bound', records: records.map((event) => ({ type: 'event', event })), hasMore: false }),
        readPersistedTurnEnd: async () => true,
      } as never)

      expect(await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' }), name).toBe(false)
      const loaded = store.load(MATTER_ID)
      if (loaded.kind !== 'loaded') throw new Error('expected loaded')
      expect(projectBusinessMatter(loaded.matter).activeAttemptId, name).toBe('attempt:sage.close-1')
      expect(loaded.matter.events.some((event) => event.type === 'attempt-succeeded'), name).toBe(false)
    }
  })

  it('never succeeds when the durable page does not contain the claimed end', async () => {
    // The page's turn/end reason disagrees with the claimed kind: the checkpoint never runs.
    const mismatchRoot = await temporaryRoot('end-kind-mismatch')
    const mismatchCase = await seeded(mismatchRoot.root, mismatchRoot.home, true)
    const mismatchAttempts = createSessionPromptAttemptStore({ sagePaths: mismatchCase.paths })
    cleanups.push(() => mismatchAttempts.close())
    const mismatchCheckpoint = vi.fn(async () => true)
    const mismatch = createSessionTurnClose({
      attempts: mismatchAttempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }) => pageFor(throughSeq, 'error'),
      readPersistedTurnEnd: mismatchCheckpoint,
    })
    await expect(mismatch({ matterRef: MATTER_ID, endKind: 'completed', edge: '3:completed' })).resolves.toBe(false)
    expect(mismatchCheckpoint).not.toHaveBeenCalled()
    let loaded = mismatchCase.store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
    expect(loaded.matter.events.some((event) => event.type === 'attempt-succeeded' || event.type === 'attempt-failed')).toBe(false)

    // The page is complete but its last turn/end is at seq 3, while the edge claims seq 5.
    const missingRoot = await temporaryRoot('edge-missing')
    const missingCase = await seeded(missingRoot.root, missingRoot.home, true)
    const missingAttempts = createSessionPromptAttemptStore({ sagePaths: missingCase.paths })
    cleanups.push(() => missingAttempts.close())
    const missingCheckpoint = vi.fn(async () => true)
    const missing = createSessionTurnClose({
      attempts: missingAttempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async () => pageFor(3, 'completed'),
      readPersistedTurnEnd: missingCheckpoint,
    })
    await expect(missing({ matterRef: MATTER_ID, endKind: 'completed', edge: '5:completed' })).resolves.toBe(false)
    expect(missingCheckpoint).not.toHaveBeenCalled()
    loaded = missingCase.store.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
  })
})

describe('a mid-turn followup moves the attempt request outside its turn (ADR-0401 regression)', () => {
  /** The 2026-10-28 defect: the turn's own user/message carries a DIFFERENT rpcId (the followup),
   *  while the attempt's real request sits before `turn/start`. The old matcher returned at
   *  `turn/start`, so such an attempt could never close and the matter stayed locked forever. */
  const followupPage = (endSeq: number) => {
    const turn = endSeq + 1
    return {
      sessionId: 'session:followup',
      hasMore: false,
      records: [
        // The attempt's own request, far before the turn opens — and outside it.
        { type: 'event', event: { type: 'user/message', seq: 8, data: { source: { kind: 'user', rpcId: 'req-sage.close-1' } } } },
        // Historical turn-1 start and chunks sitting between the request and the target turn/start (2026-10-28 stuck-attempt root cause):
        { type: 'event', event: { type: 'turn/start', seq: 10, data: { turn: turn - 1 } } },
        { type: 'chunks', event: { type: 'chunkrow/text-chunks', seq: 11, data: { turn: turn - 1, texts: ['earlier'], dt: [] } } },
        { type: 'event', event: { type: 'turn/end', seq: 12, data: { turn: turn - 1, reason: { kind: 'completed' } } } },
        { type: 'event', event: { type: 'turn/start', seq: endSeq - 6, data: { turn } } },
        // The mid-turn followup: a user/message INSIDE the turn that is not the attempt's request.
        { type: 'event', event: { type: 'user/message', seq: endSeq - 4, data: { source: { kind: 'user', rpcId: 'req-0a28b4-followup' } } } },
        { type: 'event', event: { type: 'assistant/message', seq: endSeq - 1, data: { turn, message: { content: [{ type: 'text', text: 'durable reply' }] } } } },
        { type: 'event', event: { type: 'turn/end', seq: endSeq, data: { turn, reason: { kind: 'completed' } } } },
      ],
    }
  }

  it('closes the attempt by finding its request before turn/start', async () => {
    const { root, home } = await temporaryRoot('followup')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }: { readonly throughSeq: number }) => followupPage(throughSeq),
      readPersistedTurnEnd: async () => true,
    })

    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '118:completed' })

    const loaded = store.load(MATTER_ID)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    const projection = projectBusinessMatter(loaded.matter)
    // The whole point: the matter is no longer locked by an unclosable attempt.
    expect(projection.activeAttemptId).toBeUndefined()
    expect(projection.attempts.map((attempt) => attempt.status)).toEqual(['succeeded'])
  })

  it('still refuses when the attempt request is nowhere in the durable log', async () => {
    const { root, home } = await temporaryRoot('followup-missing')
    const { paths, store } = await seeded(root, home, true)
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const close = createSessionTurnClose({
      attempts,
      now: () => '2026-10-12T00:00:01.000Z',
      readDurablePage: async ({ throughSeq }: { readonly throughSeq: number }) => {
        const page = followupPage(throughSeq)
        // Drop the attempt's own request: nothing in the log can settle this attempt.
        return { ...page, records: page.records.filter((record) => record.event.seq !== 8) }
      },
      readPersistedTurnEnd: async () => true,
    })

    await close({ matterRef: MATTER_ID, endKind: 'completed', edge: '118:completed' })

    const loaded = store.load(MATTER_ID)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    // Fail closed: no request identity means no closure, even though everything else matches.
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBe('attempt:sage.close-1')
  })
})
