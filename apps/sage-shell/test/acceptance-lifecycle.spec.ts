import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import {
  createAcceptanceStore,
  type AcceptanceReceiptContext,
} from '../src/main/matter/acceptance-store.js'
import { createAcceptanceWiring } from '../src/main/matter/acceptance-wiring.js'
import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { createMatterLifecycleEvents, type MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'
import {
  createBusinessMatter, enterEvidence, projectBusinessMatter, recordArtifact, startAttempt,
  type BusinessMatterProjection,
} from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const cleanups = useCleanupStack()
const ACTOR = { kind: 'human' as const, roleRef: 'role:owner' }
const DECISION = { matterRef: 'matter:1', outcome: 'accepted' as const, reason: 'Checklist met.', artifactVersion: 'version:1', lock: true }
const CONTEXT: AcceptanceReceiptContext = {
  matterRef: 'matter:1', revisionId: 'revision:1', actor: ACTOR,
  artifactVersion: 'version:1', artifactId: 'artifact:1', attemptId: 'attempt:1',
  digest: 'sha256:artifact', evidenceRefs: ['evidence:review'],
}
const COMMAND = {
  type: 'receipt-recorded' as const,
  input: {
    eventId: 'acceptance:receipt:acceptance-1', occurredAt: '2026-12-22T00:00:00.000Z',
    receiptId: 'acceptance-receipt-acceptance-1', artifactId: 'artifact:1', verdict: 'accepted' as const,
    actor: ACTOR, reason: 'Checklist met.', evidenceRefs: ['evidence:review'],
  },
}

function projection(overrides: Partial<BusinessMatterProjection> = {}): BusinessMatterProjection {
  return {
    matterId: 'matter:1', creationEventId: 'event:create', goal: 'Ship the artifact.', responsibleParty: ACTOR,
    stage: 'artifact-receipt', conclusion: undefined, outcome: 'none', currentRevisionId: 'revision:1',
    activeAttemptId: undefined, pendingClarification: undefined, revisions: [{
      revisionId: 'revision:1', predecessorRevisionId: undefined, createdByEventId: 'event:create',
      matterCreatedByEventId: 'event:create', changeReason: 'First revision.', scope: 'Ship.',
      permissionBoundary: 'Local.', dataDestination: 'Local.', evidence: [], unknowns: [], options: [],
      dependencies: [], experienceRefs: [], actionPolicies: [],
    }], decisions: [], sessionOps: [], attempts: [], artifacts: [{
      artifactId: 'artifact:1', revisionId: 'revision:1', attemptId: 'attempt:1', kind: 'report',
      locator: 'artifact:report', digest: 'sha256:artifact', recordedAt: '2026-12-21T23:00:00.000Z',
    }], receipts: [], outcomeReviews: [],
    ...overrides,
  }
}

async function harness(record: MatterLifecycleEvents['record'] = () => ({ kind: 'appended', state: projection() }), current: MatterLifecycleEvents['current'] = () => projection()) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-acceptance-lifecycle-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const lifecycle = { current: vi.fn(current), record: vi.fn(record) }
  const store = createAcceptanceStore({
    file: join(dir, 'decisions.v1'), now: () => '2026-12-22T00:00:00.000Z', nextId: () => '1',
    randomKey: () => randomBytes(32), lifecycle,
  })
  return { store, lifecycle, dir, file: join(dir, 'decisions.v1') }
}

