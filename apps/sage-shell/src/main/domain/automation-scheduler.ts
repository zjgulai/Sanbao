/**
 * R11: the main-side automation scheduler.
 *
 * The rules this file exists to keep, each spelled out where it is implemented:
 *  1. The only timer is the one in this file, inside Electron main. No renderer creates a
 *     trigger; the surface only reads state and sends the four named writes.
 *  2. `pause` really stops firing, and `resume` rebases every enabled definition's `nextRunAt`
 *     from the resume instant. Missed ticks are deliberately not replayed — a replay would
 *     execute the same work twice.
 *  3. Every firing writes exactly one Run row, failures included, with a reason code.
 *  4. App exit (`stop`) clears the interval; boot resumes from the persisted `nextRunAt`.
 *  5. An enabled definition without a `playbookRef` never becomes due: enable/save refuse by
 *     name, and a definition that reached the file enabled without one is failed once with
 *     `no-playbook` and disarmed instead of being shown as scheduled.
 *  6. A08: with an executor wired, a due trigger opens a `running` row, runs the bound Playbook
 *     through it, and closes the row with the real step outcome. Without an executor the row stays
 *     the honest `skipped` / `executor-not-wired` boundary. One definition never runs twice at
 *     once: a firing still in flight turns the next slot into `previous-run-in-flight`.
 *
 * Tests drive `planAutomationTick` directly with an injected clock; the interval below is only
 * the production carrier.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type {
  AutomationDefinition,
  AutomationRun,
  AutomationSchedulerState,
  AutomationWriteRequest,
} from '../../appservice/contracts.js'
import type { SagePaths } from '../../profile/paths.js'
import type { DomainTrigger } from './types.js'

import type { AutomationWorkflowRef } from '../../domain/automation-workflow.js'
import { createAccessPlanReceiptQueue } from '../commerce/access-plan-receipt-queue.js'
import {
  computeNextRunAt,
  createAutomationStore,
  resolveDefinitionWorkspaceRoot,
  type AutomationStore,
  type AutomationStoreDeps,
} from './automation-store.js'
import type {
  C7SettlementVerdict,
  HeadlessWorkflowExecutionContext,
  HeadlessWorkflowExecutionOutcome,
} from './headless-workflow-executor.js'

export {
  C7_MIN_VALID_REVIEWS,
  resolveContainedDeliverablePath,
  settleAutomationC7Outcome,
  validateAutomationWorkspaceRoot,
  type C7InboxAlertPayload,
  type C7PassiveNotificationPayload,
  type C7SettlementPath,
  type C7SettlementVerdict,
} from './headless-workflow-executor.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { isMgtAdvisoryRef, MGT_ADVISORY_FORBIDDEN_CODE } from '../../product/experts/mgt-advisory.js'
import { TOKEN_LIMIT_EXCEEDED_CODE, type TokenLimitStore } from '../observability/token-limit-store.js'
import { sanitizeSellerOutputText } from './seller-output-guard.js'

/** Production tick cadence. Minute schedules are the finest grain this batch admits. */
const DEFAULT_INTERVAL_MS = 30_000

/** Boot-reconcile horizon: run rows younger than this are re-offered to the
 *  domain engine on start. Older rows predate the domain layer by definition
 *  and stay ledger facts only. */
const RECONCILE_WINDOW_MS = 24 * 60 * 60 * 1000
const MAX_MISSED_WALK_STEPS = 200

export interface D97MissedAutomationWindowItem {
  readonly ruleId: string
  readonly definitionId: string
  readonly name: string
  readonly scheduledHHmm: string
  readonly scheduledAt: string
  readonly missedCount: number
}

export type D97MissedRuleInput = Pick<AutomationDefinition, 'definitionId' | 'name' | 'enabled' | 'schedule'> & {
  readonly nextRunAt?: string | null | undefined
  readonly playbookRef?: string | null | undefined
  readonly workflow?: AutomationWorkflowRef | undefined
}

