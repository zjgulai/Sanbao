import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createAutomationStore } from '../src/main/domain/automation-store.js'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function setup(execute?: () => Promise<{ readonly ok: true; readonly runRef: string }>) {
  const dir = mkdtempSync(join(tmpdir(), 'sage-auto-workflow-'))
  dirs.push(dir)
  let tick = 0
  const store = createAutomationStore({
    definitionsFile: join(dir, 'definitions.v1'),
    runsFile: join(dir, 'runs.v1'),
    now: () => `2026-12-12T10:00:${String(tick++).padStart(2, '0')}.000Z`,
    nextId: () => String(tick + 1),
    randomKey: () => randomBytes(32),
    ...(execute === undefined ? {} : { execute }),
  })
  return store
}

const WORKFLOW = {
  workflowSlug: 'user-sentiment-analysis',
  inputs: { productRef: 'B08C1W5N87', reviewWindowDays: 90 },
} as const

describe('T-W4-04 local automation workflow_ref storage', () => {
  it('stores a reference with monthly cadence and no copied definition', () => {
    const store = setup()
    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: '每月情绪分析',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        enabled: true,
        contentKind: 'workflow_ref',
        workflow: WORKFLOW,
      },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    expect(saved.definition.contentKind).toBe('workflow_ref')
    expect(saved.definition.workflow).toEqual(WORKFLOW)
    expect(saved.definition.playbookRef).toBeNull()
    expect(saved.definition.nextRunAt).not.toBeNull()
    expect(JSON.stringify(saved.definition)).not.toContain('steps')
  })

  it('keeps the threshold absent when the user leaves it blank', () => {
    const store = setup()
    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: '不监控阈值', schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null, enabled: true, contentKind: 'workflow_ref', workflow: WORKFLOW,
      },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    expect(saved.definition.workflow).not.toHaveProperty('threshold')
  })

  it('round-trips a filled threshold through the sealed ledger', () => {
    const store = setup()
    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: '负面占比监控', schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null, enabled: true, contentKind: 'workflow_ref',
        workflow: { ...WORKFLOW, threshold: { metric: 'negative_ratio_pct', atLeast: 30 } },
      },
    })
    expect(saved.state).toBe('saved')
    const ledger = store.read()
    expect(ledger?.definitions[0]?.workflow?.threshold).toEqual({ metric: 'negative_ratio_pct', atLeast: 30 })
  })

  it('refuses a copied definition, a missing slug, a bad threshold or a playbook/workflow mix', () => {
    const store = setup()
    const base = {
      name: '非法定义', schedule: { kind: 'monthly', day: 1, time: '09:00' } as const,
      playbookRef: null, enabled: true, contentKind: 'workflow_ref' as const,
    }
    for (const workflow of [
      { ...WORKFLOW, steps: [] },
      { workflowSlug: '', inputs: {} },
      { ...WORKFLOW, inputs: { x: null } },
      { ...WORKFLOW, threshold: { metric: 'negative_ratio_pct', atLeast: 0 } },
    ]) {
      expect(store.writeRequest({ operation: 'save', definition: { ...base, workflow: workflow as never } }))
        .toEqual({ state: 'refused', code: 'automation-invalid' })
    }
    expect(store.writeRequest({
      operation: 'save',
      definition: { ...base, playbookRef: 'pb-1', workflow: WORKFLOW },
    })).toEqual({ state: 'refused', code: 'automation-invalid' })
  })

  it('records an honest skipped run when no workflow executor is wired', () => {
    const store = setup()
    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: '每月情绪分析', schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null, enabled: true, contentKind: 'workflow_ref', workflow: WORKFLOW,
      },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    const ran = store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(ran.state).toBe('ran')
    if (ran.state !== 'ran') return
    expect(ran.run.outcome).toBe('skipped')
    expect(ran.run.reason).toBe('executor-not-wired')
  })

  it('keeps workflow_ref honest even when a playbook executor is wired', () => {
    // T-W5-02: CB1 needs a renderer frame; a workflow_ref executor has none, so the
    // store must not reach personal-cloud. Pin the honest skipped row.
    const store = setup(async () => ({ ok: true, runRef: 'playbook-run-1' }))
    const saved = store.writeRequest({
      operation: 'save',
      definition: {
        name: '每月情绪分析', schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null, enabled: true, contentKind: 'workflow_ref', workflow: WORKFLOW,
      },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    const ran = store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(ran.state).toBe('ran')
    if (ran.state !== 'ran') return
    expect(ran.run.outcome).toBe('skipped')
    expect(ran.run.reason).toBe('workflow-executor-not-wired')
  })

  it('keeps a legacy playbook_ref row readable', () => {
    const store = setup()
    const saved = store.writeRequest({
      operation: 'save',
      definition: { name: '旧规则', schedule: { kind: 'manual' }, playbookRef: 'pb-1', enabled: false },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    expect(saved.definition.contentKind).toBeUndefined()
    expect(store.read()?.definitions[0]?.playbookRef).toBe('pb-1')
  })
})
