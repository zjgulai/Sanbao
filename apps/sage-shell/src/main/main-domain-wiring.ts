/** T9 domain engine + automation scheduler assembly, extracted from `index.ts` for the
 *  line-count contract (ADR-0429 D69). Same wiring, same deps — the factory only relocates
 *  the assembly. `send` is passed as the channel's bound method because `sessionChannel`
 *  is declared after this factory runs in `main()`; the dispatch closure only executes on
 *  a human Decide, long after that binding exists. */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { basename, dirname, join, relative } from 'node:path'

import { isRecord } from '../base/record.js'
import { createAutomationWiring, type AutomationExecutionResult } from './domain/automation-scheduler.js'
import {
  createHeadlessWorkflowExecutor,
  parseStoreMcpCredential,
  validateAutomationWorkspaceRoot,
  type C7InboxAlertPayload,
  type C7PassiveNotificationPayload,
} from './domain/headless-workflow-executor.js'
import { createLocalPatrolWorkflowExecutor, LOCAL_PATROL_WORKFLOW_SLUG } from './domain/local-patrol-workflow.js'
import { sanitizeSellerOutputText } from './domain/seller-output-guard.js'
import { createDomainEngine, type DomainNotifyInput } from './domain/engine.js'
import { writeAtomicBytes0600 } from '../persistence/atomic-json-store.js'
import { sha256Hex } from '../profile/digest.js'
import { getActiveSealedCredentialStore } from './authority/sealed-credential-store.js'
import { registerInboxRemoteCommandHandlers } from './inbox/inbox-remote-commands.js'
import { mutateInboxChannels, readInboxChannels } from './inbox/inbox-channel-store.js'
import { mutateInboxMessages } from './inbox/inbox-message-store.js'
import { inspectArtifactPreflight } from './matter/artifact-preflight.js'
import { kindOf } from './matter/artifacts.js'
import { foldLinks, type MatterLinkRecord } from './matter/matter-workspace-links.js'
import { cleanupOrphanSideSessions } from './memory/workspace-memory-md.js'
import { createDomainScheduleSource } from './domain/schedule-source.js'
import { createDomainTicketStore } from './domain/ticket-store.js'
import { createDomainWatchSource } from './domain/watch-source.js'
import { createDomainWebhookSource } from './domain/webhook-source.js'
import { installLaunchAgent, parseAutomationWakeArgv, runSystemLaunchctl, uninstallLaunchAgent } from './domain/launch-agent.js'
import { handleDomainSourceWrite } from './domain/domain-source-mutations.js'
import type { DomainScope, DomainTicket, DomainTrigger } from './domain/types.js'
import type { AutomationWriteOutcome, AutomationWriteRequest, DomainStatus, DomainTicketRecord, DomainTicketWriteRequest, DomainTicketWriteOutcome, PlaybookOutcome, SessionChannelStatus, WorkspaceListStatus } from '../appservice/contracts.js'
import { isRuntimeEffectiveObservation, type RuntimeEffectiveObservation } from '../protocol.js'
import type { ShellHostProcess } from './runtime/host-process.js'
import type { SagePaths } from '../profile/paths.js'
import type { SessionChannel } from './session/session-channel.js'
import type { BridgeCaller } from './runtime/bridge-answer.js'
import { DATA_FILES } from '../persistence/data-files.js'
import { isMgtAdvisoryRef, MGT_ADVISORY_FORBIDDEN_CODE } from '../product/experts/mgt-advisory.js'
import { totalTokensOf } from './observability/run-telemetry.js'
import { TOKEN_LIMIT_EXCEEDED_CODE, type TokenLimitStore } from './observability/token-limit-store.js'

