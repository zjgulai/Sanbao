/**
 * R11: the two sealed automation ledgers and the rule surface behind `POST /.sage/automation`.
 *
 * Definitions live at `<root>/automation/definitions.v1`, runs at `<root>/automation/runs.v1`
 * (schemas `sage.automation.definitions.v1` / `sage.automation.runs.v1`, mode 0600, one shared
 * device key, one atomic rename per file). `nextRunAt` is owned here: the store computes it from
 * the schedule at save/enable time and the scheduler advances it, so no caller can display a
 * scheduled time the timer does not actually honour.
 */
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type {
  AutomationDefinition,
  AutomationRun,
  AutomationRunOutcome,
  AutomationSchedule,
  AutomationSchedulerState,
  AutomationStatus,
  AutomationWriteOutcome,
  AutomationWriteRequest,
} from '../../appservice/contracts.js'

import { createDeviceSealer, readSealedDocument } from '../matter/draft-store.js'
import { isRecord, parseArrayStrict } from '../../base/record.js'
import { isWakeWhenClosedScheduleSupported } from '../../base/automation-schedule.js'
import { isMgtAdvisoryRef, MGT_ADVISORY_FORBIDDEN_CODE } from '../../product/experts/mgt-advisory.js'
import { TOKEN_LIMIT_EXCEEDED_CODE } from '../observability/token-limit-store.js'
import { computeNextScheduleRunAt, isValidAutomationSchedule } from './automation-cron.js'
import { isAutomationWorkflowRef, type AutomationContentKind, type AutomationWorkflowRef } from '../../domain/automation-workflow.js'
import {
  validateAutomationWorkspaceRoot,
  type C7SettlementVerdict,
  type HeadlessWorkflowExecutionContext,
  type HeadlessWorkflowExecutionOutcome,
} from './headless-workflow-executor.js'

export { validateAutomationWorkspaceRoot } from './headless-workflow-executor.js'

const DEFINITIONS_VERSION = 'sage.automation.definitions.v1'
const RUNS_VERSION = 'sage.automation.runs.v1'
// shortcut: one sealed document per family, no paging. Raise this or add monthly files when a
// long-lived root approaches the size guard.
const MAX_FILE_BYTES = 256 * 1024
// Run ledger cap: the newest 500 runs by `startedAt` survive. A run ledger is an audit trail;
// unbounded growth would make the whole document unreadable at the size guard above.
const MAX_RUNS = 500

export interface AutomationLedger {
  readonly definitions: readonly AutomationDefinition[]
  readonly runs: readonly AutomationRun[]
}

export interface AutomationStoreDeps {
  readonly definitionsFile: string
  readonly runsFile: string
  readonly now: () => string
  /** One definition or run id; injected so tests stay deterministic. */
  readonly nextId: () => string
  readonly randomKey: () => Buffer
  /** NA-03: daily token limit check; returns true when run-now must be blocked. */
  readonly checkTokenLimit?: (definitionId: string) => boolean
  /** AP-T02 (ADR-0687 D3): hard-blocks `enable` and `run-now` when an owning AccessPlan is `partial_blocked`. */
  readonly checkAccessPlanBlock?: (definition: AutomationDefinition) =>
    | { readonly blocked: false }
    | { readonly blocked: true; readonly code: 'access-plan-partial-blocked'; readonly planCode?: string }
  /** E2E-03: optional async executor for `run-now`; absent preserves `executor-not-wired`. */
  readonly execute?: (playbookRef: string) => Promise<
    | { readonly ok: true; readonly runRef: string }
    | { readonly ok: false; readonly reason: string; readonly runRef?: string }
  >
  /** Opt-in headless `workflow_ref` executor backed by STORE_MCP_API_KEY + Store `/mcp/v1`. */
  readonly canExecuteWorkflow?: (workflow?: AutomationWorkflowRef) => boolean
  readonly executeWorkflow?: (
    workflow: AutomationWorkflowRef,
    context: HeadlessWorkflowExecutionContext,
  ) => Promise<HeadlessWorkflowExecutionOutcome>
  readonly sageRoot?: string
  readonly homeDir?: string
  /** Resolves the bound workspaceRoot when creating/executing rules from a deliverable or workflow. */
  readonly resolveDefaultWorkspaceRoot?: (context: {
    readonly definitionId?: string
    readonly playbookRef: string | null
    readonly workflow?: AutomationWorkflowRef
  }) => string | null | undefined
  readonly onC7Settled?: (
    settlement: C7SettlementVerdict,
    run: AutomationRun,
    definition: AutomationDefinition,
  ) => void
}