function formatScheduledHHmm(ms: number, schedule: AutomationDefinition['schedule']): string {
  if (schedule.kind === 'daily' || schedule.kind === 'weekly' || schedule.kind === 'monthly') {
    return schedule.time
  }
  const timeZone = schedule.kind === 'cron' ? schedule.timeZone : undefined
  if (timeZone !== undefined && timeZone !== '') {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date(ms))
      const hh = parts.find((p) => p.type === 'hour')?.value ?? '00'
      const mm = parts.find((p) => p.type === 'minute')?.value ?? '00'
      return `${hh}:${mm}`
    } catch { /* fall through to local wall clock */ }
  }
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Pure restart/wake misfire coalescer (Wave D9.7):
 * Detects all rules that missed >= 1 scheduled window inside `(lastCheckMs, nowMs]` and
 * strictly merges multiple consecutive misses into at most 1 confirmation item per `ruleId`.
 * Never triggers execution or deducts credits on its own.
 */
export function coalesceMissedAutomationWindows(
  rules: readonly D97MissedRuleInput[],
  lastCheckMs: number,
  nowMs: number,
): readonly D97MissedAutomationWindowItem[] {
  if (!Number.isFinite(lastCheckMs) || !Number.isFinite(nowMs) || nowMs <= lastCheckMs) return []
  const seenRuleIds = new Set<string>()
  const coalesced: D97MissedAutomationWindowItem[] = []
  for (const rule of rules) {
    if (!rule.enabled || rule.schedule.kind === 'manual' || seenRuleIds.has(rule.definitionId)) continue
    if (rule.playbookRef === null && rule.workflow === undefined) continue

    const explicitNextMs = typeof rule.nextRunAt === 'string' ? Date.parse(rule.nextRunAt) : Number.NaN
    const firstIso = Number.isFinite(explicitNextMs) && explicitNextMs > lastCheckMs && explicitNextMs <= nowMs
      ? rule.nextRunAt!
      : computeNextRunAt(rule.schedule, new Date(lastCheckMs).toISOString())
    if (firstIso === null) continue
    const firstMs = Date.parse(firstIso)
    if (!Number.isFinite(firstMs) || firstMs <= lastCheckMs || firstMs > nowMs) continue

    let missedCount = 1
    if (rule.schedule.kind === 'minutes') {
      const stepMs = rule.schedule.everyMinutes * 60_000
      if (stepMs > 0) missedCount = Math.floor((nowMs - firstMs) / stepMs) + 1
    } else {
      let cursorMs = firstMs
      for (let i = 0; i < MAX_MISSED_WALK_STEPS; i += 1) {
        const nextIso = computeNextRunAt(rule.schedule, new Date(cursorMs).toISOString())
        if (nextIso === null) break
        const nextMs = Date.parse(nextIso)
        if (!Number.isFinite(nextMs) || nextMs <= cursorMs || nextMs > nowMs) break
        missedCount += 1
        cursorMs = nextMs
      }
    }

    seenRuleIds.add(rule.definitionId)
    coalesced.push({
      ruleId: rule.definitionId,
      definitionId: rule.definitionId,
      name: rule.name,
      scheduledHHmm: formatScheduledHHmm(firstMs, rule.schedule),
      scheduledAt: new Date(firstMs).toISOString(),
      missedCount,
    })
  }
  return coalesced
}

export interface AutomationTickPlan {
  readonly definitions: readonly AutomationDefinition[]
  readonly runs: readonly AutomationRun[]
  /** A08: firings the caller must execute. Empty while no executor is wired. */
  readonly due: readonly AutomationDueFiring[]
}

/** One firing whose Playbook or Workflow run has not finished yet. */
export interface AutomationDueFiring {
  readonly runId: string
  readonly definitionId: string
  readonly playbookRef: string | null
  readonly startedAt: string
  readonly definitionName?: string
  readonly workflow?: AutomationWorkflowRef
  readonly workspaceRoot?: string
  readonly matterRef?: string
}

export interface AutomationTickOptions {
  /** A08: a due firing opens a `running` row and waits for the executor's outcome. */
  readonly execute?: boolean
  /** True when a configured headless Store MCP workflow executor is ready. */
  readonly executeWorkflow?: boolean
  readonly canExecuteWorkflow?: (workflow: AutomationWorkflowRef) => boolean
  /** Definition ids whose previous firing has not reached a terminal outcome. */
  readonly inFlight?: ReadonlySet<string>
  /** NA-03: true when today's local token limit has been reached or exceeded. */
  readonly dailyTokenLimitExceeded?: boolean
  /** BC-15: grace window (ms) before an explicit `misfirePolicy: 'skip'` treats a late tick as missed. */
  readonly misfireGraceMs?: number
}