export interface DomainAutomationDeps {
  readonly paths: SagePaths
  readonly notify: (input: DomainNotifyInput) => void
  readonly send: SessionChannel['send']
  readonly stop?: SessionChannel['stop']
  /** Fresh main-owned read authorization; absent denies local business patrol reads. */
  readonly authorizePatrolMatter?: (matterId: string) => Promise<boolean>
  /** T15a: the schedule bridge polls `schedule/catalog` through the same host
   *  bridge the Automation page's management read uses. */
  readonly callBridge: BridgeCaller
  /** T15b: the live preset roster for the default-Expert fallback and honest
   *  ref validation — absent/undefined answers the named boundary instead of
   *  a guessed preset. */
  readonly runtimeEffective?: () => RuntimeEffectiveObservation | undefined
  /** A08: the Playbook executor. Absent keeps the honest `executor-not-wired` firing row. */
  readonly execute?: (playbookRef: string) => Promise<AutomationExecutionResult>
  /** NA-01: background turn-end observation & telemetry recording for Domain dispatches. */
  readonly readStatus?: (request: { readonly matterRef: string }) => Promise<SessionChannelStatus>
  readonly onTurnEnd?: (matterRef: string, status: SessionChannelStatus, meta?: { readonly agentPreset?: string | null }) => void
  /** NA-03: local token limit evaluator & alert logger. */
  readonly tokenLimits?: Pick<TokenLimitStore, 'evaluate' | 'recordAlert'>
  /** E2E-12 (P1-T31): resolves workspaceId -> verified workspace path on server side. */
  readonly listWorkspaces?: () => Promise<WorkspaceListStatus> | WorkspaceListStatus
  readonly launchAgentHost?: {
    readonly enabled: boolean
    readonly homeDir: string
    readonly executablePath: string
    readonly runLaunchctl?: (args: readonly string[]) => Promise<boolean>
  }
  readonly pollIntervalMs?: number
  readonly turnTimeoutMs?: number
  /** ADR-0670 T5-2: startup-opened shared ledger store for local patrol reads. */
  readonly ledgerStore?: import('../persistence/ledger-sqlite-store.js').LedgerSqliteStore
  /** B-05 (P0): defer cold-boot overdue catch-up until after sibling wiring completes (eliminates TDZ). */
  readonly deferInitialCatchUp?: boolean
  /** B-05 (P0): optional event-driven OS sleep/wake port (0 idle polling timers). */
  readonly powerMonitor?: {
    on(event: 'resume', listener: () => void): unknown
    removeListener?(event: 'resume', listener: () => void): unknown
  }
  readonly now?: () => string
  /** Wave F5 (TKT-F5-01b): optional explicit default workspace resolver & headless MCP seams. */
  readonly resolveDefaultWorkspaceRoot?: () => string | null | undefined
  readonly readStoreMcpSecret?: () => string | null | undefined
  readonly resolveStoreMcpUrl?: () => string | null | undefined
  readonly storeMcpFetchImpl?: typeof fetch
}

const STORE_DELIVERABLES_SCHEMA = 'sage.commerce.store-deliverables.v1' as const

function readJsonFileOrNull(filePath: string): unknown {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function resolveBoundWorkspaceFromSageRoot(
  sageRoot: string,
  wsOptions: { readonly homeDir?: string; readonly sageRoot: string },
): string | null {
  const pathsFile = join(sageRoot, DATA_FILES.matterLinksWorkspacePaths)
  const pathsJson = readJsonFileOrNull(pathsFile)
  if (isRecord(pathsJson)) {
    const trailFile = join(dirname(pathsFile), 'trail.jsonl')
    if (existsSync(trailFile)) {
      try {
        const trail: MatterLinkRecord[] = []
        for (const line of readFileSync(trailFile, 'utf8').split('\n')) {
          if (line.trim() === '') continue
          const parsed: unknown = JSON.parse(line)
          if (isRecord(parsed) && typeof parsed.linkId === 'string' && typeof parsed.action === 'string' && typeof parsed.matterRef === 'string') {
            trail.push(parsed as unknown as MatterLinkRecord)
          }
        }
        for (const wsRef of foldLinks(trail).defaults.values()) {
          const check = validateAutomationWorkspaceRoot(pathsJson[wsRef], wsOptions)
          if (check.ok) return check.workspaceRoot
        }
      } catch { /* fall through */ }
    }
    for (const candidate of Object.values(pathsJson)) {
      const check = validateAutomationWorkspaceRoot(candidate, wsOptions)
      if (check.ok) return check.workspaceRoot
    }
  }
  const metaJson = readJsonFileOrNull(join(sageRoot, DATA_FILES.preferencesWorkspaceMeta))
  if (isRecord(metaJson) && Array.isArray(metaJson.entries)) {
    for (const entry of metaJson.entries) {
      if (!isRecord(entry)) continue
      const check = validateAutomationWorkspaceRoot(entry.path, wsOptions)
      if (check.ok) return check.workspaceRoot
    }
  }
  return null
}

function inferDeliverableRecordKind(filename: string): 'report' | 'reviews' | 'topics' | 'audit_xlsx' | 'reviewed_draft' {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.xlsx')) return 'audit_xlsx'
  if (lower.includes('topic')) return 'topics'
  if (lower.includes('review') && lower.endsWith('.csv')) return 'reviews'
  if (lower.includes('draft')) return 'reviewed_draft'
  return 'report'
}

function persistLandedDeliverablesTo54Ledger(input: {
  readonly sageRoot: string
  readonly workspaceRoot: string
  readonly runId: string
  readonly workflowSlug: string
  readonly definitionName: string
  readonly landedPaths: readonly string[]
  readonly materializedAt: string
}): void {
  if (input.landedPaths.length === 0) return
  const ledgerPath = join(input.sageRoot, DATA_FILES.commerceStoreDeliverables)
  const existingRaw = readJsonFileOrNull(ledgerPath)
  const map = new Map<string, Record<string, unknown>>()
  if (isRecord(existingRaw) && existingRaw.schemaVersion === STORE_DELIVERABLES_SCHEMA && Array.isArray(existingRaw.records)) {
    for (const row of existingRaw.records) {
      if (isRecord(row) && typeof row.runId === 'string' && typeof row.kind === 'string' && typeof row.filename === 'string') {
        map.set(`${row.runId}:${row.kind}:${row.filename}`, row)
      }
    }
  }
  for (const localPath of input.landedPaths) {
    if (!existsSync(localPath)) continue
    try {
      const bytes = readFileSync(localPath)
      const filename = basename(localPath)
      const kind = inferDeliverableRecordKind(filename)
      const rel = relative(input.workspaceRoot, localPath).split('\\').join('/')
      const sha = sha256Hex(bytes)
      const preflight = inspectArtifactPreflight({
        name: filename,
        kind: kindOf(filename),
        bytes: bytes.byteLength,
        rawBytes: bytes,
      })
      map.set(`${input.runId}:${kind}:${filename}`, {
        artifactId: `auto-dlv-${input.runId}-${sha.slice(0, 12)}`,
        runId: input.runId,
        workflow: input.workflowSlug,
        workflowNameZh: input.definitionName,
        kind,
        filename,
        relativePath: rel,
        localPath,
        bytes: bytes.byteLength,
        sha256: sha,
        materializedAt: input.materializedAt,
        preflight,
      })
    } catch { /* best-effort per landed file */ }
  }
  try {
    mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 })
    writeAtomicBytes0600(ledgerPath, JSON.stringify({
      schemaVersion: STORE_DELIVERABLES_SCHEMA,
      updatedAt: input.materializedAt,
      records: [...map.values()].slice(-200),
    }, null, 2))
  } catch { /* non-fatal ledger persistence */ }
}

