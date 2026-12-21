import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { readJsonObjectWithCorruptBackup, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { canonicalJson } from '../../base/canonical-json.js'
import type { EnterEvidenceInput, RevisionSnapshot } from '../../domain/business-matter.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents, MatterLifecycleResult } from '../matter/matter-lifecycle-events.js'
import { isRecord } from '../../base/record.js'
/** Ticket 032 (US-165~167): the plan as a deliverable — the Sage-owned plan record, its step
 *  readiness, and the two-stage step dispatch that rides the shared confirmation store.
 *
 * The rules the ticket names:
 *
 * - **Accepting a plan is a receipt of the deliverable, nothing more.** `accept` records the
 *   acceptance; it never dispatches, never mints a confirmation, never touches the session. The
 *   only way a step runs is its own prepared card, consumed exactly once (the US-124 machinery).
 * - **Readiness is judged per action premise, and unknown blocks.** A premise that cannot be
 *   read is `unknown` → blocked (安全或权限未知呈现为阻断而非失败); a not-ready or unknown step
 *   refuses `prepare` before any card exists, so 不就绪项不被派发 is structural.
 * - **Execution re-checks freshness.** `execute` re-derives readiness and rebuilds the exact
 *   intent before consuming the credential; the production executor is unwired (fail-closed),
 *   answering not-ready instead of pretending a run.
 */
import type {
  ActionConfirmationCard,
  ActionConfirmationFacts,
  ActionConfirmationStore,
} from '../../appservice/action-confirmations.js'
import type { SageActionIntentV2 } from '../../appservice/command-contracts.js'
import type {
  PlanOutcome,
  PlanStepExecuteOutcome,
  PlanStepOutcome,
  PlanStepRunView,
  PlanStepView,
  PlanView,
  PlansStatus,
} from '../../appservice/contracts.js'

const MAX_STEPS = 12
const MAX_TITLE = 200
const MAX_PLANS = 64
const MAX_EXPERT_ID = 64
const EXPERT_ID_TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/u

export interface PlanStepSpecInput {
  readonly title: string
  readonly constraint?: string | null
  readonly expertId?: string | null
}

export type PlanStepInputEntry = string | PlanStepSpecInput

export interface ActiveExecutionPlanStepSpec {
  readonly stepNo: number
  readonly title: string
  readonly constraint: string | null
  readonly expertId: string | null
}

export interface ActiveExecutionPlanSnapshot {
  readonly planId: string
  readonly matterRef: string
  readonly title: string
  readonly acceptedAt: string
  readonly excludeMemoryForTurn: boolean
  readonly steps: readonly ActiveExecutionPlanStepSpec[]
}

export interface PlanPremiseReading {
  readonly state: 'read' | 'unavailable'
  /** The matter's chosen execution environment now; null = none chosen (not "unknown"). */
  readonly environmentRef: string | null
  /** Whether the chosen environment still exists in the latest successful fold; null = not read. */
  readonly environmentPresent: boolean | null
  readonly reason: string | null
}

export interface PlanStepExecution {
  readonly receiptRef: string
}

export interface PlansDeps {
  readonly filePath?: string
  readonly now: () => string
  readonly nextId: () => string
  /** The readiness facts, read fresh from the 011 home (matter links + the live workspace fold). */
  readonly premises: (matterRef: string) => PlanPremiseReading
  readonly confirmations: {
    readonly store: ActionConfirmationStore
    readonly facts: (intent: SageActionIntentV2) => ActionConfirmationFacts
  }
  /** The only step-execution path. Production leaves it unwired: a confirmed step answers
   *  not-ready (the fail-closed pipeline owns real execution). */
  readonly executeStep?: (intent: SageActionIntentV2) => Promise<PlanStepExecution | { readonly outcome: 'unknown', readonly code: string } | { readonly denied: string }>
  /** Optional domain port; only explicit lifecycle methods use it. */
  readonly lifecycle?: MatterLifecycleEvents
}

export interface PlanLifecycleUpdateRequest {
  readonly planId: string
  readonly title: string
  readonly steps: readonly PlanStepInputEntry[]
  readonly excludeMemoryForTurn?: boolean
  /** Trusted caller-supplied identity and actual reason; never inferred from the plan. */
  readonly context: { readonly requestId: string, readonly occurredAt: string, readonly changeReason: string }
}

export interface PlanLifecycleUpdateResult {
  /** Local JSON outcome only; lifecycle is independently reported and must not be collapsed into it. */
  readonly outcome: PlanOutcome
  readonly lifecycle: MatterLifecycleResult | { readonly kind: 'not-attempted' }
}

interface PlanLifecycleUpdate {
  readonly planId: string
  readonly matterRef: string
  readonly requestId: string
  readonly beforeRevisionId: string
  readonly requestFingerprint: string
  readonly commandFingerprint: string
  readonly command: Extract<MatterLifecycleCommand, { readonly type: 'revision-entered' }>
  status: 'pending' | 'blocked' | 'appended'
}

export interface PlansStore {
  readonly list: () => PlansStatus
  readonly create: (request: {
    readonly matterRef: string
    readonly title: string
    readonly steps: readonly PlanStepInputEntry[]
    readonly excludeMemoryForTurn?: boolean
  }) => PlanOutcome
  readonly update: (request: {
    readonly planId: string
    readonly title: string
    readonly steps: readonly PlanStepInputEntry[]
    readonly excludeMemoryForTurn?: boolean
  }) => PlanOutcome
  readonly updateAdmitted: (request: {
    readonly planId: string
    readonly title: string
    readonly steps: readonly PlanStepInputEntry[]
    readonly excludeMemoryForTurn?: boolean
  }, admittedMatterRef?: string) => PlanOutcome
  readonly updateWithLifecycle: (request: PlanLifecycleUpdateRequest) => PlanLifecycleUpdateResult
  readonly retryUpdateLifecycle: (request: { readonly planId: string, readonly requestId: string }) => PlanLifecycleUpdateResult
  readonly accept: (request: { readonly planId: string, readonly excludeMemoryForTurn?: boolean }) => PlanOutcome
  readonly setExcludeMemoryForTurn: (request: {
    readonly planId?: string
    readonly matterRef?: string
    readonly excludeMemoryForTurn: boolean
  }) => PlanOutcome
  readonly prepareStep: (request: { readonly planId: string, readonly stepNo: number }) => PlanStepOutcome
  readonly executeStep: (request: { readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }) => Promise<PlanStepExecuteOutcome>
  readonly readActiveExecutionPlan: (matterRef: string) => ActiveExecutionPlanSnapshot | null
  readonly serializeAcceptedPlanForHost: (matterRef: string) => string | null
}

interface PlanStepRecord {
  readonly stepNo: number
  readonly title: string
  readonly constraint?: string
  readonly expertId?: string
}

interface PlanRecord {
  readonly planId: string
  readonly matterRef: string
  title: string
  steps: readonly PlanStepRecord[]
  state: 'draft' | 'accepted'
  acceptedAt: string | null
  excludeMemoryForTurn?: boolean | undefined
  readonly createdAt: string
}

interface PendingStepRecord {
  readonly planId: string
  readonly stepNo: number
  readonly intent: SageActionIntentV2
  readonly confirmationId: string
}

const INLINE_EXPERT_RE = /(?:\[\s*@(?:expert|preset):([A-Za-z0-9_-]{1,64})\s*\]|\[\s*(?:expert|执行席位|专家)\s*[:：]\s*([A-Za-z0-9_-]{1,64})\s*\]|[（(]\s*(?:执行席位|专家|席位)\s*[:：]\s*([A-Za-z0-9_-]{1,64})\s*[)）])/iu
const INLINE_CONSTRAINT_RE = /(?:\[\s*约束(?:条件)?\s*[:：]\s*([^\]]{1,200})\s*\]|[（(]\s*约束(?:条件)?\s*[:：]\s*([^)）]{1,200})\s*[)）])/u