export interface AutomationStore {
  readonly read: () => AutomationLedger | null
  readonly commit: (ledger: AutomationLedger) => boolean
  readonly snapshot: (schedulerState: AutomationSchedulerState) => AutomationStatus
  readonly writeRequest: (request: AutomationWriteRequest) => AutomationWriteOutcome
}

const isOutcome = (value: unknown): value is AutomationRunOutcome =>
  value === 'running' || value === 'succeeded' || value === 'failed' || value === 'skipped'

function parseSchedule(value: unknown): AutomationSchedule | null {
  return isValidAutomationSchedule(value) ? value : null
}

type AutomationExecutor = NonNullable<AutomationDefinition['executor']>

/** T9: the optional Executor binding. Absent stays absent — a stored definition
 *  that never declared one must not gain a fabricated binding on read. */
function parseExecutor(
  value: unknown,
  wsOptions?: { readonly homeDir?: string; readonly sageRoot?: string },
): AutomationExecutor | null | 'invalid' {
  if (value === undefined || value === null) return null
  if (!isRecord(value)) return 'invalid'
  const { workspaceRoot, expertRef, matterRef } = value
  const validatedWs = validateAutomationWorkspaceRoot(workspaceRoot, wsOptions)
  if (!validatedWs.ok) return 'invalid'
  if (typeof expertRef !== 'string' || expertRef === '' || expertRef.length > 256) return 'invalid'
  if (matterRef !== undefined && matterRef !== null && (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256)) return 'invalid'
  return {
    workspaceRoot: validatedWs.workspaceRoot,
    expertRef,
    ...(matterRef === undefined ? {} : { matterRef }),
  }
}

export function resolveDefinitionWorkspaceRoot(
  definition: Pick<AutomationDefinition, 'definitionId' | 'playbookRef' | 'workflow' | 'executor'>,
  options?: {
    readonly homeDir?: string
    readonly sageRoot?: string
    readonly resolveDefaultWorkspaceRoot?: AutomationStoreDeps['resolveDefaultWorkspaceRoot']
  },
): string | null {
  const candidates = [
    definition.executor?.workspaceRoot,
    typeof definition.workflow?.inputs.workspaceRoot === 'string'
      ? definition.workflow.inputs.workspaceRoot
      : undefined,
    options?.resolveDefaultWorkspaceRoot?.({
      definitionId: definition.definitionId,
      playbookRef: definition.playbookRef,
      ...(definition.workflow === undefined ? {} : { workflow: definition.workflow }),
    }),
  ]
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue
    const check = validateAutomationWorkspaceRoot(candidate, options)
    return check.ok ? check.workspaceRoot : null
  }
  return null
}

