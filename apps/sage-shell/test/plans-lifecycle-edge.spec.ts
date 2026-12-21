import { chmodSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import {
  createBusinessMatter, enterEvidence, projectBusinessMatter,
  type BusinessMatterProjection, type RevisionSnapshot,
} from '../src/domain/business-matter.js'
import {
  createPlans, readActiveExecutionPlanFromFile, serializeAcceptedPlanForHostFromFile,
  type PlanLifecycleUpdateRequest,
} from '../src/main/session/plans.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })

const originalOccurredAt = '2026-12-22T00:00:00Z'
const enteredAt = '2026-12-22T00:01:00Z'
const observedAt = '2026-12-22T00:00:30Z'
const occurredAt = '2026-12-22T00:02:00Z'
const context = {
  requestId: 'request:edge-1',
  occurredAt,
  changeReason: '按新证据修订计划',
}
const baseMatter = enterEvidence(createBusinessMatter({
  matterId: 'matter:1', eventId: 'matter:created', occurredAt: originalOccurredAt,
  goal: '核对库存', responsibleParty: { kind: 'human', roleRef: 'owner' },
}), {
  eventId: 'revision:event-1', occurredAt: enteredAt, revisionId: 'revision:1',
  changeReason: '初始依据', scope: '只做本机库存', permissionBoundary: '只读原表',
  dataDestination: '本机工作簿',
  evidence: [{ evidenceId: 'evidence:original', source: '库存表', observedAt, status: 'supported' }],
  unknowns: [], options: ['核对'], dependencies: [], experienceRefs: [],
  actionPolicies: [{ actionScope: 'inventory.read', effectClass: 'local-read', requiresDecision: false }],
})
const baseState = projectBusinessMatter(baseMatter)

function makeFile() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'sage-plans-edge-'))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  return { root, path: join(root, 'plans.json') }
}

function harness(
  options: {
    path?: string
    lifecycle?: MatterLifecycleEvents
    executeStep?: Parameters<typeof createPlans>[0]['executeStep']
  } = {},
) {
  let tick = 0
  const confirmations = createActionConfirmationStore({
    now: () => occurredAt,
    nextId: () => `confirmation:${++tick}`,
  })
  const plans = createPlans({
    ...(options.path === undefined ? {} : { filePath: options.path }),
    ...(options.lifecycle === undefined ? {} : { lifecycle: options.lifecycle }),
    now: () => occurredAt,
    nextId: () => `plan:${++tick}`,
    premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
    confirmations: { store: confirmations, facts: () => ({ environmentRef: null }) },
    ...(options.executeStep === undefined ? {} : { executeStep: options.executeStep }),
  })
  return { plans, confirmations }
}

function createPlan(plans: ReturnType<typeof harness>['plans'], title = '原方案', steps: readonly string[] = ['核对']) {
  const created = plans.create({ matterRef: 'matter:1', title, steps })
  if (created.state !== 'ok') throw new Error(`plan create failed: ${created.code}`)
  return created.planId
}

function port(initial: {
  inspection?: 'loaded' | 'pending' | 'not-found'
  result?: 'pending' | 'appended' | 'replayed' | 'blocked'
  state?: BusinessMatterProjection
  recordError?: Error
  onRecord?: () => void
} = {}) {
  const calls: Array<{ ref: string, before: string, command: MatterLifecycleCommand }> = []
  let inspection = initial.inspection ?? 'loaded'
  let result = initial.result ?? 'pending'
  let state = initial.state ?? baseState
  let recordError = initial.recordError
  const lifecycle: MatterLifecycleEvents = {
    inspect: () => inspection === 'loaded' ? { kind: 'loaded', state } : { kind: inspection },
    current: () => inspection === 'loaded' ? state : undefined,
    record: (ref, before, command) => {
      calls.push({ ref, before, command })
      if (recordError !== undefined) throw recordError
      initial.onRecord?.()
      return result === 'appended' || result === 'replayed' ? { kind: result, state } : { kind: result }
    },
  }
  return {
    lifecycle,
    calls,
    setInspection: (next: typeof inspection) => { inspection = next },
    setResult: (next: typeof result) => { result = next },
    setState: (next: BusinessMatterProjection) => { state = next },
    setRecordError: (next: Error | undefined) => { recordError = next },
  }
}