function inferInlineAnnotations(title: string): { readonly constraint: string | null, readonly expertId: string | null } {
  const expertMatch = INLINE_EXPERT_RE.exec(title)
  const rawExpert = (expertMatch?.[1] ?? expertMatch?.[2] ?? expertMatch?.[3] ?? '').trim()
  const constraintMatch = INLINE_CONSTRAINT_RE.exec(title)
  const rawConstraint = (constraintMatch?.[1] ?? constraintMatch?.[2] ?? '').trim()
  return {
    expertId: rawExpert !== '' && EXPERT_ID_TOKEN_RE.test(rawExpert) ? rawExpert : null,
    constraint: rawConstraint !== '' ? rawConstraint : null,
  }
}

function normalizeStepInputs(rawSteps: readonly PlanStepInputEntry[]): readonly PlanStepRecord[] | null {
  const normalized: Array<{ readonly title: string, readonly constraint?: string, readonly expertId?: string }> = []
  for (const item of rawSteps) {
    if (typeof item === 'string') {
      const trimmed = item.trim()
      if (trimmed === '') continue
      if (trimmed.length > MAX_TITLE) return null
      normalized.push({ title: trimmed })
      continue
    }
    if (!isRecord(item) || typeof item.title !== 'string') return null
    const trimmedTitle = item.title.trim()
    if (trimmedTitle === '') continue
    if (trimmedTitle.length > MAX_TITLE) return null
    let constraint: string | undefined
    if (item.constraint !== undefined && item.constraint !== null) {
      if (typeof item.constraint !== 'string') return null
      const trimmedConstraint = item.constraint.trim()
      if (trimmedConstraint.length > MAX_TITLE) return null
      if (trimmedConstraint !== '') constraint = trimmedConstraint
    }
    let expertId: string | undefined
    if (item.expertId !== undefined && item.expertId !== null) {
      if (typeof item.expertId !== 'string') return null
      const trimmedExpert = item.expertId.trim()
      if (trimmedExpert !== '') {
        if (trimmedExpert.length > MAX_EXPERT_ID || !EXPERT_ID_TOKEN_RE.test(trimmedExpert)) return null
        expertId = trimmedExpert
      }
    }
    normalized.push({
      title: trimmedTitle,
      ...(constraint === undefined ? {} : { constraint }),
      ...(expertId === undefined ? {} : { expertId }),
    })
  }
  if (normalized.length === 0 || normalized.length > MAX_STEPS) return null
  return normalized.map((entry, index) => ({
    stepNo: index + 1,
    title: entry.title,
    ...(entry.constraint === undefined ? {} : { constraint: entry.constraint }),
    ...(entry.expertId === undefined ? {} : { expertId: entry.expertId }),
  }))
}

function sanitizePlanFenceText(text: string): string {
  return text
    .replaceAll('</sage_accepted_plan>', '‹/sage_accepted_plan›')
    .replaceAll('<sage_accepted_plan', '‹sage_accepted_plan')
}

function sanitizeXmlAttr(text: string): string {
  return sanitizePlanFenceText(text).replaceAll('"', '\'').replace(/[\r\n]+/gu, ' ').trim()
}

function toExecutionPlanSnapshot(plan: PlanRecord): ActiveExecutionPlanSnapshot {
  return {
    planId: plan.planId,
    matterRef: plan.matterRef,
    title: plan.title,
    acceptedAt: plan.acceptedAt ?? plan.createdAt,
    excludeMemoryForTurn: plan.excludeMemoryForTurn === true,
    steps: plan.steps.map((step): ActiveExecutionPlanStepSpec => {
      const inferred = inferInlineAnnotations(step.title)
      return {
        stepNo: step.stepNo,
        title: step.title,
        constraint: step.constraint ?? inferred.constraint,
        expertId: step.expertId ?? inferred.expertId,
      }
    }),
  }
}