/** Pure tick planner: same inputs, same output; the clock is a parameter, never read here. */
export function planAutomationTick(
  now: string,
  definitions: readonly AutomationDefinition[],
  runId: () => string,
  options: AutomationTickOptions = {},
): AutomationTickPlan {
  const runs: AutomationRun[] = []
  const due: AutomationDueFiring[] = []
  const next: AutomationDefinition[] = []
  for (const definition of definitions) {
    if (!definition.enabled) {
      next.push(definition)
      continue
    }
    // Criterion 5: an enabled definition without a Playbook or Workflow is a misconfiguration, never a
    // schedule. It is failed once by name and disarmed so it cannot show as "scheduled".
    if (definition.playbookRef === null && definition.workflow === undefined) {
      runs.push({ runId: `automation-run-${runId()}`, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'failed', reason: 'no-playbook' })
      next.push({ ...definition, enabled: false, nextRunAt: null })
      continue
    }
    if (definition.executor != null && isMgtAdvisoryRef(definition.executor.expertRef)) {
      runs.push({ runId: `automation-run-${runId()}`, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'failed', reason: MGT_ADVISORY_FORBIDDEN_CODE })
      next.push({
        ...definition,
        ...(definition.schedule.kind !== 'manual' ? { nextRunAt: computeNextRunAt(definition.schedule, now) } : {}),
      })
      continue
    }
    if (definition.schedule.kind === 'manual' || definition.nextRunAt === null) {
      next.push(definition)
      continue
    }
    const nextRunMs = Date.parse(definition.nextRunAt)
    const nowMs = Date.parse(now)
    if (Number.isNaN(nowMs)) {
      next.push(definition)
      continue
    }
    if (Number.isNaN(nextRunMs)) {
      // Fail closed on corrupt persisted nextRunAt: rebase from `now` instead of firing immediately.
      next.push({ ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) })
      continue
    }
    if (nextRunMs > nowMs) {
      next.push(definition)
      continue
    }
    const graceMs = options.misfireGraceMs ?? 60_000
    if (definition.misfirePolicy === 'skip' && nowMs - nextRunMs > graceMs) {
      runs.push({ runId: `automation-run-${runId()}`, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'skipped', reason: 'missed-window' })
      next.push({ ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) })
      continue
    }
    if (options.dailyTokenLimitExceeded === true) {
      runs.push({ runId: `automation-run-${runId()}`, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE })
      next.push({ ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) })
      continue
    }
    // A08 concurrency: one firing per definition at a time. A run still in flight means this
    // slot is skipped by name — never a second concurrent execution of the same Playbook.
    if (options.inFlight?.has(definition.definitionId) === true) {
      runs.push({ runId: `automation-run-${runId()}`, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'skipped', reason: 'previous-run-in-flight' })
      next.push({ ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) })
      continue
    }
    const firingRunId = `automation-run-${runId()}`
    const firingWorkspaceRoot = resolveDefinitionWorkspaceRoot(definition)
    const firingMatterRef = definition.executor?.matterRef ?? null
    if (definition.playbookRef === null) {
      if (definition.workflow !== undefined && options.executeWorkflow === true && options.canExecuteWorkflow?.(definition.workflow) !== false) {
        runs.push({ runId: firingRunId, definitionId: definition.definitionId, startedAt: now, endedAt: null, outcome: 'running', reason: null })
        due.push({
          runId: firingRunId,
          definitionId: definition.definitionId,
          playbookRef: null,
          startedAt: now,
          definitionName: definition.name,
          workflow: definition.workflow,
          ...(firingWorkspaceRoot === null ? {} : { workspaceRoot: firingWorkspaceRoot }),
          ...(firingMatterRef === null ? {} : { matterRef: firingMatterRef }),
        })
      } else {
        runs.push({ runId: firingRunId, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'skipped', reason: 'workflow-executor-not-wired' })
      }
    } else if (options.execute === true) {
      // Criterion 3 still holds: the firing is durable before anything runs, so a crash
      // mid-execution leaves a `running` row rather than no row at all.
      runs.push({ runId: firingRunId, definitionId: definition.definitionId, startedAt: now, endedAt: null, outcome: 'running', reason: null })
      due.push({
        runId: firingRunId,
        definitionId: definition.definitionId,
        playbookRef: definition.playbookRef,
        startedAt: now,
        ...(firingWorkspaceRoot === null ? {} : { workspaceRoot: firingWorkspaceRoot }),
        ...(firingMatterRef === null ? {} : { matterRef: firingMatterRef }),
      })
    } else {
      runs.push({ runId: firingRunId, definitionId: definition.definitionId, startedAt: now, endedAt: now, outcome: 'skipped', reason: 'executor-not-wired' })
    }
    // Criterion 2: advance from `now`, not from the missed `nextRunAt`, so a long pause or a
    // stopped app cannot replay a burst of missed ticks.
    next.push({ ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) })
  }
  return { definitions: next, runs, due }
}

