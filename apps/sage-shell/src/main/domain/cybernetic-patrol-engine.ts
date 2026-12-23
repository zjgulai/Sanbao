import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import type { PatrolSqliteStore, PatrolRunState } from '../../persistence/patrol-sqlite-store.js'

export const PATROL_RECHECK_DELAYS_MS = [4, 24, 72].map(hours => hours * 3600_000)
/** Orphaned patrol runs are reconciled every 30s; due rechecks use a dynamic timer. */
export const PATROL_ORPHAN_RECONCILE_INTERVAL_MS = 30_000
const PATROL_DUE_FALLBACK_MS = 60_000
const PATROL_DUE_RETRY_MS = 30_000
const MAX_TIMER_DELAY_MS = 2_147_483_647
export interface CyberneticPatrolPlan {
  readonly planId: string
  readonly matterId: string
  readonly skuCode: string
  readonly market: string
  readonly minInventoryCoveragePct: number
  readonly minMarginPct: number
}
export interface PatrolNotice {
  readonly matterId: string
  readonly planId: string
  readonly kind: 'approval-required' | 'rollback-required'
  readonly summary: string
}
export type CyberneticPatrolOutcome =
  | { readonly state: 'healthy'; readonly costMicroUsd: 0; readonly modelCalls: 0; readonly seq: number }
  | { readonly state: 'approval-required'; readonly costMicroUsd: 0; readonly modelCalls: 0; readonly anomalies: readonly string[] }
  | { readonly state: 'busy' }
  | { readonly state: 'unverified' | 'refused'; readonly code: string }
export interface CyberneticPatrolDeps {
  readonly ledger: LedgerSqliteStore
  readonly store: PatrolSqliteStore
  readonly bootId: string
  readonly nowMs?: () => number
  /** Test seam: source of timer jitter in [0, 1); production uses Math.random. */
  readonly random?: () => number
  readonly authorizeMatter: (matterId: string) => Promise<boolean>
  readonly notify: (notice: PatrolNotice) => void | Promise<void>
  /** Prepares a human-decision request; it must not execute a model or an external mutation. */
  readonly requestPrescription?: (plan: CyberneticPatrolPlan, anomalies: readonly string[]) => void | Promise<void>
  readonly validateExecutionReceipt?: (receiptId: string, matterId: string) => Promise<boolean>
  /** SAGE-W5-04: a degraded recheck is human-relevant ground truth for the eval harvest.
   *  Observers must not mutate state, and a throwing observer never breaks the recheck. */
  readonly onRollbackRequired?: (input: {
    readonly matterId: string
    readonly planId: string
    readonly taskId: string
    readonly baseline: Readonly<Record<string, number>>
    readonly metrics: Readonly<Record<string, number>>
  }) => void
}

function validPlan(plan: CyberneticPatrolPlan): boolean {
  return [plan.planId, plan.matterId, plan.skuCode, plan.market].every(v => !!v && v.length <= 256 && !/[\u0000-\u001f]/u.test(v))
    && Number.isFinite(plan.minInventoryCoveragePct) && plan.minInventoryCoveragePct >= 0 && plan.minInventoryCoveragePct <= 100
    && Number.isFinite(plan.minMarginPct) && plan.minMarginPct >= 0 && plan.minMarginPct <= 100
}
function readVerifiedMetrics(deps: CyberneticPatrolDeps, plan: Pick<CyberneticPatrolPlan, 'matterId' | 'skuCode' | 'market'>, nowMs: number) {
  const metrics: Record<string, number> = {}
  for (const fact of deps.ledger.listVerifiedBusinessFacts(plan)) {
    if (!fact.approvedBy || !/^[a-f0-9]{64}$/iu.test(fact.sourceSha256) || !Number.isFinite(fact.metricValueNum)) continue
    if (fact.validUntil !== null && (!Number.isFinite(Date.parse(fact.validUntil)) || Date.parse(fact.validUntil) <= nowMs)) continue
    metrics[fact.metricKey] = fact.metricValueNum
  }
  return metrics
}

