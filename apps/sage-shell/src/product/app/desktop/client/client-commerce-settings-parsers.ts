import type { DesktopOnboarding, DesktopReviewFinding, DesktopReviewReport, DesktopReviews, DesktopSettingsLeaf } from './client.js'
import { isNonEmptyString, isRecord, isSafeCount, parseArrayStrict } from '../../../../base/record.js'

/** ADR-0312: closed-world parse; a malformed list or row omits the whole slot (the page then
 *  shows no leaf region instead of half-read rows). */
export function parseSettingsLeaves(input: unknown): readonly DesktopSettingsLeaf[] | null {
  return parseArrayStrict(input, (leaf) => {
    if (!isRecord(leaf) || !isNonEmptyString(leaf.leafId) || !isNonEmptyString(leaf.title)
      || (leaf.state !== 'read' && leaf.state !== 'unavailable')
      || !isNonEmptyString(leaf.source) || typeof leaf.note !== 'string') return null
    return { leafId: leaf.leafId, title: leaf.title, state: leaf.state, source: leaf.source, note: leaf.note }
  })
}

const REVIEW_SEVERITIES = new Set(['high', 'medium', 'low'])
const REVIEW_STATUSES = new Set(['pending', 'applied', 'dismissed'])

function parseReviewReport(input: unknown): DesktopReviewReport | null {
  if (!isRecord(input) || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.matterId !== 'string' || input.matterId === ''
    || (input.artifactId !== null && typeof input.artifactId !== 'string')
    || typeof input.verdict !== 'string'
    || !Array.isArray(input.expertIds) || !input.expertIds.every((id) => typeof id === 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  if (input.rewrittenText !== undefined && input.rewrittenText !== null && typeof input.rewrittenText !== 'string') return null
  if (input.rewrittenAt !== undefined && input.rewrittenAt !== null && typeof input.rewrittenAt !== 'string') return null
  return {
    reportId: input.reportId, matterId: input.matterId,
    artifactId: input.artifactId as string | null, verdict: input.verdict,
    expertIds: input.expertIds as readonly string[],
    createdAt: input.createdAt, updatedAt: input.updatedAt,
    ...(input.rewrittenText === undefined ? {} : { rewrittenText: input.rewrittenText as string | null }),
    ...(input.rewrittenAt === undefined ? {} : { rewrittenAt: input.rewrittenAt as string | null }),
  }
}

function parseReviewFinding(input: unknown): DesktopReviewFinding | null {
  if (!isRecord(input) || typeof input.findingId !== 'string' || input.findingId === ''
    || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.category !== 'string' || typeof input.quote !== 'string'
    || typeof input.suggestion !== 'string'
    || (input.basis !== null && typeof input.basis !== 'string')
    || typeof input.severity !== 'string' || !REVIEW_SEVERITIES.has(input.severity)
    || typeof input.status !== 'string' || !REVIEW_STATUSES.has(input.status)
    || (input.appliedAt !== null && typeof input.appliedAt !== 'string')
    || (input.dismissedAt !== null && typeof input.dismissedAt !== 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  return {
    findingId: input.findingId, reportId: input.reportId, category: input.category,
    severity: input.severity as DesktopReviewFinding['severity'],
    quote: input.quote, suggestion: input.suggestion,
    basis: input.basis as string | null,
    status: input.status as DesktopReviewFinding['status'],
    appliedAt: input.appliedAt as string | null, dismissedAt: input.dismissedAt as string | null,
    createdAt: input.createdAt, updatedAt: input.updatedAt,
  }
}

export function parseOnboarding(input: unknown): DesktopOnboarding | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.completed !== 'boolean') return null
  return { state: 'read', completed: input.completed }
}

export function parseReviews(input: unknown): DesktopReviews | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.capturedAt !== 'string') return null
  const reports = parseArrayStrict(input.reports, parseReviewReport)
  const findings = reports === null ? null : parseArrayStrict(input.findings, parseReviewFinding)
  return reports !== null && findings !== null ? { state: 'read', capturedAt: input.capturedAt, reports, findings } : null
}