function selectActiveAcceptedPlan(rows: readonly PlanRecord[], matterRef: string): ActiveExecutionPlanSnapshot | null {
  const cleanRef = matterRef.trim()
  if (cleanRef === '') return null
  const forMatter = rows.filter((entry) => entry.matterRef === cleanRef)
  if (forMatter.length === 0) return null
  // Pick the most recent accepted plan; if a newer unaccepted draft supersedes all older plans,
  // never run an outdated draft or an unapproved revision.
  const latestOverall = forMatter[forMatter.length - 1]!
  if (latestOverall.state === 'accepted') return toExecutionPlanSnapshot(latestOverall)
  let bestAccepted: PlanRecord | undefined
  for (const candidate of forMatter) {
    if (candidate.state !== 'accepted') continue
    if (
      bestAccepted === undefined
      || (candidate.acceptedAt ?? '') >= (bestAccepted.acceptedAt ?? '')
    ) {
      bestAccepted = candidate
    }
  }
  return bestAccepted === undefined ? null : toExecutionPlanSnapshot(bestAccepted)
}

export function formatAcceptedPlanForHost(plan: ActiveExecutionPlanSnapshot): string {
  const lines: string[] = [
    `<sage_accepted_plan plan_id="${sanitizeXmlAttr(plan.planId)}" title="${sanitizeXmlAttr(plan.title)}">`,
    `【已确认执行计划：${sanitizePlanFenceText(plan.title)}（共 ${String(plan.steps.length)} 步，严格按以下最新核准顺序与约束执行，禁止沿用已删除或旧版草稿步骤）】`,
  ]
  for (const step of plan.steps) {
    const expertPart = step.expertId !== null ? ` [执行席位: ${sanitizePlanFenceText(step.expertId)}]` : ''
    const constraintPart = step.constraint !== null ? ` [约束条件: ${sanitizePlanFenceText(step.constraint)}]` : ''
    lines.push(`${String(step.stepNo)}. ${sanitizePlanFenceText(step.title)}${expertPart}${constraintPart}`)
  }
  if (plan.excludeMemoryForTurn) {
    lines.push('[长期记忆策略: 本次不用（跳过长期记忆注入）]')
  }
  lines.push('</sage_accepted_plan>')
  return lines.join('\n')
}

const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })
const HEX_DIGEST = /^[0-9a-f]{64}$/u
const REQUEST_ID = /^[A-Za-z0-9:_-]{1,128}$/u

function digest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === (value.includes('.') ? value : value.replace(/Z$/u, '.000Z'))
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isRevisionInput(value: unknown): value is EnterEvidenceInput {
  if (!isRecord(value) || !isNonBlank(value.eventId) || !isIsoTimestamp(value.occurredAt) ||
    !isNonBlank(value.revisionId) || !isNonBlank(value.changeReason) || !isNonBlank(value.scope) ||
    !isNonBlank(value.permissionBoundary) || !isNonBlank(value.dataDestination) ||
    !Array.isArray(value.evidence) || !Array.isArray(value.unknowns) || !Array.isArray(value.options) ||
    !Array.isArray(value.dependencies) || !Array.isArray(value.experienceRefs) || !Array.isArray(value.actionPolicies)) return false
  if (value.evidence.length === 0 && value.unknowns.length === 0) return false
  const unique = (items: readonly unknown[]): boolean => new Set(items).size === items.length
  const evidence = value.evidence
  const unknowns = value.unknowns
  const dependencies = value.dependencies
  const experiences = value.experienceRefs
  const policies = value.actionPolicies
  return evidence.every((x: unknown) => isRecord(x) && isNonBlank(x.evidenceId) && isNonBlank(x.source) &&
    isIsoTimestamp(x.observedAt) && Date.parse(x.observedAt) <= Date.parse(value.occurredAt as string) &&
    ['supported', 'insufficient', 'contradicted'].includes(x.status as string)) &&
    unique(evidence.map((x: unknown) => isRecord(x) ? x.evidenceId : undefined)) &&
    unknowns.every((x: unknown) => isRecord(x) && isNonBlank(x.unknownId) && isNonBlank(x.description)) &&
    unique(unknowns.map((x: unknown) => isRecord(x) ? x.unknownId : undefined)) &&
    value.options.every(isNonBlank) && unique(value.options) &&
    dependencies.every((x: unknown) => isRecord(x) && isNonBlank(x.dependencyId) && ['ready', 'blocked', 'unknown'].includes(x.status as string)) &&
    unique(dependencies.map((x: unknown) => isRecord(x) ? x.dependencyId : undefined)) &&
    experiences.every((x: unknown) => isRecord(x) && isNonBlank(x.experienceId) && isNonBlank(x.sourceRevisionId) &&
      isNonBlank(x.sourceEventId) && ['adopted', 'adapted', 'rejected'].includes(x.adoption as string)) &&
    unique(experiences.map((x: unknown) => isRecord(x) ? x.experienceId : undefined)) &&
    policies.every((x: unknown) => isRecord(x) && isNonBlank(x.actionScope) &&
      ['local-read', 'local-write', 'external-read', 'external-write', 'privileged'].includes(x.effectClass as string) &&
      typeof x.requiresDecision === 'boolean') && unique(policies.map((x: unknown) => isRecord(x) ? x.actionScope : undefined))
}

function isLegacyPlanRecord(value: unknown): value is PlanRecord {
  return isRecord(value) && typeof value.planId === 'string' && typeof value.matterRef === 'string' && Array.isArray(value.steps)
}

function isPlanRecord(value: unknown): value is PlanRecord {
  return isRecord(value) && typeof value.planId === 'string' && typeof value.matterRef === 'string' &&
    typeof value.title === 'string' && (value.state === 'draft' || value.state === 'accepted') &&
    (value.acceptedAt === null || typeof value.acceptedAt === 'string') && typeof value.createdAt === 'string' &&
    (value.excludeMemoryForTurn === undefined || typeof value.excludeMemoryForTurn === 'boolean') &&
    Array.isArray(value.steps) && value.steps.every((step: unknown) => isRecord(step) &&
      typeof step.stepNo === 'number' && typeof step.title === 'string' &&
      (step.constraint === undefined || typeof step.constraint === 'string') &&
      (step.expertId === undefined || typeof step.expertId === 'string'))
}

