import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createBusinessMatter, enterEvidence, projectBusinessMatter } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { createMatterLifecycleEvents, type MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'
import { createPlans } from '../src/main/session/plans.js'
import {
  BUSINESS_MATTER_STORE_FILENAME,
  openBusinessMatterEventStore,
  type AppendRequest,
  type BusinessMatterAppendResult,
  type BusinessMatterEventStore,
} from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { useCleanupStack } from './support/test-cleanup.js'

const cleanups = useCleanupStack()
const matterId = 'matter:plan-sqlite'
const occurredAt = '2026-12-22T00:02:00Z'
const context = { requestId: 'request:plan-revision', occurredAt, changeReason: '调整工作步骤' }

function fixture() {
  const container = mkdtempSync(join(realpathSync(tmpdir()), 'sage-plan-sqlite-'))
  cleanups.push(() => rmSync(container, { recursive: true, force: true }))
  const root = join(container, 'Sage')
  const home = join(container, 'home')
  const storageRoot = join(root, 'data', 'business-matter')
  mkdirSync(home, { mode: 0o700 })
  mkdirSync(storageRoot, { mode: 0o700, recursive: true })
  const sagePaths = resolveSagePaths({ home, root, platform: process.platform })
  return {
    planPath: join(root, 'plans.json'),
    databasePath: join(storageRoot, BUSINESS_MATTER_STORE_FILENAME),
    open() {
      const store = openBusinessMatterEventStore({
        sagePaths, maxStreamEvents: 32, maxPayloadBytes: 64 * 1024,
        busyTimeoutMs: 25, clock: () => occurredAt,
      })
      cleanups.push(() => store.close())
      return store
    },
  }
}

function createPlanStore(filePath: string, lifecycle: MatterLifecycleEvents) {
  let nextId = 0
  const confirmations = createActionConfirmationStore({
    now: () => occurredAt, nextId: () => `confirmation:${++nextId}`,
  })
  return createPlans({
    filePath, lifecycle, now: () => occurredAt, nextId: () => `plan:${++nextId}`,
    premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
    confirmations: { store: confirmations, facts: () => ({ environmentRef: null }) },
  })
}

function counts(databasePath: string) {
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    const events = database.prepare('SELECT COUNT(*) AS count FROM business_matter_events WHERE matter_id = ?').get(matterId)
    const appends = database.prepare('SELECT COUNT(*) AS count FROM business_matter_appends WHERE matter_id = ?').get(matterId)
    return { events: events?.count, appends: appends?.count }
  } finally {
    database.close()
  }
}

