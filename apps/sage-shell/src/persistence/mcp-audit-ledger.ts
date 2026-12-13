/**
 * Hardened SQLite audit ledger for Universal MCP invocations (`MCP-HOST-02`).
 *
 * Stored in an isolated database (`$SAGE_ROOT/data/mcp-audit/mcp-audit-v1.sqlite3`) so the
 * frozen `business-matter-v1.sqlite3` v1 schema remains 100% untouched. Enforces `0700/0600`,
 * rejects symlinks, and scrubs/blocks any secret-shaped tokens before persisting.
 */
import { chmodSync, lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { McpApprovalDecision, McpAuditRecord } from '../base/mcp-universal-contract.js'

export const MCP_AUDIT_DB_FILENAME = 'mcp-audit-v1.sqlite3'
export const MCP_AUDIT_RELATIVE_DIR = join('data', 'mcp-audit')

const SECRET_LEAK_RE = /(?:\bBearer\s+[A-Za-z0-9._~+/=-]{6,}|[?&](?:token|access_token|api_key|secret)=|\bsge_[A-Za-z0-9_-]+|\bmn_(?:live|test)_[A-Za-z0-9_-]+)/iu

export interface McpAuditLedger {
  readonly dbPath: string
  record(entry: McpAuditRecord, knownSecrets?: readonly string[]): void
  list(filter?: {
    readonly matterId?: string
    readonly connectorSlug?: string
    readonly limit?: number
  }): readonly McpAuditRecord[]
  close(): void
}

function scrubAuditText(value: string, knownSecrets: readonly string[]): string {
  let out = value
  for (const secret of [...knownSecrets].filter((s) => s.length >= 4).sort((a, b) => b.length - a.length)) {
    out = out.replaceAll(secret, '[REDACTED]')
    out = out.replaceAll(encodeURIComponent(secret), '[REDACTED]')
  }
  if (SECRET_LEAK_RE.test(out)) {
    out = out
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/giu, '$1[REDACTED]')
      .replace(/([?&](?:token|access_token|api_key|secret)=)[^&\s]+/giu, '$1[REDACTED]')
      .replace(/\b(?:sge_|mn_(?:live|test)_)[A-Za-z0-9_-]+/gu, '[REDACTED]')
  }
  return out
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
      artifact_sha256 TEXT,
      tainted INTEGER NOT NULL,
      status TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_mcp_audit_matter ON mcp_tool_invocations (matter_id, recorded_at);
  `)
  chmodSync(dbPath, 0o600)

  const insertStmt = db.prepare(`
    INSERT OR REPLACE INTO mcp_tool_invocations (
      call_id, matter_id, connector_slug, tool_name, duration_ms,
      approval_mode, cost_receipt_usd, artifact_sha256, tainted, status, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  return {
    dbPath,

    record(entry, knownSecrets = []) {
      const cleanCallId = scrubAuditText(entry.callId, knownSecrets)
      const cleanMatterId = scrubAuditText(entry.matterId, knownSecrets)
      const cleanSlug = scrubAuditText(entry.connectorSlug, knownSecrets)
      const cleanTool = scrubAuditText(entry.toolName, knownSecrets)
      const cleanSha = entry.artifactSha256 === null ? null : scrubAuditText(entry.artifactSha256, knownSecrets)
      insertStmt.run(
        cleanCallId,
        cleanMatterId,
        cleanSlug,
        cleanTool,
        Math.max(0, Math.trunc(entry.durationMs)),
        entry.approvalMode,
        entry.costReceiptUsd,
        cleanSha,
        entry.tainted ? 1 : 0,
        entry.status,
        entry.recordedAt,
      )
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
               approval_mode, cost_receipt_usd, artifact_sha256, tainted, status, recorded_at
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