function lifecycleKey(entry: Pick<PlanLifecycleUpdate, 'matterRef' | 'planId' | 'requestId'>): string {
  return digest([entry.matterRef, entry.planId, entry.requestId])
}

function commandFingerprint(entry: Pick<PlanLifecycleUpdate, 'matterRef' | 'planId' | 'requestId' | 'requestFingerprint' | 'beforeRevisionId' | 'command'>): string {
  return digest([entry.matterRef, entry.planId, entry.requestId, entry.requestFingerprint, entry.beforeRevisionId, entry.command])
}

function isLifecycleUpdate(value: unknown): value is PlanLifecycleUpdate {
  if (!isRecord(value) || !isNonBlank(value.planId) || !isNonBlank(value.matterRef) ||
    typeof value.requestId !== 'string' || !REQUEST_ID.test(value.requestId) || !isNonBlank(value.beforeRevisionId) ||
    typeof value.requestFingerprint !== 'string' || !HEX_DIGEST.test(value.requestFingerprint) ||
    typeof value.commandFingerprint !== 'string' || !HEX_DIGEST.test(value.commandFingerprint) ||
    !['pending', 'blocked', 'appended'].includes(value.status as string) || !isRecord(value.command) ||
    value.command.type !== 'revision-entered' || !isRevisionInput(value.command.input)) return false
  const entry = value as unknown as PlanLifecycleUpdate
  const key = lifecycleKey(entry)
  return entry.command.input.eventId === `plan:revision:${key}` && entry.command.input.revisionId === `revision:plan:${key}` &&
    entry.commandFingerprint === commandFingerprint(entry)
}

type PersistedPlans = { readonly kind: 'ok', readonly plans: PlanRecord[], readonly lifecycleUpdates: PlanLifecycleUpdate[] }
  | { readonly kind: 'legacy' }
  | { readonly kind: 'lifecycle' }
  | { readonly kind: 'unavailable' }

function readPersistedPlanRecords(filePath: string | undefined): readonly PlanRecord[] {
  const persisted = readJsonObjectWithCorruptBackup(filePath)
  if (persisted === null || !Array.isArray(persisted.plans)) return []
  return (persisted.plans as unknown[]).filter(isLegacyPlanRecord)
}

function readPersistedPlans(filePath: string | undefined): PersistedPlans {
  if (filePath === undefined) return { kind: 'ok', plans: [], lifecycleUpdates: [] }
  try {
    try { lstatSync(filePath) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'ok', plans: [], lifecycleUpdates: [] }
      return { kind: 'unavailable' }
    }
    let bytes: Buffer
    try { bytes = readFileSync(filePath) } catch { return { kind: 'unavailable' } }
    let parsed: unknown
    try { parsed = JSON.parse(UTF8_FATAL.decode(bytes)) } catch { return { kind: 'legacy' } }
    if (!isRecord(parsed)) return { kind: 'legacy' }

    if (parsed.lifecycleUpdates !== undefined) {
      if (!Array.isArray(parsed.plans) || !parsed.plans.every(isPlanRecord) || !Array.isArray(parsed.lifecycleUpdates) || !parsed.lifecycleUpdates.every(isLifecycleUpdate)) return { kind: 'lifecycle' }
      const plans = parsed.plans as PlanRecord[]
      const lifecycleUpdates = parsed.lifecycleUpdates as PlanLifecycleUpdate[]
      const keys = lifecycleUpdates.map((entry) => JSON.stringify([entry.planId, entry.requestId]))
      if (new Set(keys).size !== keys.length || lifecycleUpdates.some((entry) =>
        !plans.some((plan) => plan.planId === entry.planId && plan.matterRef === entry.matterRef))) return { kind: 'lifecycle' }
      return { kind: 'ok', plans, lifecycleUpdates }
    } else {
      if (!Array.isArray(parsed.plans) || !parsed.plans.every(isPlanRecord)) return { kind: 'legacy' }
      return { kind: 'ok', plans: parsed.plans as PlanRecord[], lifecycleUpdates: [] }
    }
  } catch { return { kind: 'legacy' } }
}

export function readActiveExecutionPlanFromFile(
  filePath: string | undefined,
  matterRef: string,
): ActiveExecutionPlanSnapshot | null {
  if (filePath === undefined) return null
  const persisted = readPersistedPlans(filePath)
  if (persisted.kind === 'unavailable' || persisted.kind === 'lifecycle') return null
  if (persisted.kind === 'legacy') return selectActiveAcceptedPlan(readPersistedPlanRecords(filePath), matterRef)
  if (persisted.lifecycleUpdates.some((entry) =>
    entry.matterRef === matterRef.trim() && entry.status !== 'appended')) return null
  return selectActiveAcceptedPlan(persisted.plans, matterRef)
}

export function serializeAcceptedPlanForHostFromFile(
  filePath: string | undefined,
  matterRef: string,
): string | null {
  const active = readActiveExecutionPlanFromFile(filePath, matterRef)
  return active === null ? null : formatAcceptedPlanForHost(active)
}

function formatStepIntentTitle(plan: PlanRecord, step: PlanStepRecord): string {
  const hasRichFields = step.expertId !== undefined || step.constraint !== undefined || plan.excludeMemoryForTurn === true
  if (!hasRichFields) return step.title
  const prefixParts: string[] = []
  if (step.expertId !== undefined) prefixParts.push(`[@expert:${step.expertId.toLowerCase()}]`)
  if (plan.excludeMemoryForTurn === true) prefixParts.push('[memory:skip-turn]')
  const prefix = prefixParts.length > 0 ? `${prefixParts.join(' ')} ` : ''
  const suffix = step.constraint !== undefined ? `（约束：${step.constraint}）` : ''
  return `${prefix}${step.title}${suffix}`
}


