/** T9 / Wave B: the event-driven domain engine behind the automation Source.
 *
 *  The semantics this file guards (design note:
 *  docs/notes/proposed/architecture/2026-11-14-event-driven-domain-layer.md):
 *    - a Trigger accepted twice produces at most one Ticket, across restarts,
 *    - a Trigger on a Thread with an open Ticket joins its Inputs, not a new Ticket,
 *    - the rule gate names every ignore reason; nothing is silently dropped,
 *    - the Mandate is fixed at creation and never edited by later Triggers,
 *    - human Decide drives Assignment; executor absence is `executor-unbound`,
 *      never a fabricated success,
 *    - Ticket state is its own — it does not mirror any Session.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'

import { createDomainEngine, DOMAIN_POLICY_VERSION, type DomainDispatchOutcome, type DomainNotifyInput } from '../src/main/domain/engine.js'
import { createDomainTicketStore } from '../src/main/domain/ticket-store.js'
import type { DomainTrigger } from '../src/main/domain/types.js'
import { triggerFromAutomationRun } from '../src/main/domain/automation-scheduler.js'
import type { AutomationDefinition, AutomationRun } from '../src/appservice/contracts.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const T0 = '2026-11-14T09:00:00.000Z'

function harness(options: {
  readonly dispatch?: (ticket: unknown) => Promise<DomainDispatchOutcome>
  readonly clock?: () => string
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sage-domain-'))
  roots.push(root)
  const file = join(root, 'domain', 'tickets.v1')
  const notices: DomainNotifyInput[] = []
  let n = 0
  let clock = options.clock ?? (() => T0)
  const engine = createDomainEngine({
    store: createDomainTicketStore({
      file,
      now: () => clock(),
      nextId: () => `id-${String(++n)}`,
      randomKey: () => Buffer.alloc(32, 7),
    }),
    now: () => clock(),
    nextId: () => `id-${String(++n)}`,
    notify: (input) => { notices.push(input) },
    ...(options.dispatch === undefined ? {} : { dispatch: options.dispatch as never }),
  })
  return {
    root, file, engine, notices,
    setClock: (next: () => string) => { clock = next },
    /** A fresh engine over the same sealed file — the restart check. */
    reopen: () => {
      const reopenedNotices: DomainNotifyInput[] = []
      const reopened = createDomainEngine({
        store: createDomainTicketStore({
          file,
          now: () => clock(),
          nextId: () => `re-${String(++n)}`,
          randomKey: () => Buffer.alloc(32, 7),
        }),
        now: () => clock(),
        nextId: () => `re-${String(++n)}`,
        notify: (input) => { reopenedNotices.push(input) },
        ...(options.dispatch === undefined ? {} : { dispatch: options.dispatch as never }),
      })
      return { engine: reopened, notices: reopenedNotices }
    },
  }
}

function firingTrigger(overrides: Partial<DomainTrigger> = {}): DomainTrigger {
  return {
    sourceId: 'automation',
    sourceEventId: 'automation-run-1',
    threadKey: 'automation-def-1',
    occurredAt: T0,
    summary: '每日竞品价汇总',
    instruction: '汇总昨日竞品价格并生成对比表。',
    scope: {
      kind: 'automation',
      definitionId: 'automation-def-1',
      playbookRef: 'playbook-1',
      matterRef: null,
      workspaceRoot: null,
      expertRef: null,
    },
    payload: { runOutcome: 'skipped', runReason: 'executor-not-wired' },
    ...overrides,
  }
}

