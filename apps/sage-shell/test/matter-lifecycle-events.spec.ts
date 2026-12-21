import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { startAttempt, failAttempt } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { createMatterCustody } from '../src/main/matter/matter-custody.js'
import { createMatterRehydratePort } from '../src/main/matter/matter-rehydrate-port.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const cleanups: Array<() => void> = []
afterEach(() => { for (const close of cleanups.splice(0).reverse()) close() })

const occurredAt = '2026-12-22T00:00:00Z'
const clock = () => occurredAt
const actor = { kind: 'human', roleRef: '负责人甲' } as const
const revisionId = 'revision:2'
const actionScope = 'excel.write'
const revision = {
  type: 'revision-entered',
  input: {
    eventId: 'plan:2', occurredAt, revisionId, changeReason: '修订工作表交付计划',
    scope: '在本机写回表格', permissionBoundary: '只允许指定工作簿', dataDestination: '本机工作区',
    evidence: [{ evidenceId: 'workbook-review', source: 'diff', observedAt: occurredAt, status: 'supported' }],
    unknowns: [], options: ['写回', '取消'], dependencies: [], experienceRefs: [],
    actionPolicies: [{ actionScope, effectClass: 'local-write', requiresDecision: true }],
  },
} as const

function createStream(correlation = 'flow') {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'sage-lifecycle-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  const home = join(dir, 'home')
  const root = join(dir, 'Sage')
  mkdirSync(home, { mode: 0o700 })
  mkdirSync(root, { mode: 0o700 })
  const sagePaths = resolveSagePaths({ home, platform: 'darwin', root })
  const matterRef = `matter:${correlation}`
  const custody = createMatterCustody({ sagePaths, clock })
  cleanups.push(() => custody.close())
  expect(custody.createMatter({ correlation, intent: {
    matterId: `draft:${correlation}`, revisionId: 'draft-revision:1', actionType: 'create-matter',
    actionScope: 'revision', origin: 'renderer-action',
    payload: { goal: '核对库存', deliverable: '库存表', responsibleParty: actor.roleRef },
  } })).toEqual({ receiptRef: matterRef })
  const port = createMatterRehydratePort({ sagePaths, clock })
  cleanups.push(() => port.close())
  return { sagePaths, custody, port, lifecycle: port.lifecycle, matterRef }
}

it('distinguishes an absent matter from an unavailable event store', () => {
  const { lifecycle, matterRef, port } = createStream('inspect')
  expect(lifecycle.inspect(matterRef)).toMatchObject({ kind: 'loaded', state: { matterId: matterRef } })
  expect(lifecycle.inspect('matter:missing')).toEqual({ kind: 'not-found' })
  port.close()
  expect(lifecycle.inspect(matterRef)).toEqual({ kind: 'pending' })
  expect(lifecycle.inspect('matter:missing')).toEqual({ kind: 'pending' })
})

it('replays only the exact same append, even after a revision changed or SQLite reopened', () => {
  const { lifecycle, matterRef, port, sagePaths } = createStream()
  expect(lifecycle.record(matterRef, 'revision:1', revision)).toMatchObject({ kind: 'appended', state: { currentRevisionId: revisionId } })
  expect(lifecycle.record(matterRef, 'revision:1', { ...revision, input: { ...revision.input, eventId: 'other' } })).toEqual({ kind: 'blocked' })
  expect(lifecycle.record(matterRef, 'revision:1', { ...revision, input: { ...revision.input, scope: 'other' } })).toEqual({ kind: 'blocked' })
  port.close()
  expect(lifecycle.record(matterRef, 'revision:1', revision)).toEqual({ kind: 'pending' })
  const reopened = createMatterRehydratePort({ sagePaths, clock })
  cleanups.push(() => reopened.close())
  expect(reopened.lifecycle.record(matterRef, 'revision:1', revision)).toMatchObject({ kind: 'replayed' })
  expect(reopened.lifecycle.current(matterRef)?.revisions).toHaveLength(2)
})