describe('the explicit canonical acceptance boundary', () => {
  it('keeps the legacy local-only decision when no trusted context is supplied', async () => {
    const { store, lifecycle } = await harness()
    const result = store.decide(DECISION)
    expect(result.state).toBe('saved')
    if (result.state === 'saved') expect(Object.keys(result).sort()).toEqual(['decision', 'lock', 'state'])
    expect(lifecycle.current).not.toHaveBeenCalled()
    expect(lifecycle.record).not.toHaveBeenCalled()
  })

  it('requires explicit evidence and an exact canonical artifact, attempt and responsible actor binding', async () => {
    const invalidContexts: readonly (readonly [AcceptanceReceiptContext, Partial<BusinessMatterProjection>])[] = [
      [{ ...CONTEXT, evidenceRefs: [] }, {}],
      [{ ...CONTEXT, evidenceRefs: ['same', 'same'] }, {}],
      [{ ...CONTEXT, evidenceRefs: ['  '] }, {}],
      [{ ...CONTEXT, artifactId: 'artifact:2' }, {}],
      [{ ...CONTEXT, attemptId: 'attempt:2' }, {}],
      [{ ...CONTEXT, digest: 'sha256:other' }, {}],
      [{ ...CONTEXT, actor: { kind: 'human', roleRef: 'role:another' } }, {}],
      [{ ...CONTEXT, artifactVersion: 'version:2' }, {}],
      [CONTEXT, { currentRevisionId: 'revision:2' }],
      [CONTEXT, { stage: 'running' }],
      [CONTEXT, { matterId: 'matter:2' }],
    ]
    for (const [context, state] of invalidContexts) {
      const { store, lifecycle } = await harness(() => ({ kind: 'appended', state: projection() }), () => projection(state))
      const result = store.decide(DECISION, context)
      expect(result.state).toBe('saved')
      if (result.state === 'saved') expect(result.receipt).toEqual({ kind: 'blocked' })
      expect(lifecycle.record).not.toHaveBeenCalled()
    }
    const legacy = await harness()
    const result = legacy.store.decide({ ...DECISION, reason: '' }, CONTEXT)
    if (result.state === 'saved') expect(result.receipt).toEqual({ kind: 'blocked' })
    expect(legacy.lifecycle.record).not.toHaveBeenCalled()
    const unknown = await harness(() => ({ kind: 'appended', state: projection() }), () => undefined)
    expect(unknown.store.decide(DECISION, CONTEXT)).toMatchObject({ state: 'saved', receipt: { kind: 'pending' } })
    expect(unknown.lifecycle.record).not.toHaveBeenCalled()
  })

  it.each([['not-found', 'blocked'], ['pending', 'pending']] as const)(
    'uses inspection to distinguish %s as %s', async (inspection, expected) => {
      const dir = await mkdtemp(join(tmpdir(), 'sage-acceptance-inspect-'))
      cleanups.push(() => rm(dir, { recursive: true, force: true }))
      const lifecycle = {
        inspect: vi.fn(() => ({ kind: inspection })),
        current: vi.fn(() => undefined),
        record: vi.fn(),
      }
      const store = createAcceptanceStore({ file: join(dir, 'decisions.v1'), now: () => '2026-12-22T00:00:00.000Z', nextId: () => '1', randomKey: () => randomBytes(32), lifecycle })
      expect(store.decide(DECISION, CONTEXT)).toMatchObject({ state: 'saved', receipt: { kind: expected } })
      expect(lifecycle.inspect).toHaveBeenCalledWith('matter:1')
      expect(lifecycle.current).not.toHaveBeenCalled()
      expect(lifecycle.record).not.toHaveBeenCalled()
    },
  )

  it('blocks malformed trusted context without throwing after saving the local decision', async () => {
    for (const invalid of [null, { ...CONTEXT, actor: null }, { ...CONTEXT, evidenceRefs: null }, { ...CONTEXT, evidenceRefs: [123] }]) {
      const { store, lifecycle } = await harness()
      expect(store.decide(DECISION, invalid as unknown as AcceptanceReceiptContext)).toMatchObject({ state: 'saved', receipt: { kind: 'blocked' } })
      expect(lifecycle.record).not.toHaveBeenCalled()
    }
  })

  it('uses the saved business time and the old revision, and never puts a path in the event id', async () => {
    const { store, lifecycle } = await harness()
    const result = store.decide(DECISION, CONTEXT)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind: 'appended' } })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', COMMAND)
    expect(JSON.stringify(lifecycle.record.mock.calls)).not.toContain('/')
    expect(lifecycle.record.mock.calls[0]?.[2]).toEqual(COMMAND)
  })

  it.each(['blocked', 'pending'] as const)('returns a saved local decision, not canonical success, for %s', async (kind) => {
    const { store, lifecycle } = await harness(() => ({ kind }))
    const result = store.decide(DECISION, CONTEXT)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind } })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', COMMAND)
  })

  it('maps record errors to pending and supports the original persisted command for an explicit retry', async () => {
    const { store, lifecycle } = await harness(() => { throw new Error('write may be uncertain') })
    const result = store.decide(DECISION, CONTEXT)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind: 'pending' } })
    lifecycle.record.mockImplementation(() => ({ kind: 'replayed', state: projection() }))
    expect(store.acceptanceRecordReceipt('acceptance-1', CONTEXT)).toEqual({ kind: 'replayed', state: projection() })
    expect(lifecycle.record).toHaveBeenNthCalledWith(2, 'matter:1', 'revision:1', COMMAND)
    expect(store.acceptanceRecordReceipt('missing', CONTEXT)).toEqual({ kind: 'blocked' })
    expect(store.acceptanceRecordReceipt('acceptance-1', { ...CONTEXT, matterRef: 'matter:2' })).toEqual({ kind: 'blocked' })
  })

  it('maps returned to rejected and does not manufacture the business outcome', async () => {
    const { store, lifecycle } = await harness()
    const result = store.decide({ ...DECISION, outcome: 'returned', reason: 'Needs changes.', lock: false }, CONTEXT)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind: 'appended' } })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', {
      type: 'receipt-recorded',
      input: { ...COMMAND.input, verdict: 'rejected', reason: 'Needs changes.' },
    })
    expect(lifecycle.record).toHaveBeenCalledTimes(1)
  })

  it('permits a precise committed receipt replay after a later revision', async () => {
    const prior = {
      receiptId: COMMAND.input.receiptId, revisionId: 'revision:1', artifactId: 'artifact:1', verdict: 'accepted' as const,
      actor: ACTOR, reason: DECISION.reason, evidenceRefs: CONTEXT.evidenceRefs, recordedAt: COMMAND.input.occurredAt,
    }
    const { store, lifecycle } = await harness(() => ({ kind: 'replayed', state: projection() }),
      () => projection({ currentRevisionId: 'revision:2', stage: 'evidence', receipts: [prior] }))
    expect(store.decide(DECISION, CONTEXT)).toMatchObject({ receipt: { kind: 'replayed' } })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', COMMAND)
  })

  it('never records a receipt when the local persistence fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-acceptance-write-failure-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'decisions.v1')
    await mkdir(file, { recursive: true })
    const lifecycle = { current: vi.fn(() => projection()), record: vi.fn() }
    const store = createAcceptanceStore({ file, now: () => '2026-12-22T00:00:00.000Z', nextId: () => '1', randomKey: () => randomBytes(32), lifecycle })
    expect(store.decide(DECISION, CONTEXT).state).toBe('unavailable')
    expect(lifecycle.record).not.toHaveBeenCalled()
  })
})

