/** ADR-0576: a `/`-command send's attempt closes on its own durable `command/done`, paired by the
 *  commandId the channel kept for the attempt's request id — over a real sqlite store. */
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { createSessionCommandClose } from '../src/main/session/session-command-close.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { createSessionSendReconcile } from '../src/main/session/session-send-reconcile.js'
import { createBusinessMatter, enterEvidence, projectBusinessMatter, startAttempt } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const MATTER_ID = 'matter:sage.command-close-1'
const ATTEMPT_ID = 'attempt:sage.command-1'
const REQUEST_ID = 'req-sage.command-1'

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function seededPaths() {
  const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-command-close-'))
  const root = join(container, 'Sage')
  const home = join(container, 'home')
  await mkdir(home, { mode: 0o700 })
  await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
  cleanups.push(() => rm(container, { recursive: true, force: true }))
  const paths = resolveSagePaths({ home, root, platform: process.platform })
  const store = openBusinessMatterEventStore({
    sagePaths: paths, maxStreamEvents: 32, maxPayloadBytes: 64 * 1024, busyTimeoutMs: 75,
    clock: () => '2026-11-30T00:00:00.000Z',
  })
  cleanups.push(() => store.close())
  const matter = startAttempt(enterEvidence(createBusinessMatter({
    matterId: MATTER_ID,
    eventId: `${MATTER_ID}:created`,
    occurredAt: '2026-11-30T10:00:00Z',
    goal: 'Switch the permission preset.',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  }), {
    eventId: `${MATTER_ID}:revision-1`,
    occurredAt: '2026-11-30T10:01:00Z',
    revisionId: 'revision:1',
    changeReason: 'x', scope: 'x', permissionBoundary: 'x', dataDestination: 'x',
    evidence: [{ evidenceId: 'e1', source: 'user-selection', observedAt: '2026-11-30T10:00:30Z', status: 'supported' }],
    unknowns: [], options: [], dependencies: [], experienceRefs: [],
    actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
  }), {
    eventId: `${MATTER_ID}:attempt-1`,
    occurredAt: '2026-11-30T10:02:00Z',
    attemptId: ATTEMPT_ID,
    revisionId: 'revision:1',
    actionScopes: ['session.prompt'],
    decisionIds: [],
    executionSnapshot: {
      provider: { identity: 'provider:local', version: '0.2.2-rc.5', digest: 'sha256:x' },
      model: { identity: 'model:local', version: '0.2.2-rc.5', digest: 'sha256:x' },
      agent: { identity: 'agent:local', version: '0.2.2-rc.5', digest: 'sha256:x' },
      preset: { identity: 'preset:local', version: '0.2.2-rc.5', digest: 'sha256:x' },
      capabilities: [],
    },
    compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
    observedTurnEndEdge: null,
  })
  const seeded = store.append({
    matterId: MATTER_ID,
    expectedVersion: { kind: 'not-exists' },
    appendId: 'seed:command-close-1',
    events: encodeBusinessMatterEvents(matter).map((event) => ({
      matterId: event.matterId, eventId: event.eventId, eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion, occurredAt: event.occurredAt, payloadBytes: event.payloadBytes.slice(),
    })),
  })
  expect(seeded.kind).toBe('appended')
  const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
  cleanups.push(() => attempts.close())
  return attempts
}

const commandDone = (seq: number, commandId: string, kind: string) =>
  ({ type: 'event', event: { type: 'command/done', seq, data: { commandId, kind, text: 'ok' } } })

function stateOf(attempts: ReturnType<typeof createSessionPromptAttemptStore>) {
  const read = attempts.readMatter(MATTER_ID)
  if (read === undefined || 'denied' in read) throw new Error('matter unreadable')
  const projection = projectBusinessMatter(read.matter)
  return { active: projection.activeAttemptId, status: projection.attempts.find((item) => item.attemptId === ATTEMPT_ID)?.status }
}

