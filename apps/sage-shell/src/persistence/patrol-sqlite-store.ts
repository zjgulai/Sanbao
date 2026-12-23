import type { LedgerSqliteStore } from './ledger-sqlite-store.js'

export type PatrolRunState = 'RUNNING' | 'RECONCILING' | 'INTERRUPTED_RECOVERABLE' | 'HEALTHY' | 'APPROVAL_REQUIRED' | 'UNVERIFIED' | 'FAILED'
export interface PatrolRunRecord {
  readonly planId: string
  readonly matterId: string
  readonly seq: number
  readonly bootId: string
  readonly state: PatrolRunState
  readonly leaseExpiresAtMs: number
  readonly reconcilingSinceMs: number | null
  readonly resultJson: string
}
export interface PatrolRecheckTask {
  readonly taskId: string
  readonly planId: string
  readonly matterId: string
  readonly actionId: string
  readonly receiptId: string
  readonly skuCode: string
  readonly market: string
  readonly baseline: Readonly<Record<string, number>>
  readonly dueAtMs: number
  readonly state: 'PENDING' | 'VERIFIED' | 'ROLLBACK_REQUIRED' | 'UNVERIFIED'
}
export const PATROL_LEASE_MS = 90_000
export const PATROL_RECONCILE_MS = 15_000

function validId(value: string): void {
  if (!value || value.length > 256 || /[\u0000-\u001f]/u.test(value)) throw new TypeError('patrol identifier invalid')
}
function validTime(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('patrol clock invalid')
}
function mapRun(row: Record<string, unknown>): PatrolRunRecord {
  return {
    planId: String(row.plan_id), matterId: String(row.matter_id), seq: Number(row.seq),
    bootId: String(row.boot_id), state: String(row.state) as PatrolRunState,
    leaseExpiresAtMs: Number(row.lease_expires_at_ms),
    reconcilingSinceMs: row.reconciling_since_ms === null ? null : Number(row.reconciling_since_ms),
    resultJson: String(row.result_json),
  }
}
function mapTask(row: Record<string, unknown>): PatrolRecheckTask {
  return {
    taskId: String(row.task_id), planId: String(row.plan_id), matterId: String(row.matter_id),
    actionId: String(row.action_id), receiptId: String(row.receipt_id),
    skuCode: String(row.sku_code), market: String(row.market),
    baseline: JSON.parse(String(row.baseline_json)) as Record<string, number>,
    dueAtMs: Number(row.due_at_ms), state: String(row.state) as PatrolRecheckTask['state'],
  }
}