describe('plan lifecycle with the SQLite event store', () => {
  it('replays a real post-COMMIT unknown after reopening without duplicating the revision', () => {
    const paths = fixture()
    const initial = enterEvidence(createBusinessMatter({
      matterId, eventId: 'matter:created', occurredAt: '2026-12-22T00:00:00Z',
      goal: '核对库存', responsibleParty: { kind: 'human', roleRef: 'owner' },
    }), {
      eventId: 'revision:event-1', occurredAt: '2026-12-22T00:01:00Z', revisionId: 'revision:1',
      changeReason: '初始依据', scope: '本机库存', permissionBoundary: '只读原表', dataDestination: '本机工作簿',
      evidence: [{ evidenceId: 'evidence:stock', source: '库存表', observedAt: '2026-12-22T00:00:30Z', status: 'supported' }],
      unknowns: [{ unknownId: 'unknown:stock', description: '未盘点库存' }],
      options: ['核对'], dependencies: [{ dependencyId: 'dependency:stock', status: 'ready' }],
      experienceRefs: [{ experienceId: 'experience:stock', sourceRevisionId: 'revision:old', sourceEventId: 'event:old', adoption: 'adapted' }],
      actionPolicies: [
        { actionScope: 'inventory.read', effectClass: 'local-read', requiresDecision: false },
        { actionScope: 'inventory.write', effectClass: 'local-write', requiresDecision: true },
      ],
    })
    const before = projectBusinessMatter(initial).revisions[0]!
    let store: BusinessMatterEventStore = paths.open()
    const initialEvents = encodeBusinessMatterEvents(initial).map(({ streamVersion: _, ...event }) => event)
    expect(store.append({ matterId, appendId: 'append:initial', expectedVersion: { kind: 'not-exists' }, events: initialEvents }))
      .toEqual({ kind: 'appended', firstVersion: 1, lastVersion: 2 })

    const requests: AppendRequest[] = []
    const results: BusinessMatterAppendResult[] = []
    const lifecycle = createMatterLifecycleEvents(() => ({
      load: (ref) => store.load(ref),
      append: (request) => {
        requests.push(request)
        const result = store.append(request)
        results.push(result)
        return result
      },
    }))
    const plans = createPlanStore(paths.planPath, lifecycle)
    const created = plans.create({ matterRef: matterId, title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    expect(plans.accept({ planId: created.planId }).state).toBe('ok')
    expect(plans.readActiveExecutionPlan(matterId)).not.toBeNull()

    const originalExec = DatabaseSync.prototype.exec
    let committed = 0
    DatabaseSync.prototype.exec = function (sql: string) {
      const result = originalExec.call(this, sql)
      if (sql === 'COMMIT') {
        committed += 1
        throw new Error('controlled post-COMMIT driver exception')
      }
      return result
    }
    try {
      expect(plans.updateWithLifecycle({
        planId: created.planId, title: '修订方案', steps: ['重排'], excludeMemoryForTurn: true, context,
      })).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    } finally {
      DatabaseSync.prototype.exec = originalExec
    }
    expect(committed).toBe(1)
    expect(results).toEqual([{ kind: 'commit-unknown' }])
    expect(() => store.load(matterId)).toThrow()
    expect(plans.readActiveExecutionPlan(matterId)).toBeNull()
    expect(plans.accept({ planId: created.planId })).toMatchObject({ state: 'refused', code: 'plan-lifecycle-pending' })
    expect(JSON.parse(readFileSync(paths.planPath, 'utf8'))).toMatchObject({
      lifecycleUpdates: [{ planId: created.planId, requestId: context.requestId, status: 'pending' }],
    })

    store.close()
    store = paths.open()
    const restarted = createPlanStore(paths.planPath, lifecycle)
    expect(restarted.readActiveExecutionPlan(matterId)).toBeNull()
    expect(restarted.prepareStep({ planId: created.planId, stepNo: 1 }))
      .toMatchObject({ state: 'refused', code: 'plan-lifecycle-pending' })
    const retry = restarted.retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId })
    expect(retry).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'replayed' } })
    expect(results).toEqual([
      { kind: 'commit-unknown' },
      { kind: 'replayed', firstVersion: 3, lastVersion: 3 },
    ])
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual(requests[0])

    const loaded = store.load(matterId)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('matter not loaded after replay')
    expect(loaded.version).toBe(3)
    expect(loaded.matter.events).toHaveLength(3)
    expect(new Set(loaded.matter.events.map((event) => event.eventId)).size).toBe(3)
    const projection = projectBusinessMatter(loaded.matter)
    expect(projection.revisions).toHaveLength(2)
    const revision = projection.revisions[1]!
    expect(projection.currentRevisionId).toBe(revision.revisionId)
    expect(revision).toMatchObject({
      predecessorRevisionId: before.revisionId, matterCreatedByEventId: before.matterCreatedByEventId,
      changeReason: context.changeReason, scope: before.scope, permissionBoundary: before.permissionBoundary,
      dataDestination: before.dataDestination, evidence: before.evidence, unknowns: before.unknowns,
      options: before.options, dependencies: before.dependencies, experienceRefs: before.experienceRefs,
      actionPolicies: before.actionPolicies,
    })
    expect(retry.lifecycle).toMatchObject({ kind: 'replayed', state: projection })
    expect(restarted.list().plans[0]).toMatchObject({
      title: '修订方案', steps: [{ title: '重排' }],
    })
    expect(JSON.parse(readFileSync(paths.planPath, 'utf8'))).toMatchObject({
      plans: [{ planId: created.planId, excludeMemoryForTurn: true }],
      lifecycleUpdates: [{ planId: created.planId, requestId: context.requestId, status: 'appended' }],
    })
    expect(counts(paths.databasePath)).toEqual({ events: 3, appends: 2 })
    expect(restarted.retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ lifecycle: { kind: 'replayed' } })
    expect(requests).toHaveLength(3)
    expect(requests[2]).toEqual(requests[0])
    expect(results[2]).toEqual({ kind: 'replayed', firstVersion: 3, lastVersion: 3 })
    expect(counts(paths.databasePath)).toEqual({ events: 3, appends: 2 })
  })
})