/** A08: what one firing produced — the Playbook run id, or the named reason it did not start. */
export type AutomationExecutionResult =
  | { readonly ok: true; readonly runRef: string }
  | { readonly ok: false; readonly reason: string; readonly runRef?: string }

export interface AutomationSchedulerDeps {
  readonly ledger: Pick<AutomationStore, 'read' | 'commit'>
  readonly now: () => string
  readonly runId: () => string
  readonly intervalMs?: number
  /** A08: runs one Playbook for a due firing. Absent keeps the honest `executor-not-wired` row. */
  readonly execute?: (playbookRef: string) => Promise<AutomationExecutionResult>
  /** Opt-in headless `workflow_ref` executor backed by STORE_MCP_API_KEY + Store `/mcp/v1`. */
  readonly canExecuteWorkflow?: (workflow?: AutomationWorkflowRef) => boolean
  readonly executeWorkflow?: (
    workflow: AutomationWorkflowRef,
    context: HeadlessWorkflowExecutionContext,
  ) => Promise<HeadlessWorkflowExecutionOutcome>
  readonly resolveDefaultWorkspaceRoot?: (context: {
    readonly definitionId?: string
    readonly playbookRef: string | null
    readonly workflow?: AutomationWorkflowRef
  }) => string | null | undefined
  readonly onC7Settled?: (
    settlement: C7SettlementVerdict,
    run: AutomationRun,
    definition: AutomationDefinition | undefined,
  ) => void
  /** NA-03: returns true when today's local token limit has been reached or exceeded. */
  readonly checkTokenLimit?: () => boolean
  /** T9: fired after a tick's run rows are durable. The definition is the
   *  PRE-tick row (its `nextRunAt` still names the slot that fired). */
  readonly onRun?: (run: AutomationRun, definition: AutomationDefinition | undefined) => void
}

export interface AutomationScheduler {
  readonly state: () => AutomationSchedulerState
  readonly start: () => void
  readonly pause: () => void
  readonly resume: () => void
  readonly stop: () => void
  /** One planner pass. Exposed so a test can advance the injected clock instead of waiting. */
  readonly tick: () => void
}

