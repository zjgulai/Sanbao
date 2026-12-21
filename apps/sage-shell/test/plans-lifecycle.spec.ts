import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createBusinessMatter, enterEvidence, projectBusinessMatter, type BusinessMatterProjection } from '../src/domain/business-matter.js'
import { createPlans } from '../src/main/session/plans.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })
const occurredAt = '2026-12-22T00:02:00Z'
const context = { requestId: 'request:revision-2', occurredAt, changeReason: '根据新的方案重排工作步骤' }
const original = enterEvidence(createBusinessMatter({
  matterId: 'matter:1', eventId: 'matter:created', occurredAt: '2026-12-22T00:00:00Z', goal: '核对库存',
  responsibleParty: { kind: 'human', roleRef: 'owner' },
}), {
  eventId: 'revision:event-1', occurredAt: '2026-12-22T00:01:00Z', revisionId: 'revision:1',
  changeReason: '真实初始依据', scope: '只做本机库存', permissionBoundary: '只读原表', dataDestination: '本机工作簿',
  evidence: [{ evidenceId: 'evidence:original', source: '库存表', observedAt: '2026-12-22T00:00:30Z', status: 'supported' }],
  unknowns: [], options: ['核对'], dependencies: [], experienceRefs: [],
  actionPolicies: [{ actionScope: 'inventory.read', effectClass: 'local-read', requiresDecision: false }],
})

function harness(filePath?: string, lifecycle?: MatterLifecycleEvents) {
  let tick = 0
  const confirmations = createActionConfirmationStore({ now: () => occurredAt, nextId: () => `confirmation:${++tick}` })
  return createPlans({
    ...(filePath === undefined ? {} : { filePath }),
    ...(lifecycle === undefined ? {} : { lifecycle }),
    now: () => occurredAt, nextId: () => `plan:${++tick}`,
    premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
    confirmations: { store: confirmations, facts: () => ({ environmentRef: null }) },
  })
}
function file() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'sage-plan-lifecycle-'))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  return join(root, 'plans.json')
}
function loadedPort() {
  const calls: Array<{ ref: string, before: string, command: MatterLifecycleCommand }> = []
  let result: 'pending' | 'appended' | 'replayed' | 'blocked' | 'throw' = 'pending'
  let inspection: 'loaded' | 'pending' | 'not-found' = 'loaded'
  let state: BusinessMatterProjection = projectBusinessMatter(original)
  const lifecycle: MatterLifecycleEvents = {
    inspect: () => inspection === 'loaded' ? { kind: 'loaded', state } : { kind: inspection },
    current: () => inspection === 'loaded' ? state : undefined,
    record: (ref, before, command) => {
      calls.push({ ref, before, command })
      if (result === 'throw') throw new Error('port unavailable')
      return result === 'appended' || result === 'replayed' ? { kind: result, state } : { kind: result }
    },
  }
  return { lifecycle, calls, setResult: (next: typeof result) => { result = next }, setInspection: (next: typeof inspection) => { inspection = next }, setState: (next: BusinessMatterProjection) => { state = next } }
}