describe('domain engine ingest (T9)', () => {
  it('accepts an executor-boundary firing into a pending Ticket with an immutable Mandate', () => {
    const h = harness()
    const outcome = h.engine.ingest(firingTrigger())
    expect(outcome.state).toBe('ticketed')
    if (outcome.state !== 'ticketed') return
    expect(outcome.ticket.state).toBe('pending')
    expect(outcome.ticket.mandate.policyVersion).toBe(DOMAIN_POLICY_VERSION)
    expect(outcome.ticket.mandate.scope.playbookRef).toBe('playbook-1')
    expect(outcome.ticket.mandate.matchedRules).toContain('playbook-bound')
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0]?.category).toBe('needsAction')
    expect(h.notices[0]?.title).toContain('待确认')
  })

  it('dedupes a replayed Trigger key — one Ticket, one card, across a restart', () => {
    const h = harness()
    h.engine.ingest(firingTrigger())
    const second = h.engine.ingest(firingTrigger())
    expect(second.state).toBe('duplicate')
    expect(h.engine.list()).toHaveLength(1)
    expect(h.notices).toHaveLength(1)

    const reopened = h.reopen()
    const third = reopened.engine.ingest(firingTrigger())
    expect(third.state).toBe('duplicate')
    expect(reopened.engine.list()).toHaveLength(1)
  })

  it('attaches a same-Thread Trigger to the open Ticket instead of minting another', () => {
    const h = harness()
    h.engine.ingest(firingTrigger())
    const attached = h.engine.ingest(firingTrigger({ sourceEventId: 'automation-run-2' }))
    expect(attached.state).toBe('attached')
    if (attached.state !== 'attached') return
    expect(h.engine.list()).toHaveLength(1)
    expect(attached.ticket.triggerKeys).toEqual(['automation:automation-run-1', 'automation:automation-run-2'])
    // The Mandate did not move: same object facts, same policy version.
    expect(attached.ticket.mandate.grantedAt).toBe(T0)
    expect(h.notices).toHaveLength(1)
  })

  it('ignores non-firing outcomes and Playbook-less scopes by named rule', () => {
    const h = harness()
    const ran = h.engine.ingest(firingTrigger({
      payload: { runOutcome: 'succeeded', runReason: '' },
    }))
    expect(ran).toEqual({ state: 'ignored', rule: 'not-an-executor-boundary-firing' })
    const noPlaybook = h.engine.ingest(firingTrigger({
      sourceEventId: 'automation-run-9',
      scope: { kind: 'automation', definitionId: 'd', playbookRef: null, matterRef: null, workspaceRoot: null, expertRef: null },
    }))
    expect(noPlaybook).toEqual({ state: 'ignored', rule: 'no-playbook' })
    expect(h.engine.list()).toHaveLength(0)
    expect(h.notices).toHaveLength(0)
  })

  it('fs-watch: an instruction-carrying event tickets; an empty instruction is ignored by name', () => {
    const h = harness()
    const trigger: DomainTrigger = {
      sourceId: 'fs-watch:inbox-drop',
      sourceEventId: 'dropped.csv#123:5',
      threadKey: 'watch:inbox-drop',
      occurredAt: T0,
      summary: '收件箱落盘：新文件 dropped.csv',
      instruction: '检查新到的文件。\n\n触发文件：/watch/dropped.csv',
      scope: {
        kind: 'fs-watch',
        watchId: 'inbox-drop',
        directory: '/watch',
        matterRef: null,
        workspaceRoot: '/executor',
        expertRef: 'preset-swe',
      },
    }
    const outcome = h.engine.ingest(trigger)
    expect(outcome.state).toBe('ticketed')
    if (outcome.state !== 'ticketed') return
    expect(outcome.ticket.mandate.matchedRules).toContain('watch-bound')
    expect(h.notices[0]?.action).toEqual({ kind: 'domain-ticket', ticketId: outcome.ticket.ticketId })

    const empty = h.engine.ingest({ ...trigger, sourceEventId: 'other.csv#9:1', threadKey: 'watch:other', instruction: '   ' })
    expect(empty).toEqual({ state: 'ignored', rule: 'no-instruction' })
  })

  it('the pending card carries the Ticket action linkage for the Panel', () => {
    const h = harness()
    const outcome = h.engine.ingest(firingTrigger())
    expect(outcome.state).toBe('ticketed')
    if (outcome.state !== 'ticketed') return
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0]?.action).toEqual({ kind: 'domain-ticket', ticketId: outcome.ticket.ticketId })
  })

  it('reports store-unavailable instead of fabricating an empty domain', () => {
    const h = harness()
    mkdirSync(join(h.root, 'domain'), { recursive: true })
    writeFileSync(h.file, 'not-a-sealed-document', { mode: 0o600 })
    expect(h.engine.ingest(firingTrigger()).state).toBe('unavailable')
    // `null` is the store's own unavailable answer — the state slot names it
    // `domain-store-unavailable` instead of minting an empty roster.
    expect(h.engine.list()).toBeNull()
  })
})