export function createAutomationScheduler(deps: AutomationSchedulerDeps): AutomationScheduler {
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS
  let schedulerState: AutomationSchedulerState = 'stopped'
  let timer: ReturnType<typeof setInterval> | undefined
  let stopEpoch = 0

  const disarm = (): void => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }

  /** A08: close one firing's `running` row with the executor's real outcome. */
  const finishFiring = async (firing: AutomationDueFiring): Promise<void> => {
    const startedEpoch = stopEpoch
    let result: AutomationExecutionResult
    let settledC7: C7SettlementVerdict | undefined
    if (firing.playbookRef === null) {
      const executeWorkflow = deps.executeWorkflow
      if (executeWorkflow === undefined || firing.workflow === undefined) return
      const resolvedWs = firing.workspaceRoot ?? deps.resolveDefaultWorkspaceRoot?.({
        definitionId: firing.definitionId,
        playbookRef: null,
        workflow: firing.workflow,
      }) ?? undefined
      try {
        const outcome = await executeWorkflow(firing.workflow, {
          definitionId: firing.definitionId,
          definitionName: firing.definitionName ?? firing.definitionId,
          startedAt: firing.startedAt,
          ...(resolvedWs === undefined ? {} : { workspaceRoot: resolvedWs }),
          ...(firing.matterRef === undefined ? {} : { matterRef: firing.matterRef }),
        })
        if (outcome.state === 'executed') {
          settledC7 = outcome.c7Settlement
        }
        result = outcome.state === 'not-wired'
          ? { ok: false, reason: 'workflow-executor-not-wired' }
          : outcome.outcome === 'succeeded'
            ? { ok: true, runRef: outcome.runRef ?? firing.runId }
            : { ok: false, reason: outcome.reason ?? 'workflow-failed', ...(outcome.runRef === null ? {} : { runRef: outcome.runRef }) }
      } catch {
        result = { ok: false, reason: 'workflow-executor-failed' }
      }
    } else {
      const execute = deps.execute
      if (execute === undefined) return
      try {
        result = await execute(firing.playbookRef)
      } catch {
        result = { ok: false, reason: 'executor-failed' }
      }
    }
    // Never write back to the ledger after shutdown `stop()` has already drained the root.
    if (schedulerState === 'stopped' && stopEpoch !== startedEpoch) return
    const ledger = deps.ledger.read()
    if (ledger === null) return
    let closedRun: AutomationRun | undefined
    const runs = ledger.runs.map((run) => {
      if (run.runId !== firing.runId) return run
      const updated: AutomationRun = {
        ...run,
        endedAt: deps.now(),
        outcome: result.ok ? 'succeeded' as const : result.reason === 'workflow-executor-not-wired' ? 'skipped' as const : 'failed' as const,
        reason: result.ok ? null : result.reason,
        playbookRunRef: result.runRef ?? null,
      }
      closedRun = updated
      return updated
    })
    if (deps.ledger.commit({ definitions: ledger.definitions, runs }) && closedRun !== undefined && settledC7 !== undefined) {
      const def = ledger.definitions.find((d) => d.definitionId === firing.definitionId)
      deps.onC7Settled?.(settledC7, closedRun, def)
    }
  }

  const tick = (): void => {
    // Criterion 2: a callback queued just before `pause` must not run. The state guard is the
    // pause that actually holds, not just the absent interval.
    if (schedulerState !== 'running') return
    const ledger = deps.ledger.read()
    if (ledger === null) return
    const inFlight = new Set(ledger.runs.filter((run) => run.outcome === 'running').map((run) => run.definitionId))
    const workflowReady = deps.executeWorkflow !== undefined
    const plan = planAutomationTick(deps.now(), ledger.definitions, deps.runId, {
      ...(deps.execute === undefined ? {} : { execute: true }),
      ...(workflowReady ? { executeWorkflow: true } : {}),
      ...(deps.canExecuteWorkflow === undefined ? {} : { canExecuteWorkflow: deps.canExecuteWorkflow }),
      ...(deps.checkTokenLimit?.() === true ? { dailyTokenLimitExceeded: true } : {}),
      inFlight,
    })
    if (plan.runs.length === 0) return
    if (!deps.ledger.commit({ definitions: plan.definitions, runs: [...ledger.runs, ...plan.runs] })) return
    // T9: the run row is the durable firing fact; the domain Trigger derives from
    // it AFTER the commit so a crash between the two can be reconciled from the
    // ledger itself (the run row survives, the ingest is idempotent).
    if (deps.onRun !== undefined) {
      for (const run of plan.runs) {
        deps.onRun(run, ledger.definitions.find(definition => definition.definitionId === run.definitionId))
      }
    }
    // A08: executions run detached. The next tick sees their `running` rows and skips those
    // definitions, so one slow Playbook never blocks another definition's schedule.
    for (const firing of plan.due) void finishFiring(firing)
  }

  const arm = (): void => {
    if (timer !== undefined) return
    timer = setInterval(tick, intervalMs)
    timer.unref?.()
  }

  return {
    state: () => schedulerState,
    start() {
      if (schedulerState === 'running') return
      schedulerState = 'running'
      arm()
    },
    pause() {
      disarm()
      schedulerState = 'stopped'
    },
    resume() {
      if (schedulerState === 'running') return
      // Criterion 2: rebase from the resume instant before re-arming, so ticks that elapsed
      // while paused are skipped rather than replayed.
      const ledger = deps.ledger.read()
      if (ledger !== null) {
        const now = deps.now()
        const definitions = ledger.definitions.map((definition) => {
          if (!definition.enabled || definition.schedule.kind === 'manual') return definition
          if (definition.misfirePolicy === 'run-once'
            && definition.nextRunAt !== null
            && Date.parse(definition.nextRunAt) <= Date.parse(now)) {
            return definition
          }
          return { ...definition, nextRunAt: computeNextRunAt(definition.schedule, now) }
        })
        deps.ledger.commit({ definitions, runs: ledger.runs })
      }
      schedulerState = 'running'
      arm()
    },
    stop() {
      // Criterion 4: app exit clears the timer. The persisted `nextRunAt` is left untouched so
      // the next boot resumes from it. Advance `stopEpoch` so detached in-flight firings cannot
      // mutate the ledger after shutdown drain completes.
      stopEpoch += 1
      disarm()
      schedulerState = 'stopped'
    },
    tick,
  }
}

