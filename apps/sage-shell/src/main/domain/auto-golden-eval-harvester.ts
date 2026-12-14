/**
 * SAGE-W5-04: AutoGoldenEvalHarvester.
 *
 * Two human-sourced events become durable regression candidates:
 *   1. an ACCEPTED `rejected` approval answer whose reason is the human's ground truth;
 *   2. a patrol T+4h/T+24h/T+72h recheck that ends `ROLLBACK_REQUIRED` (>=20% metric drift).
 *
 * Every candidate is scrubbed before it touches disk: e-mail, phone/digit runs, home directory
 * paths, bearer/API-looking secrets and control characters never enter the file. A rejection
 * without a reason is not harvested — an empty "no" carries no constraint to learn from.
 *
 * Candidates are append-only by identity: harvesting the same seed twice returns the existing
 * record instead of growing the file. `list()` distinguishes an absent file (empty list) from an
 * unreadable/corrupt one (`'unavailable'`) so callers never mistake corruption for "no data".
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const GOLDEN_CANDIDATE_SCHEMA = 'sage.eval.golden-candidates.v1'
export const GOLDEN_CANDIDATE_RECORD_SCHEMA = 'sage.eval.golden-candidate.v1'
export const MAX_GOLDEN_CANDIDATES = 200
const MAX_TEXT = 600

export type GoldenCandidateSource = 'approval-rejected' | 'rollback-required'

export interface GoldenCandidateSeed {
  readonly source: GoldenCandidateSource
  readonly matterRef: string
  readonly requestId?: string | null
  readonly toolName?: string | null
  readonly reason?: string | null
  readonly inputSummary?: string | null
  readonly baselineMetric?: { readonly key: string; readonly value: number } | null
  readonly driftPct?: number | null
}

export interface GoldenCandidateRecord {
  readonly schema: typeof GOLDEN_CANDIDATE_RECORD_SCHEMA
  readonly candidateId: string
  readonly source: GoldenCandidateSource
  readonly matterRef: string
  readonly requestId: string | null
  readonly wrongAction: string | null
  readonly humanTruth: string | null
  readonly inputSummary: string | null
  readonly baselineMetric: { readonly key: string; readonly value: number } | null
  readonly driftPct: number | null
  readonly capturedAt: string
  readonly redacted: true
}

export type HarvestOutcome =
  | { readonly ok: true; readonly candidate: GoldenCandidateRecord; readonly deduplicated: boolean }
  | { readonly ok: false; readonly code: string }

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu
const HOME_PATH_RE = /(?:\/Users\/[^/\s"']+|\/home\/[^/\s"']+|[A-Za-z]:\\Users\\[^\\\s"']+)/gu
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gu
const API_TOKEN_RE = /\b(?:sk|pk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{10,}\b/gu
const LONG_DIGIT_RE = /(?<!\d)\+?\d[\d -]{6,}\d(?!\d)/gu
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu

/** Pure, order-stable scrub shared by both candidate sources and their tests. */
export function redactGoldenCandidateText(raw: string): string {
  const scrubbed = raw
    .replace(CONTROL_RE, ' ')
    .replace(BEARER_RE, '[bearer]')
    .replace(API_TOKEN_RE, '[secret]')
    .replace(EMAIL_RE, '[email]')
    .replace(HOME_PATH_RE, '[home]')
    .replace(LONG_DIGIT_RE, '[digits]')
    .replace(/\s+/gu, ' ')
    .trim()
  return scrubbed.length <= MAX_TEXT ? scrubbed : `${scrubbed.slice(0, MAX_TEXT - 1)}…`
}

function optionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const redacted = redactGoldenCandidateText(value)
  return redacted === '' ? null : redacted
}

