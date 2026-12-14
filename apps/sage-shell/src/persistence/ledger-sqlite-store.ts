/**
 * Immutable business-truth SQLite store (`SAGE-W2-01`, `ADR-0667`).
 *
 * Lives at `$SAGE_ROOT/data/ledger/ledger-v1.sqlite3` (`0700` dir, `0600` file, symlink-refused),
 * leaving frozen `business-matter-v1.sqlite3` (`user_version=1`) 100% untouched.
 * Asserts `foreign_keys = 1`, `journal_mode = WAL`, `synchronous = FULL`, `busy_timeout = 5000`,
 * `trusted_schema = OFF`, coalesces audit writes to 4 checkpoints, scrubs secrets, and rejects `>16KB`.
 */
import { chmodSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { createRedactingRingLogger } from '../base/redacting-ring-logger.js'
import { safeJsonParse } from '../base/safe-json.js'
import { isUnderRoot } from '../profile/root-identity.js'
import { DATA_FILES } from './data-files.js'

export const LEDGER_DB_FILENAME = basename(DATA_FILES.ledgerSqliteDatabase)
export const LEDGER_RELATIVE_DIR = dirname(DATA_FILES.ledgerSqliteDatabase)
export const MAX_LEDGER_PAYLOAD_BYTES = 16 * 1024
export const LEDGER_CHECKPOINTS = Object.freeze(['INITIATED', 'APPROVED', 'ASYNC_HANDOFF', 'TERMINAL'] as const)
export type LedgerCheckpoint = (typeof LEDGER_CHECKPOINTS)[number]

export type LedgerSqliteErrorCode =
  | 'ERR_LEDGER_PATH_UNSAFE'
  | 'ERR_LEDGER_PRAGMA_ASSERTION_FAILED'
  | 'ERR_LEDGER_CHECKPOINT_INVALID'
  | 'ERR_LEDGER_PAYLOAD_TOO_LARGE'

export class LedgerSqliteError extends Error {
  readonly code: LedgerSqliteErrorCode
  constructor(code: LedgerSqliteErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'LedgerSqliteError'
    this.code = code
  }
}

export interface LedgerPragmaSnapshot {
  readonly foreignKeys: number
  readonly journalMode: string
  readonly synchronous: number
  readonly busyTimeout: number
  readonly trustedSchema: number
}

export interface LedgerAuditEventRecord {
  readonly eventId: string
  readonly matterId: string
  readonly checkpoint: LedgerCheckpoint
  readonly actor: string
  readonly toolOrAction: string
  readonly approvalSignature: string | null
  readonly costMicroUsd: number
  readonly artifactSha256: string | null
  readonly payloadJson: string
  readonly recordedAt: string
}

export type LedgerAuditEventInput = Omit<
  LedgerAuditEventRecord,
  'approvalSignature' | 'costMicroUsd' | 'artifactSha256' | 'payloadJson' | 'recordedAt'
> & {
  readonly approvalSignature?: string | null
  readonly costMicroUsd?: number
  readonly artifactSha256?: string | null
  readonly eventData?: unknown
  readonly rawPayloadJson?: string
  readonly recordedAt?: string
}

export interface VerifiedBusinessFactRecord {
  readonly factId: string
  readonly matterId: string
  readonly skuCode: string
  readonly market: string
  readonly metricKey: string
  readonly metricValueNum: number
  readonly unit: string
  readonly validUntil: string | null
  readonly approvedBy: string
  readonly sourceSha256: string
  readonly recordedAt: string
}

export type VerifiedBusinessFactInput = Omit<VerifiedBusinessFactRecord, 'validUntil' | 'recordedAt'> & {
  readonly validUntil?: string | null
  readonly recordedAt?: string
}

export interface PendingRollbackActionInput {
  readonly adId: string
  readonly matterId: string
  readonly actionSummary: string
  readonly baselineMetrics: Readonly<Record<string, number | string | boolean | null>>
  readonly status: 'PENDING' | 'EXECUTED' | 'DISMISSED'
  readonly recordedAt?: string
}

export interface PendingRollbackActionRecord {
  readonly adId: string
  readonly matterId: string
  readonly actionSummary: string
  readonly baselineMetricsJson: string
  readonly baselineMetrics: Readonly<Record<string, unknown>>
  readonly status: string
  readonly recordedAt: string
}

export interface LedgerSqliteStore {
  readonly dbPath: string
  readonly rawDb: DatabaseSync
  readPragmas(): LedgerPragmaSnapshot
  ensureMatter(matterId: string, createdAt?: string): void
  recordAuditCheckpoint(
    entry: LedgerAuditEventInput,
    options?: { readonly autoRegisterMatter?: boolean; readonly knownSecrets?: readonly string[] },
  ): LedgerAuditEventRecord
  listAuditEvents(matterId: string): readonly LedgerAuditEventRecord[]
  upsertVerifiedBusinessFact(
    fact: VerifiedBusinessFactInput,
    options?: { readonly autoRegisterMatter?: boolean },
  ): VerifiedBusinessFactRecord
  listVerifiedBusinessFacts(filter: {
    readonly matterId: string
    readonly skuCode?: string
    readonly market?: string
  }): readonly VerifiedBusinessFactRecord[]
  upsertPendingRollbackAction(
    action: PendingRollbackActionInput,
    options?: { readonly autoRegisterMatter?: boolean },
  ): PendingRollbackActionRecord
  listPendingRollbackActions(matterId: string, statusFilter?: string): readonly PendingRollbackActionRecord[]
  checkpointWal(): void
  close(): void
}

function scrubText(value: string, knownSecrets: readonly string[]): string {
  return createRedactingRingLogger({ capacity: 1, knownSecrets }).append(value)
}

function assertNonSymlinkPath(candidate: string): void {
  try {
    if (lstatSync(candidate).isSymbolicLink()) {
      throw new LedgerSqliteError('ERR_LEDGER_PATH_UNSAFE', `symlink forbidden: ${candidate}`)
    }
  } catch (err) {
    if (err instanceof LedgerSqliteError || (err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

function resolveContainedLedgerPath(sageRoot: string): string {
  if (typeof sageRoot !== 'string' || sageRoot === '' || !isAbsolute(sageRoot)) {
    throw new LedgerSqliteError('ERR_LEDGER_PATH_UNSAFE', `sageRoot must be absolute: ${String(sageRoot)}`)
  }
  assertNonSymlinkPath(sageRoot)
  const canonicalRoot = realpathSync.native(sageRoot)
  assertNonSymlinkPath(join(canonicalRoot, 'data'))
  const ledgerDir = join(canonicalRoot, LEDGER_RELATIVE_DIR)
  assertNonSymlinkPath(ledgerDir)
  mkdirSync(ledgerDir, { recursive: true, mode: 0o700 })
  chmodSync(ledgerDir, 0o700)
  const canonicalLedgerDir = realpathSync.native(ledgerDir)
  if (!isUnderRoot(canonicalLedgerDir, canonicalRoot)) {
    throw new LedgerSqliteError('ERR_LEDGER_PATH_UNSAFE', `ledger directory escaped root: ${ledgerDir}`)
  }
  const dbPath = join(canonicalLedgerDir, LEDGER_DB_FILENAME)
  try {
    const st = lstatSync(dbPath)
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new LedgerSqliteError('ERR_LEDGER_PATH_UNSAFE', `unsafe ledger database file: ${dbPath}`)
    }
  } catch (err) {
    if (err instanceof LedgerSqliteError || (err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  return dbPath
}

function configureAndAssertPragmas(db: DatabaseSync): LedgerPragmaSnapshot {
  db.exec('PRAGMA foreign_keys = 1; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;')
  const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number } | undefined
  const jmRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined
  const syncRow = db.prepare('PRAGMA synchronous').get() as { synchronous?: number } | undefined
  const busyRow = db.prepare('PRAGMA busy_timeout').get() as { timeout?: number } | undefined
  const trustRow = db.prepare('PRAGMA trusted_schema').get() as { trusted_schema?: number } | undefined
  const snap: LedgerPragmaSnapshot = {
    foreignKeys: fkRow?.foreign_keys ?? 0,
    journalMode: String(jmRow?.journal_mode ?? '').toLowerCase(),
    synchronous: syncRow?.synchronous ?? -1,
    busyTimeout: busyRow?.timeout ?? -1,
    trustedSchema: trustRow?.trusted_schema ?? -1,
  }
  if (snap.foreignKeys !== 1 || snap.journalMode !== 'wal' || snap.synchronous !== 2 || snap.busyTimeout !== 5000 || snap.trustedSchema !== 0) {
    throw new LedgerSqliteError('ERR_LEDGER_PRAGMA_ASSERTION_FAILED', JSON.stringify(snap))
  }
  return snap
}

export function openLedgerSqliteStore(options: {
  readonly sageRoot: string
  readonly knownSecrets?: readonly string[]
}): LedgerSqliteStore {
  const dbPath = resolveContainedLedgerPath(options.sageRoot)
  const baseSecrets = options.knownSecrets ?? []
  const db = new DatabaseSync(dbPath)
  chmodSync(dbPath, 0o600)
  configureAndAssertPragmas(db)

  db.exec(`
    CREATE TABLE IF NOT EXISTS ledger_matters (matter_id TEXT PRIMARY KEY, created_at TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS ledger_audit_events (
      event_id TEXT PRIMARY KEY, matter_id TEXT NOT NULL,
      checkpoint TEXT NOT NULL CHECK (checkpoint IN ('INITIATED', 'APPROVED', 'ASYNC_HANDOFF', 'TERMINAL')),
      actor TEXT NOT NULL, tool_or_action TEXT NOT NULL, approval_signature TEXT,
      cost_micro_usd INTEGER NOT NULL DEFAULT 0, artifact_sha256 TEXT,
      payload_json TEXT NOT NULL, recorded_at TEXT NOT NULL,
      FOREIGN KEY (matter_id) REFERENCES ledger_matters(matter_id) ON DELETE RESTRICT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS verified_business_facts (
      fact_id TEXT PRIMARY KEY, matter_id TEXT NOT NULL, sku_code TEXT NOT NULL, market TEXT NOT NULL,
      metric_key TEXT NOT NULL, metric_value_num REAL NOT NULL, unit TEXT NOT NULL,
      valid_until TEXT, approved_by TEXT NOT NULL, source_sha256 TEXT NOT NULL, recorded_at TEXT NOT NULL,
      FOREIGN KEY (matter_id) REFERENCES ledger_matters(matter_id) ON DELETE RESTRICT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS pending_rollback_actions (
      ad_id TEXT PRIMARY KEY, matter_id TEXT NOT NULL, action_summary TEXT NOT NULL,
      baseline_metrics_json TEXT NOT NULL, status TEXT NOT NULL, recorded_at TEXT NOT NULL,
      FOREIGN KEY (matter_id) REFERENCES ledger_matters(matter_id) ON DELETE RESTRICT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_ledger_audit_matter ON ledger_audit_events (matter_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_ledger_facts_lookup ON verified_business_facts (matter_id, sku_code, market);
    CREATE INDEX IF NOT EXISTS idx_ledger_rollback_matter ON pending_rollback_actions (matter_id, status);
  `)
  chmodSync(dbPath, 0o600)

  const upsertMatterStmt = db.prepare('INSERT OR IGNORE INTO ledger_matters (matter_id, created_at) VALUES (?, ?)')
  const insertAuditStmt = db.prepare(
    'INSERT OR REPLACE INTO ledger_audit_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const upsertFactStmt = db.prepare(
    'INSERT OR REPLACE INTO verified_business_facts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const upsertRollbackStmt = db.prepare(
    'INSERT OR REPLACE INTO pending_rollback_actions VALUES (?, ?, ?, ?, ?, ?)',
  )

  return {
    dbPath,
    rawDb: db,
    readPragmas: () => configureAndAssertPragmas(db),
    ensureMatter: (matterId, createdAt = new Date().toISOString()) => { upsertMatterStmt.run(matterId, createdAt) },
    recordAuditCheckpoint(entry, callOptions) {
      if (!(LEDGER_CHECKPOINTS as readonly string[]).includes(entry.checkpoint)) {
        throw new LedgerSqliteError('ERR_LEDGER_CHECKPOINT_INVALID', `unsupported checkpoint: ${String(entry.checkpoint)}`)
      }
      const secrets = [...baseSecrets, ...(callOptions?.knownSecrets ?? [])]
      const rawJson = entry.rawPayloadJson ?? JSON.stringify(entry.eventData ?? {})
      if (Buffer.byteLength(rawJson, 'utf8') > MAX_LEDGER_PAYLOAD_BYTES) {
        throw new LedgerSqliteError('ERR_LEDGER_PAYLOAD_TOO_LARGE', `audit payload exceeds ${String(MAX_LEDGER_PAYLOAD_BYTES)} bytes`)
      }
      const recordedAt = entry.recordedAt ?? new Date().toISOString()
      if (callOptions?.autoRegisterMatter !== false) upsertMatterStmt.run(entry.matterId, recordedAt)
      const rec: LedgerAuditEventRecord = {
        eventId: scrubText(entry.eventId, secrets),
        matterId: entry.matterId,
        checkpoint: entry.checkpoint,
        actor: scrubText(entry.actor, secrets),
        toolOrAction: scrubText(entry.toolOrAction, secrets),
        approvalSignature: entry.approvalSignature ? scrubText(entry.approvalSignature, secrets) : null,
        costMicroUsd: Math.max(0, Math.round(entry.costMicroUsd ?? 0)),
        artifactSha256: entry.artifactSha256 ?? null,
        payloadJson: scrubText(rawJson, secrets),
        recordedAt,
      }
      insertAuditStmt.run(
        rec.eventId, rec.matterId, rec.checkpoint, rec.actor, rec.toolOrAction,
        rec.approvalSignature, rec.costMicroUsd, rec.artifactSha256, rec.payloadJson, rec.recordedAt,
      )
      return rec
    },
    listAuditEvents(matterId) {
      const rows = db.prepare(
        'SELECT * FROM ledger_audit_events WHERE matter_id = ? ORDER BY recorded_at ASC, event_id ASC',
      ).all(matterId) as Array<Record<string, unknown>>
      return rows.map((r) => ({
        eventId: String(r.event_id), matterId: String(r.matter_id), checkpoint: String(r.checkpoint) as LedgerCheckpoint,
        actor: String(r.actor), toolOrAction: String(r.tool_or_action),
        approvalSignature: r.approval_signature === null ? null : String(r.approval_signature),
        costMicroUsd: Number(r.cost_micro_usd),
        artifactSha256: r.artifact_sha256 === null ? null : String(r.artifact_sha256),
        payloadJson: String(r.payload_json), recordedAt: String(r.recorded_at),
      }))
    },
    upsertVerifiedBusinessFact(fact, callOptions) {
      if (!Number.isFinite(fact.metricValueNum)) throw new TypeError(`metricValueNum must be finite for ${fact.factId}`)
      const recordedAt = fact.recordedAt ?? new Date().toISOString()
      if (callOptions?.autoRegisterMatter !== false) upsertMatterStmt.run(fact.matterId, recordedAt)
      const rec: VerifiedBusinessFactRecord = {
        ...fact,
        validUntil: fact.validUntil ?? null,
        approvedBy: scrubText(fact.approvedBy, baseSecrets),
        recordedAt,
      }
      upsertFactStmt.run(
        rec.factId, rec.matterId, rec.skuCode, rec.market, rec.metricKey,
        rec.metricValueNum, rec.unit, rec.validUntil, rec.approvedBy, rec.sourceSha256, rec.recordedAt,
      )
      return rec
    },
    listVerifiedBusinessFacts(filter) {
      const clauses = ['matter_id = ?']
      const params: string[] = [filter.matterId]
      if (filter.skuCode !== undefined) { clauses.push('sku_code = ?'); params.push(filter.skuCode) }
      if (filter.market !== undefined) { clauses.push('market = ?'); params.push(filter.market) }
      const rows = db.prepare(
        `SELECT * FROM verified_business_facts WHERE ${clauses.join(' AND ')} ORDER BY fact_id ASC`,
      ).all(...params) as Array<Record<string, unknown>>
      return rows.map((r) => ({
        factId: String(r.fact_id), matterId: String(r.matter_id), skuCode: String(r.sku_code),
        market: String(r.market), metricKey: String(r.metric_key), metricValueNum: Number(r.metric_value_num),
        unit: String(r.unit), validUntil: r.valid_until === null ? null : String(r.valid_until),
        approvedBy: String(r.approved_by), sourceSha256: String(r.source_sha256), recordedAt: String(r.recorded_at),
      }))
    },
    upsertPendingRollbackAction(action, callOptions) {
      const recordedAt = action.recordedAt ?? new Date().toISOString()
      if (callOptions?.autoRegisterMatter !== false) upsertMatterStmt.run(action.matterId, recordedAt)
      const baselineMetricsJson = scrubText(JSON.stringify(action.baselineMetrics), baseSecrets)
      const actionSummary = scrubText(action.actionSummary, baseSecrets)
      upsertRollbackStmt.run(action.adId, action.matterId, actionSummary, baselineMetricsJson, action.status, recordedAt)
      const parsed = safeJsonParse<Record<string, unknown>>(baselineMetricsJson)
      return {
        adId: action.adId, matterId: action.matterId, actionSummary,
        baselineMetricsJson, baselineMetrics: parsed.ok ? parsed.value : {},
        status: action.status, recordedAt,
      }
    },
    listPendingRollbackActions(matterId, statusFilter) {
      const sql = statusFilter === undefined
        ? 'SELECT * FROM pending_rollback_actions WHERE matter_id = ? ORDER BY ad_id ASC'
        : 'SELECT * FROM pending_rollback_actions WHERE matter_id = ? AND status = ? ORDER BY ad_id ASC'
      const rows = (statusFilter === undefined ? db.prepare(sql).all(matterId) : db.prepare(sql).all(matterId, statusFilter)) as Array<Record<string, unknown>>
      return rows.map((r) => {
        const rawJson = String(r.baseline_metrics_json)
        const parsed = safeJsonParse<Record<string, unknown>>(rawJson)
        return {
          adId: String(r.ad_id), matterId: String(r.matter_id), actionSummary: String(r.action_summary),
          baselineMetricsJson: rawJson, baselineMetrics: parsed.ok ? parsed.value : {},
          status: String(r.status), recordedAt: String(r.recorded_at),
        }
      })
    },
    checkpointWal: () => { db.exec('PRAGMA wal_checkpoint(TRUNCATE);') },
    close: () => { db.close() },
  }
}