describe('domain engine decide (T9)', () => {
  it('reject ends the Ticket without dispatch and without a notice', async () => {
    const h = harness()
    const ticketed = h.engine.ingest(firingTrigger())
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    const decided = await h.engine.decide(ticketed.ticket.ticketId, 'reject')
    expect(decided.state).toBe('ended')
    if (decided.state !== 'ended') return
    expect(decided.ticket.state).toBe('ended')
    expect(decided.ticket.endReason).toBe('rejected')
    expect(h.notices).toHaveLength(1) // only the pending card; rejection is the user's own act
  })

  it('confirm without an executor binding ends executor-unbound — the honest boundary', async () => {
    const h = harness()
    const ticketed = h.engine.ingest(firingTrigger())
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    const decided = await h.engine.decide(ticketed.ticket.ticketId, 'confirm')
    expect(decided.state).toBe('ended')
    if (decided.state !== 'ended') return
    expect(decided.ticket.endReason).toBe('executor-unbound')
    expect(decided.ticket.lastDispatch?.code).toBe('executor-unbound')
    expect(h.notices.at(-1)?.category).toBe('taskDone')
    expect(h.notices.at(-1)?.body).toContain('executor-unbound')
  })

  it('confirm dispatches the Mandate instruction and ends succeeded on ok', async () => {
    const seen: string[] = []
    const h = harness({
      dispatch: async (ticket) => {
        seen.push((ticket as { instruction: string }).instruction)
        return { ok: true, sessionId: 'sess-1' }
      },
    })
    const ticketed = h.engine.ingest(firingTrigger())
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    const decided = await h.engine.decide(ticketed.ticket.ticketId, 'confirm')
    expect(decided.state).toBe('ended')
    if (decided.state !== 'ended') return
    expect(decided.ticket.endReason).toBe('succeeded')
    expect(seen[0]).toContain('汇总昨日竞品价格')
  })

  it('a dispatch refusal ends failed by name, and the Ticket may be re-confirmed', async () => {
    let calls = 0
    const h = harness({
      dispatch: async () => {
        calls += 1
        return calls === 1 ? { ok: false, code: 'session-send-refused' } : { ok: true }
      },
    })
    const ticketed = h.engine.ingest(firingTrigger())
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    const first = await h.engine.decide(ticketed.ticket.ticketId, 'confirm')
    if (first.state !== 'ended') throw new Error('expected ended')
    expect(first.ticket.endReason).toBe('failed')
    // Re-confirm re-opens the same Ticket — the Mandate never changed.
    const second = await h.engine.decide(ticketed.ticket.ticketId, 'confirm')
    expect(second.state).toBe('ended')
    if (second.state !== 'ended') return
    expect(second.ticket.endReason).toBe('succeeded')
    expect(second.ticket.mandate.grantedAt).toBe(T0)
  })

  it('reject on an ended Ticket is refused; unknown ids are refused by name', async () => {
    const h = harness()
    const ticketed = h.engine.ingest(firingTrigger())
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    await h.engine.decide(ticketed.ticket.ticketId, 'reject')
    expect(await h.engine.decide(ticketed.ticket.ticketId, 'reject')).toEqual({ state: 'refused', code: 'ticket-not-pending' })
    expect(await h.engine.decide('ticket-nope', 'confirm')).toEqual({ state: 'refused', code: 'ticket-not-found' })
  })

  it('sanitizes persisted automation summary and notices while preserving dispatch instruction and guard ids', async () => {
    const sensitive = '/Users/alice/secret AGT-005 D04-05 A3'
    const h = harness()
    const trigger = triggerFromAutomationRun(
      { runId: 'automation-run-9', definitionId: 'automation-def-1', startedAt: T0, endedAt: T0, outcome: 'skipped', reason: 'executor-not-wired' },
      { definitionId: 'automation-def-1', name: `巡检 ${sensitive}`, schedule: { kind: 'minutes', everyMinutes: 60 }, playbookRef: 'playbook-1', enabled: true, nextRunAt: null },
    )
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(trigger.summary).not.toContain(secret)
    trigger.summary = `巡检 ${sensitive}`
    const longInstruction = `${'x'.repeat(455)} ${sensitive}\n${'y'.repeat(30)}`
    trigger.instruction = `${longInstruction} /Users/alice/secret AGT-005 D04-05 A3`
    const ticketed = h.engine.ingest(trigger)
    if (ticketed.state !== 'ticketed') throw new Error('expected ticket')
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(ticketed.ticket.summary).not.toContain(secret)
    expect(ticketed.ticket.summary).toContain('[REDACTED]')
    const persisted = h.reopen().engine.list()
    expect(persisted).toHaveLength(1)
    expect(persisted![0]!.summary).toBe(ticketed.ticket.summary)
    expect(persisted![0]!.instruction).toBe(trigger.instruction)
    expect(ticketed.ticket.mandate.scope).toMatchObject({ kind: 'automation', definitionId: 'automation-def-1', playbookRef: 'playbook-1' })
    expect(ticketed.ticket.instruction).toContain(sensitive)
    const pending = h.notices[0]!
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) {
      expect(pending.title).not.toContain(secret)
      expect(pending.body).not.toContain(secret)
    }
    expect(pending.body.slice(0, -'\n执行专家：未绑定'.length)).toHaveLength(460)
    let dispatchedInstruction: string | undefined
    const h2 = harness({ dispatch: async (ticket) => {
      dispatchedInstruction = (ticket as { instruction: string }).instruction
      return { ok: true, runRef: 'run-1' }
    } })
    const ticket2 = h2.engine.ingest(trigger)
    if (ticket2.state !== 'ticketed') throw new Error('expected ticket')
    const decided = await h2.engine.decide(ticket2.ticket.ticketId, 'confirm')
    expect(decided.state).toBe('ended')
    if (decided.state !== 'ended') throw new Error('expected ended')
    expect(decided.ticket.endReason).toBe('succeeded')
    expect(dispatchedInstruction).toBe(trigger.instruction)
    const done = h2.notices[1]!
    expect(done.title).not.toContain(sensitive)
    expect(done.title).toContain('[REDACTED]')
    expect(done.body).not.toContain('A3')
    expect(done.body).not.toContain('D04-05')
    expect(done.body).not.toContain('/Users/alice/secret')
    expect(done.body).not.toContain('AGT-005')
    expect(done.body).toHaveLength(500)
  })
})