describe('the independent outcome review entry', () => {
  const INPUT = {
    eventId: 'outcome:review:1', occurredAt: '2026-12-22T00:00:00.000Z', verdict: 'met' as const,
    reviewer: ACTOR, goalStatement: 'Increase margin.', targetValue: '15%', observedValue: '16%',
    attribution: 'controlled-comparison' as const,
    evidence: [{ evidenceId: 'evidence:margin', source: 'margin-report', observedAt: '2026-12-22T00:00:00.000Z', status: 'supported' as const }],
  }

  it('forwards the complete real review without deriving it from acceptance', async () => {
    const { store, lifecycle } = await harness()
    const result = store.recordOutcomeReview('matter:1', 'revision:1', INPUT)
    expect(result).toMatchObject({ kind: 'appended' })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', { type: 'matter-outcome-reviewed', input: INPUT })
    expect(lifecycle.record).not.toHaveBeenCalledWith('matter:1', 'revision:1', expect.objectContaining({ type: 'receipt-recorded' }))
  })

  it('requires explicit evidence before forwarding a review', async () => {
    const { store, lifecycle } = await harness()
    expect(store.recordOutcomeReview('matter:1', 'revision:1', { ...INPUT, evidence: [] })).toEqual({ kind: 'blocked' })
    expect(lifecycle.record).not.toHaveBeenCalled()
  })

  it('reports unavailable without lifecycle and does not hide a pending review result', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-acceptance-no-lifecycle-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const store = createAcceptanceStore({ file: join(dir, 'decisions.v1'), now: () => '2026-12-22T00:00:00.000Z', nextId: () => '1', randomKey: () => randomBytes(32) })
    expect(store.recordOutcomeReview('matter:1', 'revision:1', INPUT)).toEqual({ kind: 'unavailable' })
    const { store: pending } = await harness(() => ({ kind: 'pending' }))
    expect(pending.recordOutcomeReview('matter:1', 'revision:1', INPUT)).toEqual({ kind: 'pending' })
  })
})