function projectWith(overrides: {
  stage?: BusinessMatterProjection['stage']
  conclusion?: BusinessMatterProjection['conclusion']
  currentRevisionId?: string | undefined
  revisions?: readonly RevisionSnapshot[]
} = {}): BusinessMatterProjection {
  return { ...baseState, ...overrides }
}

function requestFor(planId: string, overrides: Partial<PlanLifecycleUpdateRequest> = {}): PlanLifecycleUpdateRequest {
  return {
    planId,
    title: '修订方案',
    steps: ['重排'],
    context,
    ...overrides,
  }
}

function readState(path: string) {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
}

function replaceLifecycleOnDisk(path: string, transform: (file: Record<string, unknown>) => unknown) {
  const original = readState(path)
  writeFileSync(path, JSON.stringify(transform(original), null, 2))
}

describe('plan storage compatibility', () => {
  const corrupt = { outcome: { state: 'refused', code: 'plan-store-corrupt' }, lifecycle: { kind: 'not-attempted' } }
  const damaged = [
    { label: 'JSON', bytes: Buffer.from('{"plans":[') },
    { label: 'UTF-8', bytes: Buffer.from([0x7b, 0x22, 0x80, 0x22, 0x3a, 0x31, 0x7d]) },
  ]

  function expectQuarantine(root: string, bytes: Buffer) {
    const files = readdirSync(root)
    expect(files).toEqual([expect.stringMatching(/^plans\.json\.corrupt-/u)])
    expect(readFileSync(join(root, files[0]!))).toEqual(bytes)
  }

  it.each(damaged)('legacy list and active file reads quarantine bad $label and return empty', ({ bytes }) => {
    const { root, path } = makeFile()
    writeFileSync(path, bytes)
    expect(harness({ path }).plans.list()).toEqual({ state: 'read', plans: [], lastStepRun: null })
    expectQuarantine(root, bytes)

    const active = makeFile()
    writeFileSync(active.path, bytes)
    expect(readActiveExecutionPlanFromFile(active.path, 'matter:1')).toBeNull()
    expectQuarantine(active.root, bytes)
  })

  it('legacy update quarantines bad JSON and permits subsequent legacy writes', () => {
    const { root, path } = makeFile()
    const bytes = Buffer.from('{')
    writeFileSync(path, bytes)
    const { plans } = harness({ path })
    expect(plans.update({ planId: 'missing', title: '修改', steps: ['核查'] }))
      .toEqual({ state: 'refused', code: 'plan-not-found' })
    expectQuarantine(root, bytes)
    const planId = createPlan(plans)
    expect(plans.update({ planId, title: '修改', steps: ['核查'] })).toMatchObject({ state: 'ok', planId })
    expect(harness({ path }).plans.list()).toMatchObject({ state: 'read', plans: [{ planId, title: '修改' }] })
    expect(readdirSync(root)).toHaveLength(2)
  })

  it.each(['null', '[]', '{}', '{"plans":false}'])('legacy reads invalid legacy shape %s as empty without quarantine', (json) => {
    const { root, path } = makeFile()
    writeFileSync(path, json)
    const { plans } = harness({ path })
    expect(plans.list()).toEqual({ state: 'read', plans: [], lastStepRun: null })
    expect(readActiveExecutionPlanFromFile(path, 'matter:1')).toBeNull()
    expect(readFileSync(path, 'utf8')).toBe(json)
    expect(readdirSync(root)).toEqual(['plans.json'])
    expect(plans.updateWithLifecycle(requestFor('missing'))).toEqual(corrupt)
  })

  it.each(damaged)('lifecycle refuses bad $label without moving or overwriting the original', ({ bytes }) => {
    const { root, path } = makeFile()
    writeFileSync(path, bytes)
    const p = port()
    const { plans } = harness({ path, lifecycle: p.lifecycle })
    expect(plans.updateWithLifecycle(requestFor('missing'))).toEqual(corrupt)
    expect(plans.retryUpdateLifecycle({ planId: 'missing', requestId: context.requestId })).toEqual(corrupt)
    expect(readFileSync(path)).toEqual(bytes)
    expect(readdirSync(root)).toEqual(['plans.json'])
    expect(p.calls).toHaveLength(0)
  })

  it('lifecycle keeps the original corruption refusal after legacy recovery and writes in the same instance', () => {
    const { root, path } = makeFile()
    const bytes = Buffer.from('{')
    writeFileSync(path, bytes)
    const p = port()
    const { plans } = harness({ path, lifecycle: p.lifecycle })
    expect(plans.retryUpdateLifecycle({ planId: 'missing', requestId: context.requestId })).toEqual(corrupt)
    expect(plans.readActiveExecutionPlan('matter:1')).toBeNull()
    expectQuarantine(root, bytes)
    const planId = createPlan(plans)
    const recovered = readFileSync(path)
    expect(plans.updateWithLifecycle(requestFor(planId))).toEqual(corrupt)
    expect(plans.retryUpdateLifecycle({ planId, requestId: context.requestId })).toEqual(corrupt)
    expect(readFileSync(path)).toEqual(recovered)
    expect(p.calls).toHaveLength(0)
  })

  it('lifecycle refuses malformed legacy rows even when a legacy list filters them out', () => {
    const { root, path } = makeFile()
    const planId = createPlan(harness({ path }).plans)
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { plans: unknown[] }
    parsed.plans.push(null, { planId: 'partial', matterRef: 'matter:1', steps: [] })
    const json = JSON.stringify(parsed)
    writeFileSync(path, json)
    const p = port()
    const { plans } = harness({ path, lifecycle: p.lifecycle })
    expect(plans.list()).toMatchObject({ state: 'read', plans: [{ planId }, { planId: 'partial' }] })
    expect(plans.updateWithLifecycle(requestFor(planId))).toEqual(corrupt)
    expect(plans.retryUpdateLifecycle({ planId, requestId: context.requestId })).toEqual(corrupt)
    expect(readFileSync(path, 'utf8')).toBe(json)
    expect(readdirSync(root)).toEqual(['plans.json'])
    expect(p.calls).toHaveLength(0)
  })
})

