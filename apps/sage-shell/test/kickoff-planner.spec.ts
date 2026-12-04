import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { kickoffDraftPorts, createKickoffPlanner } from '../src/main/session/kickoff-planner.js'
import type { DraftGate } from '../src/main/matter/draft-store.js'

const SOURCE_REF = 'a'.repeat(43)

function record(seq: number, type: string, data: Record<string, unknown>) {
  return { type: 'event', event: { seq, type, data } }
}

function pageResult(records: readonly unknown[], hasMore = false) {
  return {
    ok: true,
    result: {
      records,
      hasMore,
      resolvedThroughSeq: records.length,
      sourceRef: SOURCE_REF,
    },
  }
}

const PLAN_JSON = JSON.stringify({
  goal: '写周报',
  scope: '只写周报',
  deliverable: 'Markdown 文档',
  constraints: '无',
  acceptance: '含销量数据',
  capabilityGaps: '无',
  executionPlan: '收集数据；撰写；审阅',
})

function completedRecords(text: string) {
  return [
    record(1, 'turn/start', { turn: 1 }),
    record(2, 'assistant/message', { message: { content: [{ type: 'text', text }] } }),
    record(3, 'turn/end', { reason: { kind: 'completed' } }),
  ]
}

function makeDeps(answers: Record<string, unknown>, calls: string[] = []) {
  return {
    deps: {
      callBridge: async (endpoint: string) => {
        calls.push(endpoint)
        const answer = answers[endpoint]
        if (answer === undefined) return { ok: false, code: 'unexpected-endpoint' }
        return typeof answer === 'function' ? (answer as () => unknown)() : answer
      },
      scratchDir: mkdtempSync(join(tmpdir(), 'kickoff-')),
      nextId: () => 'test-id',
      sleep: async () => {},
      now: (() => { let t = 0; return () => (t += 1_000) })(),
    },
    calls,
    cleanup: () => rmSync(join(tmpdir(), 'kickoff-'), { recursive: true, force: true }),
  }
}

describe('kickoff planner', () => {
  it('drives create → prompt → page until turn/end and parses the seven-section plan', async () => {
    let pageCalls = 0
    const { deps, calls } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': () => {
        pageCalls += 1
        // First poll: turn still open. Second: durable records complete.
        return pageResult(pageCalls === 1
          ? [record(1, 'turn/start', { turn: 1 })]
          : completedRecords(PLAN_JSON))
      },
    })
    const planner = createKickoffPlanner(deps)
    const outcome = await planner.plan('写一份周报')
    expect(outcome.state).toBe('read')
    if (outcome.state === 'read') {
      expect(outcome.plan.goal).toBe('写周报')
      expect(outcome.plan.executionPlan).toBe('收集数据；撰写；审阅')
    }
    expect(calls).toEqual(['session/create', 'session/prompt', 'session/page', 'session/page'])
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('accepts a fenced JSON block around the plan', async () => {
    const { deps } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': pageResult(completedRecords(`说明文字\n\`\`\`json\n${PLAN_JSON}\n\`\`\``)),
    })
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome.state).toBe('read')
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('answers unavailable with a named code when the reply is not parseable JSON', async () => {
    const { deps } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': pageResult(completedRecords('我无法给出结构化计划')),
    })
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome).toEqual({ state: 'unavailable', code: 'kickoff-plan-unparseable' })
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('answers unavailable when a required field is missing or empty', async () => {
    const partial = JSON.stringify({ goal: 'x', scope: 'y' })
    const { deps } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': pageResult(completedRecords(partial)),
    })
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome).toEqual({ state: 'unavailable', code: 'kickoff-plan-unparseable' })
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('maps a failed turn end to a named unavailable code', async () => {
    const { deps } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': pageResult([
        record(1, 'turn/start', { turn: 1 }),
        record(2, 'turn/end', { reason: { kind: 'error' } }),
      ]),
    })
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome).toEqual({ state: 'unavailable', code: 'kickoff-plan-turn-error' })
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('propagates bridge failures as named codes without fabricating a plan', async () => {
    const { deps } = makeDeps({
      'session/create': { ok: false, code: 'bridge-host-not-ready' },
    })
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome).toEqual({ state: 'unavailable', code: 'bridge-host-not-ready' })
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('times out, best-effort cancels, and answers kickoff-plan-timeout', async () => {
    const calls: string[] = []
    const { deps } = makeDeps({
      'session/create': { ok: true, result: { sessionId: 'sess-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/page': pageResult([record(1, 'turn/start', { turn: 1 })]),
      'session/cancel': { ok: true, result: {} },
    }, calls)
    deps.now = (() => { let t = 0; return () => (t += 200_000) })()
    deps.timeoutMs = 1
    const outcome = await createKickoffPlanner(deps).plan('目标')
    expect(outcome).toEqual({ state: 'unavailable', code: 'kickoff-plan-timeout' })
    expect(calls).toContain('session/cancel')
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })

  it('refuses an empty or oversized goal before touching the bridge', async () => {
    const calls: string[] = []
    const { deps } = makeDeps({}, calls)
    const planner = createKickoffPlanner(deps)
    expect(await planner.plan('   ')).toEqual({ state: 'unavailable', code: 'kickoff-plan-goal-invalid' })
    expect(await planner.plan('x'.repeat(20_000))).toEqual({ state: 'unavailable', code: 'kickoff-plan-goal-invalid' })
    expect(calls).toEqual([])
    rmSync(deps.scratchDir, { recursive: true, force: true })
  })
})

describe('kickoffDraftPorts goal reader', () => {
  const ports = (gate: DraftGate) => kickoffDraftPorts({
    sageRoot: mkdtempSync(join(tmpdir(), 'kickoff-ports-')),
    callBridge: async () => ({ ok: false, code: 'unused' }),
    nextId: () => 'id',
    listDrafts: () => gate,
  })

  it('maps the draft gate honestly: locked→missing, unreadable→named unavailable, ready→goal or missing', async () => {
    const draft = { draftId: 'draft-1', fields: { goal: '评估德国市场' } } as never
    expect(await ports({ state: 'locked' }).draftKickoffGoal({ draftId: 'draft-1' }))
      .toEqual({ state: 'missing' })
    expect(await ports({ state: 'unreadable', drafts: [], code: 'draft-unreadable' }).draftKickoffGoal({ draftId: 'draft-1' }))
      .toEqual({ state: 'unavailable', code: 'draft-unreadable' })
    expect(await ports({ state: 'ready', drafts: [draft] }).draftKickoffGoal({ draftId: 'draft-1' }))
      .toEqual({ state: 'read', goal: '评估德国市场' })
    expect(await ports({ state: 'ready', drafts: [draft] }).draftKickoffGoal({ draftId: 'draft-ghost' }))
      .toEqual({ state: 'missing' })
  })
})