function revisionCommand(
  plan: PlanRecord,
  revision: RevisionSnapshot,
  context: PlanLifecycleUpdateRequest['context'],
): PlanLifecycleUpdate['command'] {
  const key = lifecycleKey({ matterRef: plan.matterRef, planId: plan.planId, requestId: context.requestId })
  const input: EnterEvidenceInput = {
    eventId: `plan:revision:${key}`, occurredAt: context.occurredAt,
    revisionId: `revision:plan:${key}`, changeReason: context.changeReason,
    scope: revision.scope, permissionBoundary: revision.permissionBoundary,
    dataDestination: revision.dataDestination, evidence: revision.evidence,
    unknowns: revision.unknowns, options: revision.options, dependencies: revision.dependencies,
    experienceRefs: revision.experienceRefs, actionPolicies: revision.actionPolicies,
  }
  return { type: 'revision-entered', input }
}

export function createPlans(deps: PlansDeps): PlansStore {
  const persisted = readPersistedPlans(deps.filePath)
  const storeError = persisted.kind === 'ok' ? null : persisted.kind === 'unavailable' ? 'persistence-unavailable' : 'plan-store-corrupt'
  const plans: PlanRecord[] = persisted.kind === 'ok' ? persisted.plans : []
  const lifecycleUpdates: PlanLifecycleUpdate[] = persisted.kind === 'ok' ? persisted.lifecycleUpdates : []
  const unresolvedFor = (matterRef: string): boolean => lifecycleUpdates.some((entry) =>
    entry.matterRef === matterRef && entry.status !== 'appended')

  const legacyError: string | null = persisted.kind === 'unavailable' ? 'persistence-unavailable'
    : persisted.kind === 'lifecycle' ? 'plan-store-corrupt' : null
  let legacyRecoveryPending = persisted.kind === 'legacy'

  const ensureLegacyRecovered = (): string | null => {
    if (legacyError !== null) return legacyError
    if (legacyRecoveryPending) {
      legacyRecoveryPending = false
      const recovered = readPersistedPlanRecords(deps.filePath)
      plans.splice(0, plans.length, ...recovered)
      lifecycleUpdates.splice(0, lifecycleUpdates.length)
    }
    return null
  }

  const persist = (): boolean => {
    if (legacyError !== null) return false
    if (deps.filePath === undefined) return true
    const contents = lifecycleUpdates.length === 0 ? { schemaVersion: 1, plans } : { schemaVersion: 1, plans, lifecycleUpdates }
    return writeAtomicJson0600(deps.filePath, contents).ok
  }
  const pending = new Map<string, PendingStepRecord>()
  let lastStepRun: PlanStepRunView | null = null

  const readinessOf = (plan: PlanRecord): readonly PlanStepView[] => {
    const premises = deps.premises(plan.matterRef)
    // 前提规则：读不出来或未核验 = 未知 → 阻断；环境在折叠里已不存在 = 未就绪；都不是默默放行。
    let readiness: PlanStepView['readiness'] = 'ready'
    let note = '执行环境未选定（不阻断：逐次核验沿 011 合同）'
    if (premises.state !== 'read') {
      readiness = 'unknown'
      note = `前提未知（${premises.reason ?? 'premises-unreadable'}）——按阻断处理，不派发`
    } else if (premises.environmentRef !== null) {
      if (premises.environmentPresent === true) {
        note = `执行环境 ${premises.environmentRef} 存在（逐次核验）`
      } else if (premises.environmentPresent === false) {
        readiness = 'not-ready'
        note = `执行环境 ${premises.environmentRef} 在最近折叠中不存在——重新选择或核验后再试`
      } else {
        readiness = 'unknown'
        note = `执行环境存在性未核验（${premises.reason ?? 'fold-not-read'}）——按阻断处理，不派发`
      }
    }
    return plan.steps.map((step): PlanStepView => ({
      stepNo: step.stepNo,
      title: step.title,
      readiness,
      readinessNote: note,
    }))
  }

  const viewOf = (plan: PlanRecord): PlanView => ({
    planId: plan.planId,
    matterRef: plan.matterRef,
    title: plan.title,
    steps: readinessOf(plan),
    state: plan.state,
    acceptedAt: plan.acceptedAt,
    createdAt: plan.createdAt,
  })

  const status = (): PlansStatus => {
    const err = ensureLegacyRecovered()
    return err !== null ? { state: 'unavailable', plans: [], lastStepRun } : { state: 'read', plans: plans.map(viewOf), lastStepRun }
  }

  const stepIntent = (plan: PlanRecord, step: PlanStepRecord): SageActionIntentV2 => ({
    matterId: plan.matterRef,
    revisionId: `plan:${plan.planId}:step:${String(step.stepNo)}`,
    actionType: 'plan-step',
    actionScope: 'matter',
    payload: {
      planId: plan.planId,
      stepNo: step.stepNo,
      title: formatStepIntentTitle(plan, step),
      ...(step.constraint === undefined ? {} : { constraint: step.constraint }),
      ...(step.expertId === undefined ? {} : { expertId: step.expertId }),
      ...(plan.excludeMemoryForTurn === true ? { excludeMemoryForTurn: true } : {}),
    },
    origin: 'renderer-action',
  })

  const findStep = (planId: string, stepNo: number): { readonly plan: PlanRecord, readonly step: PlanStepRecord } | undefined => {
    const plan = plans.find((entry) => entry.planId === planId)
    if (plan === undefined) return undefined
    const step = plan.steps.find((entry) => entry.stepNo === stepNo)
    return step === undefined ? undefined : { plan, step }
  }

  const retirePending = (planId: string, stepNo: number): void => {
    const key = `${planId}:${String(stepNo)}`
    const record = pending.get(key)
    if (record !== undefined) {
      deps.confirmations.store.retire(record.confirmationId)
      pending.delete(key)
    }
  }

  const readActiveExecutionPlan = (matterRef: string): ActiveExecutionPlanSnapshot | null =>
    ensureLegacyRecovered() !== null || unresolvedFor(matterRef.trim()) ? null : selectActiveAcceptedPlan(plans, matterRef)

  const refusedLifecycle = (code: string): PlanLifecycleUpdateResult => ({
    outcome: { state: 'refused', code }, lifecycle: { kind: 'not-attempted' },
  })
  const deliverUpdate = (entry: PlanLifecycleUpdate): PlanLifecycleUpdateResult => {
    const plan = plans.find((candidate) => candidate.planId === entry.planId)
    if (plan === undefined) return refusedLifecycle('plan-not-found')
    let result: MatterLifecycleResult = { kind: 'pending' }
    if (entry.status === 'blocked') result = { kind: 'blocked' }
    else if (deps.lifecycle !== undefined) {
      try { result = deps.lifecycle.record(entry.matterRef, entry.beforeRevisionId, entry.command) } catch {}
      if (result.kind === 'appended' || result.kind === 'replayed' || result.kind === 'blocked') {
        const prior = entry.status
        entry.status = result.kind === 'blocked' ? 'blocked' : 'appended'
        if (entry.status !== prior && !persist()) {
          entry.status = prior
          result = { kind: 'pending' }
        }
      }
    }
    return { outcome: { state: 'ok', plans: status(), planId: plan.planId }, lifecycle: result }
  }
  const scopePlansForMatter = (plansStatus: PlansStatus, matterRef: string): PlansStatus => {
    const scopedPlans = plansStatus.plans.filter((entry) => entry.matterRef === matterRef)
    const planIds = new Set(scopedPlans.map((entry) => entry.planId))
    const scopedLastRun = plansStatus.lastStepRun !== null && planIds.has(plansStatus.lastStepRun.planId)
      ? plansStatus.lastStepRun
      : null
    return { ...plansStatus, plans: scopedPlans, lastStepRun: scopedLastRun }
  }
  const projectUpdateOutcome = (result: PlanLifecycleUpdateResult, matterRef: string): PlanOutcome => {
    if (result.outcome.state !== 'ok') return result.outcome
    if (result.lifecycle.kind === 'pending') return { state: 'refused', code: 'plan-lifecycle-pending' }
    if (result.lifecycle.kind === 'blocked') return { state: 'refused', code: 'plan-lifecycle-blocked' }
    if (result.lifecycle.kind === 'not-attempted') return { state: 'refused', code: 'plan-lifecycle-unavailable' }
    return { ...result.outcome, plans: scopePlansForMatter(result.outcome.plans, matterRef) }
  }
  const updateWithLifecycle = (request: PlanLifecycleUpdateRequest): PlanLifecycleUpdateResult => {
    if (storeError !== null) return refusedLifecycle(storeError)
    const plan = plans.find((candidate) => candidate.planId === request.planId)
    if (plan === undefined) return refusedLifecycle('plan-not-found')
    if (typeof request.title !== 'string') return refusedLifecycle('plan-title-invalid')
    if (!Array.isArray(request.steps)) return refusedLifecycle('plan-steps-invalid')
    const title = request.title.trim()
    const steps = normalizeStepInputs(request.steps)
    if (title === '' || title.length > MAX_TITLE) return refusedLifecycle('plan-title-invalid')
    if (steps === null) return refusedLifecycle('plan-steps-invalid')
    if (!isRecord(request.context)) return refusedLifecycle('plan-lifecycle-context-invalid')
    const { requestId, occurredAt, changeReason } = request.context
    if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId) || !isIsoTimestamp(occurredAt) || !isNonBlank(changeReason) ||
      (request.excludeMemoryForTurn !== undefined && typeof request.excludeMemoryForTurn !== 'boolean')) {
      return refusedLifecycle('plan-lifecycle-context-invalid')
    }
    const requestFingerprint = digest([plan.planId, plan.matterRef, requestId, title, steps,
      request.excludeMemoryForTurn ?? null, occurredAt, changeReason])
    const existing = lifecycleUpdates.find((entry) => entry.planId === plan.planId && entry.requestId === requestId)
    if (existing !== undefined) {
      return existing.requestFingerprint === requestFingerprint ? deliverUpdate(existing) : refusedLifecycle('plan-lifecycle-conflict')
    }
    if (unresolvedFor(plan.matterRef)) return refusedLifecycle('plan-lifecycle-pending')
    if (!plans.every(isPlanRecord)) return refusedLifecycle('plan-store-corrupt')
    if (deps.filePath === undefined || deps.lifecycle === undefined) return refusedLifecycle('plan-lifecycle-unavailable')
    let inspection: ReturnType<MatterLifecycleEvents['inspect']>
    try { inspection = deps.lifecycle.inspect(plan.matterRef) } catch { inspection = { kind: 'pending' } }
    if (inspection.kind !== 'loaded') return refusedLifecycle(inspection.kind === 'not-found' ? 'matter-not-found' : 'plan-lifecycle-unavailable')
    const state = inspection.state
    const revision = state.revisions.find((entry) => entry.revisionId === state.currentRevisionId)
    if (state.matterId !== plan.matterRef || revision === undefined || state.stage === 'running' ||
      (state.stage === 'artifact-receipt' && state.conclusion === undefined)) return refusedLifecycle('plan-revision-not-ready')
    const command = revisionCommand(plan, revision, request.context)
    if (!isRevisionInput(command.input) || state.revisions.some((entry) => entry.revisionId === command.input.revisionId)) {
      return refusedLifecycle('plan-revision-not-ready')
    }
    const base = { planId: plan.planId, matterRef: plan.matterRef, requestId, requestFingerprint,
      beforeRevisionId: revision.revisionId, command }
    const entry: PlanLifecycleUpdate = { ...base, commandFingerprint: commandFingerprint(base), status: 'pending' }
    const prev = { title: plan.title, steps: plan.steps, state: plan.state,
      acceptedAt: plan.acceptedAt, excludeMemoryForTurn: plan.excludeMemoryForTurn }
    plan.title = title
    plan.steps = steps
    plan.state = 'draft'
    plan.acceptedAt = null
    if (request.excludeMemoryForTurn !== undefined) plan.excludeMemoryForTurn = request.excludeMemoryForTurn
    lifecycleUpdates.push(entry)
    if (!persist()) {
      lifecycleUpdates.pop()
      Object.assign(plan, prev)
      return refusedLifecycle('persistence-unavailable')
    }
    for (const oldStep of prev.steps) retirePending(plan.planId, oldStep.stepNo)
    return deliverUpdate(entry)
  }
  const retryUpdateLifecycle = (request: { readonly planId: string, readonly requestId: string }): PlanLifecycleUpdateResult => {
    if (storeError !== null) return refusedLifecycle(storeError)
    const entry = lifecycleUpdates.find((candidate) => candidate.planId === request.planId && candidate.requestId === request.requestId)
    return entry === undefined ? refusedLifecycle('plan-lifecycle-not-found') : deliverUpdate(entry)
  }
  const updateAdmitted = (
    request: {
      readonly planId: string
      readonly title: string
      readonly steps: readonly PlanStepInputEntry[]
      readonly excludeMemoryForTurn?: boolean
    },
    admittedMatterRef?: string,
  ): PlanOutcome => {
    const legacyStoreError = ensureLegacyRecovered()
    if (legacyStoreError !== null) return { state: 'refused', code: legacyStoreError }
    const plan = plans.find((entry) => entry.planId === request.planId)
    if (plan === undefined) return { state: 'refused', code: 'plan-not-found' }
    if (typeof admittedMatterRef !== 'string' || admittedMatterRef.trim() === '' || admittedMatterRef !== plan.matterRef) {
      return { state: 'refused', code: 'plan-matter-not-admitted' }
    }
    if (typeof request.title !== 'string') return { state: 'refused', code: 'plan-title-invalid' }
    if (!Array.isArray(request.steps)) return { state: 'refused', code: 'plan-steps-invalid' }
    if (request.excludeMemoryForTurn !== undefined && typeof request.excludeMemoryForTurn !== 'boolean') {
      return { state: 'refused', code: 'plan-lifecycle-context-invalid' }
    }
    const title = request.title.trim()
    if (title === '' || title.length > MAX_TITLE) return { state: 'refused', code: 'plan-title-invalid' }
    const steps = normalizeStepInputs(request.steps)
    if (steps === null) return { state: 'refused', code: 'plan-steps-invalid' }
    const pendingUpdate = [...lifecycleUpdates].reverse().find((entry) =>
      entry.planId === plan.planId && entry.status !== 'appended')
    if (pendingUpdate !== undefined) {
      const fingerprint = digest([plan.planId, plan.matterRef, pendingUpdate.requestId, title, steps,
        request.excludeMemoryForTurn ?? null, pendingUpdate.command.input.occurredAt, pendingUpdate.command.input.changeReason])
      if (fingerprint !== pendingUpdate.requestFingerprint) {
        return { state: 'refused', code: 'plan-lifecycle-conflict' }
      }
      return projectUpdateOutcome(retryUpdateLifecycle({ planId: plan.planId, requestId: pendingUpdate.requestId }), plan.matterRef)
    }
    const requestId = `plan-update:${randomUUID()}`
    return projectUpdateOutcome(updateWithLifecycle({
      planId: plan.planId,
      title: request.title,
      steps: request.steps,
      ...(request.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: request.excludeMemoryForTurn }),
      context: { requestId, occurredAt: deps.now(), changeReason: 'plan.update' },
    }), plan.matterRef)
  }

  return {
    updateWithLifecycle,
    retryUpdateLifecycle,
    updateAdmitted,
    list: status,
    readActiveExecutionPlan,
    serializeAcceptedPlanForHost(matterRef) {
      const active = readActiveExecutionPlan(matterRef)
      return active === null ? null : formatAcceptedPlanForHost(active)
    },

    create(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', code: legacyStoreError }
      const title = request.title.trim()
      if (title === '' || title.length > MAX_TITLE) return { state: 'refused', code: 'plan-title-invalid' }
      const steps = normalizeStepInputs(request.steps)
      if (steps === null) {
        return { state: 'refused', code: 'plan-steps-invalid' }
      }
      if (plans.length >= MAX_PLANS) return { state: 'refused', code: 'plans-full' }
      if (unresolvedFor(request.matterRef)) return { state: 'refused', code: 'plan-lifecycle-pending' }
      const plan: PlanRecord = {
        planId: deps.nextId(),
        matterRef: request.matterRef,
        title,
        steps,
        state: 'draft',
        acceptedAt: null,
        ...(request.excludeMemoryForTurn === true ? { excludeMemoryForTurn: true } : {}),
        createdAt: deps.now(),
      }
      plans.push(plan)
      if (!persist()) {
        plans.pop()
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'ok', plans: status(), planId: plan.planId }
    },

    update(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', code: legacyStoreError }
      const plan = plans.find((entry) => entry.planId === request.planId)
      if (plan === undefined) return { state: 'refused', code: 'plan-not-found' }
      if (unresolvedFor(plan.matterRef)) return { state: 'refused', code: 'plan-lifecycle-pending' }
      const title = request.title.trim()
      if (title === '' || title.length > MAX_TITLE) return { state: 'refused', code: 'plan-title-invalid' }
      const steps = normalizeStepInputs(request.steps)
      if (steps === null) {
        return { state: 'refused', code: 'plan-steps-invalid' }
      }
      const prevTitle = plan.title
      const prevSteps = plan.steps
      const prevState = plan.state
      const prevAccepted = plan.acceptedAt
      const prevExcludeMemory = plan.excludeMemoryForTurn
      plan.title = title
      plan.steps = steps
      plan.state = 'draft'
      plan.acceptedAt = null
      if (request.excludeMemoryForTurn !== undefined) {
        plan.excludeMemoryForTurn = request.excludeMemoryForTurn
      }
      if (!persist()) {
        plan.title = prevTitle
        plan.steps = prevSteps
        plan.state = prevState
        plan.acceptedAt = prevAccepted
        plan.excludeMemoryForTurn = prevExcludeMemory
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      for (const prevStep of prevSteps) retirePending(plan.planId, prevStep.stepNo)
      return { state: 'ok', plans: status(), planId: plan.planId }
    },

    accept(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', code: legacyStoreError }
      const plan = plans.find((entry) => entry.planId === request.planId)
      if (plan === undefined) return { state: 'refused', code: 'plan-not-found' }
      if (unresolvedFor(plan.matterRef)) return { state: 'refused', code: 'plan-lifecycle-pending' }
      // 接受=对这份交付的确认回执：不派发、不铸卡、不碰会话（US-165/166 的结构保证）。
      const memoryChanged = request.excludeMemoryForTurn !== undefined
        && (plan.excludeMemoryForTurn === true) !== request.excludeMemoryForTurn
      if (plan.state !== 'accepted' || memoryChanged) {
        const prevState = plan.state
        const prevAccepted = plan.acceptedAt
        const prevExcludeMemory = plan.excludeMemoryForTurn
        if (plan.state !== 'accepted') {
          plan.state = 'accepted'
          plan.acceptedAt = deps.now()
        }
        if (request.excludeMemoryForTurn !== undefined) {
          plan.excludeMemoryForTurn = request.excludeMemoryForTurn
        }
        if (!persist()) {
          plan.state = prevState
          plan.acceptedAt = prevAccepted
          plan.excludeMemoryForTurn = prevExcludeMemory
          return { state: 'refused', code: 'persistence-unavailable' }
        }
      }
      return { state: 'ok', plans: status(), planId: plan.planId }
    },

    setExcludeMemoryForTurn(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', code: legacyStoreError }
      const plan = request.planId !== undefined
        ? plans.find((entry) => entry.planId === request.planId)
        : request.matterRef !== undefined
          ? [...plans].reverse().find((entry) => entry.matterRef === request.matterRef)
          : undefined
      if (plan === undefined) return { state: 'refused', code: 'plan-not-found' }
      if (unresolvedFor(plan.matterRef)) return { state: 'refused', code: 'plan-lifecycle-pending' }
      const prevExcludeMemory = plan.excludeMemoryForTurn
      plan.excludeMemoryForTurn = request.excludeMemoryForTurn
      if (!persist()) {
        plan.excludeMemoryForTurn = prevExcludeMemory
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'ok', plans: status(), planId: plan.planId }
    },

    prepareStep(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', planId: request.planId, stepNo: request.stepNo, code: legacyStoreError }
      const found = findStep(request.planId, request.stepNo)
      if (found === undefined) return { state: 'refused', planId: request.planId, stepNo: request.stepNo, code: 'plan-step-not-found' }
      if (unresolvedFor(found.plan.matterRef)) return { state: 'refused', planId: request.planId, stepNo: request.stepNo, code: 'plan-lifecycle-pending' }
      const readiness = readinessOf(found.plan).find((step) => step.stepNo === request.stepNo)
      if (readiness === undefined || readiness.readiness === 'unknown') {
        // 未知即阻断：不铸卡，不派发（US-167）。
        return { state: 'refused', planId: request.planId, stepNo: request.stepNo, code: 'step-premise-unknown' }
      }
      if (readiness.readiness === 'not-ready') {
        return { state: 'refused', planId: request.planId, stepNo: request.stepNo, code: 'step-not-ready' }
      }
      const intent = stepIntent(found.plan, found.step)
      // A fresh preparation retires the previous unconsumed card for this exact step.
      retirePending(request.planId, request.stepNo)
      const card = deps.confirmations.store.prepare(intent, deps.confirmations.facts(intent))
      pending.set(`${request.planId}:${String(request.stepNo)}`, { planId: request.planId, stepNo: request.stepNo, intent, confirmationId: card.confirmationId })
      return { state: 'prepared', planId: request.planId, stepNo: request.stepNo, card: card as ActionConfirmationCard }
    },

    async executeStep(request) {
      const legacyStoreError = ensureLegacyRecovered()
      if (legacyStoreError !== null) return { state: 'refused', plans: status(), code: legacyStoreError }
      const found = findStep(request.planId, request.stepNo)
      if (found === undefined) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'refused', code: 'plan-step-not-found', at: deps.now() }
        return { state: 'refused', plans: status(), code: 'plan-step-not-found' }
      }
      if (unresolvedFor(found.plan.matterRef)) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'refused', code: 'plan-lifecycle-pending', at: deps.now() }
        return { state: 'refused', plans: status(), code: 'plan-lifecycle-pending' }
      }
      // 新鲜度重验：前提变了，旧卡作废（沿 027 的纪律）。
      const readiness = readinessOf(found.plan).find((step) => step.stepNo === request.stepNo)
      if (readiness === undefined || readiness.readiness !== 'ready') {
        retirePending(request.planId, request.stepNo)
        const code = readiness?.readiness === 'not-ready' ? 'step-not-ready' : 'step-premise-unknown'
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'refused', code, at: deps.now() }
        return { state: 'refused', plans: status(), code }
      }
      const execute = deps.executeStep
      if (execute === undefined) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'not-ready', code: 'step-execution-unavailable', at: deps.now() }
        return { state: 'not-ready', plans: status(), code: 'step-execution-unavailable' }
      }
      const intent = stepIntent(found.plan, found.step)
      const verdict = deps.confirmations.store.consume(intent, request.confirmationId, deps.confirmations.facts(intent))
      if (!verdict.ok) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'refused', code: verdict.code, at: deps.now() }
        return { state: 'refused', plans: status(), code: verdict.code }
      }
      pending.delete(`${request.planId}:${String(request.stepNo)}`)
      let outcome: Awaited<ReturnType<NonNullable<PlansDeps['executeStep']>>> | { readonly failed: true }
      try {
        outcome = await execute(intent)
      } catch {
        outcome = { failed: true }
      }
      if ('receiptRef' in outcome) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'settled', code: null, at: deps.now() }
        return { state: 'settled', plans: status(), receiptRef: outcome.receiptRef }
      }
      if ('outcome' in outcome) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'unknown', code: outcome.code, at: deps.now() }
        return { state: 'unknown', plans: status(), code: outcome.code }
      }
      if ('denied' in outcome) {
        lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'refused', code: outcome.denied, at: deps.now() }
        return { state: 'refused', plans: status(), code: outcome.denied }
      }
      lastStepRun = { planId: request.planId, stepNo: request.stepNo, state: 'unknown', code: 'step-execution-failed', at: deps.now() }
      return { state: 'unknown', plans: status(), code: 'step-execution-failed' }
    },
  }
}
