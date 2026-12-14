import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { createLocalPatrolWorkflowExecutor, LOCAL_PATROL_WORKFLOW_SLUG } from '../src/main/domain/local-patrol-workflow.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createAutomationScheduler } from '../src/main/domain/automation-scheduler.js'
import type { AutomationWorkflowRef } from '../src/domain/automation-workflow.js'

const disposers: (() => void)[] = []
afterEach(() => { disposers.splice(0).reverse().forEach(fn => fn()) })

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sage-patrol-wiring-')))
  disposers.push(() => rmSync(root, { recursive: true, force: true }))
  const facts = openLedgerSqliteStore({ sageRoot: root })
  for (const [metricKey, metricValueNum] of Object.entries({ inventoryCoveragePct: 98, netMarginPct: 24 })) {
    facts.upsertVerifiedBusinessFact({ factId: metricKey, matterId: 'matter:patrol', skuCode: 'SKU-1', market: 'US', metricKey, metricValueNum,
      unit: 'pct', approvedBy: 'local-user-test', sourceSha256: 'a'.repeat(64), validUntil: new Date(Date.now() + 3600_000).toISOString() })
  }
  facts.close()
  const primary = vi.fn(async () => ({ state: 'not-wired' as const }))
  const notify = vi.fn()
  const authorizeMatter = vi.fn(async (matter: string) => matter === 'matter:patrol')
  const executor = createLocalPatrolWorkflowExecutor({ sageRoot: root, primary, notify, authorizeMatter })
  disposers.push(executor.stop)
  let counter = 0
  const store = createAutomationStore({ definitionsFile: join(root, 'defs.v1'), runsFile: join(root, 'runs.v1'), now: () => new Date().toISOString(),
    nextId: () => String(++counter), randomKey: () => Buffer.alloc(32, 7), executeWorkflow: executor.execute, canExecuteWorkflow: () => true })
  const workflow: AutomationWorkflowRef = { workflowSlug: LOCAL_PATROL_WORKFLOW_SLUG,
    inputs: { localPatrolEnabled: true, matterRef: 'matter:patrol', skuCode: 'SKU-1', market: 'US', minInventoryCoveragePct: 90, minMarginPct: 15 } }
  return { root, store, executor, workflow, primary, notify, authorizeMatter }
}

describe('Wave 5 local patrol in the production automation execution slot', () => {
  it('saves and runs the plan through existing automation storage without model calls', async () => {
    const f = fixture()
    const saved = f.store.writeRequest({ operation: 'save', definition: { name: 'local patrol', schedule: { kind: 'manual' }, playbookRef: null,
      contentKind: 'workflow_ref', workflow: f.workflow, enabled: true } })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') throw new Error('save failed')
    expect(f.store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })).toMatchObject({ state: 'ran', run: { outcome: 'running' } })
    await vi.waitFor(() => { expect(f.store.read()?.runs.at(-1)).toMatchObject({ outcome: 'succeeded' }) })
    expect(f.primary).not.toHaveBeenCalled()
    expect(f.notify).not.toHaveBeenCalled()
    expect(f.authorizeMatter).toHaveBeenCalledWith('matter:patrol')
  })

  it('uses the same persisted plan with the actual scheduler and records one terminal run', async () => {
    const f = fixture()
    const saved = f.store.writeRequest({ operation: 'save', definition: { name: 'local patrol', schedule: { kind: 'minutes', everyMinutes: 5 }, playbookRef: null,
      contentKind: 'workflow_ref', workflow: f.workflow, enabled: true } })
    if (saved.state !== 'saved') throw new Error('save failed')
    const current = f.store.read()!
    f.store.commit({ definitions: current.definitions.map(d => ({ ...d, nextRunAt: new Date(Date.now() - 1000).toISOString() })), runs: [] })
    const scheduler = createAutomationScheduler({ ledger: f.store, now: () => new Date().toISOString(), runId: () => 'tick-1',
      canExecuteWorkflow: workflow => workflow?.workflowSlug === LOCAL_PATROL_WORKFLOW_SLUG, executeWorkflow: f.executor.execute })
    disposers.push(scheduler.stop)
    scheduler.start(); scheduler.tick()
    await vi.waitFor(() => { expect(f.store.read()?.runs[0]).toMatchObject({ outcome: 'succeeded' }) })
    expect(f.store.read()?.runs).toHaveLength(1)
    expect(f.primary).not.toHaveBeenCalled()
  })

  it('denies a foreign matter and preserves the unrelated Store executor', async () => {
    const f = fixture()
    const context = { definitionId: 'plan-foreign', definitionName: 'foreign', startedAt: new Date().toISOString() }
    expect(await f.executor.execute({ ...f.workflow, inputs: { ...f.workflow.inputs, matterRef: 'matter:foreign' } }, context))
      .toMatchObject({ state: 'executed', outcome: 'failed', reason: 'patrol-matter-not-authorized' })
    expect(f.primary).not.toHaveBeenCalled()
    expect(await f.executor.execute({ workflowSlug: 'user-sentiment-analysis', inputs: {} }, context)).toEqual({ state: 'not-wired' })
    expect(f.primary).toHaveBeenCalledTimes(1)
    f.executor.stop()
    expect(await f.executor.execute(f.workflow, context)).toEqual({ state: 'not-wired' })
  })
})