function appendC7HighPriorityInboxAlert(sageRoot: string, alert: C7InboxAlertPayload): void {
  let channelsRead = readInboxChannels(sageRoot)
  if (channelsRead.state !== 'read') return
  let targetChannel = channelsRead.channels.find((ch) => ch.status === 'active') ?? channelsRead.channels[0]
  if (targetChannel === undefined) {
    const created = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'platform',
      name: 'Sage 自动巡检预警',
      deliveryMode: 'realtime',
      wakePolicy: { mode: 'poll', intervalSec: 300 },
    })
    if (created.state === 'saved') {
      mutateInboxChannels(sageRoot, { kind: 'channel-update', channelId: created.id, status: 'paused' })
      channelsRead = readInboxChannels(sageRoot)
      if (channelsRead.state === 'read') {
        targetChannel = channelsRead.channels.find((ch) => ch.channelId === created.id) ?? channelsRead.channels[0]
      }
    }
  }
  if (targetChannel === undefined) return
  const channelsSnapshot = channelsRead.state === 'read' ? channelsRead.channels : [targetChannel]
  mutateInboxMessages(sageRoot, {
    kind: 'message-record',
    channelId: targetChannel.channelId,
    channelType: targetChannel.type,
    externalId: `automation:${alert.definitionId}:${alert.runRef ?? String(Date.now())}`,
    senderName: 'Sage 自动巡检（高优预警）',
    text: `[高优待处理] ${alert.title} — ${alert.summary}`,
  }, {
    knownChannel: (id) => channelsSnapshot.find((c) => c.channelId === id)?.type ?? null,
    knownMatter: () => true,
  })
}

/**
 * A08: one Playbook run's step records become one automation outcome. A run is `succeeded` only
 * when every step is; a failed step carries its own reason code so the run row names the step
 * that broke rather than a generic failure.
 */