/**
 * A08: a `running` row can only be closed by the process that opened it. After a crash or a quit
 * mid-run no such process exists, and the in-flight guard would then block that definition for
 * ever. Boot closes them by name — the Playbook's own run record stays the durable execution fact.
 */
export function closeInterruptedRuns(runs: readonly AutomationRun[], now: string): readonly AutomationRun[] {
  return runs.map((run) => run.outcome === 'running'
    ? { ...run, outcome: 'failed' as const, reason: 'executor-interrupted', endedAt: now }
    : run)
}

/** T9: one automation Run row → one domain Trigger. The runId is the Source's
 *  event identity, so a reconciled re-ingest of the same row dedupes by key. */
export function triggerFromAutomationRun(run: AutomationRun, definition: AutomationDefinition): DomainTrigger {
  return {
    sourceId: 'automation',
    sourceEventId: run.runId,
    threadKey: definition.definitionId,
    occurredAt: run.startedAt,
    summary: sanitizeSellerOutputText(definition.name),
    instruction: `执行自动化「${definition.name}」（Playbook：${definition.playbookRef ?? '无'}）。触发事实：${run.startedAt}。`,
    scope: {
      kind: 'automation',
      definitionId: definition.definitionId,
      playbookRef: definition.playbookRef,
      // T9: the definition's declared Executor binding rides the Mandate; absent
      // facts stay null and dispatch answers executor-unbound, never a guess.
      matterRef: definition.executor?.matterRef ?? null,
      workspaceRoot: resolveDefinitionWorkspaceRoot(definition),
      expertRef: definition.executor?.expertRef ?? null,
    },
    payload: { runOutcome: run.outcome, runReason: run.reason ?? '' },
  }
}

/** T9 main-side construction. Kept here so `index.ts` gains one import and one spread.
 *  `domain` is the optional event-driven intake: every fired Run row (timer tick or
 *  run-now) becomes a Trigger, and boot reconciles the durable run ledger so a
 *  crash between commit and ingest loses nothing. */
