/**
 * Hardened SQLite audit ledger for Universal MCP invocations (`MCP-HOST-02` & `SAGE-W1-03`).
 *
 * Stored in an isolated database (`$SAGE_ROOT/data/mcp-audit/mcp-audit-v1.sqlite3`) so the
 * frozen `business-matter-v1.sqlite3` v1 schema remains 100% untouched. Enforces `0700/0600`,
 * rejects symlinks, scrubs secret-shaped tokens before persisting, and stores integer
 * `cost_micro_usd` (`1 USD = 1_000_000 microUsd`) with backwards-compatible schema migration.
 */
import { chmodSync, lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { McpApprovalDecision, McpAuditRecord } from '../base/mcp-universal-contract.js'
import { createRedactingRingLogger } from '../base/redacting-ring-logger.js'

export const MCP_AUDIT_DB_FILENAME = 'mcp-audit-v1.sqlite3'
export const MCP_AUDIT_RELATIVE_DIR = join('data', 'mcp-audit')

export interface McpAuditLedger {
  readonly dbPath: string
  record(entry: McpAuditRecord, knownSecrets?: readonly string[]): void
  sumMatterCostMicroUsd(matterId: string): number
  list(filter?: {
    readonly matterId?: string
    readonly connectorSlug?: string
    readonly limit?: number
  }): readonly McpAuditRecord[]
  close(): void
}

function scrubAuditText(value: string, knownSecrets: readonly string[]): string {
  return createRedactingRingLogger({ capacity: 1, knownSecrets }).append(value)
}

function resolveCostMicroUsd(entry: McpAuditRecord): number | null {
  if (typeof entry.costMicroUsd === 'number' && Number.isFinite(entry.costMicroUsd)) {
    return Math.max(0, Math.round(entry.costMicroUsd))
  }
  if (typeof entry.costReceiptUsd === 'number' && Number.isFinite(entry.costReceiptUsd)) {
    return Math.max(0, Math.round(entry.costReceiptUsd * 1_000_000))
  }
  return null
}

export function openMcpAuditLedger(options: { readonly sageRoot: string }): McpAuditLedger {
  const dir = join(options.sageRoot, MCP_AUDIT_RELATIVE_DIR)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)

  const dbPath = join(dir, MCP_AUDIT_DB_FILENAME)
  try {
    const st = lstatSync(dbPath)
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`mcp-audit-ledger: unsafe database path ${dbPath}`)
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const db = new DatabaseSync(dbPath)
  try {
    chmodSync(dbPath, 0o600)
  } catch {
    // Best-effort permission lock immediately after creation
  }
  db.exec(`
    PRAGMA journal_mode = DELETE;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    PRAGMA trusted_schema = OFF;
    CREATE TABLE IF NOT EXISTS mcp_tool_invocations (
      call_id TEXT PRIMARY KEY,
      matter_id TEXT NOT NULL,
      connector_slug TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      approval_mode TEXT NOT NULL,
      cost_receipt_usd REAL,
      cost_micro_usd INTEGER,
      artifact_sha256 TEXT,
      tainted INTEGER NOT NULL,
      status TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_mcp_audit_matter ON mcp_tool_invocations (matter_id, recorded_at);
  `)

  const existingCols = db.prepare('PRAGMA table_info(mcp_tool_invocations)').all() as Array<{ name?: string }>
  if (!existingCols.some((col) => col.name === 'cost_micro_usd')) {
    db.exec('ALTER TABLE mcp_tool_invocations ADD COLUMN cost_micro_usd INTEGER;')
  }
  chmodSync(dbPath, 0o600)

  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO mcp_tool_invocations (
      call_id, matter_id, connector_slug, tool_name, duration_ms,
      approval_mode, cost_receipt_usd, cost_micro_usd, artifact_sha256, tainted, status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const sumMatterStmt = db.prepare(`
    SELECT COALESCE(SUM(cost_micro_usd), 0) AS total_micro_usd
    FROM mcp_tool_invocations
    WHERE matter_id = ?
  `)

  return {
    dbPath,

    record(entry, knownSecrets = []) {
      const cleanCallId = scrubAuditText(entry.callId, knownSecrets)
      const cleanMatterId = scrubAuditText(entry.matterId, knownSecrets)
      const cleanSlug = scrubAuditText(entry.connectorSlug, knownSecrets)
      const cleanTool = scrubAuditText(entry.toolName, knownSecrets)
      const cleanSha = entry.artifactSha256 === null ? null : scrubAuditText(entry.artifactSha256, knownSecrets)
      const costMicroUsd = resolveCostMicroUsd(entry)
      insertStmt.run(
        cleanCallId,
        cleanMatterId,
        cleanSlug,
        cleanTool,
        Math.max(0, Math.trunc(entry.durationMs)),
        entry.approvalMode,
        entry.costReceiptUsd,
        costMicroUsd,
        cleanSha,
        entry.tainted ? 1 : 0,
        entry.status,
        entry.recordedAt,
      )
    },

    sumMatterCostMicroUsd(matterId) {
      const row = sumMatterStmt.get(matterId) as { total_micro_usd?: number } | undefined
      return typeof row?.total_micro_usd === 'number' ? Math.max(0, Math.trunc(row.total_micro_usd)) : 0
    },

    list(filter) {
      const clauses: string[] = []
      const params: Array<string | number> = []
      if (filter?.matterId !== undefined) {
        clauses.push('matter_id = ?')
        params.push(filter.matterId)
      }
      if (filter?.connectorSlug !== undefined) {
        clauses.push('connector_slug = ?')
        params.push(filter.connectorSlug)
      }
      const where = clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`
      const limit = Math.max(1, Math.min(500, Math.trunc(filter?.limit ?? 100)))
      const sql = `
        SELECT call_id, matter_id, connector_slug, tool_name, duration_ms,
               approval_mode, cost_receipt_usd, cost_micro_usd, artifact_sha256, tainted, status, recorded_at
        FROM mcp_tool_invocations
        ${where}
        ORDER BY recorded_at DESC
        LIMIT ?
      `
      const rows = db.prepare(sql).all(...params, limit) as Array<{
        call_id: string
        matter_id: string
        connector_slug: string
        tool_name: string
        duration_ms: number
        approval_mode: string
        cost_receipt_usd: number | null
        cost_micro_usd: number | null
        artifact_sha256: string | null
        tainted: number
        status: string
        recorded_at: string
      }>
      return rows.map((row) => ({
        callId: row.call_id,
        matterId: row.matter_id,
        connectorSlug: row.connector_slug,
        toolName: row.tool_name,
        durationMs: row.duration_ms,
        approvalMode: row.approval_mode as McpApprovalDecision,
        costReceiptUsd: row.cost_receipt_usd,
        costMicroUsd: row.cost_micro_usd,
        artifactSha256: row.artifact_sha256,
        tainted: row.tainted === 1,
        status: row.status as McpAuditRecord['status'],
        recordedAt: row.recorded_at,
      }))
    },

    close() {
      db.close()
    },
  }
}