function parseDefinition(value: unknown): AutomationDefinition | null {
  if (!isRecord(value)) return null
  const { definitionId, name, schedule, playbookRef, enabled, nextRunAt, contentKind: contentKindRaw } = value
  if (typeof definitionId !== 'string' || definitionId === '' || definitionId.length > 128) return null
  if (typeof name !== 'string' || name.trim() === '' || name.length > 200) return null
  const parsedSchedule = parseSchedule(schedule)
  if (parsedSchedule === null) return null
  if (playbookRef !== null && (typeof playbookRef !== 'string' || playbookRef === '' || playbookRef.length > 256)) return null
  if (typeof enabled !== 'boolean') return null
  if (nextRunAt !== null && (typeof nextRunAt !== 'string' || nextRunAt === '')) return null
  if (contentKindRaw !== undefined && contentKindRaw !== 'playbook_ref' && contentKindRaw !== 'workflow_ref') return null
  const contentKind = contentKindRaw as AutomationContentKind | undefined
  const workflow = value.workflow === undefined
    ? undefined
    : isAutomationWorkflowRef(value.workflow) ? value.workflow : null
  if (workflow === null) return null
  if (contentKind === 'workflow_ref' ? (workflow === undefined || playbookRef !== null) : workflow !== undefined) return null
  const executor = parseExecutor(value.executor)
  if (executor === 'invalid') return null
  const rawMisfire = value.misfirePolicy
  const rawCatchUp = value.catchUpPolicy
  if (rawMisfire !== undefined && rawMisfire !== 'skip' && rawMisfire !== 'run-once') return null
  if (rawCatchUp !== undefined && rawCatchUp !== 'skip' && rawCatchUp !== 'run_once_on_wake') return null
  const misfirePolicy = rawMisfire !== undefined
    ? rawMisfire
    : rawCatchUp === 'run_once_on_wake'
      ? 'run-once'
      : rawCatchUp === 'skip'
        ? 'skip'
        : undefined
  const wakeWhenClosed = value.wakeWhenClosed
  if (wakeWhenClosed !== undefined && typeof wakeWhenClosed !== 'boolean') return null
  return {
    definitionId,
    name,
    schedule: parsedSchedule,
    playbookRef,
    enabled,
    nextRunAt,
    ...(contentKind === undefined ? {} : { contentKind }),
    ...(workflow === undefined ? {} : { workflow }),
    ...(misfirePolicy === undefined ? {} : { misfirePolicy }),
    ...(wakeWhenClosed === undefined ? {} : { wakeWhenClosed }),
    ...(executor === null ? {} : { executor }),
  }
}

function parseRun(value: unknown): AutomationRun | null {
  if (!isRecord(value)) return null
  const { runId, definitionId, startedAt, endedAt, outcome, reason } = value
  if (typeof runId !== 'string' || runId === '' || runId.length > 128) return null
  if (typeof definitionId !== 'string' || definitionId === '' || definitionId.length > 128) return null
  if (typeof startedAt !== 'string' || startedAt === '') return null
  if (endedAt !== null && (typeof endedAt !== 'string' || endedAt === '')) return null
  if (!isOutcome(outcome)) return null
  if (reason !== null && (typeof reason !== 'string' || reason === '' || reason.length > 200)) return null
  if (outcome === 'running' && endedAt !== null) return null
  const playbookRunRef = value.playbookRunRef
  if (playbookRunRef !== undefined && playbookRunRef !== null && (typeof playbookRunRef !== 'string' || playbookRunRef.length > 128)) return null
  const definitionDeleted = value.definitionDeleted
  if (definitionDeleted !== undefined && typeof definitionDeleted !== 'boolean') return null
  return {
    runId,
    definitionId,
    startedAt,
    endedAt,
    outcome,
    reason,
    ...(playbookRunRef === undefined ? {} : { playbookRunRef }),
    ...(definitionDeleted === undefined ? {} : { definitionDeleted }),
  }
}

/** The next tick after `from`, from the definition's own schedule. Manual schedules have none. */
export function computeNextRunAt(schedule: AutomationSchedule, from: string): string | null {
  return computeNextScheduleRunAt(schedule, from)
}

const instantRun = (runId: string, definitionId: string, now: string, outcome: AutomationRunOutcome, reason: string | null): AutomationRun =>
  ({ runId, definitionId, startedAt: now, endedAt: now, outcome, reason })