function identityOf(seed: GoldenCandidateSeed): string {
  return createHash('sha256').update(JSON.stringify({
    source: seed.source,
    matterRef: seed.matterRef,
    requestId: seed.requestId ?? null,
    toolName: seed.toolName ?? null,
    reason: seed.reason ?? null,
    inputSummary: seed.inputSummary ?? null,
    baselineMetric: seed.baselineMetric ?? null,
    driftPct: seed.driftPct ?? null,
  }), 'utf8').digest('hex').slice(0, 16).toUpperCase()
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseRecord(value: unknown): GoldenCandidateRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.schema !== GOLDEN_CANDIDATE_RECORD_SCHEMA) return null
  if (typeof row.candidateId !== 'string' || !/^GEV-[A-F0-9]{16}$/u.test(row.candidateId)) return null
  if (row.source !== 'approval-rejected' && row.source !== 'rollback-required') return null
  if (typeof row.matterRef !== 'string' || row.matterRef === '') return null
  if (!isNullableString(row.requestId) || !isNullableString(row.wrongAction)
    || !isNullableString(row.humanTruth) || !isNullableString(row.inputSummary)) return null
  if (row.baselineMetric !== null) {
    const metric = row.baselineMetric
    if (typeof metric !== 'object' || metric === null) return null
    const m = metric as Record<string, unknown>
    if (typeof m.key !== 'string' || typeof m.value !== 'number' || !Number.isFinite(m.value)) return null
  }
  if (row.driftPct !== null && (typeof row.driftPct !== 'number' || !Number.isFinite(row.driftPct))) return null
  if (typeof row.capturedAt !== 'string' || Number.isNaN(Date.parse(row.capturedAt))) return null
  if (row.redacted !== true) return null
  return {
    schema: GOLDEN_CANDIDATE_RECORD_SCHEMA,
    candidateId: row.candidateId,
    source: row.source,
    matterRef: row.matterRef,
    requestId: row.requestId,
    wrongAction: row.wrongAction,
    humanTruth: row.humanTruth,
    inputSummary: row.inputSummary,
    baselineMetric: row.baselineMetric === null
      ? null
      : { key: (row.baselineMetric as { key: string }).key, value: (row.baselineMetric as { value: number }).value },
    driftPct: row.driftPct,
    capturedAt: row.capturedAt,
    redacted: true,
  }
}

export function createAutoGoldenEvalHarvester(deps: { readonly root: string; readonly now?: () => string }) {
  const filePath = join(deps.root, DATA_FILES.evalsGoldenCandidates)
  const now = deps.now ?? (() => new Date().toISOString())

  const list = (): readonly GoldenCandidateRecord[] | 'unavailable' => {
    const parsed = readEnvelope(filePath, GOLDEN_CANDIDATE_SCHEMA, parseRecord)
    if (parsed === 'absent') return []
    if (parsed === 'invalid') return 'unavailable'
    return parsed
  }

  const harvest = (seed: GoldenCandidateSeed): HarvestOutcome => {
    if (seed.source !== 'approval-rejected' && seed.source !== 'rollback-required') {
      return { ok: false, code: 'invalid-source' }
    }
    if (typeof seed.matterRef !== 'string' || seed.matterRef.trim() === '' || seed.matterRef.length > 256) {
      return { ok: false, code: 'matter-ref-invalid' }
    }
    // A rejection with no reason has no human constraint to distil — do not manufacture one.
    if (seed.source === 'approval-rejected' && (seed.reason === null || seed.reason === undefined || seed.reason.trim() === '')) {
      return { ok: false, code: 'human-truth-required' }
    }
    if (seed.source === 'rollback-required') {
      const metric = seed.baselineMetric
      if (metric === null || metric === undefined || typeof metric.key !== 'string' || metric.key === ''
        || !Number.isFinite(metric.value) || metric.value <= 0) {
        return { ok: false, code: 'baseline-metric-invalid' }
      }
      if (typeof seed.driftPct !== 'number' || !Number.isFinite(seed.driftPct)) {
        return { ok: false, code: 'drift-pct-invalid' }
      }
    }
    const existing = list()
    if (existing === 'unavailable') return { ok: false, code: 'candidate-store-unavailable' }

    const candidateId = `GEV-${identityOf(seed)}`
    const duplicate = existing.find((record) => record.candidateId === candidateId)
    if (duplicate !== undefined) return { ok: true, candidate: duplicate, deduplicated: true }
    if (existing.length >= MAX_GOLDEN_CANDIDATES) return { ok: false, code: 'candidate-limit-reached' }

    const record: GoldenCandidateRecord = {
      schema: GOLDEN_CANDIDATE_RECORD_SCHEMA,
      candidateId,
      source: seed.source,
      matterRef: seed.matterRef.trim(),
      requestId: seed.requestId === undefined || seed.requestId === null ? null : optionalText(seed.requestId),
      wrongAction: optionalText(seed.toolName),
      humanTruth: optionalText(seed.reason),
      inputSummary: optionalText(seed.inputSummary),
      baselineMetric: seed.baselineMetric === null || seed.baselineMetric === undefined
        ? null
        : { key: seed.baselineMetric.key.slice(0, 64), value: seed.baselineMetric.value },
      driftPct: typeof seed.driftPct === 'number' ? seed.driftPct : null,
      capturedAt: now(),
      redacted: true,
    }
    const written = writeEnvelope(filePath, GOLDEN_CANDIDATE_SCHEMA, [...existing, record])
    return written ? { ok: true, candidate: record, deduplicated: false } : { ok: false, code: 'candidate-write-failed' }
  }

  return { filePath, harvest, list }
}

export type AutoGoldenEvalHarvester = ReturnType<typeof createAutoGoldenEvalHarvester>