export function createAutomationPlaybookExecutor(
  runPlaybook: (request: { readonly playbookRef: string }) => Promise<PlaybookOutcome>,
): (playbookRef: string) => Promise<AutomationExecutionResult> {
  return async (playbookRef) => {
    let outcome: PlaybookOutcome
    try {
      outcome = await runPlaybook({ playbookRef })
    } catch {
      return { ok: false, reason: 'executor-failed' }
    }
    if (outcome.state === 'refused') return { ok: false, reason: outcome.code }
    if (outcome.state !== 'started') return { ok: false, reason: 'playbook-not-started' }
    const runRef = outcome.run.runRef
    const steps = outcome.run.steps ?? []
    const failed = steps.find((step) => step.status === 'failed')
    if (failed !== undefined) {
      return { ok: false, reason: `step-${String(failed.ordinal)}-${failed.reason ?? 'failed'}`, runRef }
    }
    if (steps.length === 0 || steps.some((step) => step.status !== 'succeeded')) {
      return { ok: false, reason: 'step-incomplete', runRef }
    }
    return { ok: true, runRef }
  }
}

/** T15b: the roster reader — one shape shared by the domain dispatch port
 *  (default-Expert fallback + declared-ref validation) and the service readout.
 *  Stateless; call sites hold their own reference. */
export function runtimeEffectiveReader(
  host: Pick<ShellHostProcess, 'readRuntimeEffective'>,
): () => RuntimeEffectiveObservation | undefined {
  return () => {
    const observation = host.readRuntimeEffective()
    return isRuntimeEffectiveObservation(observation) ? observation : undefined
  }
}

/** The session-binding key a Ticket uses when its Source declared none: one
 *  Executor session per source object, so repeated Tickets of one automation or
 *  one watch reuse the session instead of minting one per Ticket. */
function derivedMatterRef(scope: DomainScope): string {
  if (scope.kind === 'automation') return `domain:automation:${scope.definitionId}`
  if (scope.kind === 'schedule') return `domain:schedule:${scope.scheduleId}`
  if (scope.kind === 'webhook') return `domain:webhook:${scope.sourceId}`
  return `domain:fs-watch:${scope.watchId}`
}

/** The wire record widens `scope` to a plain document — the Panel reads fields,
 *  it never reconstructs the closed union. The spread re-boxes it as an open
 *  object, which is exactly the contract's record shape. */
function toTicketRecord(ticket: DomainTicket): DomainTicketRecord {
  const record = { ...ticket, mandate: { ...ticket.mandate, scope: { ...ticket.mandate.scope } } }
  // Only the wire copy is display text. Dispatch requires the original sealed instruction.
  if (ticket.mandate.scope.kind !== 'automation') return record
  return {
    ...record,
    summary: sanitizeSellerOutputText(ticket.summary),
    instruction: sanitizeSellerOutputText(ticket.instruction),
  }
}