describe('plans lifecycle edge cases', () => {
  it('rejects reused requestId after restart when any request field changed, without rewriting state', () => {
    const { path } = makeFile()
    const firstPort = port()
    const plans = harness({ path, lifecycle: firstPort.lifecycle }).plans
    const planId = createPlan(plans)
    const baseRequest = requestFor(planId)
    expect(plans.updateWithLifecycle(baseRequest))
      .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    expect(firstPort.calls).toHaveLength(1)
    const storedBefore = readFileSync(path, 'utf8')
    const listedBefore = plans.list()

    const restartedPort = port({ result: 'appended' })
    const restarted = harness({ path, lifecycle: restartedPort.lifecycle }).plans
    const variants: Array<{ label: string, request: PlanLifecycleUpdateRequest }> = [
      { label: 'title', request: { ...baseRequest, title: '冲突标题' } },
      { label: 'steps', request: { ...baseRequest, steps: ['冲突步骤'] } },
      { label: 'excludeMemoryForTurn', request: { ...baseRequest, excludeMemoryForTurn: true } },
      { label: 'occurredAt', request: { ...baseRequest, context: { ...baseRequest.context, occurredAt: '2026-12-22T00:02:01Z' } } },
      { label: 'changeReason', request: { ...baseRequest, context: { ...baseRequest.context, changeReason: '冲突原因' } } },
    ]
    for (const { label, request } of variants) {
      expect(restarted.updateWithLifecycle(request), label).toEqual({
        outcome: { state: 'refused', code: 'plan-lifecycle-conflict' },
        lifecycle: { kind: 'not-attempted' },
      })
    }
    expect(restartedPort.calls).toHaveLength(0)
    expect(readFileSync(path, 'utf8')).toBe(storedBefore)
    expect(restarted.list()).toEqual(listedBefore)

    const original = restarted.updateWithLifecycle(baseRequest)
    expect(original).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'appended' } })
    expect(restartedPort.calls).toHaveLength(1)
  })

  it('fails closed on malformed persisted lifecycle rows and keeps the original file untouched', async () => {
    const cases: Array<{ label: string, lifecycleUpdates: unknown }> = [
      { label: 'non-array', lifecycleUpdates: { status: 'pending' } },
      { label: 'primitive-row', lifecycleUpdates: [null] },
      { label: 'missing-status', lifecycleUpdates: [{ planId: 'plan:1', matterRef: 'matter:1', requestId: 'request:bad' }] },
      { label: 'invalid-status', lifecycleUpdates: [{ planId: 'plan:1', matterRef: 'matter:1', requestId: 'request:bad', status: 'lost' }] },
    ]
    for (const { label, lifecycleUpdates } of cases) {
      const { root, path } = makeFile()
      const setup = harness({ path }).plans
      const planId = createPlan(setup)
      replaceLifecycleOnDisk(path, (file) => ({ ...file, lifecycleUpdates }))
      const original = readFileSync(path, 'utf8')
      const p = port()
      const restarted = harness({ path, lifecycle: p.lifecycle }).plans

      expect(restarted.list(), label).toMatchObject({ state: 'unavailable', plans: [] })
      expect(restarted.updateWithLifecycle(requestFor(planId)), label).toEqual({
        outcome: { state: 'refused', code: 'plan-store-corrupt' },
        lifecycle: { kind: 'not-attempted' },
      })
      expect(restarted.create({ matterRef: 'matter:1', title: '不应写入', steps: ['新步骤'] }), label)
        .toEqual({ state: 'refused', code: 'plan-store-corrupt' })
      expect(restarted.update({ planId, title: '不应写入', steps: ['新步骤'] }), label)
        .toEqual({ state: 'refused', code: 'plan-store-corrupt' })
      expect(restarted.accept({ planId }), label).toEqual({ state: 'refused', code: 'plan-store-corrupt' })
      expect(restarted.setExcludeMemoryForTurn({ planId, excludeMemoryForTurn: true }), label)
        .toEqual({ state: 'refused', code: 'plan-store-corrupt' })
      expect(restarted.prepareStep({ planId, stepNo: 1 }), label).toEqual({
        state: 'refused', planId, stepNo: 1, code: 'plan-store-corrupt',
      })
      expect(await restarted.executeStep({ planId, stepNo: 1 }), label)
        .toMatchObject({ state: 'refused', code: 'plan-store-corrupt' })
      expect(restarted.retryUpdateLifecycle({ planId, requestId: 'request:bad' }), label).toEqual({
        outcome: { state: 'refused', code: 'plan-store-corrupt' },
        lifecycle: { kind: 'not-attempted' },
      })
      expect(restarted.readActiveExecutionPlan('matter:1'), label).toBeNull()
      expect(readActiveExecutionPlanFromFile(path, 'matter:1'), label).toBeNull()
      expect(readFileSync(path, 'utf8'), label).toBe(original)
      expect(readdirSync(root), label).toEqual(['plans.json'])
      expect(p.calls, label).toHaveLength(0)
    }
  })

  it('rolls back in-memory revision and pending confirmation when the first local write fails', async () => {
    const { root, path } = makeFile()
    const p = port()
    const plans = harness({
      path, lifecycle: p.lifecycle,
      executeStep: async () => ({ receiptRef: 'step-receipt:1' }),
    }).plans
    const planId = createPlan(plans)
    expect(plans.accept({ planId })).toMatchObject({ state: 'ok' })
    const prepared = plans.prepareStep({ planId, stepNo: 1 })
    if (prepared.state !== 'prepared') throw new Error('expected prepared')
    const persistedBefore = readFileSync(path, 'utf8')
    const before = plans.list()
    const activeBefore = plans.readActiveExecutionPlan('matter:1')

    chmodSync(root, 0o500)
    cleanups.push(() => chmodSync(root, 0o700))
    const failed = plans.updateWithLifecycle(requestFor(planId, {
      excludeMemoryForTurn: true,
      steps: ['改写'],
    }))
    chmodSync(root, 0o700)

    expect(failed).toEqual({
      outcome: { state: 'refused', code: 'persistence-unavailable' },
      lifecycle: { kind: 'not-attempted' },
    })
    expect(plans.list()).toEqual(before)
    expect(plans.readActiveExecutionPlan('matter:1')).toEqual(activeBefore)
    expect(readFileSync(path, 'utf8')).toBe(persistedBefore)
    expect(p.calls).toHaveLength(0)
    expect(readdirSync(root)).toHaveLength(1)

    expect(await plans.executeStep({ planId, stepNo: 1, confirmationId: prepared.card.confirmationId }))
      .toMatchObject({ state: 'settled', receiptRef: 'step-receipt:1' })
  })

  it('keeps delivery pending in memory and on disk when the post-record status write fails', () => {
    const { root, path } = makeFile()
    const p = port({ result: 'appended', onRecord: () => chmodSync(root, 0o500) })
    const plans = harness({ path, lifecycle: p.lifecycle }).plans
    const planId = createPlan(plans)
    expect(plans.accept({ planId })).toMatchObject({ state: 'ok' })

    cleanups.push(() => chmodSync(root, 0o700))
    const failed = plans.updateWithLifecycle(requestFor(planId))
    chmodSync(root, 0o700)

    expect(failed).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    expect(p.calls).toHaveLength(1)
    expect(plans.readActiveExecutionPlan('matter:1')).toBeNull()
    expect(plans.accept({ planId })).toEqual({ state: 'refused', code: 'plan-lifecycle-pending' })
    expect(readFileSync(path, 'utf8')).toContain('"status": "pending"')
  })

  it.each(['pending', 'blocked'] as const)(
    'blocks old execution and file reads while a lifecycle update is %s, including after restart',
    async (status) => {
      const { path } = makeFile()
      let executed = 0
      const p = port()
      const plans = harness({
        path, lifecycle: p.lifecycle,
        executeStep: async () => { executed += 1; return { receiptRef: 'step-receipt:1' } },
      }).plans
      const planId = createPlan(plans)
      expect(plans.accept({ planId })).toMatchObject({ state: 'ok' })
      const prepared = plans.prepareStep({ planId, stepNo: 1 })
      if (prepared.state !== 'prepared') throw new Error('expected prepared')
      expect(plans.updateWithLifecycle(requestFor(planId))).toMatchObject({
        outcome: { state: 'ok' }, lifecycle: { kind: 'pending' },
      })
      if (status === 'blocked') p.setResult('blocked')
      if (status === 'blocked') {
        expect(plans.retryUpdateLifecycle({ planId, requestId: context.requestId }))
          .toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'blocked' } })
      }

      const persistedBefore = readFileSync(path, 'utf8')
      expect(persistedBefore).toContain(`"status": "${status}"`)
      expect(plans.readActiveExecutionPlan('matter:1')).toBeNull()
      expect(plans.serializeAcceptedPlanForHost('matter:1')).toBeNull()
      expect(readActiveExecutionPlanFromFile(path, 'matter:1')).toBeNull()
      expect(serializeAcceptedPlanForHostFromFile(path, 'matter:1')).toBeNull()

      expect(await plans.executeStep({ planId, stepNo: 1, confirmationId: prepared.card.confirmationId }))
        .toMatchObject({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(executed).toBe(0)
      expect(plans.prepareStep({ planId, stepNo: 1 }))
        .toMatchObject({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(plans.accept({ planId })).toEqual({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(plans.update({ planId, title: '不应写', steps: ['新步骤'] }))
        .toEqual({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(plans.setExcludeMemoryForTurn({ planId, excludeMemoryForTurn: true }))
        .toEqual({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(plans.create({ matterRef: 'matter:1', title: '不应建', steps: ['新'] }))
        .toEqual({ state: 'refused', code: 'plan-lifecycle-pending' })

      const reloadedPort = port()
      const reloaded = harness({
        path, lifecycle: reloadedPort.lifecycle,
        executeStep: async () => { executed += 1; return { receiptRef: 'step-receipt:2' } },
      }).plans
      expect(reloaded.readActiveExecutionPlan('matter:1')).toBeNull()
      expect(readActiveExecutionPlanFromFile(path, 'matter:1')).toBeNull()
      expect(await reloaded.executeStep({ planId, stepNo: 1, confirmationId: prepared.card.confirmationId }))
        .toMatchObject({ state: 'refused', code: 'plan-lifecycle-pending' })
      expect(executed).toBe(0)
      expect(reloadedPort.calls).toHaveLength(0)
      expect(readFileSync(path, 'utf8')).toBe(persistedBefore)
    },
  )

  it('blocks file reads for older accepted plans on the same matter while another plan is unresolved', () => {
    const { path } = makeFile()
    const p = port()
    const plans = harness({ path, lifecycle: p.lifecycle }).plans
    const older = createPlan(plans, '旧方案', ['旧步骤'])
    if (plans.accept({ planId: older }).state !== 'ok') throw new Error('accept failed')
    const newer = createPlan(plans, '新方案', ['新步骤'])
    if (plans.accept({ planId: newer }).state !== 'ok') throw new Error('accept failed')
    expect(readActiveExecutionPlanFromFile(path, 'matter:1')).toMatchObject({ planId: newer })

    expect(plans.updateWithLifecycle(requestFor(newer))).toMatchObject({ lifecycle: { kind: 'pending' } })
    expect(plans.readActiveExecutionPlan('matter:1')).toBeNull()
    expect(readActiveExecutionPlanFromFile(path, 'matter:1')).toBeNull()
    expect(serializeAcceptedPlanForHostFromFile(path, 'matter:1')).toBeNull()
    expect(readActiveExecutionPlanFromFile(path, 'matter:other')).toBeNull()
  })

  it('rejects non-strict UTC dates and times outside evidence boundaries without persisting lifecycle state', () => {
    const { path } = makeFile()
    const p = port()
    const plans = harness({ path, lifecycle: p.lifecycle }).plans
    const planId = createPlan(plans)
    const before = readFileSync(path, 'utf8')
    const invalidDates = [
      '2026-12-22T00:02:00+08:00',
      '2026-12-22T00:02:00',
      '2026-12-22',
      '2026-02-30T00:00:00Z',
      '2026-12-22T24:00:00Z',
      '2026-12-22T00:02:00.0Z',
    ]
    for (const invalid of invalidDates) {
      expect(plans.updateWithLifecycle(requestFor(planId, {
        context: { ...context, occurredAt: invalid },
      })), invalid).toEqual({
        outcome: { state: 'refused', code: 'plan-lifecycle-context-invalid' },
        lifecycle: { kind: 'not-attempted' },
      })
    }
    expect(p.calls).toHaveLength(0)
    expect(readFileSync(path, 'utf8')).toBe(before)
    expect(plans.list().plans[0]).toMatchObject({ title: '原方案', state: 'draft' })

    expect(plans.updateWithLifecycle(requestFor(planId, {
      title: '边界修订', steps: ['重排'],
      context: { ...context, occurredAt: '2026-12-22T00:00:30Z' },
    }))).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'pending' } })
    expect(p.calls).toHaveLength(1)
    expect(p.calls[0]!.command.input.occurredAt).toBe('2026-12-22T00:00:30Z')
  })

  it('refuses evidence observed after context time and non-ready matter states without side effects', () => {
    const cases: Array<{ label: string, state: BusinessMatterProjection }> = [
      {
        label: 'future-evidence',
        state: projectWith({
          currentRevisionId: 'revision:future',
          revisions: [{
            ...baseState.revisions[0]!,
            revisionId: 'revision:future',
            evidence: [{ ...baseState.revisions[0]!.evidence[0]!, observedAt: '2026-12-22T00:02:01Z' }],
          }],
        }),
      },
      {
        label: 'running',
        state: projectWith({ stage: 'running' }),
      },
      {
        label: 'open-artifact-receipt',
        state: projectWith({ stage: 'artifact-receipt', conclusion: undefined }),
      },
      {
        label: 'missing-current-revision',
        state: projectWith({ currentRevisionId: 'revision:missing' }),
      },
      {
        label: 'empty-evidence-and-unknowns',
        state: projectWith({ revisions: [{ ...baseState.revisions[0]!, evidence: [], unknowns: [] }] }),
      },
    ]
    for (const { label, state } of cases) {
      const { path } = makeFile()
      const p = port({ state })
      const plans = harness({ path, lifecycle: p.lifecycle }).plans
      const planId = createPlan(plans)
      const before = readFileSync(path, 'utf8')
      const result = plans.updateWithLifecycle(requestFor(planId))
      expect(result, label).toEqual({
        outcome: { state: 'refused', code: 'plan-revision-not-ready' },
        lifecycle: { kind: 'not-attempted' },
      })
      expect(p.calls, label).toHaveLength(0)
      expect(readFileSync(path, 'utf8'), label).toBe(before)
      expect(plans.list().plans[0], label).toMatchObject({ title: '原方案', state: 'draft' })
    }
  })

  it('reports unavailable lifecycle dependencies without persisting or changing plans', () => {
    const { path } = makeFile()
    const noPort = harness({ path }).plans
    const planId = createPlan(noPort)
    const before = readFileSync(path, 'utf8')
    expect(noPort.updateWithLifecycle(requestFor(planId))).toEqual({
      outcome: { state: 'refused', code: 'plan-lifecycle-unavailable' },
      lifecycle: { kind: 'not-attempted' },
    })
    expect(readFileSync(path, 'utf8')).toBe(before)
    const noFilePort = port()
    const noFile = harness({ lifecycle: noFilePort.lifecycle }).plans
    const inMemoryId = createPlan(noFile)
    expect(noFile.updateWithLifecycle(requestFor(inMemoryId))).toEqual({
      outcome: { state: 'refused', code: 'plan-lifecycle-unavailable' },
      lifecycle: { kind: 'not-attempted' },
    })
    expect(noFilePort.calls).toHaveLength(0)
  })
})
