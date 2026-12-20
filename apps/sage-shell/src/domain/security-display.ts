/** Wave M4 (ADR-0695): Shared domain helpers for seller-readable security display,
 *  path redaction (zero `/Users/<name>` leak), and RFC-4180 audit CSV export.
 *  Lives in `src/domain/` so both `src/main` and `src/product` can import it safely. */
import { nonEmpty } from '../base/non-empty.js'

export interface C07AuditSummaryRow {
  readonly at: string
  readonly toolName: string
  readonly matterRef: string | null
  readonly effect: 'read_only' | 'destructive' | 'unknown'
  readonly decision: 'allow' | 'ask' | 'deny'
  readonly reason: string
}

export interface OrgPolicySummary {
  readonly state: 'loaded' | 'unavailable' | 'invalid'
  readonly organizationId: string | null
  readonly policyVersion: string | null
  readonly grantsCount: number
  readonly zeroRetentionLocked: true
}

export interface RootSealReceiptSummary {
  readonly state: 'sealed' | 'pending'
  readonly modeLabel: string
  readonly keychainStatus: string
  readonly displayRootPath: string
  readonly manifestSha256Short: string | null
  readonly lastVerifiedAt: string | null
}

/** Redact OS user home prefixes so macOS usernames never leak into visible UI or CSV exports. */
export function sanitizeDisplayDataRoot(rawPath: string | null | undefined): string {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') return '未读到'
  const trimmed = rawPath.trim()
  const macRedacted = trimmed.replace(/^\/Users\/[^/]+/u, '~')
  const linuxRedacted = macRedacted.replace(/^\/home\/[^/]+/u, '~')
  const winRedacted = linuxRedacted.replace(/^[A-Za-z]:\\Users\\[^\\]+/u, '~')
  return winRedacted
}

/** Escape one CSV cell per RFC-4180 and neutralize spreadsheet formula prefixes. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  const neutralized = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw
  if (/[",\r\n]/u.test(neutralized)) {
    return `"${neutralized.replace(/"/gu, '""')}"`
  }
  return neutralized
}

export interface ExportableAuditRow {
  readonly at: string
  readonly kindLabel: string
  readonly title: string
  readonly decisionLabel: string
  readonly detail: string
}

export function formatAuditCsv(rows: readonly ExportableAuditRow[]): string {
  const header = ['时间', '类型', '对象', '结果', '脱敏说明'].map(csvCell).join(',')
  const body = rows.map((row) => [
    sanitizeDisplayDataRoot(row.at),
    row.kindLabel,
    sanitizeDisplayDataRoot(row.title),
    row.decisionLabel,
    sanitizeDisplayDataRoot(row.detail),
  ].map(csvCell).join(','))
  return [header, ...body].join('\r\n')
}

export interface M4DiagnosticsExtras {
  readonly biometricSupported?: boolean
  readonly rootSealSummary?: RootSealReceiptSummary
  readonly orgPolicySummary?: OrgPolicySummary
  readonly c07AuditRows?: readonly C07AuditSummaryRow[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const trimmedOrNull = (v: unknown): string | null => (nonEmpty(v) && v.trim() !== '' ? v : null)

/** Parse optional Wave M4 security/audit diagnostics fields cleanly outside `client-readout-parsers.ts`. */
export function parseM4DiagnosticsExtras(value: Record<string, unknown>): M4DiagnosticsExtras {
  const biometricSupported = typeof value.biometricSupported === 'boolean' ? value.biometricSupported : undefined
  const rs = value.rootSealSummary
  const rootSealSummary: RootSealReceiptSummary | undefined = isObj(rs) && (rs.state === 'sealed' || rs.state === 'pending')
    && trimmedOrNull(rs.modeLabel) !== null && trimmedOrNull(rs.keychainStatus) !== null && trimmedOrNull(rs.displayRootPath) !== null
    ? {
        state: rs.state,
        modeLabel: rs.modeLabel as string,
        keychainStatus: rs.keychainStatus as string,
        displayRootPath: rs.displayRootPath as string,
        manifestSha256Short: trimmedOrNull(rs.manifestSha256Short),
        lastVerifiedAt: trimmedOrNull(rs.lastVerifiedAt),
      }
    : undefined
  const op = value.orgPolicySummary
  const orgPolicySummary: OrgPolicySummary | undefined = isObj(op)
    && (op.state === 'loaded' || op.state === 'unavailable' || op.state === 'invalid')
    && typeof op.grantsCount === 'number' && Number.isInteger(op.grantsCount) && op.grantsCount >= 0
    ? {
        state: op.state,
        organizationId: trimmedOrNull(op.organizationId),
        policyVersion: trimmedOrNull(op.policyVersion),
        grantsCount: op.grantsCount,
        zeroRetentionLocked: true,
      }
    : undefined
  const c07AuditRows: readonly C07AuditSummaryRow[] | undefined = Array.isArray(value.c07AuditRows)
    ? value.c07AuditRows.flatMap((row): C07AuditSummaryRow[] => {
        if (!isObj(row) || trimmedOrNull(row.at) === null || trimmedOrNull(row.toolName) === null || trimmedOrNull(row.reason) === null) return []
        const effect: C07AuditSummaryRow['effect'] = row.effect === 'read_only' || row.effect === 'destructive' ? row.effect : 'unknown'
        const decision: C07AuditSummaryRow['decision'] = row.decision === 'allow' || row.decision === 'ask' ? row.decision : 'deny'
        return [{ at: row.at as string, toolName: row.toolName as string, matterRef: trimmedOrNull(row.matterRef), effect, decision, reason: row.reason as string }]
      })
    : undefined
  return {
    ...(biometricSupported === undefined ? {} : { biometricSupported }),
    ...(rootSealSummary === undefined ? {} : { rootSealSummary }),
    ...(orgPolicySummary === undefined ? {} : { orgPolicySummary }),
    ...(c07AuditRows === undefined ? {} : { c07AuditRows }),
  }
}