export function createDomainAutomationWiring<TDeps extends DomainAutomationDeps>(deps: TDeps) {
  let stopped = false
  const activeTimers = new Set<ReturnType<typeof setTimeout>>()
  const pollIntervalMs = deps.pollIntervalMs ?? 500
  const turnTimeoutMs = deps.turnTimeoutMs ?? 600_000

  const scheduleTurnObservation = (input: {
    readonly matterRef: string
    readonly baseline: string | null
    readonly agentPreset: string
    readonly beforeTokens: number
  }): void => {
    const readStatus = deps.readStatus
    const onTurnEnd = deps.onTurnEnd
    if (readStatus === undefined || (onTurnEnd === undefined && deps.tokenLimits === undefined) || stopped) return
    const deadline = Date.now() + turnTimeoutMs
    const tick = (): void => {
      if (stopped || Date.now() >= deadline) return
      const timer = setTimeout(() => {
        activeTimers.delete(timer)
        if (stopped) return
        void readStatus({ matterRef: input.matterRef })
          .then((status) => {
            if (stopped) return
            if (status.state === 'read' && status.lastTurnEndEdge !== null && status.lastTurnEndEdge !== input.baseline) {
              try {
                onTurnEnd?.(input.matterRef, status, { agentPreset: input.agentPreset })
              } catch {
                // Telemetry write errors must not affect domain scheduling.
              }
              return
            }
            if (status.state === 'read' && deps.tokenLimits !== undefined) {
              const liveTokens = totalTokensOf(status.tokenUsage)
              const liveDelta = liveTokens === null ? 0 : Math.max(0, liveTokens - input.beforeTokens)
              if (liveDelta > 0) {
                const check = deps.tokenLimits.evaluate({ matterRef: input.matterRef, liveAdditionalTokens: liveDelta })
                if (check.status === 'exceeded') {
                  deps.tokenLimits.recordAlert({ matterRef: input.matterRef, source: 'domain', exceededKinds: check.exceededKinds })
                  void deps.stop?.({ matterRef: input.matterRef }).catch(() => undefined)
                  return
                }
              }
            }
            if (!stopped && Date.now() < deadline) tick()
          })
          .catch(() => {
            if (!stopped && Date.now() < deadline) tick()
          })
      }, pollIntervalMs)
      timer.unref()
      activeTimers.add(timer)
    }
    tick()
  }

  // T9: the domain engine sits on the same firing facts — every due Run row becomes a
  // Trigger, the rule gate decides, an accepted Trigger becomes a Ticket + immutable
  // Mandate, and the NotificationCenter carries the 待确认 card.
  const domainEngine = createDomainEngine({
    store: createDomainTicketStore({
      file: join(deps.paths.root, DATA_FILES.domainTickets),
      now: () => new Date().toISOString(),
      nextId: () => randomUUID(),
      randomKey: () => randomBytes(32),
    }),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    notify: deps.notify,
    dispatch: async (ticket) => {
      const { workspaceRoot, expertRef } = ticket.mandate.scope
      if (workspaceRoot === null) return { ok: false, code: 'executor-unbound' }
      // T15b: an Executor binding that names a workspace but no expert resolves
      // the deployment default preset — the person declares once in the rule,
      // the fallback covers the rest. The live roster also VALIDATES a declared
      // ref: unknown/broken presets refuse by name, never a fake unbound.
      const roster = deps.runtimeEffective?.()
      const observed = roster?.kind === 'observed' ? roster : undefined
      let agentPreset = expertRef
      if (agentPreset === null) {
        if (observed === undefined) return { ok: false, code: 'executor-preset-unavailable' }
        agentPreset = observed.defaultPresetId
      }
      if (isMgtAdvisoryRef(agentPreset)) return { ok: false, code: MGT_ADVISORY_FORBIDDEN_CODE }
      if (observed !== undefined) {
        const row = observed.presets.find((preset) => preset.id === agentPreset)
        if (row === undefined) return { ok: false, code: 'executor-preset-unknown' }
        if (row.broken !== undefined) return { ok: false, code: 'executor-preset-broken' }
      }
      const matterRef = ticket.mandate.scope.matterRef ?? derivedMatterRef(ticket.mandate.scope)
      if (deps.tokenLimits !== undefined) {
        const preCheck = deps.tokenLimits.evaluate({ matterRef })
        if (preCheck.status === 'exceeded') {
          deps.tokenLimits.recordAlert({ matterRef, source: 'domain', exceededKinds: preCheck.exceededKinds })
          return { ok: false, code: TOKEN_LIMIT_EXCEEDED_CODE }
        }
      }
      const before = deps.readStatus === undefined
        ? undefined
        : await deps.readStatus({ matterRef }).catch(() => undefined)
      const baseline = before !== undefined && before.state === 'read' ? before.lastTurnEndEdge : null
      const beforeTokens = before !== undefined && before.state === 'read'
        ? (totalTokensOf(before.tokenUsage) ?? 0)
        : 0
      const outcome = await trackedSend({
        matterRef,
        workspaceRoot,
        text: ticket.instruction,
        agentPreset,
      })
      if (outcome.state === 'accepted') {
        scheduleTurnObservation({ matterRef, baseline, agentPreset, beforeTokens })
        return { ok: true, sessionId: outcome.sessionId }
      }
      if (outcome.state === 'deferred') return { ok: true }
      return { ok: false, code: outcome.state === 'refused' ? outcome.code : outcome.state }
    },
  })
  const ingestAndMaybeAutoDispatch = (trigger: DomainTrigger): void => {
    const outcome = domainEngine.ingest(trigger)
    if (
      trigger.autoDispatch === true
      && outcome.state === 'ticketed'
      && outcome.ticket.mandate.scope.workspaceRoot !== null
    ) {
      void domainEngine.decide(outcome.ticket.ticketId, 'confirm').catch(() => undefined)
    }
  }
  // T9 second Source: the device-local filesystem watch. Rules live in
  // `domain/watch-sources.json`; the Source holds its read position in the
  // sealed `domain/watch-state.v1` so a restart never replays seen files.
  const watchSource = createDomainWatchSource({
    rulesFile: join(deps.paths.root, DATA_FILES.domainWatchSources),
    stateFile: join(deps.paths.root, DATA_FILES.domainWatchState),
    ingest: ingestAndMaybeAutoDispatch,
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  watchSource.start()
  // T15a third Source: bound `ctx.schedule` deliveries become Triggers. Rules
  // live in `domain/schedule-bindings.json`; the read position (each bound
  // schedule's last observed delivery) sits in sealed `domain/schedule-state.v1`.
  const scheduleSource = createDomainScheduleSource({
    bindingsFile: join(deps.paths.root, DATA_FILES.domainScheduleBindings),
    stateFile: join(deps.paths.root, DATA_FILES.domainScheduleState),
    callBridge: deps.callBridge,
    ingest: ingestAndMaybeAutoDispatch,
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  scheduleSource.start()
  // T15b fourth Source: declared webhook ingresses. Zero declared sources means
  // no listener exists at all — the HTTP edge is strictly opt-in.
  const webhookSource = createDomainWebhookSource({
    sourcesFile: join(deps.paths.root, DATA_FILES.domainWebhookSources),
    ingest: ingestAndMaybeAutoDispatch,
    now: () => new Date().toISOString(),
  })
  webhookSource.start()
  try {
    cleanupOrphanSideSessions(deps.paths.harnessHome)
  } catch {
    // Non-fatal orphan cleanup during boot.
  }
  const activeSessionRefs = new Set<string>()
  const trackedSend: SessionChannel['send'] = async (request) => {
    activeSessionRefs.add(request.matterRef)
    return deps.send(request)
  }
  registerInboxRemoteCommandHandlers({
    readStatusSummary: async () => {
      if (deps.readStatus === undefined || activeSessionRefs.size === 0) {
        return 'Sage 在线，当前暂无活跃的自动化或协作会话。'
      }
      const summaries: string[] = []
      for (const ref of activeSessionRefs) {
        const st = await deps.readStatus({ matterRef: ref }).catch(() => null)
        if (st?.state === 'read') {
          summaries.push(`${ref}: ${st.execution === 'executing' ? '运行中' : '空闲'}`)
        }
      }
      return summaries.length > 0 ? `Sage 任务状态：\n${summaries.join('\n')}` : 'Sage 在线，当前暂无活跃会话。'
    },
    stopActiveSession: async (target) => {
      if (deps.stop === undefined) return { stopped: false, summary: '当前运行环境不支持远程停止会话。' }
      const targets = target !== undefined ? [target] : [...activeSessionRefs]
      let stoppedCount = 0
      for (const ref of targets) {
        const outcome = await deps.stop({ matterRef: ref }).catch(() => null)
        if (outcome?.state === 'stopped') stoppedCount += 1
      }
      return {
        stopped: stoppedCount > 0,
        summary: stoppedCount > 0 ? `已向 ${String(stoppedCount)} 个活跃会话发送停止指令。` : '当前没有正在运行的会话需要停止。',
      }
    },
  })
  const wsValidationOptions = {
    sageRoot: deps.paths.root,
    ...(deps.launchAgentHost?.homeDir === undefined ? {} : { homeDir: deps.launchAgentHost.homeDir }),
  }
  let cachedListedWorkspacePath: string | null = null
  const refreshListedWorkspaces = (): string | null => {
    if (deps.listWorkspaces === undefined) return cachedListedWorkspacePath
    try {
      const maybe = deps.listWorkspaces()
      const extractFirst = (status: WorkspaceListStatus): string | null => {
        if (status.state !== 'read') return null
        for (const entry of status.entries) {
          const check = validateAutomationWorkspaceRoot(entry.path, wsValidationOptions)
          if (check.ok) return check.workspaceRoot
        }
        return null
      }
      if (typeof (maybe as Promise<WorkspaceListStatus>)?.then === 'function') {
        void (maybe as Promise<WorkspaceListStatus>).then((resolved) => {
          const found = extractFirst(resolved)
          if (found !== null) cachedListedWorkspacePath = found
        }).catch(() => undefined)
        return cachedListedWorkspacePath
      }
      const syncFound = extractFirst(maybe as WorkspaceListStatus)
      if (syncFound !== null) cachedListedWorkspacePath = syncFound
      return syncFound
    } catch {
      return cachedListedWorkspacePath
    }
  }
  void refreshListedWorkspaces()
  const resolveDefaultWorkspaceRoot = (): string | null => {
    const explicit = deps.resolveDefaultWorkspaceRoot?.()
    if (typeof explicit === 'string' && explicit.trim() !== '') {
      const check = validateAutomationWorkspaceRoot(explicit, wsValidationOptions)
      if (check.ok) return check.workspaceRoot
    }
    const fromList = refreshListedWorkspaces()
    if (fromList !== null) return fromList
    return resolveBoundWorkspaceFromSageRoot(deps.paths.root, wsValidationOptions)
  }
  const readMcpSecret = deps.readStoreMcpSecret
    ?? (() => getActiveSealedCredentialStore()?.getSecret('STORE_MCP_API_KEY') ?? null)
  const nowClock = deps.now ?? (() => new Date().toISOString())

  const headlessWorkflowExecutor = createHeadlessWorkflowExecutor({
    readSecret: readMcpSecret,
    ...(deps.resolveStoreMcpUrl === undefined ? {} : { resolveMcpUrl: deps.resolveStoreMcpUrl }),
    ...(deps.storeMcpFetchImpl === undefined ? {} : { fetchImpl: deps.storeMcpFetchImpl }),
    sageRoot: deps.paths.root,
    ...(deps.launchAgentHost?.homeDir === undefined ? {} : { homeDir: deps.launchAgentHost.homeDir }),
    requireWorkspaceRoot: true,
    resolveWorkspaceRoot: () => resolveDefaultWorkspaceRoot(),
    emitInboxAlert: (alert: C7InboxAlertPayload) => {
      appendC7HighPriorityInboxAlert(deps.paths.root, alert)
    },
    emitPassiveNotification: (notice: C7PassiveNotificationPayload) => {
      deps.notify({
        category: 'taskDone',
        kind: 'task',
        title: notice.title,
        body: notice.summary,
      })
    },
    onRouted: async (event) => {
      if (event.c7Settlement.persistToDeliverables54 && event.workspaceRoot !== null && event.landedDeliverables.length > 0) {
        persistLandedDeliverablesTo54Ledger({
          sageRoot: deps.paths.root,
          workspaceRoot: event.workspaceRoot,
          runId: event.runRef ?? `${event.definitionId}-${String(Date.now())}`,
          workflowSlug: event.workflow.workflowSlug,
          definitionName: event.definitionName,
          landedPaths: event.landedDeliverables,
          materializedAt: nowClock(),
        })
      }
    },
  })
  const localPatrol = createLocalPatrolWorkflowExecutor({
    sageRoot: deps.paths.root, primary: headlessWorkflowExecutor,
    ...(deps.ledgerStore === undefined ? {} : { sharedLedger: deps.ledgerStore }),
    ...(deps.authorizePatrolMatter === undefined ? {} : { authorizeMatter: deps.authorizePatrolMatter }),
    notify: (_matterId, summary) => deps.notify({ category: 'needsAction', kind: 'task', title: '本地巡检待确认', body: summary }),
  })
  const automationWiring = createAutomationWiring(
    deps.paths,
    { ingest: (trigger) => { domainEngine.ingest(trigger) } },
    deps.execute,
    deps.tokenLimits,
    {
      canExecuteWorkflow: (workflow) => workflow?.workflowSlug === LOCAL_PATROL_WORKFLOW_SLUG
        ? deps.authorizePatrolMatter !== undefined
        : parseStoreMcpCredential(readMcpSecret()) !== null,
      executeWorkflow: localPatrol.execute,
      resolveDefaultWorkspaceRoot,
    },
    {
      ...(deps.deferInitialCatchUp === undefined ? {} : { deferInitialCatchUp: deps.deferInitialCatchUp }),
      ...(deps.now === undefined ? {} : { now: deps.now }),
    },
  )
  const onPowerResume = (): void => {
    if (!stopped) automationWiring.runWakeCatchUp()
  }
  deps.powerMonitor?.on('resume', onPowerResume)
  const writeWithLaunchAgentSync = async (request: AutomationWriteRequest): Promise<AutomationWriteOutcome> => {
    const hostCfg = deps.launchAgentHost
    if (hostCfg === undefined || !hostCfg.enabled || request.operation === 'run-now') {
      return automationWiring.providers.automationWrite(request)
    }
    const beforeLedger = automationWiring.store.read()
    const outcome = automationWiring.providers.automationWrite(request)
    const runLaunchctl = hostCfg.runLaunchctl ?? runSystemLaunchctl

    if (outcome.state === 'deleted') {
      const res = await uninstallLaunchAgent({
        homeDir: hostCfg.homeDir,
        definitionId: outcome.definitionId,
        userAuthorized: true,
        runLaunchctl,
      }).catch(() => ({ ok: false as const, code: 'launch-agent-unlink-failed' }))
      if (!res.ok) {
        if (beforeLedger !== null) automationWiring.store.commit(beforeLedger)
        return { state: 'refused', code: 'launch-agent-sync-failed' }
      }
      return outcome
    }

    if (outcome.state === 'saved') {
      const def = outcome.definition
      if (def.enabled && def.wakeWhenClosed === true && def.schedule.kind !== 'manual') {
        const res = await installLaunchAgent({
          homeDir: hostCfg.homeDir,
          definitionId: def.definitionId,
          executablePath: hostCfg.executablePath,
          schedule: def.schedule,
          userAuthorized: true,
          runLaunchctl,
        }).catch(() => ({ ok: false as const, code: 'launch-agent-launchctl-failed' }))
        if (!res.ok) {
          if (beforeLedger !== null) automationWiring.store.commit(beforeLedger)
          return {
            state: 'refused',
            code: res.code === 'launch-agent-schedule-unsupported'
              ? 'launch-agent-schedule-unsupported'
              : 'launch-agent-sync-failed',
          }
        }
      } else {
        const res = await uninstallLaunchAgent({
          homeDir: hostCfg.homeDir,
          definitionId: def.definitionId,
          userAuthorized: true,
          runLaunchctl,
        }).catch(() => ({ ok: false as const, code: 'launch-agent-unlink-failed' }))
        if (!res.ok) {
          if (beforeLedger !== null) automationWiring.store.commit(beforeLedger)
          return { state: 'refused', code: 'launch-agent-sync-failed' }
        }
      }
    }
    return outcome
  }
  const dispatchWakeArgv = (argv: readonly string[]): boolean => {
    const wakeId = parseAutomationWakeArgv(argv)
    if (wakeId === null) return false
    const outcome = automationWiring.providers.automationWrite({ operation: 'run-now', definitionId: wakeId })
    return outcome.state === 'ran'
  }
  type AutomationWriteReturn = TDeps['launchAgentHost'] extends { readonly enabled: boolean }
    ? Promise<AutomationWriteOutcome>
    : AutomationWriteOutcome
  return {
    providers: {
      ...automationWiring.providers,
      automationWrite: ((request: AutomationWriteRequest): Promise<AutomationWriteOutcome> | AutomationWriteOutcome => (
        deps.launchAgentHost === undefined
          ? automationWiring.providers.automationWrite(request)
          : writeWithLaunchAgentSync(request)
      )) as (request: AutomationWriteRequest) => AutomationWriteReturn,
      domain: (): DomainStatus => {
        const tickets = domainEngine.list()
        return tickets === null
          ? { state: 'unavailable', reason: 'domain-store-unavailable' }
          : (() => {
            const webhookPort = webhookSource.port()
            return {
              state: 'read',
              tickets: tickets.map(toTicketRecord),
              sources: [
                ...watchSource.status().map((entry) => ({ kind: 'fs-watch' as const, ...entry })),
                ...scheduleSource.status().map((entry) => ({ kind: 'schedule' as const, ...entry })),
                ...webhookSource.status().map((entry) => ({
                  kind: 'webhook' as const,
                  ...entry,
                  ...(entry.armed && webhookPort !== null
                    ? { endpointUrl: `http://127.0.0.1:${String(webhookPort)}/${encodeURIComponent(entry.sourceId)}` }
                    : {}),
                })),
              ],
            }
          })()
      },
      domainDecide: async (request: DomainTicketWriteRequest): Promise<DomainTicketWriteOutcome> => {
        if (request.operation === 'source-save' || request.operation === 'source-toggle' || request.operation === 'source-remove') {
          return handleDomainSourceWrite({ root: deps.paths.root, ...(deps.listWorkspaces === undefined ? {} : { listWorkspaces: deps.listWorkspaces }), watchSource, scheduleSource, webhookSource }, request)
        }
        const outcome = await domainEngine.decide(request.ticketId, request.action)
        if (outcome.state === 'refused') {
          return outcome.code === 'ticket-store-unavailable'
            ? { state: 'unavailable', reason: 'domain-store-unavailable' }
            : { state: 'refused', code: outcome.code }
        }
        return { state: 'saved', ticket: toTicketRecord(outcome.ticket) }
      },
    },
    /** Test seam: the Source instances' own handles (poll/status) so a spec
     *  drives one poll cycle instead of waiting on the interval. */
    domainSources: { schedule: scheduleSource, watch: watchSource, webhook: webhookSource },
    automationStore: automationWiring.store,
    runWakeCatchUp: (nowIso?: string) => automationWiring.runWakeCatchUp(nowIso),
    dispatchWakeArgv,
    stop: () => {
      stopped = true
      deps.powerMonitor?.removeListener?.('resume', onPowerResume)
      for (const timer of activeTimers) clearTimeout(timer)
      activeTimers.clear()
      webhookSource.stop()
      scheduleSource.stop()
      watchSource.stop()
      automationWiring.stop()
      localPatrol.stop()
    },
  }
}