export function createAutomationWiring(
  paths: SagePaths,
  domain?: { readonly ingest: (trigger: DomainTrigger) => void },
  execute?: (playbookRef: string) => Promise<AutomationExecutionResult>,
  tokenLimits?: Pick<TokenLimitStore, 'evaluate' | 'recordAlert'>,
  workflowDeps?: {
    readonly canExecuteWorkflow?: (workflow?: AutomationWorkflowRef) => boolean
    readonly executeWorkflow?: AutomationSchedulerDeps['executeWorkflow']
    readonly resolveDefaultWorkspaceRoot?: AutomationStoreDeps['resolveDefaultWorkspaceRoot']
    readonly onC7Settled?: AutomationSchedulerDeps['onC7Settled']
  },
  lifecycleOptions?: {
    readonly deferInitialCatchUp?: boolean
    readonly now?: () => string
  },
) {
  const checkDailyLimit = tokenLimits === undefined
    ? undefined
    : (ref = 'automation:scheduler'): boolean => {
      const check = tokenLimits.evaluate()
      if (check.status !== 'exceeded') return false
      tokenLimits.recordAlert({ matterRef: ref, source: 'automation', exceededKinds: check.exceededKinds })
      return true
    }
  const receiptQueue = createAccessPlanReceiptQueue({
    sageRoot: paths.root,
    reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
  })
  const nowClock = lifecycleOptions?.now ?? (() => new Date().toISOString())
  const store = createAutomationStore({
    definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
    runsFile: join(paths.root, DATA_FILES.automationRuns),
    ...(typeof paths.home === 'string' && paths.home !== '' ? { sageRoot: paths.root, homeDir: paths.home } : {}),
    now: nowClock,
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
    checkAccessPlanBlock: (definition) => receiptQueue.isAutomationBlocked(definition),
    ...(checkDailyLimit === undefined ? {} : { checkTokenLimit: (definitionId) => checkDailyLimit(`automation:${definitionId}`) }),
    ...(execute === undefined ? {} : { execute }),
    ...(workflowDeps?.canExecuteWorkflow === undefined ? {} : { canExecuteWorkflow: workflowDeps.canExecuteWorkflow }),
    ...(workflowDeps?.executeWorkflow === undefined ? {} : { executeWorkflow: workflowDeps.executeWorkflow }),
    ...(workflowDeps?.resolveDefaultWorkspaceRoot === undefined ? {} : { resolveDefaultWorkspaceRoot: workflowDeps.resolveDefaultWorkspaceRoot }),
    ...(workflowDeps?.onC7Settled === undefined ? {} : { onC7Settled: workflowDeps.onC7Settled }),
  })
  const ingestRun = (run: AutomationRun, known?: AutomationDefinition): void => {
    if (domain === undefined) return
    const definition = known ?? store.read()?.definitions.find(entry => entry.definitionId === run.definitionId)
    if (definition !== undefined) domain.ingest(triggerFromAutomationRun(run, definition))
  }
  // A08 boot: the previous process may have died with a firing in flight.
  const bootLedger = store.read()
  if (bootLedger !== null && bootLedger.runs.some((run) => run.outcome === 'running')) {
    store.commit({
      definitions: bootLedger.definitions,
      runs: closeInterruptedRuns(bootLedger.runs, new Date().toISOString()),
    })
  }
  const scheduler = createAutomationScheduler({
    ledger: store,
    now: nowClock,
    runId: () => randomUUID(),
    ...(checkDailyLimit === undefined ? {} : { checkTokenLimit: () => checkDailyLimit('automation:scheduler') }),
    ...(execute === undefined ? {} : { execute }),
    ...(workflowDeps?.canExecuteWorkflow === undefined ? {} : { canExecuteWorkflow: workflowDeps.canExecuteWorkflow }),
    ...(workflowDeps?.executeWorkflow === undefined ? {} : { executeWorkflow: workflowDeps.executeWorkflow }),
    ...(workflowDeps?.onC7Settled === undefined ? {} : { onC7Settled: workflowDeps.onC7Settled }),
    ...(domain === undefined ? {} : { onRun: ingestRun }),
  })
  scheduler.start()
  const caughtUpPeriodKeys = new Set<string>()
  const reconcileRecentRuns = (): void => {
    if (domain === undefined) return
    const ledger = store.read()
    if (ledger === null) return
    const cutoff = Date.parse(nowClock()) - RECONCILE_WINDOW_MS
    const definitions = ledger.definitions
    for (const run of ledger.runs) {
      const startedMs = Date.parse(run.startedAt)
      if (Number.isNaN(startedMs) || startedMs < cutoff) continue
      const definition = definitions.find(entry => entry.definitionId === run.definitionId)
      if (definition !== undefined) ingestRun(run, definition)
    }
  }
  const runWakeCatchUp = (nowIso = nowClock()): number => {
    const nowMs = Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) return 0
    const ledger = store.read()
    if (ledger === null) return 0
    const dueKeys: string[] = []
    for (const def of ledger.definitions) {
      if (!def.enabled || def.misfirePolicy !== 'run-once' || def.nextRunAt === null) continue
      const nextMs = Date.parse(def.nextRunAt)
      if (!Number.isFinite(nextMs) || nextMs > nowMs) continue
      const periodKey = `${def.definitionId}::${def.nextRunAt}`
      if (caughtUpPeriodKeys.has(periodKey)) continue
      dueKeys.push(periodKey)
    }
    if (dueKeys.length === 0) return 0
    for (const key of dueKeys) {
      caughtUpPeriodKeys.add(key)
      while (caughtUpPeriodKeys.size > 512) {
        const oldest = caughtUpPeriodKeys.values().next().value
        if (oldest === undefined) break
        caughtUpPeriodKeys.delete(oldest)
      }
    }
    scheduler.tick()
    reconcileRecentRuns()
    return dueKeys.length
  }
  // B-05 (P0): Caller may defer initial catch-up until after sibling wiring initializes,
  // eliminating Temporal Dead Zone ReferenceErrors on overdue cold-boot rules.
  if (lifecycleOptions?.deferInitialCatchUp !== true) {
    runWakeCatchUp()
  } else {
    reconcileRecentRuns()
  }
  return {
    store,
    runWakeCatchUp,
    providers: {
      automation: () => store.snapshot(scheduler.state()),
      automationWrite: (request: AutomationWriteRequest) => {
        const outcome = store.writeRequest(request)
        // run-now fires through the store, not the tick — translate its 'ran' receipt
        // into the same Trigger shape the timer path produces.
        if (outcome.state === 'ran') ingestRun(outcome.run)
        return outcome
      },
    },
    stop: () => scheduler.stop(),
  }
}
