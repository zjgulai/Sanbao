/** ADR-0441 / B6: the Playbook store behind frames 22 (save) and 59 (run).
 *
 *  The risks this file guards:
 *    - a Playbook silently copying matter/expert facts instead of referencing them,
 *    - a save that "succeeds" while the file was never written,
 *    - a run that claims more than "this was started" (there is no execution runtime),
 *    - an unknown ref being treated as a runnable Playbook.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function store(options: { readonly writable?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sage-playbook-'))
  roots.push(root)
  let n = 0
  return {
    root,
    filePath: join(root, 'playbooks.json'),
    runsFilePath: join(root, 'runs.json'),
    store: createPlaybookStore({
      ...(options.writable === false ? {} : { filePath: join(root, 'playbooks.json'), runsFilePath: join(root, 'runs.json') }),
      now: () => '2026-11-07T00:00:00.000Z',
      nextId: () => `playbook-${String(++n)}`,
    }),
  }
}

describe('the Playbook store (ADR-0441 / B6)', () => {
  it('saves a named Playbook with its ordered steps and where it came from', () => {
    const h = store()
    const outcome = h.store.save({
      name: '上架前检查',
      savedFrom: 'delivery',
      steps: [{ instruction: '核对库存', expertRef: 'expert:pricing' }, { instruction: '生成文案', expertRef: null }],
    })
    expect(outcome.state).toBe('saved')
    if (outcome.state !== 'saved') return
    expect(outcome.playbook.name).toBe('上架前检查')
    expect(outcome.playbook.savedFrom).toBe('delivery')
    // Ordinals are assigned from array order so a reorder is visible, never implied.
    expect(outcome.playbook.steps.map(step => step.ordinal)).toEqual([1, 2])
    expect(outcome.playbook.steps[0]?.expertRef).toBe('expert:pricing')
    expect(h.store.list().playbooks).toHaveLength(1)
  })

  it('actually writes the file, so a save is not just an in-memory claim', () => {
    const h = store()
    h.store.save({ name: 'A', steps: [{ instruction: 'do one thing' }] })
    const written = JSON.parse(readFileSync(h.filePath, 'utf8')) as unknown[]
    expect(Array.isArray(written)).toBe(true)
    expect(written).toHaveLength(1)
    // A fresh store over the same file sees it — this is the restart check.
    const reopened = createPlaybookStore({ filePath: h.filePath, runsFilePath: h.runsFilePath, now: () => 't' })
    expect(reopened.list().playbooks.map(book => book.name)).toEqual(['A'])
  })

  it('refuses a malformed Playbook instead of saving a shorter one', () => {
    const h = store()
    expect(h.store.save({}).state).toBe('refused')
    expect(h.store.save({ name: '', steps: [{ instruction: 'x' }] })).toMatchObject({ code: 'invalid-playbook-name' })
    expect(h.store.save({ name: 'A', steps: [] })).toMatchObject({ code: 'invalid-playbook-steps' })
    expect(h.store.save({ name: 'A', steps: [{ instruction: '' }] })).toMatchObject({ code: 'invalid-playbook-steps' })
    expect(h.store.save({ name: 'A', steps: [{ instruction: 'ok' }, { nope: 1 }] })).toMatchObject({ code: 'invalid-playbook-steps' })
    // One bad step invalidates the whole Playbook: no partial adoption.
    expect(h.store.list().playbooks).toHaveLength(0)
  })

  it('records a run as started with step-level unrun status, and never claims it finished (ADR-0493 P1)', () => {
    const h = store()
    const saved = h.store.save({ name: 'B', steps: [{ instruction: 'one', expertRef: 'AGT-001' }, { instruction: 'two' }] })
    if (saved.state !== 'saved') throw new Error('setup failed')
    const outcome = h.store.run({ playbookRef: saved.playbook.playbookRef })
    expect(outcome.state).toBe('started')
    if (outcome.state !== 'started') return
    expect(outcome.run.stepCount).toBe(2)
    expect(outcome.run.playbookName).toBe('B')
    // ADR-0493 P1: steps carry explicit 'unrun' status and null outputRef/endedAt until P2 executes them.
    expect(Object.keys(outcome.run)).toEqual(['runRef', 'playbookRef', 'playbookName', 'stepCount', 'startedAt', 'steps'])
    expect(outcome.run.steps).toEqual([
      { ordinal: 1, instruction: 'one', expertRef: 'AGT-001', status: 'unrun', outputRef: null, ackRef: null, reason: null, startedAt: null, endedAt: null },
      { ordinal: 2, instruction: 'two', expertRef: null, status: 'unrun', outputRef: null, ackRef: null, reason: null, startedAt: null, endedAt: null },
    ])
    expect(h.store.runs()).toHaveLength(1)
  })

  it('refuses a run for an unknown ref exactly like a malformed one', () => {
    const h = store()
    expect(h.store.run({ playbookRef: 'playbook-does-not-exist' })).toMatchObject({ code: 'playbook-not-found' })
    expect(h.store.run({})).toMatchObject({ code: 'invalid-playbook-run' })
    expect(h.store.runs()).toHaveLength(0)
  })

  it('reads a damaged file as unavailable and refuses to overwrite it', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-playbook-'))
    roots.push(root)
    const filePath = join(root, 'playbooks.json')
    const runsFilePath = join(root, 'runs.json')
    const damaged = '{"schemaVersion":"x","entries":[{"playbookRef":"pb-1"'
    writeFileSync(filePath, damaged, 'utf8')
    const store = createPlaybookStore({ filePath, runsFilePath, now: () => '2026-11-18T00:00:00.000Z', nextId: () => 'playbook-1' })

    const listed = store.list()
    expect(listed.state).toBe('unavailable')
    expect(listed.reason).toBe('playbook-store-corrupt')
    expect(store.save({ name: '上架检查', steps: [{ instruction: '核对库存' }] }))
      .toEqual({ state: 'refused', code: 'playbook-store-corrupt' })
    expect(store.run({ playbookRef: 'pb-1' })).toEqual({ state: 'refused', code: 'playbook-store-corrupt' })
    // The damaged bytes are still there: nothing was rewritten or trimmed.
    expect(readFileSync(filePath, 'utf8')).toBe(damaged)
  })

  it('treats one unparseable record as corrupt, not as a shorter list to write back', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-playbook-'))
    roots.push(root)
    const filePath = join(root, 'playbooks.json')
    const runsFilePath = join(root, 'runs.json')
    writeFileSync(filePath, JSON.stringify([
      { playbookRef: 'pb-1', name: '好的', savedFrom: 'delivery', createdAt: 't', steps: [{ instruction: '核对库存', expertRef: null }] },
      { playbookRef: 'pb-2', name: '坏的', savedFrom: 'imported', createdAt: 't', steps: [{ instruction: '生成文案' }] },
    ]), 'utf8')
    const store = createPlaybookStore({ filePath, runsFilePath, now: () => '2026-11-18T00:00:00.000Z', nextId: () => 'playbook-1' })
    expect(store.list()).toMatchObject({ state: 'unavailable', reason: 'playbook-store-corrupt' })
    expect(store.save({ name: '新的', steps: [{ instruction: '巡检' }] }))
      .toEqual({ state: 'refused', code: 'playbook-store-corrupt' })
  })

  it('reads as unavailable when no store path is wired, rather than as an empty list', () => {
    const h = store({ writable: false })
    const listed = h.store.list()
    expect(listed.state).toBe('unavailable')
    expect(listed.reason).toBe('playbook-store-unavailable')
    // A save with nowhere to write is refused, not silently accepted.
    expect(h.store.save({ name: 'A', steps: [{ instruction: 'x' }] })).toMatchObject({ code: 'playbook-write-failed' })
    expect(h.store.list().playbooks).toHaveLength(0)
  })

  it('keeps the run log in a different file from the Playbooks', () => {
    const h = store()
    const saved = h.store.save({ name: 'C', steps: [{ instruction: 'x' }] })
    if (saved.state !== 'saved') throw new Error('setup failed')
    h.store.run({ playbookRef: saved.playbook.playbookRef })
    expect(h.filePath).not.toBe(h.runsFilePath)
    expect(JSON.parse(readFileSync(h.filePath, 'utf8'))).toHaveLength(1)
    expect(JSON.parse(readFileSync(h.runsFilePath, 'utf8'))).toHaveLength(1)
  })

  it('executes steps sequentially and persists per-step succeeded status and outputRef (ADR-0493 P2)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-playbook-p2-'))
    roots.push(root)
    const filePath = join(root, 'playbooks.json')
    const runsFilePath = join(root, 'runs.json')
    const executedOrder: Array<{ ordinal: number, expertRef: string | null, instruction: string }> = []
    let n = 0
    const s = createPlaybookStore({
      filePath,
      runsFilePath,
      now: () => '2026-11-17T02:00:00.000Z',
      nextId: () => `pb-p2-${String(++n)}`,
      validateExpertRef: (ref) => ref === 'AGT-001' ? { ok: true } : { ok: false, reason: 'expert-not-found' },
      executeStep: async (step) => {
        executedOrder.push({ ordinal: step.ordinal, expertRef: step.expertRef, instruction: step.instruction })
        return { status: 'succeeded', outputRef: `req-${String(step.ordinal)}` }
      },
    })
    const saved = s.save({
      name: '顺序执行验收',
      steps: [
        { instruction: '核对德文站合规', expertRef: 'AGT-001' },
        { instruction: '生成上架清单', expertRef: null },
      ],
    })
    if (saved.state !== 'saved') throw new Error('setup failed')
    const outcome = await s.run({ playbookRef: saved.playbook.playbookRef })
    expect(outcome.state).toBe('started')
    if (outcome.state !== 'started') return
    expect(executedOrder).toEqual([
      { ordinal: 1, expertRef: 'AGT-001', instruction: '核对德文站合规' },
      { ordinal: 2, expertRef: null, instruction: '生成上架清单' },
    ])
    expect(outcome.run.steps).toEqual([
      {
        ordinal: 1,
        instruction: '核对德文站合规',
        expertRef: 'AGT-001',
        status: 'succeeded',
        outputRef: 'req-1',
        ackRef: null,
        reason: null,
        startedAt: '2026-11-17T02:00:00.000Z',
        endedAt: '2026-11-17T02:00:00.000Z',
      },
      {
        ordinal: 2,
        instruction: '生成上架清单',
        expertRef: null,
        status: 'succeeded',
        outputRef: 'req-2',
        ackRef: null,
        reason: null,
        startedAt: '2026-11-17T02:00:00.000Z',
        endedAt: '2026-11-17T02:00:00.000Z',
      },
    ])
    // Re-open from disk to prove step results were durably persisted.
    const reopened = createPlaybookStore({ filePath, runsFilePath, now: () => 't' })
    expect(reopened.runs()[0]?.steps?.map((st) => [st.ordinal, st.status, st.outputRef])).toEqual([
      [1, 'succeeded', 'req-1'],
      [2, 'succeeded', 'req-2'],
    ])
  })

  it('records failed reason and marks remaining steps as skipped when expertRef validation or step execution fails (ADR-0493 P2)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-playbook-p2-fail-'))
    roots.push(root)
    const filePath = join(root, 'playbooks.json')
    const runsFilePath = join(root, 'runs.json')
    let execCalls = 0
    const s = createPlaybookStore({
      filePath,
      runsFilePath,
      now: () => '2026-11-17T03:00:00.000Z',
      validateExpertRef: (ref) => ref === 'AGT-VALID' ? { ok: true } : { ok: false, reason: 'expert-not-found' },
      executeStep: async () => {
        execCalls += 1
        return { status: 'succeeded', outputRef: 'ok' }
      },
    })
    const saved = s.save({
      name: '异常中断编排',
      steps: [
        { instruction: '未知专家步骤', expertRef: 'AGT-UNKNOWN' },
        { instruction: '后续步骤不应被静默执行', expertRef: 'AGT-VALID' },
      ],
    })
    if (saved.state !== 'saved') throw new Error('setup failed')
    const outcome = await s.run({ playbookRef: saved.playbook.playbookRef })
    expect(outcome.state).toBe('started')
    if (outcome.state !== 'started') return
    expect(execCalls).toBe(0)
    expect(outcome.run.steps?.map((st) => ({ ordinal: st.ordinal, status: st.status, reason: st.reason }))).toEqual([
      { ordinal: 1, status: 'failed', reason: 'expert-not-found' },
      { ordinal: 2, status: 'skipped', reason: 'previous-step-failed' },
    ])
  })

  it('refuses invalid dependsOn (self-dependency or forward reference) and dispatches independent steps concurrently in waves (ADR-0493 P3)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-playbook-p3-'))
    roots.push(root)
    const filePath = join(root, 'playbooks.json')
    const runsFilePath = join(root, 'runs.json')
    let activeCount = 0
    let maxConcurrent = 0
    const waves: number[] = []
    const s = createPlaybookStore({
      filePath,
      runsFilePath,
      now: () => '2026-11-17T04:00:00.000Z',
      validateExpertRef: () => ({ ok: true }),
      executeStep: async (step) => {
        activeCount += 1
        if (activeCount > maxConcurrent) maxConcurrent = activeCount
        waves.push(step.ordinal)
        await new Promise((resolve) => setTimeout(resolve, 15))
        activeCount -= 1
        return { status: 'succeeded', outputRef: `out-${String(step.ordinal)}` }
      },
    })
    // Self-reference and forward reference must be refused.
    expect(s.save({ name: 'Bad1', steps: [{ instruction: 's1', dependsOn: [1] }] })).toMatchObject({ code: 'invalid-playbook-steps' })
    expect(s.save({ name: 'Bad2', steps: [{ instruction: 's1' }, { instruction: 's2', dependsOn: [2] }] })).toMatchObject({ code: 'invalid-playbook-steps' })

    // Step 1 and Step 2 have no dependencies (parallel wave 1); Step 3 depends on [1, 2] (wave 2).
    const saved = s.save({
      name: '多专家并行编排',
      steps: [
        { instruction: '采集欧洲站价格', expertRef: 'AGT-001', dependsOn: [] },
        { instruction: '核查欧盟合规', expertRef: 'AGT-002', dependsOn: [] },
        { instruction: '汇总上架决策', expertRef: 'AGT-003', dependsOn: [1, 2] },
      ],
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return
    const outcome = await s.run({ playbookRef: saved.playbook.playbookRef })
    expect(outcome.state).toBe('started')
    if (outcome.state !== 'started') return
    // Wave 1 ran steps 1 & 2 concurrently (maxConcurrent === 2), followed by step 3 in Wave 2.
    expect(maxConcurrent).toBe(2)
    expect(waves).toEqual([1, 2, 3])
    expect(outcome.run.steps?.map((st) => ({ ordinal: st.ordinal, status: st.status, outputRef: st.outputRef, dependsOn: st.dependsOn }))).toEqual([
      { ordinal: 1, status: 'succeeded', outputRef: 'out-1', dependsOn: [] },
      { ordinal: 2, status: 'succeeded', outputRef: 'out-2', dependsOn: [] },
      { ordinal: 3, status: 'succeeded', outputRef: 'out-3', dependsOn: [1, 2] },
    ])
  })
})