describe('the production wiring injection seam', () => {
  it('retains the one-argument local-only call and exposes an optional lifecycle plus a trusted context seam', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-acceptance-wiring-'))
    cleanups.push(() => rm(root, { recursive: true, force: true }))
    const paths = { root } as Parameters<typeof createAcceptanceWiring>[0]
    const local = createAcceptanceWiring(paths)
    expect(local.acceptanceDecide({ ...DECISION, matterRef: 'matter:other' })).toMatchObject({ state: 'saved' })
    const lifecycle = { current: vi.fn(() => projection()), record: vi.fn(() => ({ kind: 'appended' as const, state: projection() })) }
    const wired = createAcceptanceWiring(paths, lifecycle)
    const context = { ...CONTEXT, artifactVersion: 'version:2' }
    const result = wired.acceptanceDecide({ ...DECISION, artifactVersion: 'version:2' }, context)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind: 'appended' } })
    expect(lifecycle.record).toHaveBeenCalledTimes(1)
  })
})


describe('durable receipt binding', () => {
  it('keeps the original evidence, artifact, and revision across a restart after pending before append', async () => {
    const { store, lifecycle, file } = await harness(() => ({ kind: 'pending' }))
    expect(store.decide(DECISION, CONTEXT)).toMatchObject({ state: 'saved', receipt: { kind: 'pending' } })
    const restarted = createAcceptanceStore({
      file, lifecycle, now: () => '2030-01-01T00:00:00.000Z', nextId: () => 'another', randomKey: () => randomBytes(32),
    })
    lifecycle.record.mockClear()
    lifecycle.current.mockReturnValue(projection({
      artifacts: [
        ...projection().artifacts,
        { ...projection().artifacts[0]!, artifactId: 'artifact:2', revisionId: 'revision:2', attemptId: 'attempt:2', digest: 'sha256:other' },
      ],
      currentRevisionId: 'revision:2',
    }))
    expect(restarted.acceptanceRecordReceipt('acceptance-1', { ...CONTEXT, evidenceRefs: ['evidence:other'] })).toEqual({ kind: 'blocked' })
    expect(restarted.acceptanceRecordReceipt('acceptance-1', { ...CONTEXT, artifactId: 'artifact:2', revisionId: 'revision:2', attemptId: 'attempt:2', digest: 'sha256:other' })).toEqual({ kind: 'blocked' })
    expect(lifecycle.record).not.toHaveBeenCalled()
    lifecycle.current.mockReturnValue(projection())
    lifecycle.record.mockReturnValue({ kind: 'appended', state: projection() })
    expect(restarted.acceptanceRecordReceipt('acceptance-1', CONTEXT)).toMatchObject({ kind: 'appended' })
    expect(lifecycle.record).toHaveBeenCalledWith('matter:1', 'revision:1', COMMAND)
  })

  it('does not add a binding to an older local-only or invalid-context decision', async () => {
    const local = await harness()
    expect(local.store.decide(DECISION)).toMatchObject({ state: 'saved' })
    const sealer = createDeviceSealer({ keyFile: join(local.dir, '.device-key'), directory: local.dir, randomKey: () => randomBytes(32) })
    const opened = sealer.open(await readFile(local.file)) as Record<string, unknown>
    delete opened.receiptBindings // A document produced by the original v1 writer.
    await writeFile(local.file, sealer.seal(opened))
    expect(local.store.snapshot()).toMatchObject({ state: 'read', decisions: [expect.anything()] })
    expect(local.store.acceptanceRecordReceipt('acceptance-1', CONTEXT)).toEqual({ kind: 'blocked' })
    expect(local.lifecycle.record).not.toHaveBeenCalled()
    const invalid = await harness()
    expect(invalid.store.decide(DECISION, { ...CONTEXT, evidenceRefs: [] })).toMatchObject({ state: 'saved', receipt: { kind: 'blocked' } })
    expect(invalid.store.acceptanceRecordReceipt('acceptance-1', CONTEXT)).toEqual({ kind: 'blocked' })
    expect(invalid.lifecycle.record).not.toHaveBeenCalled()
  })

  it('fails closed if a sealed binding is damaged rather than dropping it or replacing the ledger', async () => {
    const { store, lifecycle, dir, file } = await harness(() => ({ kind: 'pending' }))
    expect(store.decide(DECISION, CONTEXT)).toMatchObject({ state: 'saved' })
    const sealer = createDeviceSealer({ keyFile: join(dir, '.device-key'), directory: dir, randomKey: () => randomBytes(32) })
    const opened = sealer.open(await readFile(file)) as Record<string, unknown>
    expect(opened.receiptBindings).toEqual([expect.objectContaining({ decisionId: 'acceptance-1' })])
    const binding = (opened.receiptBindings as unknown[])[0]
    for (const receiptBindings of [null, [{ decisionId: 'acceptance-1', context: null }], [binding, binding], [{ decisionId: 'missing', context: CONTEXT }], [{ decisionId: 'acceptance-1', context: { ...CONTEXT, matterRef: 'wrong' } }]]) {
      await writeFile(file, sealer.seal({ ...opened, receiptBindings }))
      const before = await readFile(file)
      lifecycle.record.mockClear()
      expect(store.snapshot()).toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
      expect(store.acceptanceRecordReceipt('acceptance-1', CONTEXT)).toEqual({ kind: 'unavailable' })
      expect(store.decide({ ...DECISION, matterRef: 'matter:other' })).toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
      expect(await readFile(file)).toEqual(before)
      expect(lifecycle.record).not.toHaveBeenCalled()
    }
  })

  it('does not overwrite a readable ledger when a binding would exceed its size limit', async () => {
    const { store, lifecycle, file } = await harness()
    expect(store.decide({ ...DECISION, lock: false })).toMatchObject({ state: 'saved' })
    const nextStore = createAcceptanceStore({ file, lifecycle, now: () => '2026-12-22T00:00:00.000Z', nextId: () => '2', randomKey: () => randomBytes(32) })
    const before = await readFile(file)
    expect(nextStore.decide({ ...DECISION, matterRef: 'matter:other', lock: false }, {
      ...CONTEXT, matterRef: 'matter:other', digest: 'x'.repeat(300_000),
    })).toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
    expect(await readFile(file)).toEqual(before)
    expect(store.snapshot()).toMatchObject({ state: 'read', decisions: [expect.anything()] })
    expect(lifecycle.record).not.toHaveBeenCalled()
  })

  it('rejects duplicate decision IDs rather than corrupting an existing receipt binding', async () => {
    const { store, lifecycle, file } = await harness()
    expect(store.decide({ ...DECISION, lock: false }, CONTEXT)).toMatchObject({ state: 'saved' })
    const before = await readFile(file)
    expect(store.decide({ ...DECISION, matterRef: 'matter:other', lock: false })).toEqual({ state: 'refused', code: 'acceptance-invalid' })
    expect(await readFile(file)).toEqual(before)
    expect(store.snapshot()).toMatchObject({ state: 'read', decisions: [expect.anything()] })
    expect(lifecycle.record).toHaveBeenCalledTimes(1)
  })

  it('rejects outcome-review event IDs containing paths', async () => {
    const { store, lifecycle } = await harness()
    const input = {
      eventId: '/Users/alice/review', occurredAt: '2026-12-22T00:00:00.000Z', verdict: 'met' as const,
      reviewer: ACTOR, goalStatement: 'Increase margin.', targetValue: '15%', observedValue: '16%',
      attribution: 'controlled-comparison' as const,
      evidence: [{ evidenceId: 'evidence:margin', source: 'margin-report', observedAt: '2026-12-22T00:00:00.000Z', status: 'supported' as const }],
    }
    for (const eventId of ['/Users/alice/review', 'C:\\Users\\alice', 'bad id']) {
      expect(store.recordOutcomeReview('matter:1', 'revision:1', { ...input, eventId })).toEqual({ kind: 'blocked' })
    }
    expect(lifecycle.record).not.toHaveBeenCalled()
  })
})

