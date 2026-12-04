/**
 * Wave 85–88 (ADR-0429 D57): Durable $SAGE_ROOT Domain Stores for Qoder 56-Mechanism Ledger.
 *
 * Persists the 10 domain ledgers specified in the Sage User Guide & Closure Roadmap (§11.1 / §12.5)
 * with 0700 directory creation, 0600 atomic tmp+rename writes, and .corrupt-<timestamp> backup:
 *   - Wave 85: sessions/briefs.json (EX-02) & matters/specs.json (UG-03)
 *   - Wave 86: matters/outcomes.json (CA-05), matters/goals.json (EX-05/UG-04), automations/schedules.json (EX-07/CA-04)
 *   - Wave 87: matters/flow-runs.json (QW-03), matters/reviews.json (UG-07), knowledge/dreams/dreams.json (CA-07)
 *   - Wave 88: audit/audit-log.jsonl (EN-05 zero-content responsibility log) & analytics/metrics.json (EN-06/EX-18)
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { SagePaths } from '../../profile/paths.js'

import { appendBoundedJsonArray0600 as appendBoundedJsonArray, readJsonArrayWithCorruptBackup, writeAtomicJson0600 as writeAtomicJson, type WriteResult } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export interface SessionBriefRecord {
  readonly briefId: string
  readonly goal: string
  readonly constraints: string
  readonly contextSources: readonly string[]
  readonly hasAcceptanceCriteria: boolean
  readonly hasAcceptanceWarning: boolean
  readonly createdAt: string
}

export interface MatterSpecRecord {
  readonly specId: string
  readonly title: string
  readonly version: number
  readonly status: 'draft' | 'accepted'
  readonly updatedAt: string
}

export interface MatterOutcomeRecord {
  readonly outcomeId: string
  readonly verdict: string
  readonly maxIterations: 1
  readonly evaluatedAt: string
}

export interface MatterGoalRecord {
  readonly goalId: string
  readonly goalTitle: string
  readonly convergenceStatus: string
  readonly maxRounds: 3
  readonly turnsUsed: number
  readonly restartPolicy: 'paused-on-restart'
  readonly updatedAt: string
}

export interface AutomationScheduleRecord {
  readonly scheduleId: string
  readonly cronExpr: string
  readonly expiresInDays: 7
  readonly status: 'active' | 'paused'
  readonly createdAt: string
}

export interface MatterFlowRunRecord {
  readonly runId: string
  readonly flowId: string
  readonly ownerExpertIds: readonly string[]
  readonly handoffContract: string
  readonly failurePolicy: 'completed-with-failures'
  readonly recordedAt: string
}

export interface MatterReviewRecord {
  readonly reviewId: string
  readonly verdict: string
  readonly stale: boolean
  readonly reviewedAt: string
}

export interface KnowledgeDreamCandidateRecord {
  readonly dreamId: string
  readonly status: 'candidate'
  readonly isolatedFromSource: true
  readonly summaryTitle: string
  readonly createdAt: string
}

export interface AuditLogEventRecord {
  readonly eventId: string
  readonly at: string
  readonly action: string
  readonly outcome: string
  readonly contextHash: string
  readonly sources: readonly string[]
  readonly matterRef?: string | null
  readonly redactedFields: readonly string[]
}

export interface AnalyticsMetricsSnapshot {
  readonly schemaVersion: 'sage.analytics.metrics.v1'
  readonly updatedAt: string
  readonly estimated: true
  readonly scope: 'personal'
  readonly indicators: readonly {
    readonly id: string
    readonly title: string
    readonly numerator: number
    readonly denominator: number
    readonly exclusions: readonly string[]
    readonly attribution: string
    readonly visibility: 'personal'
  }[]
}

export function appendZeroContentAuditLog(paths: SagePaths, input: {
  readonly action: string
  readonly outcome: string
  readonly contextHash: string
  readonly sources: readonly string[]
  readonly matterRef?: string | null
}): AuditLogEventRecord {
  const filePath = join(paths.root, 'audit', 'audit-log.jsonl')
  const record: AuditLogEventRecord = {
    eventId: `aud-${randomUUID()}`,
    at: new Date().toISOString(),
    action: input.action,
    outcome: input.outcome,
    contextHash: input.contextHash,
    sources: input.sources,
    ...(input.matterRef !== undefined ? { matterRef: input.matterRef } : {}),
    redactedFields: ['prompt', 'response', 'diff', 'apiKey'],
  }
  try {
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
    appendFileSync(filePath, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 })
  } catch {}
  return record
}

export function readZeroContentAuditLog(paths: SagePaths): readonly AuditLogEventRecord[] {
  const filePath = join(paths.root, 'audit', 'audit-log.jsonl')
  if (!existsSync(filePath)) return []
  try {
    return readFileSync(filePath, 'utf8')
      .split(/\r?\n/u)
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as AuditLogEventRecord)
  } catch {
    return []
  }
}

export function persistQoderDomainArtifacts(
  paths: SagePaths,
  input: {
    readonly combinedText: string
    readonly declarations: readonly Record<string, unknown>[]
    readonly contextHash: string
    readonly sources: readonly string[]
    readonly reworkStats?: { readonly total: number; readonly blocked: number; readonly approved: number }
    readonly matterRef?: string | null
  },
): WriteResult {
  let allOk = true
  const check = (r: WriteResult): void => { if (!r.ok) allOk = false }
  const now = new Date().toISOString()
  const text = input.combinedText
  const hasAcceptance = /验收|rubric|pass|阈值|红线|标准/iu.test(text)

  // Wave 85: sessions/briefs.json (EX-02)
  if (input.sources.length > 0 || text.length >= 20) {
    check(appendBoundedJsonArray<SessionBriefRecord>(join(paths.root, DATA_FILES.sessionsBriefs), {
      briefId: `brf-${randomUUID()}`,
      goal: text.slice(0, 80),
      constraints: '0700/0600 原子落盘 · 零明文凭证',
      contextSources: input.sources,
      hasAcceptanceCriteria: hasAcceptance,
      hasAcceptanceWarning: !hasAcceptance,
      createdAt: now,
    }))
  }

  for (const decl of input.declarations) {
    const tool = typeof decl.tool === 'string' ? decl.tool : ''
    const title = typeof decl.title === 'string' ? decl.title : tool

    // Wave 85: matters/specs.json (UG-03)
    if (tool === 'sage.commerce.spec_contract') {
      const existingSpecs = readJsonArrayWithCorruptBackup<MatterSpecRecord>(join(paths.root, DATA_FILES.mattersSpecs))
      check(appendBoundedJsonArray<MatterSpecRecord>(join(paths.root, DATA_FILES.mattersSpecs), {
        specId: `spc-${randomUUID()}`,
        title,
        version: existingSpecs.length + 1,
        status: 'draft',
        updatedAt: now,
      }))
    }

    // Wave 86: matters/outcomes.json (CA-05)
    if (tool === 'sage.commerce.outcome_rubric') {
      check(appendBoundedJsonArray<MatterOutcomeRecord>(join(paths.root, DATA_FILES.mattersOutcomes), {
        outcomeId: `out-${randomUUID()}`,
        verdict: title,
        maxIterations: 1,
        evaluatedAt: now,
      }))
    }

    // Wave 86: matters/goals.json (EX-05 / UG-04)
    if (tool === 'sage.commerce.goal_convergence') {
      check(appendBoundedJsonArray<MatterGoalRecord>(join(paths.root, DATA_FILES.mattersGoals), {
        goalId: `gol-${randomUUID()}`,
        goalTitle: title,
        convergenceStatus: title.includes('CONVERGED') ? 'CONVERGED' : 'ITERATING',
        maxRounds: 3,
        turnsUsed: 1,
        restartPolicy: 'paused-on-restart',
        updatedAt: now,
      }))
    }

    // Wave 87: matters/flow-runs.json (QW-03)
    if (tool === 'sage.commerce.waker_flow') {
      check(appendBoundedJsonArray<MatterFlowRunRecord>(join(paths.root, DATA_FILES.mattersFlowRuns), {
        runId: `flr-${randomUUID()}`,
        flowId: 'wf-cross-border-launch-v1',
        ownerExpertIds: ['AGT-015', 'AGT-019', 'AGT-044'],
        handoffContract: 'AGT-015(1688阶梯报价单.csv) -> AGT-019(头程材积重核算表.md) -> AGT-044(欧美站点合规终审回执.md)',
        failurePolicy: 'completed-with-failures',
        recordedAt: now,
      }))
    }

    // Wave 87: matters/reviews.json (UG-07)
    if (tool === 'sage.commerce.ultra_review') {
      check(appendBoundedJsonArray<MatterReviewRecord>(join(paths.root, DATA_FILES.mattersReviews), {
        reviewId: `rev-${randomUUID()}`,
        verdict: title,
        stale: false,
        reviewedAt: now,
      }))
    }

    // Wave 87: knowledge/dreams/dreams.json (CA-07)
    if (tool === 'sage.commerce.memory_dream') {
      check(appendBoundedJsonArray<KnowledgeDreamCandidateRecord>(join(paths.root, 'knowledge', 'dreams', 'dreams.json'), {
        dreamId: `drm-${randomUUID()}`,
        status: 'candidate',
        isolatedFromSource: true,
        summaryTitle: title,
        createdAt: now,
      }))
    }
  }

  // Wave 85: matters/specs.json (UG-03) when triggered by /spec or Spec header
  if (/【Spec\s*跨境|\/spec/iu.test(text) && !input.declarations.some((d) => d.tool === 'sage.commerce.spec_contract')) {
    const existingSpecs = readJsonArrayWithCorruptBackup<MatterSpecRecord>(join(paths.root, DATA_FILES.mattersSpecs))
    check(appendBoundedJsonArray<MatterSpecRecord>(join(paths.root, DATA_FILES.mattersSpecs), {
      specId: `spc-${randomUUID()}`,
      title: text.slice(0, 60),
      version: existingSpecs.length + 1,
      status: 'draft',
      updatedAt: now,
    }))
  }

  // Wave 86: automations/schedules.json (EX-07 / CA-04)
  if (/【Loop\s*错峰定时巡检契约】|\/loop/iu.test(text)) {
    const cronMatch = text.match(/`([^`]+\*[^`]+)`/u)
    check(appendBoundedJsonArray<AutomationScheduleRecord>(join(paths.root, DATA_FILES.automationsSchedules), {
      scheduleId: `sch-${randomUUID()}`,
      cronExpr: cronMatch?.[1] ?? '7 */2 * * *',
      expiresInDays: 7,
      status: 'active',
      createdAt: now,
    }))
  }

  // Wave 88: audit/audit-log.jsonl (EN-05) & analytics/metrics.json (EN-06 / EX-18)
  if (input.declarations.length > 0 || input.sources.length > 0) {
    appendZeroContentAuditLog(paths, {
      action: 'session.effective_context.evaluated',
      outcome: `declarations:${String(input.declarations.length)}`,
      contextHash: input.contextHash,
      sources: input.sources,
      ...(input.matterRef !== undefined ? { matterRef: input.matterRef } : {}),
    })
    const outcomes = readJsonArrayWithCorruptBackup<MatterOutcomeRecord>(join(paths.root, DATA_FILES.mattersOutcomes))
    const flows = readJsonArrayWithCorruptBackup<MatterFlowRunRecord>(join(paths.root, DATA_FILES.mattersFlowRuns))
    const rwTotal = input.reworkStats?.total ?? 0
    const rwBlocked = input.reworkStats?.blocked ?? 0
    const rwApproved = input.reworkStats?.approved ?? 0
    const metricsSnapshot: AnalyticsMetricsSnapshot = {
      schemaVersion: 'sage.analytics.metrics.v1',
      updatedAt: now,
      estimated: true,
      scope: 'personal',
      indicators: [
        {
          id: 'outcome-pass-count',
          title: 'Outcome 验收评估次数',
          numerator: outcomes.filter((o) => o.verdict.includes('PASS')).length,
          denominator: Math.max(1, outcomes.length),
          exclusions: ['unverified-empty-input'],
          attribution: 'matters/outcomes.json',
          visibility: 'personal',
        },
        {
          id: 'listing-v11-gate-block-rate',
          title: 'Listing v1.1 合规硬闸门拦截率',
          numerator: rwBlocked,
          denominator: Math.max(1, rwTotal),
          exclusions: ['unsaved-draft-edits'],
          attribution: 'matters/listing-rework.json',
          visibility: 'personal',
        },
        {
          id: 'edit-draft-writeback-approval-rate',
          title: '修改稿合规回写放行率',
          numerator: rwApproved,
          denominator: Math.max(1, rwTotal),
          exclusions: ['source-version-mismatch'],
          attribution: 'matters/listing-rework.json',
          visibility: 'personal',
        },
        {
          id: 'expert-relay-flow-runs',
          title: 'WakerFlow 多专家接力执行次数',
          numerator: flows.length,
          denominator: Math.max(1, flows.length),
          exclusions: ['dry-run-preview'],
          attribution: 'matters/flow-runs.json',
          visibility: 'personal',
        },
      ],
    }
    check(writeAtomicJson(join(paths.root, DATA_FILES.analyticsMetrics), metricsSnapshot))
  }
  return allOk ? { ok: true } : { ok: false, code: 'persistence-unavailable' }
}