export interface DesktopLocalTokenLimitAlert {
  readonly at: string
  readonly matterRef: string
  readonly exceededKinds: readonly ('daily' | 'session')[]
  readonly source: 'user-send' | 'playbook' | 'automation' | 'domain'
}

export type DesktopLocalTokenLimits =
  | {
    readonly state: 'read'
    readonly status: 'unset' | 'ok' | 'exceeded'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: number
    readonly sessionTokens: number | null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly ('daily' | 'session')[]
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }
  | {
    readonly state: 'unavailable'
    readonly status: 'unavailable'
    readonly reason: string
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: null
    readonly sessionTokens: null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly []
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }

function limitOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER)
}

function parseTokenLimitAlerts(value: unknown): readonly DesktopLocalTokenLimitAlert[] {
  if (!Array.isArray(value)) return []
  const alerts: DesktopLocalTokenLimitAlert[] = []
  for (const row of value) {
    if (!isRecord(row) || typeof row.at !== 'string' || typeof row.matterRef !== 'string') continue
    if (!Array.isArray(row.exceededKinds) || !row.exceededKinds.every((k) => k === 'daily' || k === 'session')) continue
    if (row.source !== 'user-send' && row.source !== 'playbook' && row.source !== 'automation' && row.source !== 'domain') continue
    alerts.push({ at: row.at, matterRef: row.matterRef, exceededKinds: [...row.exceededKinds], source: row.source })
  }
  return alerts
}

export function parseLocalTokenLimits(input: unknown): DesktopLocalTokenLimits | null {
  if (!isRecord(input)) return null
  if (!limitOrNull(input.dailyTokenLimit) || !limitOrNull(input.sessionTokenLimit)) return null
  const updatedAt = input.updatedAt === null || typeof input.updatedAt === 'string' ? input.updatedAt : null
  const sessionScopeKey = input.sessionScopeKey === null || typeof input.sessionScopeKey === 'string' ? input.sessionScopeKey : null
  const alerts = parseTokenLimitAlerts(input.alerts)
  if (input.state === 'unavailable' && input.status === 'unavailable' && typeof input.reason === 'string' && input.reason !== '') {
    return {
      state: 'unavailable', status: 'unavailable', reason: input.reason,
      dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
      dailyTokens: null, sessionTokens: null, sessionScopeKey, exceededKinds: [], updatedAt, alerts,
    }
  }
  if (input.state !== 'read' || (input.status !== 'unset' && input.status !== 'ok' && input.status !== 'exceeded')) return null
  if (!isSafeCount(input.dailyTokens) || (input.sessionTokens !== null && !isSafeCount(input.sessionTokens))) return null
  if (!Array.isArray(input.exceededKinds) || !input.exceededKinds.every((k) => k === 'daily' || k === 'session')) return null
  return {
    state: 'read', status: input.status,
    dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
    dailyTokens: input.dailyTokens, sessionTokens: input.sessionTokens, sessionScopeKey,
    exceededKinds: [...input.exceededKinds], updatedAt, alerts,
  }
}

export interface DesktopReadoutDomainStores {
  readonly briefs: number
  readonly specs: number
  readonly outcomes: number
  readonly goals: number
  readonly schedules: number
  readonly flowRuns: number
  readonly reviews: number
  readonly dreams: number
  readonly auditEvents: number
  readonly metricsIndicators: number
}

const DOMAIN_STORE_KEYS = [
  'briefs', 'specs', 'outcomes', 'goals', 'schedules',
  'flowRuns', 'reviews', 'dreams', 'auditEvents', 'metricsIndicators',
] as const

export function parseReadoutDomainStores(value: unknown): DesktopReadoutDomainStores | null {
  if (!isRecord(value)) return null
  const out: Record<string, number> = {}
  for (const key of DOMAIN_STORE_KEYS) {
    const raw = value[key]
    if (!isSafeCount(raw)) return null
    out[key] = raw
  }
  return out as unknown as DesktopReadoutDomainStores
}