it('stops only a failed revision through an explicit custody command and replays it exactly', () => {
  const { sagePaths, custody, lifecycle, matterRef } = createStream('stop')
  const stop = { matterRef, revisionId, eventId: 'stop:1', occurredAt, reason: '操作者明确停止失败事项' }
  expect(custody.stopMatter(stop)).toEqual({ kind: 'blocked' })
  expect(lifecycle.record(matterRef, 'revision:1', revision)).toMatchObject({ kind: 'appended' })
  expect(custody.stopMatter(stop)).toEqual({ kind: 'blocked' })
  expect(lifecycle.record(matterRef, revisionId, { type: 'clarification-requested', input: {
    eventId: 'clarify:1', occurredAt, revisionId, actionScope, reason: '请求确认写回',
  } })).toMatchObject({ kind: 'appended' })
  expect(lifecycle.record(matterRef, revisionId, { type: 'decision-recorded', input: {
    eventId: 'decision:event-1', occurredAt, decisionId: 'decision:1', revisionId,
    actionScope, outcome: 'approved', actor, reason: '批准本机写回', expiresAt: undefined,
  } })).toMatchObject({ kind: 'appended' })

  // This fixture seeds a failed attempt in SQLite. It does not claim a model or tool actually ran.
  const store = openBusinessMatterEventStore({ sagePaths, maxStreamEvents: 4096, maxPayloadBytes: 1024 * 1024, busyTimeoutMs: 2000, clock })
  cleanups.push(() => store.close())
  const loaded = store.load(matterRef)
  expect(loaded.kind).toBe('loaded')
  if (loaded.kind !== 'loaded') return
  const snapshot = {
    provider: { identity: 'provider:p', version: '1', digest: 'sha256:p' },
    model: { identity: 'model:m', version: '1', digest: 'sha256:m' },
    agent: { identity: 'agent:a', version: '1', digest: 'sha256:a' },
    preset: { identity: 'preset:p', version: '1', digest: 'sha256:preset' },
    capabilities: [],
  }
  const running = startAttempt(loaded.matter, {
    eventId: 'attempt:start', occurredAt, attemptId: 'attempt:1', revisionId,
    actionScopes: [actionScope], decisionIds: ['decision:1'], executionSnapshot: snapshot,
    compatibility: { outcome: 'equivalent', matrixId: 'matrix:1', reason: 'fixture' },
  })
  const failed = failAttempt(running, {
    eventId: 'attempt:fail', occurredAt, attemptId: 'attempt:1', source: 'tool', reason: 'fixture failure', impact: 'no artifact',
  })
  const events = encodeBusinessMatterEvents(failed).slice(loaded.version).map(({ streamVersion: _, ...event }) => event)
  expect(store.append({ matterId: matterRef, expectedVersion: { kind: 'exact', value: loaded.version }, appendId: 'fixture:failed-attempt', events })).toMatchObject({ kind: 'appended' })
  expect(custody.stopMatter({ ...stop, revisionId: 'revision:1' })).toEqual({ kind: 'blocked' })
  expect(custody.stopMatter(stop)).toMatchObject({ kind: 'appended', state: { conclusion: 'stopped' } })
  expect(custody.stopMatter(stop)).toMatchObject({ kind: 'replayed' })
  expect(custody.stopMatter({ ...stop, reason: '改写原因' })).toEqual({ kind: 'blocked' })
  const replayed = store.load(matterRef)
  expect(replayed.kind).toBe('loaded')
  if (replayed.kind === 'loaded') expect(replayed.matter.events.filter(event => event.type === 'matter-stopped')).toHaveLength(1)
})

it('reports an unknown commit as pending and reconciles the exact command without re-executing it', async () => {
  const { sagePaths, lifecycle, matterRef } = createStream('uncertain')
  const { createMatterLifecycleEvents } = await import('../src/main/matter/matter-lifecycle-events.js')
  const { openBusinessMatterEventStore } = await import('../src/persistence/business-matter-event-store.js')
  const store = openBusinessMatterEventStore({ sagePaths, maxStreamEvents: 4096, maxPayloadBytes: 1024 * 1024, busyTimeoutMs: 2000, clock })
  cleanups.push(() => store.close())
  let attempts = 0
  const unreliable = createMatterLifecycleEvents(() => ({
    load: store.load.bind(store),
    append: request => {
      attempts++
      const result = store.append(request)
      return attempts === 1 && result.kind === 'appended' ? { kind: 'commit-unknown' } : result
    },
  }))
  expect(unreliable.record(matterRef, 'revision:1', revision)).toEqual({ kind: 'pending' })
  expect(unreliable.record(matterRef, 'revision:1', revision)).toMatchObject({ kind: 'replayed' })
  expect(attempts).toBe(2)
  expect(lifecycle.current(matterRef)?.revisions).toHaveLength(2)
  const loaded = store.load(matterRef)
  expect(loaded.kind).toBe('loaded')
  if (loaded.kind === 'loaded') expect(loaded.matter.events.map(event => event.eventId).filter(id => id === 'plan:2')).toHaveLength(1)
})
