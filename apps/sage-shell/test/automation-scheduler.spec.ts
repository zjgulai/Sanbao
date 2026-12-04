import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createAutomationScheduler,
  planAutomationTick,
  closeInterruptedRuns,
  type AutomationExecutionResult,
} from '../src/main/domain/automation-scheduler.js'
import type { AutomationDefinition, AutomationRun } from '../src/appservice/contracts.js'
import { createAutomationPlaybookExecutor } from '../src/main/main-domain-wiring.js'

/**
 * A08: the automation timer now runs the bound Playbook instead of writing a permanent
 * `executor-not-wired` row. These cases pin the three things that can go wrong:
 * a firing that never executes, two concurrent runs of one definition, and a run that reports
 * success when a step failed.
 */

const NOW = '2026-11-18T00:05:00.000Z'

const definition = (over: Partial<AutomationDefinition> = {}): AutomationDefinition => ({
  definitionId: 'def-1',
  name: '每日巡检',
  schedule: { kind: 'minutes', everyMinutes: 5 },
  playbookRef: 'playbook-1',
  enabled: true,
  nextRunAt: '2026-11-18T00:00:00.000Z',
  ...over,
})

let counter = 0
const nextId = (): string => String(++counter)
beforeEach(() => { counter = 0 })

describe('planAutomationTick (A08)', () => {
  it('keeps the honest skipped row while no executor is wired', () => {
    const plan = planAutomationTick(NOW, [definition()], nextId)
    expect(plan.runs).toEqual([{ runId: 'automation-run-1', definitionId: 'def-1', startedAt: NOW, endedAt: NOW, outcome: 'skipped', reason: 'executor-not-wired' }])
    expect(plan.due).toEqual([])
    expect(plan.definitions[0]?.nextRunAt).not.toBe('2026-11-18T00:00:00.000Z')
  })

  it('opens one running row and one due firing when an executor is wired', () => {
    const plan = planAutomationTick(NOW, [definition()], nextId, { execute: true })
    expect(plan.runs).toEqual([{ runId: 'automation-run-1', definitionId: 'def-1', startedAt: NOW, endedAt: null, outcome: 'running', reason: null }])
    expect(plan.due).toEqual([{ runId: 'automation-run-1', definitionId: 'def-1', playbookRef: 'playbook-1', startedAt: NOW }])
  })

  it('skips the slot by name while the previous firing is still in flight', () => {
    const plan = planAutomationTick(NOW, [definition()], nextId, { execute: true, inFlight: new Set(['def-1']) })
    expect(plan.runs).toEqual([{ runId: 'automation-run-1', definitionId: 'def-1', startedAt: NOW, endedAt: NOW, outcome: 'skipped', reason: 'previous-run-in-flight' }])
    expect(plan.due).toEqual([])
  })

  it('leaves a definition that is not due alone', () => {
    const plan = planAutomationTick(NOW, [definition({ nextRunAt: '2026-11-18T00:10:00.000Z' })], nextId, { execute: true })
    expect(plan.runs).toEqual([])
    expect(plan.due).toEqual([])
  })
})

function fakeLedger(definitions: readonly AutomationDefinition[], runs: readonly AutomationRun[] = []) {
  const state = { definitions: [...definitions], runs: [...runs] }
  return {
    state,
    ledger: {
      read: () => ({ definitions: state.definitions, runs: state.runs }),
      commit: (next: { definitions: readonly AutomationDefinition[], runs: readonly AutomationRun[] }) => {
        state.definitions = [...next.definitions]
        state.runs = [...next.runs]
        return true
      },
    },
  }
}