describe('automation run → domain Trigger translation (T9)', () => {
  const definition: AutomationDefinition = {
    definitionId: 'automation-def-1',
    name: '每日竞品价汇总',
    schedule: { kind: 'minutes', everyMinutes: 60 },
    playbookRef: 'playbook-1',
    enabled: true,
    nextRunAt: null,
  }
  const run: AutomationRun = {
    runId: 'automation-run-42',
    definitionId: 'automation-def-1',
    startedAt: T0,
    endedAt: T0,
    outcome: 'skipped',
    reason: 'executor-not-wired',
  }

  it('carries the run identity as the idempotency key and the definition as the Thread', () => {
    const trigger = triggerFromAutomationRun(run, definition)
    expect(trigger.sourceId).toBe('automation')
    expect(trigger.sourceEventId).toBe('automation-run-42')
    expect(trigger.threadKey).toBe('automation-def-1')
    expect(trigger.scope.playbookRef).toBe('playbook-1')
    expect(trigger.payload).toEqual({ runOutcome: 'skipped', runReason: 'executor-not-wired' })
  })

  it('carries the declared Executor binding into the scope; absent stays null', () => {
    const bound = triggerFromAutomationRun(run, {
      ...definition,
      executor: { workspaceRoot: '/executor', expertRef: 'preset-swe', matterRef: 'matter-1' },
    })
    expect(bound.scope).toMatchObject({ workspaceRoot: '/executor', expertRef: 'preset-swe', matterRef: 'matter-1' })
    const unbound = triggerFromAutomationRun(run, definition)
    expect(unbound.scope).toMatchObject({ workspaceRoot: null, expertRef: null, matterRef: null })
  })
})