export function createAutomationStore(deps: AutomationStoreDeps): AutomationStore {
  const directory = join(deps.definitionsFile, '..')
  const sealer = createDeviceSealer({ keyFile: join(directory, '.device-key'), directory, randomKey: deps.randomKey })

  const writeDocument = (file: string, version: string, body: Record<string, unknown>): boolean => {
    try {
      return writeAtomicBytes0600(file, sealer.seal({ schemaVersion: version, ...body })).ok
    } catch {
      return false
    }
  }

  /** `null` is the named unavailable state: every non-absent failure folds here, never to empty. */
  const read = (): AutomationLedger | null => {
    const definitionsDoc = readSealedDocument(deps.definitionsFile, sealer, DEFINITIONS_VERSION, MAX_FILE_BYTES)
    if (definitionsDoc === null) return null
    const runsDoc = readSealedDocument(deps.runsFile, sealer, RUNS_VERSION, MAX_FILE_BYTES)
    if (runsDoc === null) return null
    const definitions = parseArrayStrict((definitionsDoc === 'absent' ? undefined : definitionsDoc.definitions) ?? [], parseDefinition)
    if (definitions === null) return null
    const runs = parseArrayStrict((runsDoc === 'absent' ? undefined : runsDoc.runs) ?? [], parseRun)
    if (runs === null) return null
    return { definitions, runs }
  }

  const commit = (ledger: AutomationLedger): boolean => {
    // Order is deliberate: definitions (the next schedule fact) are durable first, then the run
    // rows. The two files cannot share one rename; a failure between them leaves a schedule that
    // moved without its audit row, never a duplicate execution from a replayed tick.
    const runs = ledger.runs.length <= MAX_RUNS
      ? ledger.runs
      : [...ledger.runs]
        .map((run, index) => ({ run, index }))
        .sort((left, right) => left.run.startedAt === right.run.startedAt
          ? left.index - right.index
          : (left.run.startedAt < right.run.startedAt ? -1 : 1))
        .slice(-MAX_RUNS)
        .map((entry) => entry.run)
    if (!writeDocument(deps.definitionsFile, DEFINITIONS_VERSION, { definitions: ledger.definitions })) return false
    return writeDocument(deps.runsFile, RUNS_VERSION, { runs })
  }

  const nextRunAtFor = (definition: Pick<AutomationDefinition, 'schedule' | 'playbookRef' | 'enabled' | 'workflow'>, now: string): string | null =>
    definition.enabled && (definition.playbookRef !== null || definition.workflow !== undefined)
      ? computeNextRunAt(definition.schedule, now)
      : null

  const wsOptions = {
    ...(deps.homeDir === undefined ? {} : { homeDir: deps.homeDir }),
    ...(deps.sageRoot === undefined ? {} : { sageRoot: deps.sageRoot }),
  }

  const save = (request: Extract<AutomationWriteRequest, { operation: 'save' }>, ledger: AutomationLedger): AutomationWriteOutcome => {
    const incoming = request.definition
    // The route checks this; the store repeats it because a definition that fails the read
    // parser would turn the WHOLE definitions document into unavailable on the next boot.
    if (typeof incoming.name !== 'string' || incoming.name.trim() === '' || incoming.name.length > 200) {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (!isValidAutomationSchedule(incoming.schedule)) {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (incoming.misfirePolicy !== undefined && incoming.misfirePolicy !== 'skip' && incoming.misfirePolicy !== 'run-once') {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (incoming.wakeWhenClosed !== undefined && typeof incoming.wakeWhenClosed !== 'boolean') {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (incoming.wakeWhenClosed === true && !isWakeWhenClosedScheduleSupported(incoming.schedule)) {
      return { state: 'refused', code: 'launch-agent-schedule-unsupported' }
    }
    if (incoming.playbookRef !== null && (typeof incoming.playbookRef !== 'string' || incoming.playbookRef === '' || incoming.playbookRef.length > 256)) {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (typeof incoming.enabled !== 'boolean') return { state: 'refused', code: 'automation-invalid' }
    if (incoming.contentKind !== undefined && incoming.contentKind !== 'playbook_ref' && incoming.contentKind !== 'workflow_ref') {
      return { state: 'refused', code: 'automation-invalid' }
    }
    const contentKind = incoming.contentKind as AutomationContentKind | undefined
    if (incoming.workflow !== undefined && !isAutomationWorkflowRef(incoming.workflow)) {
      return { state: 'refused', code: 'automation-invalid' }
    }
    let workflow: AutomationWorkflowRef | undefined = incoming.workflow
    if (contentKind === 'workflow_ref') {
      if (incoming.playbookRef !== null || workflow === undefined) return { state: 'refused', code: 'automation-invalid' }
    } else if (workflow !== undefined) {
      return { state: 'refused', code: 'automation-invalid' }
    }
    if (workflow !== undefined && workflow.inputs.workspaceRoot !== undefined) {
      const wfWs = validateAutomationWorkspaceRoot(workflow.inputs.workspaceRoot, wsOptions)
      if (!wfWs.ok) return { state: 'refused', code: 'automation-invalid' }
      workflow = { ...workflow, inputs: { ...workflow.inputs, workspaceRoot: wfWs.workspaceRoot } }
    }
    const parsedExecutor = parseExecutor(incoming.executor, wsOptions)
    if (parsedExecutor === 'invalid') return { state: 'refused', code: 'automation-invalid' }
    const existing = incoming.definitionId === undefined
      ? undefined
      : ledger.definitions.find((entry) => entry.definitionId === incoming.definitionId)
    // The store mints ids. A caller-supplied id is only an update reference; an unknown one is a
    // named refusal instead of an implicit create under a caller-chosen identity.
    if (incoming.definitionId !== undefined && existing === undefined) return { state: 'refused', code: 'automation-not-found' }
    // Preserve an existing bound executor on edits that omit `executor` (`undefined`), while an
    // explicit `executor: null` clears it.
    const executor = incoming.executor === undefined ? (existing?.executor ?? null) : parsedExecutor
    if (executor !== null && isMgtAdvisoryRef(executor.expertRef)) {
      return { state: 'refused', code: MGT_ADVISORY_FORBIDDEN_CODE }
    }
    if (incoming.enabled && incoming.playbookRef === null && workflow === undefined) return { state: 'refused', code: 'automation-no-playbook' }
    const definitionId = existing?.definitionId ?? `automation-${deps.nextId()}`
    if (
      workflow !== undefined
      && workflow.inputs.workspaceRoot === undefined
      && executor === null
      && Object.keys(workflow.inputs).length < 20
    ) {
      const fallbackWs = existing?.workflow?.inputs.workspaceRoot
        ?? deps.resolveDefaultWorkspaceRoot?.({ definitionId, playbookRef: incoming.playbookRef, workflow })
      if (typeof fallbackWs === 'string') {
        const checkedFallback = validateAutomationWorkspaceRoot(fallbackWs, wsOptions)
        if (checkedFallback.ok && checkedFallback.workspaceRoot.length <= 512) {
          workflow = { ...workflow, inputs: { ...workflow.inputs, workspaceRoot: checkedFallback.workspaceRoot } }
        }
      }
    }
    const now = deps.now()
    const provisional: AutomationDefinition = {
      definitionId,
      name: incoming.name,
      schedule: incoming.schedule,
      playbookRef: incoming.playbookRef,
      enabled: incoming.enabled,
      nextRunAt: nextRunAtFor({ ...incoming, ...(workflow === undefined ? {} : { workflow }) }, now),
      ...(contentKind === undefined ? {} : { contentKind }),
      ...(workflow === undefined ? {} : { workflow }),
      ...(incoming.misfirePolicy === undefined ? {} : { misfirePolicy: incoming.misfirePolicy }),
      ...(incoming.wakeWhenClosed === undefined ? {} : { wakeWhenClosed: incoming.wakeWhenClosed }),
      ...(executor === null ? {} : { executor }),
    }
    const lockedByPlan = provisional.enabled && deps.checkAccessPlanBlock?.(provisional)?.blocked === true
    const definition: AutomationDefinition = lockedByPlan
      ? { ...provisional, enabled: false, nextRunAt: null }
      : provisional
    const definitions = existing === undefined
      ? [...ledger.definitions, definition]
      : ledger.definitions.map((entry) => entry.definitionId === definitionId ? definition : entry)
    return commit({ definitions, runs: ledger.runs })
      ? { state: 'saved', definition }
      : { state: 'unavailable', reason: 'automation-store-unavailable' }
  }

  const update = (
    request: Extract<AutomationWriteRequest, { operation: 'enable' | 'disable' }>,
    ledger: AutomationLedger,
  ): AutomationWriteOutcome => {
    const existing = ledger.definitions.find((entry) => entry.definitionId === request.definitionId)
    if (existing === undefined) return { state: 'refused', code: 'automation-not-found' }
    if (request.operation === 'enable' && existing.playbookRef === null && existing.workflow === undefined) {
      return { state: 'refused', code: 'automation-no-playbook' }
    }
    if (request.operation === 'enable' && existing.executor != null && isMgtAdvisoryRef(existing.executor.expertRef)) {
      return { state: 'refused', code: MGT_ADVISORY_FORBIDDEN_CODE }
    }
    if (request.operation === 'enable') {
      const planBlock = deps.checkAccessPlanBlock?.(existing)
      if (planBlock?.blocked === true) return { state: 'refused', code: planBlock.code }
    }
    const now = deps.now()
    const definition: AutomationDefinition = request.operation === 'enable'
      ? { ...existing, enabled: true, nextRunAt: nextRunAtFor({ ...existing, enabled: true }, now) }
      : { ...existing, enabled: false, nextRunAt: null }
    const definitions = ledger.definitions.map((entry) => entry.definitionId === definition.definitionId ? definition : entry)
    return commit({ definitions, runs: ledger.runs })
      ? { state: 'saved', definition }
      : { state: 'unavailable', reason: 'automation-store-unavailable' }
  }

  const remove = (
    request: Extract<AutomationWriteRequest, { operation: 'delete' }>,
    ledger: AutomationLedger,
  ): AutomationWriteOutcome => {
    if (typeof request.definitionId !== 'string' || request.definitionId === '') {
      return { state: 'refused', code: 'automation-invalid' }
    }
    const existing = ledger.definitions.find((entry) => entry.definitionId === request.definitionId)
    if (existing === undefined) return { state: 'refused', code: 'automation-not-found' }
    const definitions = ledger.definitions.filter((entry) => entry.definitionId !== request.definitionId)
    const runs = ledger.runs.map((run) => (
      run.definitionId === request.definitionId
        ? { ...run, definitionDeleted: true }
        : run
    ))
    return commit({ definitions, runs })
      ? { state: 'deleted', definitionId: request.definitionId }
      : { state: 'unavailable', reason: 'automation-store-unavailable' }
  }

  const finishRunNow = async (runId: string, playbookRef: string): Promise<void> => {
    const execute = deps.execute
    if (execute === undefined) return
    let result: { readonly ok: true; readonly runRef: string } | { readonly ok: false; readonly reason: string; readonly runRef?: string }
    try {
      result = await execute(playbookRef)
    } catch {
      result = { ok: false, reason: 'executor-failed' }
    }
    const latest = read()
    if (latest === null) return
    const runs = latest.runs.map((run) => run.runId === runId
      ? {
        ...run,
        endedAt: deps.now(),
        outcome: result.ok ? 'succeeded' as const : 'failed' as const,
        reason: result.ok ? null : result.reason,
        playbookRunRef: result.runRef ?? null,
      }
      : run)
    commit({ definitions: latest.definitions, runs })
  }

  const finishWorkflowRunNow = async (
    runId: string,
    definition: AutomationDefinition,
    workflow: AutomationWorkflowRef,
    startedAt: string,
  ): Promise<void> => {
    const executeWorkflow = deps.executeWorkflow
    if (executeWorkflow === undefined) return
    const boundWorkspaceRoot = resolveDefinitionWorkspaceRoot(definition, {
      ...wsOptions,
      ...(deps.resolveDefaultWorkspaceRoot === undefined ? {} : { resolveDefaultWorkspaceRoot: deps.resolveDefaultWorkspaceRoot }),
    })
    let outcome: HeadlessWorkflowExecutionOutcome
    try {
      outcome = await executeWorkflow(workflow, {
        definitionId: definition.definitionId,
        definitionName: definition.name,
        startedAt,
        ...(boundWorkspaceRoot === null ? {} : { workspaceRoot: boundWorkspaceRoot }),
        ...(definition.executor?.matterRef == null ? {} : { matterRef: definition.executor.matterRef }),
      })
    } catch {
      outcome = { state: 'executed', outcome: 'failed', reason: 'workflow-executor-failed', runRef: null, routing: { deliverable: null, inbox: false, runRecord: true, notify: true, charge: false, reason: 'executor-failed' } }
    }
    const latest = read()
    if (latest === null) return
    let closedRun: AutomationRun | undefined
    const runs = latest.runs.map((run) => {
      if (run.runId !== runId) return run
      const updated: AutomationRun = {
        ...run,
        endedAt: deps.now(),
        outcome: outcome.state === 'not-wired'
          ? 'skipped' as const
          : outcome.outcome,
        reason: outcome.state === 'not-wired'
          ? 'workflow-executor-not-wired'
          : outcome.reason,
        playbookRunRef: outcome.state === 'executed' ? outcome.runRef : null,
      }
      closedRun = updated
      return updated
    })
    if (commit({ definitions: latest.definitions, runs }) && closedRun !== undefined && outcome.state === 'executed' && outcome.c7Settlement !== undefined) {
      deps.onC7Settled?.(outcome.c7Settlement, closedRun, definition)
    }
  }

  const runNow = (
    request: Extract<AutomationWriteRequest, { operation: 'run-now' }>,
    ledger: AutomationLedger,
  ): AutomationWriteOutcome => {
    if (typeof request.definitionId !== 'string' || request.definitionId === '') {
      return { state: 'refused', code: 'automation-invalid' }
    }
    const definition = ledger.definitions.find((entry) => entry.definitionId === request.definitionId)
    if (definition === undefined) return { state: 'refused', code: 'automation-not-found' }
    const planBlock = deps.checkAccessPlanBlock?.(definition)
    if (planBlock?.blocked === true) {
      return { state: 'refused', code: planBlock.code }
    }
    if (definition.executor != null && isMgtAdvisoryRef(definition.executor.expertRef)) {
      return { state: 'refused', code: MGT_ADVISORY_FORBIDDEN_CODE }
    }
    if (definition.playbookRef !== null && deps.checkTokenLimit?.(definition.definitionId) === true) {
      const blocked = instantRun(`automation-run-${deps.nextId()}`, definition.definitionId, deps.now(), 'failed', TOKEN_LIMIT_EXCEEDED_CODE)
      return commit({ definitions: ledger.definitions, runs: [...ledger.runs, blocked] })
        ? { state: 'ran', run: blocked }
        : { state: 'unavailable', reason: 'automation-store-unavailable' }
    }
    if (definition.playbookRef === null) {
      if (definition.workflow !== undefined) {
        const workflowReady = deps.executeWorkflow !== undefined && (deps.canExecuteWorkflow === undefined || deps.canExecuteWorkflow(definition.workflow))
        if (!workflowReady) {
          const reason = deps.execute === undefined && deps.executeWorkflow === undefined
            ? 'executor-not-wired'
            : 'workflow-executor-not-wired'
          const run = instantRun(`automation-run-${deps.nextId()}`, definition.definitionId, deps.now(), 'skipped', reason)
          return commit({ definitions: ledger.definitions, runs: [...ledger.runs, run] })
            ? { state: 'ran', run }
            : { state: 'unavailable', reason: 'automation-store-unavailable' }
        }
        if (ledger.runs.some((r) => r.definitionId === definition.definitionId && r.outcome === 'running')) {
          const skipped = instantRun(`automation-run-${deps.nextId()}`, definition.definitionId, deps.now(), 'skipped', 'previous-run-in-flight')
          return commit({ definitions: ledger.definitions, runs: [...ledger.runs, skipped] })
            ? { state: 'ran', run: skipped }
            : { state: 'unavailable', reason: 'automation-store-unavailable' }
        }
        const runningRun: AutomationRun = {
          runId: `automation-run-${deps.nextId()}`,
          definitionId: definition.definitionId,
          startedAt: deps.now(),
          endedAt: null,
          outcome: 'running',
          reason: null,
        }
        if (!commit({ definitions: ledger.definitions, runs: [...ledger.runs, runningRun] })) {
          return { state: 'unavailable', reason: 'automation-store-unavailable' }
        }
        void finishWorkflowRunNow(runningRun.runId, definition, definition.workflow, runningRun.startedAt)
        return { state: 'ran', run: runningRun }
      }
      return { state: 'refused', code: 'automation-no-playbook' }
    }
    if (deps.execute === undefined) {
      const run = instantRun(`automation-run-${deps.nextId()}`, definition.definitionId, deps.now(), 'skipped', 'executor-not-wired')
      return commit({ definitions: ledger.definitions, runs: [...ledger.runs, run] })
        ? { state: 'ran', run }
        : { state: 'unavailable', reason: 'automation-store-unavailable' }
    }
    if (ledger.runs.some((r) => r.definitionId === definition.definitionId && r.outcome === 'running')) {
      const skipped = instantRun(`automation-run-${deps.nextId()}`, definition.definitionId, deps.now(), 'skipped', 'previous-run-in-flight')
      return commit({ definitions: ledger.definitions, runs: [...ledger.runs, skipped] })
        ? { state: 'ran', run: skipped }
        : { state: 'unavailable', reason: 'automation-store-unavailable' }
    }
    const runningRun: AutomationRun = {
      runId: `automation-run-${deps.nextId()}`,
      definitionId: definition.definitionId,
      startedAt: deps.now(),
      endedAt: null,
      outcome: 'running',
      reason: null,
    }
    if (!commit({ definitions: ledger.definitions, runs: [...ledger.runs, runningRun] })) {
      return { state: 'unavailable', reason: 'automation-store-unavailable' }
    }
    void finishRunNow(runningRun.runId, definition.playbookRef)
    return { state: 'ran', run: runningRun }
  }

  return {
    read,
    commit,
    snapshot(schedulerState) {
      const ledger = read()
      return ledger === null
        ? { state: 'unavailable', reason: 'automation-store-unavailable' }
        : { state: 'read', definitions: ledger.definitions, runs: ledger.runs, schedulerState }
    },
    writeRequest(request) {
      const ledger = read()
      if (ledger === null) return { state: 'unavailable', reason: 'automation-store-unavailable' }
      if (request.operation === 'save') return save(request, ledger)
      if (request.operation === 'enable' || request.operation === 'disable') return update(request, ledger)
      if (request.operation === 'delete') return remove(request, ledger)
      return runNow(request, ledger)
    },
  }
}