function closer(attempts: ReturnType<typeof createSessionPromptAttemptStore>, options: {
  readonly paired?: string
  readonly records?: readonly unknown[]
  readonly persisted?: 'success' | 'error' | undefined
} = {}) {
  const seen: Array<{ seq: number, commandId: string }> = []
  const close = createSessionCommandClose({
    attempts,
    now: () => '2026-11-30T10:03:00.000Z',
    commandOf: (requestId) => (requestId === REQUEST_ID ? options.paired : undefined),
    readLatestPage: async () => ({ sessionId: 'session:bound', records: options.records ?? [commandDone(7, 'cmd-1', 'success')] }),
    readPersistedCommandDone: async ({ seq, commandId }) => {
      seen.push({ seq, commandId })
      return options.persisted
    },
  })
  return { close, seen }
}

describe('the command closure runner (ADR-0576)', () => {
  it('closes the paired attempt as succeeded only after storage holds the same command/done', async () => {
    const attempts = await seededPaths()
    const { close, seen } = closer(attempts, { paired: 'cmd-1', persisted: 'success' })
    expect(await close({ matterRef: MATTER_ID })).toBe(true)
    expect(seen).toEqual([{ seq: 7, commandId: 'cmd-1' }])
    expect(stateOf(attempts)).toEqual({ active: undefined, status: 'succeeded' })
    // Idempotent: a second run has no active attempt left and writes nothing.
    expect(await close({ matterRef: MATTER_ID })).toBe(false)
  })

  it('closes an errored command as a runtime failure', async () => {
    const attempts = await seededPaths()
    const { close } = closer(attempts, { paired: 'cmd-1', records: [commandDone(9, 'cmd-1', 'error')], persisted: 'error' })
    expect(await close({ matterRef: MATTER_ID })).toBe(true)
    expect(stateOf(attempts)).toEqual({ active: undefined, status: 'failed' })
  })

  it('leaves the attempt open without a pairing, without the record, before storage holds it, or on a kind mismatch', async () => {
    const attempts = await seededPaths()
    expect(await closer(attempts, { persisted: 'success' }).close({ matterRef: MATTER_ID })).toBe(false)
    expect(await closer(attempts, { paired: 'cmd-1', records: [commandDone(7, 'cmd-other', 'success')], persisted: 'success' }).close({ matterRef: MATTER_ID })).toBe(false)
    expect(await closer(attempts, { paired: 'cmd-1', persisted: undefined }).close({ matterRef: MATTER_ID })).toBe(false)
    expect(await closer(attempts, { paired: 'cmd-1', persisted: 'error' }).close({ matterRef: MATTER_ID })).toBe(false)
    expect(stateOf(attempts)).toEqual({ active: ATTEMPT_ID, status: 'running' })
  })

  it('unblocks the next send through the send-path reconcile', async () => {
    const attempts = await seededPaths()
    const { close } = closer(attempts, { paired: 'cmd-1', persisted: 'success' })
    const turnClose = async () => { throw new Error('no turn ever ended') }
    const reconcile = createSessionSendReconcile({
      attempts,
      readChannel: async () => ({ state: 'read', execution: 'idle', lastTurnEnd: null, lastTurnEndEdge: null }),
      close: turnClose,
      closeCommand: close,
    })
    await reconcile({ matterRef: MATTER_ID })
    expect(stateOf(attempts)).toEqual({ active: undefined, status: 'succeeded' })
  })
})

describe('idle first send with a runtime context notice (ADR-0576)', () => {
  const status = (positions: readonly ('queued' | 'steering' | 'context')[]) => ({
    state: 'read' as const, execution: 'idle' as const, paused: false, pending: [], code: null,
    queue: { state: 'read' as const, occurrences: positions.map((position, index) => ({ queueItemId: `q${index}`, position, requestId: null, preview: '' })) },
  })

  it('admits a send while only context notices wait, and still refuses queued or steering inputs', async () => {
    const { isIdleFirstSend } = await import('../src/main/session/session-prompt-dispatch.js')
    expect(isIdleFirstSend(status([]))).toBe(true)
    expect(isIdleFirstSend(status(['context']))).toBe(true)
    expect(isIdleFirstSend(status(['context', 'queued']))).toBe(false)
    expect(isIdleFirstSend(status(['steering']))).toBe(false)
  })
})
