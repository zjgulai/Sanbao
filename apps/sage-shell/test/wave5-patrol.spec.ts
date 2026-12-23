import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { createPatrolSqliteStore } from '../src/persistence/patrol-sqlite-store.js'
import { createCyberneticPatrolEngine, PATROL_ORPHAN_RECONCILE_INTERVAL_MS, PATROL_RECHECK_DELAYS_MS } from '../src/main/domain/cybernetic-patrol-engine.js'

const roots: string[] = []
const closers: (() => void)[] = []
afterEach(() => {
  for (const close of closers.splice(0)) close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sage-patrol-')))
  roots.push(root)
  const ledger = openLedgerSqliteStore({ sageRoot: root })
  const patrol = createPatrolSqliteStore(ledger)
  closers.push(() => ledger.close())
  let nowMs = Date.parse('2026-12-14T10:00:00Z')
  const now = () => nowMs
  return { root, ledger, patrol, now, advance: (delta: number) => { nowMs += delta } }
}

function seed(f: ReturnType<typeof fixture>, metrics: Record<string, number>) {
  for (const [metricKey, metricValueNum] of Object.entries(metrics)) {
    f.ledger.upsertVerifiedBusinessFact({
      factId: `fact:${metricKey}`, matterId: 'matter:patrol', skuCode: 'SKU-1', market: 'US',
      metricKey, metricValueNum, unit: 'number', approvedBy: 'user-test',
      sourceSha256: 'a'.repeat(64), validUntil: new Date(f.now() + 24 * 3600_000).toISOString(),
    })
  }
}

const plan = { planId: 'plan-1', matterId: 'matter:patrol', skuCode: 'SKU-1', market: 'US', minInventoryCoveragePct: 90, minMarginPct: 15 }

describe('Wave 5 persistent cybernetic patrol', () => {
  it('writes one zero-cost health checkpoint and makes no external or model call', async () => {
    const f = fixture()
    seed(f, { inventoryCoveragePct: 99, netMarginPct: 24 })
    const notify = vi.fn()
    const requestPrescription = vi.fn()
    const engine = createCyberneticPatrolEngine({ ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-A', authorizeMatter: async () => true, notify, requestPrescription })
    const result = await engine.run(plan)
    expect(result).toMatchObject({ state: 'healthy', costMicroUsd: 0, modelCalls: 0 })
    expect(notify).not.toHaveBeenCalled()
    expect(requestPrescription).not.toHaveBeenCalled()
    expect(f.ledger.listAuditEvents(plan.matterId).at(-1)).toMatchObject({ checkpoint: 'TERMINAL', costMicroUsd: 0 })
    engine.stop()
  })

  it('does not call absent evidence healthy or read protected records after authorization denial', async () => {
    const f = fixture()
    const notify = vi.fn()
    const engine = createCyberneticPatrolEngine({ ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-A', authorizeMatter: async () => true, notify })
    expect(await engine.run(plan)).toMatchObject({ state: 'unverified', code: 'patrol-facts-missing-or-expired' })
    seed(f, { inventoryCoveragePct: 99, netMarginPct: 24 })
    f.advance(25 * 3600_000)
    expect(await engine.run(plan)).toMatchObject({ state: 'unverified' })
    engine.stop()
    const denied = createCyberneticPatrolEngine({ ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-B', authorizeMatter: async () => false, notify })
    expect(await denied.run(plan)).toMatchObject({ state: 'refused', code: 'patrol-matter-not-authorized' })
    denied.stop()
  })

  it('requires approval for anomalies rather than automatically changing external budgets', async () => {
    const f = fixture()
    seed(f, { inventoryCoveragePct: 70, netMarginPct: 12 })
    const notify = vi.fn()
    const requestPrescription = vi.fn()
    const engine = createCyberneticPatrolEngine({ ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-A', authorizeMatter: async () => true, notify, requestPrescription })
    expect(await engine.run(plan)).toMatchObject({ state: 'approval-required', modelCalls: 0 })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(requestPrescription).toHaveBeenCalledTimes(1)
    engine.stop()
  })

  it('reconciles a lost owner within 15 seconds and refuses stale-owner writes', () => {
    const f = fixture()
    const claimed = f.patrol.claimRun(plan.planId, plan.matterId, 'boot-old', f.now())
    expect(claimed.state).toBe('claimed')
    if (claimed.state !== 'claimed') throw new Error('run not claimed')
    f.patrol.reconcileOrphans('boot-new', f.now())
    f.advance(15_001)
    expect(f.patrol.reconcileOrphans('boot-new', f.now())).toBe(1)
    expect(f.patrol.getRun(plan.planId)?.state).toBe('INTERRUPTED_RECOVERABLE')
    const next = f.patrol.claimRun(plan.planId, plan.matterId, 'boot-new', f.now())
    expect(next.state).toBe('claimed')
    if (next.state !== 'claimed') throw new Error('next not claimed')
    expect(next.seq).toBeGreaterThan(claimed.seq)
    expect(f.patrol.finishRun(plan.planId, claimed.seq, 'boot-old', 'HEALTHY', '{}', f.now())).toBe(false)
    expect(f.patrol.heartbeat(plan.planId, next.seq, 'boot-new', f.now())).toBe(true)
  })

  it('requires a live execution receipt and persists exact 4h/24h/72h verification tasks', async () => {
    const f = fixture()
    seed(f, { inventoryCoveragePct: 99, netMarginPct: 24, cpa: 10, roas: 4 })
    const validateExecutionReceipt = vi.fn(async receipt => receipt === 'receipt:approved-executed')
    const notify = vi.fn()
    const engine = createCyberneticPatrolEngine({ ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-A', authorizeMatter: async () => true, validateExecutionReceipt, notify })
    expect(await engine.registerExecutedPrescription({ plan, actionId: 'ad-1', receiptId: 'fake', baseline: { cpa: 10, roas: 4 } })).toMatchObject({ state: 'refused' })
    expect(await engine.registerExecutedPrescription({ plan, actionId: 'ad-1', receiptId: 'receipt:approved-executed', baseline: { cpa: 10, roas: 4 } })).toMatchObject({ state: 'scheduled', count: 3 })
    const tasks = f.patrol.listRechecks(plan.matterId)
    expect(tasks.map(t => t.dueAtMs - f.now())).toEqual(PATROL_RECHECK_DELAYS_MS)
    f.advance(4 * 3600_000 + 1)
    seed(f, { inventoryCoveragePct: 99, netMarginPct: 24, cpa: 12.5, roas: 3 })
    await engine.verifyDue()
    expect(f.patrol.listRechecks(plan.matterId)[0]?.state).toBe('ROLLBACK_REQUIRED')
    expect(notify).toHaveBeenCalledTimes(1)
    engine.stop()
    const reopened = createPatrolSqliteStore(f.ledger)
    expect(reopened.listRechecks(plan.matterId)).toHaveLength(3)
  })
})

describe('Wave H2 SANBAO-34 dynamic patrol scheduler', () => {
  it('replaces the 1Hz SQLite poll with dynamic due setTimeout, 30s reconcile, unref and idempotent stop', async () => {
    vi.useFakeTimers()
    let engine: ReturnType<typeof createCyberneticPatrolEngine> | null = null
    try {
      const f = fixture()
      engine = createCyberneticPatrolEngine({
        ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-h2',
        authorizeMatter: async () => true, notify: vi.fn(), random: () => 0,
      })
      const reconcileSpy = vi.spyOn(f.patrol, 'reconcileOrphans')
      const dueSpy = vi.spyOn(f.patrol, 'dueRechecks')
      const nextDueSpy = vi.spyOn(f.patrol, 'nextPendingRecheckDueAtMs')
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')

      engine.start()
      engine.start()
      expect(reconcileSpy).toHaveBeenCalledTimes(1)
      expect(nextDueSpy).toHaveBeenCalledTimes(1)
      expect(setIntervalSpy).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(2)
      expect(PATROL_ORPHAN_RECONCILE_INTERVAL_MS).toBe(30_000)
      const engineSource = readFileSync(new URL('../src/main/domain/cybernetic-patrol-engine.ts', import.meta.url), 'utf8')
      expect(engineSource).toContain('dueTimer.unref()')
      expect(engineSource).toContain('reconcileTimer.unref()')
      expect(engineSource).toContain('nextPendingRecheckDueAtMs()')

      // A 1s tick no longer runs any SQLite query.
      await vi.advanceTimersByTimeAsync(1_000)
      expect(dueSpy).not.toHaveBeenCalled()
      expect(reconcileSpy).toHaveBeenCalledTimes(1)

      // Orphan reconciliation fires on the 30s cycle.
      await vi.advanceTimersByTimeAsync(29_000)
      expect(reconcileSpy).toHaveBeenCalledTimes(2)
      expect(dueSpy).not.toHaveBeenCalled()

      // Without pending rechecks, the fallback due timer fires at 60s and reschedules itself.
      await vi.advanceTimersByTimeAsync(30_000)
      expect(dueSpy).toHaveBeenCalledTimes(1)
      expect(reconcileSpy).toHaveBeenCalledTimes(3)

      engine.stop()
      expect(vi.getTimerCount()).toBe(0)
      const reconcileAfterStop = reconcileSpy.mock.calls.length
      const dueAfterStop = dueSpy.mock.calls.length
      await vi.advanceTimersByTimeAsync(120_000)
      expect(reconcileSpy).toHaveBeenCalledTimes(reconcileAfterStop)
      expect(dueSpy).toHaveBeenCalledTimes(dueAfterStop)
      engine.start()
      expect(vi.getTimerCount()).toBe(0)
      expect(reconcileSpy).toHaveBeenCalledTimes(reconcileAfterStop)
    } finally {
      engine?.stop()
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })

  it('times due verification from nextPendingRecheckDueAtMs with jitter and reschedules for the next pending task', async () => {
    vi.useFakeTimers()
    let engine: ReturnType<typeof createCyberneticPatrolEngine> | null = null
    try {
      const f = fixture()
      seed(f, { inventoryCoveragePct: 99, netMarginPct: 24 })
      const verifyDueCalls: number[] = []
      const originalDueRechecks = f.patrol.dueRechecks
      const dueSpy = vi.spyOn(f.patrol, 'dueRechecks').mockImplementation((nowMs: number) => {
        verifyDueCalls.push(nowMs)
        return originalDueRechecks.call(f.patrol, nowMs)
      })
      const nextDueSpy = vi.spyOn(f.patrol, 'nextPendingRecheckDueAtMs')
      const randomSpy = vi.fn(() => 0.99)
      engine = createCyberneticPatrolEngine({
        ledger: f.ledger, store: f.patrol, nowMs: f.now, bootId: 'boot-h2',
        authorizeMatter: async () => true, notify: vi.fn(),
        validateExecutionReceipt: async () => true,
        random: randomSpy,
      })
      engine.start()
      await expect(engine.registerExecutedPrescription({
        plan, actionId: 'act-1', receiptId: 'rcpt-1', baseline: { netMarginPct: 20 },
      })).resolves.toEqual({ state: 'scheduled', count: 3 })

      expect(nextDueSpy).toHaveBeenCalled()
      expect(randomSpy).toHaveBeenCalled()
      // Earliest recheck is at +4h: dynamic delay is remaining + 1ms, plus jitter span 1000ms * 0.99.
      const baseDelay = 4 * 3600_000 + 1
      const jitter = Math.floor(0.99 * (1000 + 1))
      f.advance(baseDelay + jitter)
      await vi.advanceTimersByTimeAsync(baseDelay)
      expect(dueSpy).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(jitter - 1)
      expect(dueSpy).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      for (let i = 0; i < 8; i += 1) await Promise.resolve()
      expect(dueSpy).toHaveBeenCalledTimes(1)
      expect(verifyDueCalls).toEqual([f.now()])
      const firstRecheck = f.patrol.listRechecks(plan.matterId)
        .find((task) => task.dueAtMs === Date.parse('2026-12-14T14:00:00Z'))
      expect(firstRecheck?.state).toBe('VERIFIED')
      // Rescheduled from the next pending due instant (24h), not from a 1Hz interval.
      expect(nextDueSpy.mock.calls.length).toBeGreaterThanOrEqual(3)
      expect(vi.getTimerCount()).toBe(2)
    } finally {
      engine?.stop()
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })
})