describe('real SQLite acceptance and independent outcome review', () => {
  it('replays the persisted receipt after restart and records a separate review once', async () => {
    const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-acceptance-sqlite-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const home = join(container, 'home')
    const root = join(container, 'Sage')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const sagePaths = resolveSagePaths({ home, root, platform: process.platform })
    const open = () => openBusinessMatterEventStore({
      sagePaths, maxStreamEvents: 4096, maxPayloadBytes: 1024 * 1024,
      busyTimeoutMs: 2000, clock: () => '2026-12-22T00:00:00.000Z',
    })
    let db: ReturnType<typeof open> | undefined = open()
    cleanups.push(() => db?.close())
    const created = createBusinessMatter({
      matterId: 'matter:1', eventId: 'event:create', occurredAt: '2026-12-21T00:00:00.000Z',
      goal: 'Increase margin.', responsibleParty: ACTOR,
    })
    const revised = enterEvidence(created, {
      eventId: 'event:revision', occurredAt: '2026-12-21T00:01:00.000Z', revisionId: 'revision:1',
      changeReason: 'Initial plan.', scope: 'Prepare a plan.', permissionBoundary: 'Local only.', dataDestination: 'Local fixture.',
      evidence: [{ evidenceId: 'evidence:brief', source: 'fixture:brief', observedAt: '2026-12-21T00:01:00.000Z', status: 'supported' }],
      unknowns: [], options: [], dependencies: [], experienceRefs: [],
      actionPolicies: [{ actionScope: 'draft.prepare', effectClass: 'local-write', requiresDecision: false }],
    })
    const running = startAttempt(revised, {
      eventId: 'event:attempt', occurredAt: '2026-12-21T00:02:00.000Z', attemptId: 'attempt:1', revisionId: 'revision:1',
      actionScopes: ['draft.prepare'], decisionIds: [],
      executionSnapshot: {
        provider: { identity: 'provider:p', version: '1', digest: 'sha256:p' },
        model: { identity: 'model:m', version: '1', digest: 'sha256:m' },
        agent: { identity: 'agent:a', version: '1', digest: 'sha256:a' },
        preset: { identity: 'preset:p', version: '1', digest: 'sha256:preset' }, capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'matrix:1', reason: 'Fixture.' },
    })
    const artifact = recordArtifact(running, {
      eventId: 'event:artifact', occurredAt: '2026-12-21T00:03:00.000Z', artifactId: 'artifact:1', attemptId: 'attempt:1',
      kind: 'pricing-plan', locator: 'fixture:plan', digest: 'sha256:artifact',
    })
    const events = encodeBusinessMatterEvents(artifact).map(({ streamVersion: _, ...event }) => event)
    expect(db.append({ matterId: 'matter:1', expectedVersion: { kind: 'not-exists' }, appendId: 'fixture:seed', events })).toMatchObject({ kind: 'appended' })
    expect(projectBusinessMatter(artifact).stage).toBe('artifact-receipt')

    const lifecycle = createMatterLifecycleEvents(() => db)
    const wiring = createAcceptanceWiring(sagePaths, lifecycle)
    db.close()
    db = undefined
    const result = wiring.acceptanceDecide(DECISION, CONTEXT)
    expect(result).toMatchObject({ state: 'saved', receipt: { kind: 'pending' } })
    if (result.state !== 'saved') throw new Error('Expected local acceptance')
    db = open()
    const restarted = createAcceptanceWiring(sagePaths, createMatterLifecycleEvents(() => db))
    expect(restarted.acceptanceRecordReceipt(result.decision.decisionId, { ...CONTEXT, evidenceRefs: ['evidence:other'] })).toEqual({ kind: 'blocked' })
    expect(lifecycle.inspect('matter:1')).toMatchObject({ kind: 'loaded', state: { receipts: [] } })
    expect(restarted.acceptanceRecordReceipt(result.decision.decisionId, CONTEXT)).toMatchObject({ kind: 'appended' })
    expect(lifecycle.inspect('matter:1')).toMatchObject({ kind: 'loaded', state: { outcome: 'delivered-observing', receipts: [expect.anything()], outcomeReviews: [] } })
    expect(wiring.acceptance()).toMatchObject({ state: 'read', decisions: [expect.anything()], locks: [expect.anything()] })

    db.close()
    db = undefined
    expect(wiring.acceptanceRecordReceipt(result.decision.decisionId, CONTEXT)).toEqual({ kind: 'pending' })
    db = open()
    const reopened = createAcceptanceWiring(sagePaths, createMatterLifecycleEvents(() => db))
    expect(reopened.acceptanceRecordReceipt(result.decision.decisionId, CONTEXT)).toMatchObject({ kind: 'replayed' })
    const reviewOccurredAt = new Date(Date.now() + 60_000).toISOString()
    const review = {
      eventId: 'outcome:review:1', occurredAt: reviewOccurredAt, verdict: 'met' as const,
      reviewer: ACTOR, goalStatement: 'Increase margin.', targetValue: '15%', observedValue: '16%',
      attribution: 'controlled-comparison' as const,
      evidence: [{ evidenceId: 'evidence:margin', source: 'fixture:margin-report', observedAt: reviewOccurredAt, status: 'supported' as const }],
    }
    expect(reopened.recordOutcomeReview('matter:1', 'revision:1', review)).toMatchObject({ kind: 'appended' })
    expect(reopened.recordOutcomeReview('matter:1', 'revision:1', review)).toMatchObject({ kind: 'replayed' })
    db.close()
    db = open()
    const loaded = db.load('matter:1')
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('Expected persisted matter')
    expect(loaded.matter.events.filter(event => event.type === 'receipt-recorded')).toHaveLength(1)
    expect(loaded.matter.events.filter(event => event.type === 'matter-outcome-reviewed')).toHaveLength(1)
    expect(projectBusinessMatter(loaded.matter)).toMatchObject({ outcome: 'outcome-reviewed-met', receipts: [expect.anything()], outcomeReviews: [expect.anything()] })
    expect(reopened.acceptance()).toMatchObject({ state: 'read', decisions: [expect.anything()], locks: [expect.anything()] })
  })
})
