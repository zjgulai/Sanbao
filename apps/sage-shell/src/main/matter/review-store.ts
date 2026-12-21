/**
 * Local review domain (Figma S023 — 任务内多专家并行审核结果卡).
 *
 * Two Sage-owned JSON files under the data root:
 *
 *   $SAGE_ROOT/matters/review-reports.json   (0600)
 *   $SAGE_ROOT/matters/review-findings.json  (0600)
 *
 * A report is the structured verdict card of one review pass: which matter it belongs
 * to, which artifact the reviewers looked at (an `ArtifactProjection` id when the
 * orchestration layer has recorded one — the store only references it), the verdict,
 * and the expert roster. Findings are its rows: category / severity / quote /
 * suggestion / basis, with the pending → applied | dismissed state machine.
 *
 * `finding-apply` records the user's decision that the suggestion should be applied;
 * producing the rewritten artifact revision is the orchestration layer's job through
 * the existing artifact-recorded flow (`recordArtifact` needs a live running attempt —
 * a device-local route cannot and must not mint one). The store therefore keeps the
 * decision and its timestamp, never a fabricated revision.
 *
 * An absent file is an honest empty read. A malformed file is `unavailable`, never an
 * empty list — same contract as the expert directory.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'

import type { ReviewFindingOccurrenceRef, ReviewWriteRequest } from '../../appservice/contracts.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from './matter-lifecycle-events.js'
import { applyProposalsByOccurrence, type OccurrenceDocument } from '../../domain/content-review-patch.js'
import type { ReviewProposal } from '../../domain/evo-contracts.js'
import { mintId, readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const REVIEW_REPORTS_SCHEMA = 'sage.reviews.reports.v1'
export const REVIEW_FINDINGS_SCHEMA = 'sage.reviews.findings.v1'

export const MAX_REVIEW_REPORTS = 500
export const MAX_REVIEW_FINDINGS = 2000

export type ReviewFindingStatus = 'pending' | 'applied' | 'dismissed'

interface ReviewPendingLifecycle {
  readonly matterId: string
  readonly revisionId: string
  readonly eventId: string
  readonly requestId: string
  readonly occurredAt: string
  readonly op: string
  readonly phase: 'prepared' | 'ready'
}

export interface ReviewReportRecord {
  readonly reportId: string
  readonly matterId: string
  readonly artifactId: string | null
  readonly verdict: string
  readonly expertIds: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly rewrittenText?: string | null
  readonly rewrittenAt?: string | null
  readonly sourceText?: string | null
  readonly baselinePackageRevisionId?: string | null
  readonly newPackageRevisionId?: string | null
}

/** Local retry material; omitted from the public snapshot. */
type StoredReviewReport = ReviewReportRecord & {
  readonly pendingLifecycle?: readonly ReviewPendingLifecycle[]
  readonly lifecycleSequence?: number
}

export interface ReviewFindingRecord {
  readonly findingId: string
  readonly reportId: string
  readonly category: string
  readonly severity: 'high' | 'medium' | 'low'
  readonly quote: string
  readonly suggestion: string
  readonly basis: string | null
  readonly occurrenceRef?: ReviewFindingOccurrenceRef | null
  readonly status: ReviewFindingStatus
  readonly appliedAt: string | null
  readonly dismissedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ReviewStoreSnapshot {
  readonly reports: readonly ReviewReportRecord[]
  readonly findings: readonly ReviewFindingRecord[]
}

export type ReviewStoreRead =
  | ({ readonly state: 'read'; readonly capturedAt: string } & ReviewStoreSnapshot)
  | { readonly state: 'unavailable' }

export type ReviewWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'report' | 'finding'; readonly id: string; readonly savedAt: string; readonly newPackageRevisionId?: string | null
    /** Only present when a lifecycle port was injected. 'saved' is only local persistence. */
    readonly lifecycle?: 'appended' | 'replayed' | 'pending' | 'blocked' | 'unavailable' }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function reviewReportsPath(root: string): string {
  return join(root, DATA_FILES.mattersReviewReports)
}