const domainStoreCountsCache = new Map<string, { readonly sig: string; readonly counts: Readonly<Record<string, number>> }>()

function fileSig(filePath: string): string {
  try {
    const st = statSync(filePath)
    return `${String(st.mtimeMs)}:${String(st.size)}`
  } catch {
    return '0:0'
  }
}

export function readQoderDomainStoreCounts(paths: SagePaths): Readonly<Record<string, number>> {
  const trackedFiles = [
    join(paths.root, DATA_FILES.sessionsBriefs),
    join(paths.root, DATA_FILES.mattersSpecs),
    join(paths.root, DATA_FILES.mattersOutcomes),
    join(paths.root, DATA_FILES.mattersGoals),
    join(paths.root, DATA_FILES.automationsSchedules),
    join(paths.root, DATA_FILES.mattersFlowRuns),
    join(paths.root, DATA_FILES.mattersReviews),
    join(paths.root, 'knowledge', 'dreams', 'dreams.json'),
    join(paths.root, 'audit', 'audit-log.jsonl'),
    join(paths.root, DATA_FILES.analyticsMetrics),
  ]
  const sig = trackedFiles.map(fileSig).join('|')
  const cached = domainStoreCountsCache.get(paths.root)
  if (cached !== undefined && cached.sig === sig) return cached.counts
  const metricsPath = join(paths.root, DATA_FILES.analyticsMetrics)
  let metricsIndicators = 0
  if (existsSync(metricsPath)) {
    try {
      const m = JSON.parse(readFileSync(metricsPath, 'utf8')) as { readonly indicators?: readonly unknown[] }
      metricsIndicators = Array.isArray(m.indicators) ? m.indicators.length : 0
    } catch {}
  }
  const result: Readonly<Record<string, number>> = {
    briefs: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.sessionsBriefs)).length,
    specs: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.mattersSpecs)).length,
    outcomes: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.mattersOutcomes)).length,
    goals: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.mattersGoals)).length,
    schedules: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.automationsSchedules)).length,
    flowRuns: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.mattersFlowRuns)).length,
    reviews: readJsonArrayWithCorruptBackup(join(paths.root, DATA_FILES.mattersReviews)).length,
    dreams: readJsonArrayWithCorruptBackup(join(paths.root, 'knowledge', 'dreams', 'dreams.json')).length,
    auditEvents: readZeroContentAuditLog(paths).length,
    metricsIndicators,
  }
  domainStoreCountsCache.set(paths.root, { sig, counts: result })
  return result
}
