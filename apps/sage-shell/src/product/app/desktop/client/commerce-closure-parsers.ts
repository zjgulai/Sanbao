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
  readonly nextOffset?: number | null
}

export const APPEAL_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const APPEAL_IMAGE_MAX_FILES = 5

export function formatAppealFileSize(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024))
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`
}

const MIME_BY_EXT: readonly [string, 'image/png' | 'image/jpeg' | 'image/webp'][] = [
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
]
const matchBytes = (b: Uint8Array, off: number, seq: readonly number[]) => b.byteLength >= off + seq.length && seq.every((v, i) => b[off + i] === v)

export function validateAppealImageFile(
  filename: string,
  size: number,
  h: Uint8Array,
): { readonly ok: true; readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } | { readonly ok: false; readonly message: string } {
  const lower = filename.trim().toLowerCase()
  const ext = MIME_BY_EXT.find(([s]) => lower.endsWith(s))?.[1]
  if (!ext) return { ok: false, message: `「${filename}」仅支持 PNG / JPG / WEBP 图片。` }
  if (size <= 0) return { ok: false, message: `「${filename}」是空文件。` }
  if (size > APPEAL_IMAGE_MAX_BYTES) return { ok: false, message: `「${filename}」超过 5 MB 单文件上限。` }
  const magic = matchBytes(h, 0, [137, 80, 78, 71, 13, 10, 26, 10]) ? 'image/png'
    : matchBytes(h, 0, [255, 216, 255]) ? 'image/jpeg'
      : matchBytes(h, 0, [82, 73, 70, 70]) && matchBytes(h, 8, [87, 69, 66, 80]) ? 'image/webp' : null
  return magic === ext ? { ok: true, mimeType: magic } : { ok: false, message: `「${filename}」文件头与扩展名不一致。` }
}

const pickStr = (a: unknown, b?: unknown) => isNonEmptyString(a) ? a : isNonEmptyString(b) ? b : undefined

/** Parses a terminal Sage-2.0 `appeal_dict` (or parsed `StoreAppealView`) into DS3-A10c verdict details. */
export function parseAppealVerdict(input: unknown): AppealVerdictDetailDTO | null {
  if (!isRecord(input) || input.state !== 'decided' || !isNonEmptyString(input.number)) return null
  const r = input.refund_credits ?? input.refundCredits
  const refund = typeof r === 'number' && Number.isFinite(r) && r >= 0 ? r : 0
  const ok = input.status === 'appeal_approved' || refund > 0 || (isRecord(input.decisions) && Object.values(input.decisions).includes('upheld'))
  const units = Array.isArray(input.units) ? input.units.filter((u): u is string => typeof u === 'string' && u.trim() !== '') : []
  const item = typeof input.item === 'string' ? input.item.trim() : ''
  const reason = (pickStr(input.decision_reason, input.decisionReason) ?? '').trim()
  const reviewerLabel = pickStr(input.reviewer_label, input.reviewerLabel)
  const suggestionText = pickStr(input.remediation_note, input.remediationNote)
  return {
    outcome: ok ? 'appeal_approved' : 'appeal_rejected',
    referenceNo: input.number,
    decidedAt: pickStr(input.decided_at, input.decidedAt) ?? '—',
    headline: ok ? (refund > 0 ? `退费已到账：原路退回 ${refund} credits` : '申诉成立，已完成复核确认') : '维持原判（本次申诉已完结，不予退费）',
    creditsLabel: ok ? `+${refund} credits` : '不予退费',
    targetSubject: [item, units.length ? `条目 ${units.join('、')}` : ''].filter(Boolean).join(' · ') || '本次申诉条目',
    basisLabel: ok ? '运营复核理由' : '维持原判依据',
    basisText: reason || (ok ? '复核确认申诉成立。' : '经核查原结论符合规则标准。'),
    ...(suggestionText ? { suggestionText } : {}),
    ...(reviewerLabel ? { reviewerLabel } : {}),
  }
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
  const entryId = pickStr(raw.entryId, raw.id)
  const [referenceNo, occurredAt, title, statusLabel, creditsDisplay] = [raw.referenceNo, raw.occurredAt, raw.title, raw.statusLabel, raw.creditsDisplay].map((v) => pickStr(v))
  const kind = typeof raw.kind === 'string' && LEDGER_KINDS.has(raw.kind as UsageLedgerEntryKind) ? (raw.kind as UsageLedgerEntryKind) : null
  if (!entryId || !referenceNo || !occurredAt || !title || !kind || !statusLabel || !creditsDisplay) return null
  return {
    entryId, referenceNo, occurredAt, title, detail: typeof raw.detail === 'string' ? raw.detail : '', kind, statusLabel, creditsDelta: parseOptionalNumber(raw.creditsDelta), creditsDisplay,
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
  const nextOffset = parseOptionalNumber(input.nextOffset)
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
    ...(nextOffset !== null ? { nextOffset } : { nextOffset: null }),
  }
}

export type DesktopUsageLedgerFetchResult =
  | { readonly kind: 'read'; readonly snapshot: UsageLedgerSnapshotDTO }
  | { readonly kind: 'empty' }
  | { readonly kind: 'unavailable'; readonly code: string }

export async function fetchDesktopUsageLedger(signal?: AbortSignal, offset?: number): Promise<DesktopUsageLedgerFetchResult> {
  if (typeof fetch !== 'function') return { kind: 'empty' }
  try {
    const query = offset !== undefined && Number.isSafeInteger(offset) && offset > 0
      ? `?resource=usage-ledger&offset=${String(offset)}`
      : '?resource=usage-ledger'
    const response = await fetch(`${CLOUD_COMMERCE_ROUTE}${query}`, {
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