const settle = async (state: { runs: readonly AutomationRun[] }): Promise<void> => {
  for (let i = 0; i < 50 && state.runs.some((run) => run.outcome === 'running'); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe('the automation scheduler executes the bound Playbook (A08)', () => {
  const running: Array<{ stop: () => void }> = []
  afterEach(() => { for (const scheduler of running.splice(0)) scheduler.stop() })

  const start = (deps: Parameters<typeof createAutomationScheduler>[0]) => {
    const scheduler = createAutomationScheduler(deps)
    scheduler.start()
    running.push(scheduler)
    return scheduler
  }

  it('closes the firing row with the Playbook run it started', async () => {
    const { ledger, state } = fakeLedger([definition()])
    const scheduler = start({ ledger: ledger as never, now: () => NOW, runId: nextId, execute: async () => ({ ok: true, runRef: 'playbook-run-9' }) })
    scheduler.tick()
    await settle(state)
    expect(state.runs).toHaveLength(1)
    expect(state.runs[0]).toMatchObject({ outcome: 'succeeded', reason: null, playbookRunRef: 'playbook-run-9', endedAt: NOW })
  })

  it('records a failed step by name and never reports success', async () => {
    const { ledger, state } = fakeLedger([definition()])
    const scheduler = start({ ledger: ledger as never, now: () => NOW, runId: nextId, execute: async () => ({ ok: false, reason: 'step-2-turn-timeout', runRef: 'playbook-run-9' }) })
    scheduler.tick()
    await settle(state)
    expect(state.runs[0]).toMatchObject({ outcome: 'failed', reason: 'step-2-turn-timeout', playbookRunRef: 'playbook-run-9' })
  })

  it('turns a throwing executor into a named failure instead of losing the row', async () => {
    const { ledger, state } = fakeLedger([definition()])
    const scheduler = start({ ledger: ledger as never, now: () => NOW, runId: nextId, execute: async () => { throw new Error('boom') } })
    scheduler.tick()
    await settle(state)
    expect(state.runs[0]).toMatchObject({ outcome: 'failed', reason: 'executor-failed' })
  })

  it('does not start a second run while the first is still executing', async () => {
    const { ledger, state } = fakeLedger([definition()])
    let release: (value: AutomationExecutionResult) => void = () => undefined
    const gate = new Promise<AutomationExecutionResult>((resolve) => { release = resolve })
    const calls: string[] = []
    // The clock advances to the next slot: that is the only way a second firing can come due
    // while the first is still running (one slot is 5 minutes).
    let now = NOW
    const scheduler = start({
      ledger: ledger as never,
      now: () => now,
      runId: nextId,
      execute: async (playbookRef) => { calls.push(playbookRef); return gate },
    })
    scheduler.tick()
    expect(state.runs.map((run) => run.outcome)).toEqual(['running'])
    now = '2026-11-18T00:10:00.000Z'
    scheduler.tick()
    expect(calls).toHaveLength(1)
    expect(state.runs.map((run) => run.outcome)).toEqual(['running', 'skipped'])
    expect(state.runs[1]?.reason).toBe('previous-run-in-flight')
    release({ ok: true, runRef: 'playbook-run-1' })
    await settle(state)
    expect(state.runs[0]).toMatchObject({ outcome: 'succeeded', playbookRunRef: 'playbook-run-1' })
  })

  it('keeps the skipped boundary when no executor is wired', () => {
    const { ledger, state } = fakeLedger([definition()])
    const scheduler = start({ ledger: ledger as never, now: () => NOW, runId: nextId })
    scheduler.tick()
    expect(state.runs[0]).toMatchObject({ outcome: 'skipped', reason: 'executor-not-wired' })
  })
})

describe('the Playbook-to-automation adapter (A08)', () => {
  const run = (steps: Array<{ ordinal: number, status: string, reason?: string | null }>): { state: 'started', run: { runRef: string, playbookRef: string, playbookName: string, stepCount: number, startedAt: string, steps: Array<Record<string, unknown>> } } => ({
    state: 'started',
    run: {
      runRef: 'playbook-run-1',
      playbookRef: 'playbook-1',
      playbookName: '巡检',
      stepCount: steps.length,
      startedAt: NOW,
      steps: steps.map((step) => ({
        ordinal: step.ordinal,
        instruction: 'x',
        expertRef: null,
        status: step.status,
        outputRef: null,
        reason: step.reason ?? null,
        startedAt: NOW,
        endedAt: NOW,
      })),
    },
  })

  it('reports success only when every step succeeded', async () => {
    const outcome = await createAutomationPlaybookExecutor(async () => run([{ ordinal: 1, status: 'succeeded' }, { ordinal: 2, status: 'succeeded' }]) as never)('playbook-1')
    expect(outcome).toEqual({ ok: true, runRef: 'playbook-run-1' })
  })

  it('names the failed step and its reason code', async () => {
    const outcome = await createAutomationPlaybookExecutor(async () => run([
      { ordinal: 1, status: 'succeeded' },
      { ordinal: 2, status: 'failed', reason: 'turn-timeout' },
    ]) as never)('playbook-1')
    expect(outcome).toEqual({ ok: false, reason: 'step-2-turn-timeout', runRef: 'playbook-run-1' })
  })

  it('treats a run with no recorded steps as incomplete, not as success', async () => {
    const outcome = await createAutomationPlaybookExecutor(async () => run([]) as never)('playbook-1')
    expect(outcome).toEqual({ ok: false, reason: 'step-incomplete', runRef: 'playbook-run-1' })
  })

  it('passes a refused store answer through untouched', async () => {
    const outcome = await createAutomationPlaybookExecutor(async () => ({ state: 'refused', code: 'playbook-store-corrupt' }))('playbook-1')
    expect(outcome).toEqual({ ok: false, reason: 'playbook-store-corrupt' })
  })

  it('turns a thrown runner into executor-failed', async () => {
    const outcome = await createAutomationPlaybookExecutor(async () => { throw new Error('boom') })('playbook-1')
    expect(outcome).toEqual({ ok: false, reason: 'executor-failed' })
  })
})

describe('boot recovery for interrupted firings (A08)', () => {
  it('closes a row the previous process left running', () => {
    const runs: AutomationRun[] = [
      { runId: 'r1', definitionId: 'def-1', startedAt: NOW, endedAt: null, outcome: 'running', reason: null },
      { runId: 'r2', definitionId: 'def-1', startedAt: NOW, endedAt: NOW, outcome: 'succeeded', reason: null },
    ]
    const closed = closeInterruptedRuns(runs, '2026-11-18T00:30:00.000Z')
    expect(closed[0]).toMatchObject({ outcome: 'failed', reason: 'executor-interrupted', endedAt: '2026-11-18T00:30:00.000Z' })
    expect(closed[1]).toEqual(runs[1])
  })
})