/** Sense and Gate are deterministic. No default callback runs a model or changes a real store. */
export function createCyberneticPatrolEngine(deps: CyberneticPatrolDeps) {
  const now = deps.nowMs ?? Date.now
  const random = deps.random ?? Math.random
  const heartbeatTimers = new Set<ReturnType<typeof setInterval>>()
  let dueTimer: ReturnType<typeof setTimeout> | null = null
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null
  let started = false
  let stopped = false
  let verifying = false
  const authorized = async (matterId: string): Promise<boolean> => {
    if (stopped) return false
    try { return await deps.authorizeMatter(matterId) && !stopped } catch { return false }
  }
  const verifyDue = async (): Promise<void> => {
    if (stopped || verifying) return
    verifying = true
    try {
      for (const task of deps.store.dueRechecks(now())) {
        if (!await authorized(task.matterId)) continue
        const metrics = readVerifiedMetrics(deps, task, now())
        const entries = Object.entries(task.baseline)
        if (entries.length === 0 || entries.some(([key]) => metrics[key] === undefined)) {
          if (!stopped) deps.store.finishRecheck(task.taskId, 'UNVERIFIED')
          continue
        }
        const degraded = entries.some(([key, baseline]) => {
          const actual = metrics[key]!
          if (baseline <= 0) return false
          return /roas|margin|revenue/iu.test(key) ? actual <= baseline * 0.8 : /cpa|cost/iu.test(key) && actual >= baseline * 1.2
        })
        if (!await authorized(task.matterId)) continue
        const state = degraded ? 'ROLLBACK_REQUIRED' : 'VERIFIED'
        if (deps.store.finishRecheck(task.taskId, state) && degraded) {
          await deps.notify({ matterId: task.matterId, planId: task.planId, kind: 'rollback-required', summary: '复核指标恶化达到20%；请核对处方与执行回执，并逐次审批回滚。' })
          try { deps.onRollbackRequired?.({ matterId: task.matterId, planId: task.planId, taskId: task.taskId, baseline: task.baseline, metrics }) } catch { /* observers never break a recheck */ }
        }
      }
    } finally { verifying = false }
  }
  const clearDueTimer = (): void => {
    if (dueTimer !== null) {
      clearTimeout(dueTimer)
      dueTimer = null
    }
  }
  const clearReconcileTimer = (): void => {
    if (reconcileTimer !== null) {
      clearTimeout(reconcileTimer)
      reconcileTimer = null
    }
  }
  const withJitter = (delayMs: number): number => {
    const span = Math.min(1_000, Math.floor(delayMs * 0.05))
    return span > 0 ? delayMs + Math.floor(random() * (span + 1)) : delayMs
  }
  const scheduleDue = (overdueDelayMs: number): void => {
    if (stopped) return
    clearDueTimer()
    let baseDelayMs: number
    try {
      const nextDueAtMs = deps.store.nextPendingRecheckDueAtMs()
      if (nextDueAtMs === null) {
        baseDelayMs = PATROL_DUE_FALLBACK_MS
      } else {
        const remaining = nextDueAtMs - now()
        // SQL dueRechecks uses a strict `due_at_ms < nowMs` bound; +1ms guarantees a task
        // scheduled at exactly its due instant is eligible when the timer fires.
        baseDelayMs = remaining >= 0 ? remaining + 1 : overdueDelayMs
      }
    } catch {
      baseDelayMs = PATROL_DUE_RETRY_MS
    }
    const delayMs = baseDelayMs > 0 ? withJitter(baseDelayMs) : 0
    const waitMs = Number.isFinite(delayMs) ? Math.max(0, Math.min(delayMs, MAX_TIMER_DELAY_MS)) : PATROL_DUE_RETRY_MS
    dueTimer = setTimeout(() => {
      dueTimer = null
      if (stopped) return
      void verifyDue().catch(() => undefined).finally(() => {
        if (!stopped) scheduleDue(PATROL_DUE_RETRY_MS)
      })
    }, waitMs)
    dueTimer.unref()
  }
  const runReconcile = (): void => {
    try {
      deps.store.reconcileOrphans(deps.bootId, now())
    } catch {
      // Keep the scheduler alive; the next 30s reconcile tick retries.
    }
  }
  const scheduleReconcile = (): void => {
    if (stopped) return
    clearReconcileTimer()
    const waitMs = Math.min(withJitter(PATROL_ORPHAN_RECONCILE_INTERVAL_MS), MAX_TIMER_DELAY_MS)
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null
      if (stopped) return
      runReconcile()
      scheduleReconcile()
    }, waitMs)
    reconcileTimer.unref()
  }
  const engine = {
    async run(plan: CyberneticPatrolPlan): Promise<CyberneticPatrolOutcome> {
      if (!validPlan(plan)) return { state: 'refused', code: 'patrol-plan-invalid' }
      if (!await authorized(plan.matterId)) return { state: 'refused', code: 'patrol-matter-not-authorized' }
      deps.store.reconcileOrphans(deps.bootId, now())
      const claim = deps.store.claimRun(plan.planId, plan.matterId, deps.bootId, now())
      if (claim.state === 'busy') return claim
      const heartbeat = setInterval(() => { if (!stopped) deps.store.heartbeat(plan.planId, claim.seq, deps.bootId, now()) }, 10_000)
      heartbeat.unref()
      heartbeatTimers.add(heartbeat)
      const finish = (state: Exclude<PatrolRunState, 'RUNNING' | 'RECONCILING'>, result: object) =>
        !stopped && deps.store.finishRun(plan.planId, claim.seq, deps.bootId, state, JSON.stringify(result), now())
      try {
        const metrics = readVerifiedMetrics(deps, plan, now())
        if (metrics.inventoryCoveragePct === undefined || metrics.netMarginPct === undefined) {
          finish('UNVERIFIED', { reason: 'facts-missing-or-expired' })
          return { state: 'unverified', code: 'patrol-facts-missing-or-expired' }
        }
        const anomalies = []
        if (metrics.inventoryCoveragePct < plan.minInventoryCoveragePct) anomalies.push('库存覆盖率低于核准阈值')
        if (metrics.netMarginPct < plan.minMarginPct) anomalies.push('净毛利率低于核准阈值')
        if (!await authorized(plan.matterId)) return { state: 'refused', code: 'patrol-matter-not-authorized' }
        const terminal = anomalies.length ? 'APPROVAL_REQUIRED' : 'HEALTHY'
        if (!finish(terminal, { metrics, anomalies })) return { state: 'refused', code: 'patrol-owner-stale' }
        deps.ledger.recordAuditCheckpoint({
          eventId: `patrol:${plan.planId}:${claim.seq}`, matterId: plan.matterId, checkpoint: 'TERMINAL',
          actor: 'local-patrol', toolOrAction: 'patrol-sense-gate', costMicroUsd: 0,
          eventData: { planId: plan.planId, seq: claim.seq, state: terminal, modelCalls: 0 },
          recordedAt: new Date(now()).toISOString(),
        })
        if (anomalies.length) {
          await deps.requestPrescription?.(plan, anomalies)
          if (!stopped) await deps.notify({ matterId: plan.matterId, planId: plan.planId, kind: 'approval-required', summary: anomalies.join('；') })
          return { state: 'approval-required', costMicroUsd: 0, modelCalls: 0, anomalies }
        }
        return { state: 'healthy', costMicroUsd: 0, modelCalls: 0, seq: claim.seq }
      } finally {
        clearInterval(heartbeat)
        heartbeatTimers.delete(heartbeat)
      }
    },
    async registerExecutedPrescription(input: {
      readonly plan: CyberneticPatrolPlan
      readonly actionId: string
      readonly receiptId: string
      readonly baseline: Readonly<Record<string, number>>
    }) {
      if (!validPlan(input.plan) || !await authorized(input.plan.matterId)
        || !await deps.validateExecutionReceipt?.(input.receiptId, input.plan.matterId)) return { state: 'refused' as const, code: 'patrol-execution-receipt-required' }
      const baseline = Object.fromEntries(Object.entries(input.baseline).filter(([key]) => /^(cpa|roas|netMarginPct|netRevenue)$/u.test(key)))
      if (Object.keys(baseline).length === 0 || Object.values(baseline).some(v => !Number.isFinite(v) || v <= 0)) return { state: 'refused' as const, code: 'patrol-baseline-invalid' }
      const scheduledAt = now()
      if (!await authorized(input.plan.matterId)) return { state: 'refused' as const, code: 'patrol-matter-not-authorized' }
      deps.store.scheduleRechecks(PATROL_RECHECK_DELAYS_MS.map(delay => ({
        taskId: `${input.plan.planId}:${input.actionId}:${delay}`, planId: input.plan.planId,
        matterId: input.plan.matterId, actionId: input.actionId, receiptId: input.receiptId,
        skuCode: input.plan.skuCode, market: input.plan.market, baseline, dueAtMs: scheduledAt + delay, state: 'PENDING',
      })))
      if (started && !stopped) scheduleDue(PATROL_DUE_RETRY_MS)
      return { state: 'scheduled' as const, count: 3 }
    },
    verifyDue,
    start() {
      if (stopped || started) return
      started = true
      runReconcile()
      scheduleDue(0)
      scheduleReconcile()
    },
    stop() {
      stopped = true
      started = false
      clearDueTimer()
      clearReconcileTimer()
      for (const timer of heartbeatTimers) clearInterval(timer)
      heartbeatTimers.clear()
    },
  }
  return engine
}
