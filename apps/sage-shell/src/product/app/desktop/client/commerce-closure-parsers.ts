/** Wave U3 (ADR-0715): Pure DTOs, closed-world parsers & CSV builder for A13b ledger, DS2-A10d & DS3-A10c. */
import { isNonEmptyString, isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

const CLOUD_COMMERCE_ROUTE = '/.sage/cloud-commerce'

export type UsageLedgerEntryKind = 'charge' | 'refund' | 'release' | 'reserve' | 'trial'

export interface UsageLedgerEntryDTO {
  readonly entryId: string
  readonly referenceNo: string
  readonly occurredAt: string
  readonly title: string
  readonly detail: string
  readonly kind: UsageLedgerEntryKind
  readonly statusLabel: string
  readonly creditsDelta: number | null
  readonly creditsDisplay: string
  readonly leadExpert?: string
  readonly runId?: string
}

export interface UsageLedgerSummaryDTO {
  readonly periodLabel: string
  readonly accountLabel: string
  readonly spentCredits: number | null
  readonly reservedCredits: number | null
  readonly refundedCredits: number | null
  readonly availableCredits: number | null
  readonly syncComplete: boolean
}

export interface UsageLedgerSnapshotDTO {
  readonly summary: UsageLedgerSummaryDTO
  readonly entries: readonly UsageLedgerEntryDTO[]
  readonly syncedAt: string | null
}

export interface AppealSupplementAttachmentDTO {
  readonly fileId: string
  readonly filename: string
  readonly sizeLabel: string
  readonly note: string
  readonly ready: boolean
}

export interface AppealVerdictDetailDTO {
  readonly outcome: 'appeal_approved' | 'appeal_rejected'
  readonly referenceNo: string
  readonly decidedAt: string
  readonly headline: string
  readonly creditsLabel: string
  readonly targetSubject: string
  readonly basisLabel: string
  readonly basisText: string
  readonly suggestionText?: string
  readonly reviewerLabel?: string
}

function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replaceAll(',', '').trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const LEDGER_KINDS = new Set<UsageLedgerEntryKind>(['charge', 'refund', 'release', 'reserve', 'trial'])

function parseLedgerEntry(raw: unknown): UsageLedgerEntryDTO | null {
  if (!isRecord(raw)) return null
  const entryId = isNonEmptyString(raw.entryId) ? raw.entryId : isNonEmptyString(raw.id) ? raw.id : null
  const referenceNo = isNonEmptyString(raw.referenceNo) ? raw.referenceNo : null
  const occurredAt = isNonEmptyString(raw.occurredAt) ? raw.occurredAt : null
  const title = isNonEmptyString(raw.title) ? raw.title : null
  const detail = typeof raw.detail === 'string' ? raw.detail : ''
  const kind = typeof raw.kind === 'string' && LEDGER_KINDS.has(raw.kind as UsageLedgerEntryKind)
    ? (raw.kind as UsageLedgerEntryKind)
    : null
  const statusLabel = isNonEmptyString(raw.statusLabel) ? raw.statusLabel : null
  const creditsDisplay = isNonEmptyString(raw.creditsDisplay) ? raw.creditsDisplay : null
  if (!entryId || !referenceNo || !occurredAt || !title || !kind || !statusLabel || !creditsDisplay) return null
  return {
    entryId,
    referenceNo,
    occurredAt,
    title,
    detail,
    kind,
    statusLabel,
    creditsDelta: parseOptionalNumber(raw.creditsDelta),
    creditsDisplay,
    ...(isNonEmptyString(raw.leadExpert) ? { leadExpert: raw.leadExpert } : {}),
    ...(isNonEmptyString(raw.runId) ? { runId: raw.runId } : {}),
  }
}

export function parseUsageLedgerSnapshot(input: unknown): UsageLedgerSnapshotDTO | null {
  if (!isRecord(input) || !isRecord(input.summary) || !Array.isArray(input.entries)) return null
  const s = input.summary
  const periodLabel = isNonEmptyString(s.periodLabel) ? s.periodLabel : '当前计费周期'
  const accountLabel = isNonEmptyString(s.accountLabel) ? s.accountLabel : '当前计费账户'
  const entries: UsageLedgerEntryDTO[] = []
  for (const row of input.entries) {
    const parsed = parseLedgerEntry(row)
    if (parsed !== null) entries.push(parsed)
  }
  return {
    summary: {
      periodLabel,
      accountLabel,
      spentCredits: parseOptionalNumber(s.spentCredits),
      reservedCredits: parseOptionalNumber(s.reservedCredits),
      refundedCredits: parseOptionalNumber(s.refundedCredits),
      availableCredits: parseOptionalNumber(s.availableCredits),
      syncComplete: s.syncComplete !== false,
    },
    entries,
    syncedAt: isNonEmptyString(input.syncedAt) ? input.syncedAt : null,
  }
}

export type DesktopUsageLedgerFetchResult =
  | { readonly kind: 'read'; readonly snapshot: UsageLedgerSnapshotDTO }
  | { readonly kind: 'empty' }
  | { readonly kind: 'unavailable'; readonly code: string }

export async function fetchDesktopUsageLedger(signal?: AbortSignal): Promise<DesktopUsageLedgerFetchResult> {
  if (typeof fetch !== 'function') return { kind: 'empty' }
  try {
    const response = await fetch(`${CLOUD_COMMERCE_ROUTE}?resource=usage-ledger`, {
      method: 'GET',
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok || !isRecord(body)) {
      const code = isRecord(body) && typeof body.code === 'string' ? body.code : 'cloud-unreachable'
      return { kind: 'unavailable', code }
    }
    if (body.state === 'read' && body.data === null) return { kind: 'empty' }
    if (body.state === 'read') {
      const parsed = parseUsageLedgerSnapshot(body.data)
      return parsed === null ? { kind: 'unavailable', code: 'cloud-response-invalid' } : { kind: 'read', snapshot: parsed }
    }
    return { kind: 'unavailable', code: typeof body.code === 'string' ? body.code : 'cloud-response-invalid' }
  } catch (err) {
    if (err instanceof TypeError && /Failed to parse URL|Invalid URL/iu.test(err.message)) {
      return { kind: 'empty' }
    }
    return { kind: 'unavailable', code: 'cloud-unreachable' }
  }
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function buildUsageLedgerCsv(entries: readonly UsageLedgerEntryDTO[]): string {
  const header = ['时间', '流水号', '任务与计费说明', '详情', '状态', '额度变动'].map(escapeCsvCell).join(',')
  const rows = entries.map((e) => [
    e.occurredAt,
    e.referenceNo,
    e.title,
    e.detail,
    e.statusLabel,
    e.creditsDisplay,
  ].map(escapeCsvCell).join(','))
  return `\uFEFF${[header, ...rows].join('\r\n')}`
}