/** All persistence stays in the existing truth ledger. A compare-and-swap binds every write to its owner and seq. */
export function createPatrolSqliteStore(ledger: LedgerSqliteStore) {
  const db = ledger.rawDb
  db.exec(`
    CREATE TABLE IF NOT EXISTS patrol_runs (
      plan_id TEXT PRIMARY KEY, matter_id TEXT NOT NULL, seq INTEGER NOT NULL,
      boot_id TEXT NOT NULL, state TEXT NOT NULL, lease_expires_at_ms INTEGER NOT NULL,
      reconciling_since_ms INTEGER, result_json TEXT NOT NULL DEFAULT '{}',
      FOREIGN KEY(matter_id) REFERENCES ledger_matters(matter_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS patrol_rechecks (
      task_id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, matter_id TEXT NOT NULL,
      action_id TEXT NOT NULL, receipt_id TEXT NOT NULL, sku_code TEXT NOT NULL, market TEXT NOT NULL,
      baseline_json TEXT NOT NULL, due_at_ms INTEGER NOT NULL, state TEXT NOT NULL,
      FOREIGN KEY(matter_id) REFERENCES ledger_matters(matter_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_patrol_rechecks_due ON patrol_rechecks(state, due_at_ms);
  `)
  const getRun = (planId: string): PatrolRunRecord | null => {
    const row = db.prepare('SELECT * FROM patrol_runs WHERE plan_id = ?').get(planId)
    return row ? mapRun(row) : null
  }
  return {
    getRun,
    claimRun(planId: string, matterId: string, bootId: string, nowMs: number):
      | { readonly state: 'claimed'; readonly seq: number; readonly leaseExpiresAtMs: number }
      | { readonly state: 'busy' } {
      for (const id of [planId, matterId, bootId]) validId(id)
      validTime(nowMs)
      db.exec('BEGIN IMMEDIATE')
      try {
        const existing = getRun(planId)
        if (existing && existing.matterId !== matterId) throw new Error('patrol plan scope mismatch')
        if (existing && ['RUNNING', 'RECONCILING'].includes(existing.state)) {
          db.exec('COMMIT')
          return { state: 'busy' }
        }
        const seq = (existing?.seq ?? 0) + 1
        const expires = nowMs + PATROL_LEASE_MS
        ledger.ensureMatter(matterId, new Date(nowMs).toISOString())
        db.prepare(`INSERT INTO patrol_runs VALUES (?, ?, ?, ?, 'RUNNING', ?, NULL, '{}')
          ON CONFLICT(plan_id) DO UPDATE SET seq=excluded.seq, boot_id=excluded.boot_id,
          state='RUNNING', lease_expires_at_ms=excluded.lease_expires_at_ms, reconciling_since_ms=NULL,
          result_json='{}'`).run(planId, matterId, seq, bootId, expires)
        db.exec('COMMIT')
        return { state: 'claimed', seq, leaseExpiresAtMs: expires }
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    heartbeat(planId: string, seq: number, bootId: string, nowMs: number): boolean {
      validTime(nowMs)
      return db.prepare(`UPDATE patrol_runs SET lease_expires_at_ms = ?
        WHERE plan_id=? AND seq=? AND boot_id=? AND state='RUNNING' AND lease_expires_at_ms>?`)
        .run(nowMs + PATROL_LEASE_MS, planId, seq, bootId, nowMs).changes === 1
    },
    finishRun(planId: string, seq: number, bootId: string, state: Exclude<PatrolRunState, 'RUNNING' | 'RECONCILING'>, resultJson: string, nowMs: number): boolean {
      validTime(nowMs)
      if (Buffer.byteLength(resultJson) > 16_384) throw new Error('patrol result oversized')
      JSON.parse(resultJson)
      return db.prepare(`UPDATE patrol_runs SET state=?, result_json=?, lease_expires_at_ms=?
        WHERE plan_id=? AND seq=? AND boot_id=? AND state='RUNNING' AND lease_expires_at_ms>?`)
        .run(state, resultJson, nowMs, planId, seq, bootId, nowMs).changes === 1
    },
    reconcileOrphans(currentBootId: string, nowMs: number): number {
      validTime(nowMs)
      db.prepare(`UPDATE patrol_runs SET state='RECONCILING', reconciling_since_ms=?
        WHERE state='RUNNING' AND (boot_id<>? OR lease_expires_at_ms<=?)`)
        .run(nowMs, currentBootId, nowMs)
      return Number(db.prepare(`UPDATE patrol_runs SET state='INTERRUPTED_RECOVERABLE'
        WHERE state='RECONCILING' AND reconciling_since_ms<=?`).run(nowMs - PATROL_RECONCILE_MS).changes)
    },
    scheduleRechecks(tasks: readonly PatrolRecheckTask[]): void {
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const t of tasks) {
          for (const id of [t.taskId, t.planId, t.matterId, t.actionId, t.receiptId]) validId(id)
          validTime(t.dueAtMs)
          if (Object.values(t.baseline).some(v => !Number.isFinite(v))) throw new Error('patrol baseline invalid')
          ledger.ensureMatter(t.matterId)
          db.prepare('INSERT OR IGNORE INTO patrol_rechecks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(t.taskId, t.planId, t.matterId, t.actionId, t.receiptId, t.skuCode, t.market, JSON.stringify(t.baseline), t.dueAtMs, 'PENDING')
        }
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    listRechecks(matterId: string): readonly PatrolRecheckTask[] {
      return db.prepare('SELECT * FROM patrol_rechecks WHERE matter_id=? ORDER BY due_at_ms, task_id').all(matterId).map(mapTask)
    },
    dueRechecks(nowMs: number): readonly PatrolRecheckTask[] {
      validTime(nowMs)
      return db.prepare("SELECT * FROM patrol_rechecks WHERE state='PENDING' AND due_at_ms<=? ORDER BY due_at_ms LIMIT 32").all(nowMs).map(mapTask)
    },
    finishRecheck(taskId: string, state: Exclude<PatrolRecheckTask['state'], 'PENDING'>): boolean {
      return db.prepare("UPDATE patrol_rechecks SET state=? WHERE task_id=? AND state='PENDING'").run(state, taskId).changes === 1
    },
    nextPendingRecheckDueAtMs(): number | null {
      const row = db.prepare("SELECT MIN(due_at_ms) AS due FROM patrol_rechecks WHERE state='PENDING'").get() as { due: number | null } | undefined
      return row?.due ?? null
    },
  }
}
export type PatrolSqliteStore = ReturnType<typeof createPatrolSqliteStore>