describe('explicit plan revision lifecycle', () => {
  it('keeps real revision facts, policies and a stable path-free command across a pending retry and restart', () => {
    const path = file()
    const port = loadedPort()
    const plans = harness(path, port.lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    const request = { planId: created.planId, title: '修订方案', steps: ['重排'], context }
    const first = plans.updateWithLifecycle(request)
    expect(first).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    const stored = readFileSync(path, 'utf8')
    expect(stored).toContain('revision-entered')
    expect(stored).not.toContain(path)
    expect(port.calls).toHaveLength(1)
    const input = port.calls[0]!.command.input
    expect(port.calls[0]!.before).toBe('revision:1')
    expect(input).toMatchObject({
      changeReason: context.changeReason, scope: '只做本机库存', permissionBoundary: '只读原表',
      dataDestination: '本机工作簿', evidence: projectBusinessMatter(original).revisions[0]!.evidence,
      actionPolicies: projectBusinessMatter(original).revisions[0]!.actionPolicies,
    })
    const restarted = harness(path, port.lifecycle)
    expect(restarted.updateWithLifecycle(request)).toMatchObject({ lifecycle: { kind: 'pending' } })
    expect(port.calls[1]).toEqual(port.calls[0])
    port.setResult('appended')
    expect(restarted.retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ lifecycle: { kind: 'appended' } })
    expect(port.calls[2]).toEqual(port.calls[0])
    port.setResult('replayed')
    expect(restarted.updateWithLifecycle(request)).toMatchObject({ lifecycle: { kind: 'replayed', state: projectBusinessMatter(original) } })
    expect(port.calls[3]).toEqual(port.calls[0])
    expect(port.calls).toHaveLength(4)
    expect(restarted.list().plans[0]).toMatchObject({ title: '修订方案', steps: [{ title: '重排' }] })
  })

  it('does not mutate when inspect is unavailable or an initial local JSON write fails', () => {
    const path = file()
    const port = loadedPort()
    const plans = harness(path, port.lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    const request = { planId: created.planId, title: '修订方案', steps: ['重排'], context }
    port.setInspection('pending')
    expect(plans.updateWithLifecycle(request)).toMatchObject({ outcome: { state: 'refused' }, lifecycle: { kind: 'not-attempted' } })
    port.setInspection('loaded')
    const unwritable = harness('/dev/null/plans.json', port.lifecycle)
    const other = unwritable.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    expect(other.state).toBe('refused')
    expect(plans.list().plans[0]?.title).toBe('原方案')
    expect(port.calls).toHaveLength(0)
  })

  it('preserves the pending command through unrelated legacy writes and blocks a second revision on the same matter', () => {
    const path = file()
    const port = loadedPort()
    const plans = harness(path, port.lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    plans.updateWithLifecycle({ planId: created.planId, title: '第一修订', steps: ['一步'], context })
    expect(plans.updateWithLifecycle({ planId: created.planId, title: '第二修订', steps: ['二步'], context: { ...context, requestId: 'request:revision-3' } }))
      .toMatchObject({ outcome: { state: 'refused' }, lifecycle: { kind: 'not-attempted' } })
    const unrelated = plans.create({ matterRef: 'matter:other', title: '其它', steps: ['核对'] })
    expect(unrelated.state).toBe('ok')
    expect(readFileSync(path, 'utf8')).toContain(context.requestId)
    expect(port.calls).toHaveLength(1)
  })

  it('retains pending after port errors and missing ports, and never auto-retries blocked', () => {
    const path = file()
    const port = loadedPort()
    const plans = harness(path, port.lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    const request = { planId: created.planId, title: '修订方案', steps: ['重排'], context }
    port.setResult('throw')
    expect(plans.updateWithLifecycle(request)).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    const withoutPort = harness(path)
    expect(withoutPort.retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    port.setResult('blocked')
    const restarted = harness(path, port.lifecycle)
    expect(restarted.retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'blocked' } })
    const calls = port.calls.length
    port.setResult('appended')
    expect(harness(path, port.lifecycle).retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'blocked' } })
    expect(port.calls).toHaveLength(calls)
  })

  it('keeps the durable pending entry when the completion marker write fails', () => {
    const path = file()
    const port = loadedPort()
    const originalRecord = port.lifecycle.record
    const backup = `${path}.pending`
    let failMarker = true
    const lifecycle: MatterLifecycleEvents = {
      ...port.lifecycle,
      record: (ref, before, command) => {
        const result = originalRecord(ref, before, command)
        if (failMarker) {
          renameSync(path, backup)
          mkdirSync(path)
        }
        return result
      },
    }
    port.setResult('appended')
    const plans = harness(path, lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    expect(plans.updateWithLifecycle({ planId: created.planId, title: '修订方案', steps: ['重排'], context }))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    expect(JSON.parse(readFileSync(backup, 'utf8')).lifecycleUpdates[0].status).toBe('pending')
    rmSync(path, { recursive: true })
    renameSync(backup, path)
    failMarker = false
    port.setResult('replayed')
    expect(harness(path, lifecycle).retryUpdateLifecycle({ planId: created.planId, requestId: context.requestId }))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'replayed' } })
    expect(JSON.parse(readFileSync(path, 'utf8')).lifecycleUpdates[0].status).toBe('appended')
  })

  it('rejects an unrelated projection and missing runtime context before local mutation', () => {
    const path = file()
    const port = loadedPort()
    const plans = harness(path, port.lifecycle)
    const created = plans.create({ matterRef: 'matter:1', title: '原方案', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    const request = { planId: created.planId, title: '修订方案', steps: ['重排'], context }
    expect(plans.updateWithLifecycle({ ...request, context: undefined } as unknown as typeof request))
      .toMatchObject({ outcome: { state: 'refused', code: 'plan-lifecycle-context-invalid' } })
    port.setState({ ...projectBusinessMatter(original), matterId: 'matter:other' })
    expect(plans.updateWithLifecycle(request)).toMatchObject({ outcome: { state: 'refused', code: 'plan-revision-not-ready' } })
    expect(plans.list().plans[0]?.title).toBe('原方案')
    expect(port.calls).toHaveLength(0)
  })

  it('leaves the old update path unchanged with no lifecycle dependency or context', () => {
    const plans = harness()
    const created = plans.create({ matterRef: 'legacy:1', title: '旧标题', steps: ['核对'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    expect(plans.update({ planId: created.planId, title: '新标题', steps: ['保存'] })).toMatchObject({ state: 'ok' })
    expect(plans.list().plans[0]?.title).toBe('新标题')
  })
})