export function reviewFindingsPath(root: string): string {
  return join(root, DATA_FILES.mattersReviewFindings)
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

const SAFE_REPORT_ID = /^RPT-[A-Za-z0-9]{8}$/u
const SAFE_FINDING_ID = /^FND-[A-Za-z0-9]{8}$/u
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u
const SEVERITIES: readonly ReviewFindingRecord['severity'][] = ['high', 'medium', 'low']
const STATUSES: readonly ReviewFindingStatus[] = ['pending', 'applied', 'dismissed']

const REVIEW_OPS = new Set([
  'review.report-create', 'review.finding-create', 'review.finding-update',
  'review.finding-apply', 'review.finding-dismiss', 'review.finding-revert', 'review.report-apply-all',
])

function parsePendingLifecycle(value: unknown, reportMatterId: string): ReviewPendingLifecycle | null {
  if (!isRecord(value)) return null
  const { matterId, revisionId, eventId, requestId, occurredAt, op, phase } = value
  if (Object.keys(value).sort().join(',') !== 'eventId,matterId,occurredAt,op,phase,requestId,revisionId') return null
  if (matterId !== reportMatterId || typeof revisionId !== 'string' || !SAFE_REF.test(revisionId)
    || typeof eventId !== 'string' || !/^review-event:[a-f0-9]{64}$/u.test(eventId)
    || typeof requestId !== 'string' || requestId !== eventId.replace('review-event:', 'review-request:')
    || !isIso(occurredAt) || typeof op !== 'string' || !REVIEW_OPS.has(op)
    || (phase !== 'prepared' && phase !== 'ready')) return null
  return { matterId, revisionId, eventId, requestId, occurredAt, op, phase }
}

function parseReport(value: unknown): StoredReviewReport | null {
  if (!isRecord(value)) return null
  const { reportId, matterId, artifactId, verdict, expertIds, createdAt, updatedAt } = value
  if (typeof reportId !== 'string' || !SAFE_REPORT_ID.test(reportId)) return null
  if (typeof matterId !== 'string' || !SAFE_REF.test(matterId)) return null
  if (!(artifactId === null || (typeof artifactId === 'string' && SAFE_REF.test(artifactId)))) return null
  if (!boundedText(verdict, 120)) return null
  if (!Array.isArray(expertIds) || expertIds.length > 32
    || !expertIds.every((id) => typeof id === 'string' && SAFE_REF.test(id))) return null
  if (!isIso(createdAt) || !isIso(updatedAt)) return null
  if (value.rewrittenText !== undefined && value.rewrittenText !== null && typeof value.rewrittenText !== 'string') return null
  if (value.rewrittenAt !== undefined && value.rewrittenAt !== null && !isIso(value.rewrittenAt)) return null
  if (value.sourceText !== undefined && value.sourceText !== null && typeof value.sourceText !== 'string') return null
  if (value.baselinePackageRevisionId !== undefined && value.baselinePackageRevisionId !== null && typeof value.baselinePackageRevisionId !== 'string') return null
  if (value.newPackageRevisionId !== undefined && value.newPackageRevisionId !== null && typeof value.newPackageRevisionId !== 'string') return null
  let pendingLifecycle: ReviewPendingLifecycle[] | undefined
  if (value.lifecycleSequence !== undefined
    && (typeof value.lifecycleSequence !== 'number' || !Number.isSafeInteger(value.lifecycleSequence) || value.lifecycleSequence < 0)) return null
  if (value.pendingLifecycle !== undefined) {
    if (!Array.isArray(value.pendingLifecycle) || typeof value.lifecycleSequence !== 'number') return null
    pendingLifecycle = []
    for (const entry of value.pendingLifecycle) {
      const parsed = parsePendingLifecycle(entry, matterId)
      if (parsed === null || pendingLifecycle.some((existing) => existing.eventId === parsed.eventId)) return null
      pendingLifecycle.push(parsed)
    }
  }
  return {
    reportId, matterId, artifactId: artifactId as string | null, verdict,
    ...(pendingLifecycle === undefined ? {} : { pendingLifecycle }),
    ...(value.lifecycleSequence === undefined ? {} : { lifecycleSequence: value.lifecycleSequence as number }),
    expertIds: expertIds as string[], createdAt, updatedAt,
    ...(value.rewrittenText === undefined ? {} : { rewrittenText: value.rewrittenText as string | null }),
    ...(value.rewrittenAt === undefined ? {} : { rewrittenAt: value.rewrittenAt as string | null }),
    ...(value.sourceText === undefined ? {} : { sourceText: value.sourceText as string | null }),
    ...(value.baselinePackageRevisionId === undefined ? {} : { baselinePackageRevisionId: value.baselinePackageRevisionId as string | null }),
    ...(value.newPackageRevisionId === undefined ? {} : { newPackageRevisionId: value.newPackageRevisionId as string | null }),
  }
}

function parseStoredOccurrenceRef(value: unknown): ReviewFindingOccurrenceRef | null | undefined {
  if (value === undefined || value === null) return value
  if (!isRecord(value)) return undefined
  if (!boundedText(value.filePath, 260) || !boundedText(value.revisionId, 256) || !boundedText(value.exactQuote, 2000)) return undefined
  if (typeof value.startLine !== 'number' || typeof value.endLine !== 'number'
    || !Number.isSafeInteger(value.startLine) || !Number.isSafeInteger(value.endLine)
    || value.startLine < 1 || value.endLine < value.startLine) return undefined
  return { filePath: value.filePath, revisionId: value.revisionId, startLine: value.startLine, endLine: value.endLine, exactQuote: value.exactQuote }
}

function parseFinding(value: unknown): ReviewFindingRecord | null {
  if (!isRecord(value)) return null
  const { findingId, reportId, category, severity, quote, suggestion, basis, status, appliedAt, dismissedAt, createdAt, updatedAt } = value
  if (typeof findingId !== 'string' || !SAFE_FINDING_ID.test(findingId)) return null
  if (typeof reportId !== 'string' || !SAFE_REPORT_ID.test(reportId)) return null
  if (typeof category !== 'string' || category.trim() === '' || category.length > 40) return null
  if (typeof severity !== 'string' || !SEVERITIES.includes(severity as ReviewFindingRecord['severity'])) return null
  if (!boundedText(quote, 2000) || !boundedText(suggestion, 2000)) return null
  if (!(basis === null || (typeof basis === 'string' && basis.length <= 500))) return null
  if (typeof status !== 'string' || !STATUSES.includes(status as ReviewFindingStatus)) return null
  if (!(appliedAt === null || isIso(appliedAt)) || !(dismissedAt === null || isIso(dismissedAt))) return null
  if (!isIso(createdAt) || !isIso(updatedAt)) return null
  const occurrenceRef = value.occurrenceRef === undefined ? undefined : parseStoredOccurrenceRef(value.occurrenceRef)
  if (value.occurrenceRef !== undefined && occurrenceRef === undefined) return null
  return {
    findingId, reportId, category, severity: severity as ReviewFindingRecord['severity'],
    quote, suggestion, basis: basis as string | null,
    status: status as ReviewFindingStatus,
    appliedAt: appliedAt as string | null, dismissedAt: dismissedAt as string | null,
    createdAt, updatedAt,
    ...(occurrenceRef === undefined ? {} : { occurrenceRef }),
  }
}

function readRawReports(root: string): readonly StoredReviewReport[] | null {
  const reports = readEnvelope(reviewReportsPath(root), REVIEW_REPORTS_SCHEMA, parseReport)
  return reports === 'invalid' ? null : reports === 'absent' ? [] : reports
}

type RawReviewStoreRead =
  | { readonly state: 'read'; readonly capturedAt: string; readonly reports: readonly StoredReviewReport[]; readonly findings: readonly ReviewFindingRecord[] }
  | { readonly state: 'unavailable' }

function readRawReviewStore(root: string): RawReviewStoreRead {
  const reports = readRawReports(root)
  const findings = readEnvelope(reviewFindingsPath(root), REVIEW_FINDINGS_SCHEMA, parseFinding)
  if (reports === null || findings === 'invalid') return { state: 'unavailable' }
  return {
    state: 'read',
    reports,
    findings: findings === 'absent' ? [] : findings,
    capturedAt: new Date().toISOString(),
  }
}

export function readReviewStore(root: string): ReviewStoreRead {
  const result = readRawReviewStore(root)
  if (result.state !== 'read' || hasPreparedLifecycle(result.reports)) return { state: 'unavailable' }
  return {
    ...result,
    reports: result.reports.map(({ pendingLifecycle: _pending, lifecycleSequence: _sequence, ...report }) => report),
  }
}

const reject = (code: string, message: string): ReviewWriteOutcome => ({ state: 'rejected', code, message })

/** F03 / UI-T18: synthesize the revised edition via exact occurrenceRefs when present. */
function synthesizeRewrittenText(
  findings: readonly ReviewFindingRecord[],
  sourceText?: string | null,
  baselineDocument?: OccurrenceDocument | null,
): string | null {
  const applied = findings.filter((f) => f.status === 'applied')
  if (applied.length === 0) return null
  const located = applied.filter((f): f is ReviewFindingRecord & { readonly occurrenceRef: ReviewFindingOccurrenceRef } => f.occurrenceRef != null)
  if (located.length > 0) {
    const doc = baselineDocument ?? (typeof sourceText === 'string' && sourceText.trim() !== ''
      ? { filePath: located[0]!.occurrenceRef.filePath, revisionId: located[0]!.occurrenceRef.revisionId, content: sourceText }
      : null)
    if (doc !== null) {
      const proposals: ReviewProposal[] = located.map((f) => ({
        proposalId: f.findingId,
        occurrenceRef: f.occurrenceRef,
        replacementText: f.suggestion,
        ruleCitation: f.basis ?? f.category,
      }))
      const patched = applyProposalsByOccurrence(doc, proposals)
      return patched.appliedProposalIds.length > 0 ? patched.text : null
    }
  }
  if (typeof sourceText === 'string' && sourceText.trim() !== '') {
    let working = sourceText
    for (const f of applied) {
      if (working.includes(f.quote)) working = working.replace(f.quote, f.suggestion)
    }
    return working
  }
  return applied.map((f, idx) => `${String(idx + 1)}. 【${f.category}】${f.suggestion}`).join('\n')
}

function mintPackageRevisionId(reportId: string, rewrittenText: string | null): string | null {
  if (rewrittenText === null || rewrittenText === '') return null
  return `pkg-rev-${createHash('sha256').update(`${reportId}:${rewrittenText}`).digest('hex').slice(0, 12)}`
}

type ReviewLifecycleStatus = 'appended' | 'replayed' | 'pending' | 'blocked' | 'unavailable'

function hasPreparedLifecycle(reports: readonly StoredReviewReport[]): boolean {
  return reports.some((report) => (report.pendingLifecycle ?? []).some((entry) => entry.phase === 'prepared'))
}

function trustedRevision(lifecycle: MatterLifecycleEvents, matterId: string): string | undefined {
  try {
    const state = lifecycle.current(matterId)
    return state?.matterId === matterId && typeof state.currentRevisionId === 'string'
      && SAFE_REF.test(state.currentRevisionId)
      && state.revisions.some((revision) => revision.revisionId === state.currentRevisionId) ? state.currentRevisionId : undefined
  } catch {
    return undefined
  }
}

function lifecycleCommand(entry: ReviewPendingLifecycle): Extract<MatterLifecycleCommand, { type: 'session-op-recorded' }> {
  return {
    type: 'session-op-recorded',
    input: {
      eventId: entry.eventId, occurredAt: entry.occurredAt, revisionId: entry.revisionId,
      op: entry.op, requestId: entry.requestId, outcome: 'recorded', parentAttemptId: undefined, actor: undefined,
    },
  }
}

function recordLifecycle(lifecycle: MatterLifecycleEvents, entry: ReviewPendingLifecycle): Exclude<ReviewLifecycleStatus, 'unavailable'> {
  try {
    return lifecycle.record(entry.matterId, entry.revisionId, lifecycleCommand(entry)).kind
  } catch {
    return 'pending'
  }
}

/** Only remove a confirmed event; a failed cleanup leaves it safe to replay. */
function clearPendingLifecycle(root: string, reportId: string, eventId: string): void {
  const reports = readRawReports(root)
  if (reports === null) return
  const next = reports.map((report) => report.reportId !== reportId ? report : {
    ...report, pendingLifecycle: (report.pendingLifecycle ?? []).filter((entry) => entry.eventId !== eventId),
  })
  writeEnvelope(reviewReportsPath(root), REVIEW_REPORTS_SCHEMA, next)
}

/** Resume only proven local writes. Never replay business mutations or prepared entries. */
export function recoverReviewLifecycle(root: string, lifecycle: MatterLifecycleEvents): void {
  const raw = readRawReviewStore(root)
  if (raw.state !== 'read' || hasPreparedLifecycle(raw.reports)) return
  for (const report of raw.reports) {
    for (const entry of report.pendingLifecycle ?? []) {
      if (trustedRevision(lifecycle, entry.matterId) === undefined) continue
      const kind = recordLifecycle(lifecycle, entry)
      if (kind === 'appended' || kind === 'replayed') clearPendingLifecycle(root, report.reportId, entry.eventId)
    }
  }
}

export function retryReviewLifecycle(
  root: string,
  reportId: string,
  lifecycle: MatterLifecycleEvents,
): readonly { eventId: string; kind: ReviewLifecycleStatus }[] {
  const raw = readRawReviewStore(root)
  if (raw.state !== 'read') return []
  const report = raw.reports.find((item) => item.reportId === reportId)
  if (report === undefined) return []
  if (hasPreparedLifecycle(raw.reports)) {
    return (report.pendingLifecycle ?? []).map((entry) => ({ eventId: entry.eventId, kind: 'unavailable' }))
  }
  return (report.pendingLifecycle ?? []).map((entry) => {
    if (trustedRevision(lifecycle, entry.matterId) === undefined) return { eventId: entry.eventId, kind: 'unavailable' }
    const kind = recordLifecycle(lifecycle, entry)
    if (kind === 'appended' || kind === 'replayed') clearPendingLifecycle(root, reportId, entry.eventId)
    return { eventId: entry.eventId, kind }
  })
}

export function mutateReviewStore(root: string, request: ReviewWriteRequest, lifecycle?: MatterLifecycleEvents): ReviewWriteOutcome {
  const raw = readRawReviewStore(root)
  if (raw.state !== 'read' || hasPreparedLifecycle(raw.reports)) return { state: 'unavailable' }
  const current = raw
  const now = new Date().toISOString()
  const reportIds = new Set(current.reports.map((report) => report.reportId))
  const findingIds = new Set(current.findings.map((finding) => finding.findingId))
  const reportById = new Map(current.reports.map((report) => [report.reportId, report]))
  const findingById = new Map(current.findings.map((finding) => [finding.findingId, finding]))

  const persist = (reports: readonly StoredReviewReport[], findings: readonly ReviewFindingRecord[]): ReviewWriteOutcome | null => {
    if (reports.length > MAX_REVIEW_REPORTS) return reject('review-capacity-exceeded', '审核报告数量超出上限。')
    if (findings.length > MAX_REVIEW_FINDINGS) return reject('review-capacity-exceeded', '审核 finding 数量超出上限。')
    if (!writeEnvelope(reviewReportsPath(root), REVIEW_REPORTS_SCHEMA, reports)) return { state: 'unavailable' }
    if (!writeEnvelope(reviewFindingsPath(root), REVIEW_FINDINGS_SCHEMA, findings)) {
      // Compensating rollback: keep reports and findings consistent if the second file write fails.
      writeEnvelope(reviewReportsPath(root), REVIEW_REPORTS_SCHEMA, current.reports)
      return { state: 'unavailable' }
    }
    return null
  }

  const save = (
    reports: readonly StoredReviewReport[],
    findings: readonly ReviewFindingRecord[],
    reportId: string,
    outcome: Extract<ReviewWriteOutcome, { state: 'saved' }>,
  ): ReviewWriteOutcome => {
    if (reports.length > MAX_REVIEW_REPORTS) return reject('review-capacity-exceeded', '审核报告数量超出上限。')
    if (findings.length > MAX_REVIEW_FINDINGS) return reject('review-capacity-exceeded', '审核 finding 数量超出上限。')
    let entry: ReviewPendingLifecycle | undefined
    let nextReports = reports
    if (lifecycle !== undefined) {
      const report = reports.find((item) => item.reportId === reportId)
      const revisionId = report === undefined ? undefined : trustedRevision(lifecycle, report.matterId)
      const sequence = (report?.lifecycleSequence ?? 0) + 1
      if (report !== undefined && revisionId !== undefined && Number.isSafeInteger(sequence)) {
        const op = `review.${request.kind}`
        const hash = createHash('sha256').update(JSON.stringify([report.matterId, reportId, outcome.id, op, now, sequence])).digest('hex')
        entry = { matterId: report.matterId, revisionId, eventId: `review-event:${hash}`,
          requestId: `review-request:${hash}`, occurredAt: now, op, phase: 'prepared' }
        const pending = entry
        nextReports = reports.map((item) => item.reportId !== reportId ? item : {
          ...item, lifecycleSequence: sequence, pendingLifecycle: [...(item.pendingLifecycle ?? []), pending],
        })
      }
    }
    const failed = persist(nextReports, findings)
    if (failed !== null) return failed
    if (lifecycle === undefined) return outcome
    if (entry === undefined) return { ...outcome, lifecycle: 'unavailable' }
    // This call alone observed both local writes succeed. A later call cannot infer that
    // from matching findings: an identical snapshot may have existed before the write.
    const readyReports = nextReports.map((item) => item.reportId !== reportId ? item : {
      ...item, pendingLifecycle: (item.pendingLifecycle ?? []).map((pending) =>
        pending.eventId === entry.eventId ? { ...pending, phase: 'ready' as const } : pending),
    })
    if (!writeEnvelope(reviewReportsPath(root), REVIEW_REPORTS_SCHEMA, readyReports)) return { ...outcome, lifecycle: 'unavailable' }
    const kind = recordLifecycle(lifecycle, entry)
    if (kind === 'appended' || kind === 'replayed') clearPendingLifecycle(root, reportId, entry.eventId)
    return { ...outcome, lifecycle: kind }
  }

  if (request.kind === 'report-create') {
    if (!boundedText(request.matterId, 120) || !SAFE_REF.test(request.matterId)) {
      return reject('report-field-invalid', 'matterId 必填且为合法引用')
    }
    if (request.artifactId !== undefined && request.artifactId !== null
      && (typeof request.artifactId !== 'string' || !SAFE_REF.test(request.artifactId))) {
      return reject('report-field-invalid', 'artifactId 非法')
    }
    if (!boundedText(request.verdict, 120)) {
      return reject('report-field-invalid', 'verdict 必填且有长度上限')
    }
    const expertIds = [...new Set(request.expertIds)]
    if (expertIds.length === 0 || expertIds.length > 32
      || !expertIds.every((id) => typeof id === 'string' && SAFE_REF.test(id))) {
      return reject('report-experts-invalid', '参与专家列表为空或含非法引用')
    }
    const findings = request.findings ?? []
    if (findings.length > 200) return reject('report-findings-invalid', '单次创建的 finding 数量超限')
    for (const draft of findings) {
      if (!boundedText(draft.category, 40) || !SEVERITIES.includes(draft.severity)
        || !boundedText(draft.quote, 2000) || !boundedText(draft.suggestion, 2000)
        || (draft.basis !== undefined && draft.basis !== null && (typeof draft.basis !== 'string' || draft.basis.length > 500))) {
        return reject('report-findings-invalid', 'finding 字段非法')
      }
    }
    const reportId = mintId('RPT', reportIds)
    const report: ReviewReportRecord = {
      reportId,
      matterId: request.matterId,
      artifactId: request.artifactId ?? null,
      ...(request.baselinePackageRevisionId === undefined ? {} : { baselinePackageRevisionId: request.baselinePackageRevisionId }),
      verdict: request.verdict,
      expertIds,
      createdAt: now,
      updatedAt: now,
    }
    const takenFindingIds = new Set(findingIds)
    const createdFindings: ReviewFindingRecord[] = findings.map((draft) => {
      const findingId = mintId('FND', takenFindingIds)
      takenFindingIds.add(findingId)
      return {
        findingId,
        reportId,
        category: draft.category,
        severity: draft.severity,
        quote: draft.quote,
        suggestion: draft.suggestion,
        basis: draft.basis ?? null,
        ...(draft.occurrenceRef === undefined ? {} : { occurrenceRef: draft.occurrenceRef }),
        status: 'pending' as const,
        appliedAt: null,
        dismissedAt: null,
        createdAt: now,
        updatedAt: now,
      }
    })
    return save([...current.reports, report], [...current.findings, ...createdFindings], reportId,
      { state: 'saved', entity: 'report', id: reportId, savedAt: now })
  }

  if (request.kind === 'finding-create') {
    const report = reportById.get(request.reportId)
    if (report === undefined) return reject('report-not-found', '审核报告不存在')
    if (!boundedText(request.category, 40) || !SEVERITIES.includes(request.severity)
      || !boundedText(request.quote, 2000) || !boundedText(request.suggestion, 2000)
      || (request.basis !== undefined && request.basis !== null && (typeof request.basis !== 'string' || request.basis.length > 500))) {
      return reject('finding-field-invalid', 'finding 字段非法')
    }
    const findingId = mintId('FND', findingIds)
    const record: ReviewFindingRecord = {
      findingId,
      reportId: request.reportId,
      category: request.category,
      severity: request.severity,
      quote: request.quote,
      suggestion: request.suggestion,
      basis: request.basis ?? null,
      ...(request.occurrenceRef === undefined ? {} : { occurrenceRef: request.occurrenceRef }),
      status: 'pending',
      appliedAt: null,
      dismissedAt: null,
      createdAt: now,
      updatedAt: now,
    }
    return save(current.reports, [...current.findings, record], report.reportId,
      { state: 'saved', entity: 'finding', id: findingId, savedAt: now })
  }

  if (request.kind === 'finding-update') {
    const index = current.findings.findIndex((finding) => finding.findingId === request.findingId)
    if (index === -1) return reject('finding-not-found', 'finding 不存在')
    const existing = current.findings[index] as ReviewFindingRecord
    if (existing.status !== 'pending') {
      return reject('finding-closed', '已应用或已忽略的 finding 不可再修改')
    }
    if ((request.category !== undefined && !boundedText(request.category, 40))
      || (request.severity !== undefined && !SEVERITIES.includes(request.severity))
      || (request.quote !== undefined && !boundedText(request.quote, 2000))
      || (request.suggestion !== undefined && !boundedText(request.suggestion, 2000))
      || (request.basis !== undefined && request.basis !== null && (typeof request.basis !== 'string' || request.basis.length > 500))) {
      return reject('finding-field-invalid', 'finding 字段非法')
    }
    const record: ReviewFindingRecord = {
      ...existing,
      ...(request.category === undefined ? {} : { category: request.category }),
      ...(request.severity === undefined ? {} : { severity: request.severity }),
      ...(request.quote === undefined ? {} : { quote: request.quote }),
      ...(request.suggestion === undefined ? {} : { suggestion: request.suggestion }),
      ...(request.basis === undefined ? {} : { basis: request.basis }),
      updatedAt: now,
    }
    const next = [...current.findings]
    next[index] = record
    return save(current.reports, next, existing.reportId,
      { state: 'saved', entity: 'finding', id: record.findingId, savedAt: now })
  }

  if (request.kind === 'report-apply-all') {
    const report = reportById.get(request.reportId)
    if (report === undefined) return reject('report-not-found', '审核报告不存在')
    const doc = request.baselineDocument ?? null
    if (doc !== null && report.baselinePackageRevisionId != null && report.baselinePackageRevisionId !== doc.revisionId) {
      return reject('review-baseline-mismatch', '当前文档版本已变化，请基于最新版本重新核对后应用。')
    }
    const nextFindings = current.findings.map((f) =>
      f.reportId === report.reportId && f.status === 'pending'
        ? { ...f, status: 'applied' as const, appliedAt: now, updatedAt: now }
        : f,
    )
    const reportFindings = nextFindings.filter((f) => f.reportId === report.reportId)
    const sourceText = request.sourceText !== undefined ? request.sourceText : (doc?.content ?? report.sourceText ?? null)
    const rewrittenText = synthesizeRewrittenText(reportFindings, sourceText, doc)
    const newPackageRevisionId = mintPackageRevisionId(report.reportId, rewrittenText)
    const nextReports = current.reports.map((r) =>
      r.reportId === report.reportId
        ? {
          ...r,
          rewrittenText,
          rewrittenAt: rewrittenText === null ? null : now,
          newPackageRevisionId,
          ...(sourceText === null ? {} : { sourceText }),
          updatedAt: now,
        }
        : r,
    )
    return save(nextReports, nextFindings, report.reportId, {
      state: 'saved',
      entity: 'report',
      id: report.reportId,
      savedAt: now,
      ...(newPackageRevisionId === null ? {} : { newPackageRevisionId }),
    })
  }

  if (request.kind === 'finding-revert') {
    const target = findingById.get(request.findingId)
    if (target === undefined) return reject('finding-not-found', 'finding 不存在')
    if (target.status !== 'applied') {
      return reject('finding-not-applied', '仅已应用的改写支持撤销')
    }
    const nextFindings = current.findings.map((f) =>
      f.findingId === target.findingId
        ? { ...f, status: 'pending' as const, appliedAt: null, updatedAt: now }
        : f,
    )
    const report = reportById.get(target.reportId)
    const reportFindings = nextFindings.filter((f) => f.reportId === target.reportId)
    const rewrittenText = synthesizeRewrittenText(reportFindings, report?.sourceText)
    const nextReports = current.reports.map((r) =>
      r.reportId === target.reportId
        ? { ...r, rewrittenText, rewrittenAt: rewrittenText === null ? null : now, updatedAt: now }
        : r,
    )
    return save(nextReports, nextFindings, target.reportId,
      { state: 'saved', entity: 'finding', id: target.findingId, savedAt: now })
  }

  const finding = findingById.get(request.findingId)
  if (finding === undefined) return reject('finding-not-found', 'finding 不存在')
  if (finding.status !== 'pending') {
    return reject('finding-closed', `finding 已是 ${finding.status} 状态，不可重复流转`)
  }
  const index = current.findings.findIndex((item) => item.findingId === request.findingId)
  const record: ReviewFindingRecord = request.kind === 'finding-apply'
    ? { ...finding, status: 'applied', appliedAt: now, updatedAt: now }
    : { ...finding, status: 'dismissed', dismissedAt: now, updatedAt: now }
  const next = [...current.findings]
  next[index] = record
  return save(current.reports, next, finding.reportId,
    { state: 'saved', entity: 'finding', id: record.findingId, savedAt: now })
}
