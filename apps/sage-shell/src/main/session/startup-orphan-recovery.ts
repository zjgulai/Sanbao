/**
 * TKT-F2-03: Crash / Force-Quit Orphan In-Flight Dispatch Startup Scan & Honest Recovery.
 *
 * Runs once during main process boot immediately after `root-startup-gate` admits the Sage data
 * root and local persistence stores mount, strictly before HTTP/IPC request serving begins:
 *
 * 1. Replays any pre-binding session journal (`sessions/bindings.json.journal`) so a crash right
 *    after `session/create` never loses the Host session binding.
 * 2. Scans all persisted matters/attempts (`business-matter-v1.sqlite3`), bound Host session logs
 *    & sub-runs (`session/page`), pending inputs (`pending-inputs/*.pending`), draft conversions
 *    (`drafts`), external operation receipts (`extensions/operation-receipts.json`), and non-terminal
 *    ledger dispatches (`ledger-v1.sqlite3`) stuck in `running / streaming / dispatching` from the
 *    prior terminated process.
 * 3. Deterministically converges:
 *    - Read-only dialogue / generation / sub-run orphans -> `interrupted` (`已中断`, recoverable
 *      state supporting one-click continue).
 *    - Dispatches with unknown external side effects (external write / mutation / connector / store
 *      action in flight) -> `timeout_unknown` (`结果待核对`, recording `attempt-dispatch-unknown`
 *      and strictly forbidding blind auto-resend).
 * 4. Appends structured `TERMINAL` recovery audit checkpoints to `LedgerSqliteStore`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { nonEmpty } from '../../base/non-empty.js'
import { isRecord } from '../../base/record.js'
import { projectBusinessMatter, type ActionPolicy, type AttemptProjection } from '../../domain/business-matter.js'
import { BUSINESS_MATTER_STORE_FILENAME } from '../../persistence/business-matter-event-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import type { SagePaths } from '../../profile/paths.js'
import { createOperationReceiptStore } from '../extensions/operation-receipt-store.js'
import type { DraftStore } from '../matter/draft-store.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { listPendingMatters, type PendingInputsStore } from './pending-inputs.js'
import { readSessionBindings } from './session-bindings.js'
import { reconcilePendingSessionBindings } from './session-channel.js'
import { foldSessionRecords, WRITE_LIKE_TOOLS } from './session-channel-fold.js'
import { createSessionControlCloseRecorder } from './session-control-close.js'
import { createSessionDispatchUnknownRecorder } from './session-dispatch-unknown.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'
import type { SessionTurnClose } from './session-turn-close.js'

export type StartupOrphanConvergence = 'interrupted' | 'timeout_unknown'

export type StartupOrphanTargetKind =
  | 'matter-attempt'
  | 'sub-run'
  | 'pending-input'
  | 'draft-conversion'
  | 'operation-receipt'
  | 'ledger-dispatch'

export interface StartupOrphanRecoveryItem {
  readonly kind: StartupOrphanTargetKind
  readonly targetId: string
  readonly matterRef: string | null
  readonly previousState: 'running' | 'streaming' | 'dispatching'
  readonly convergedTo: StartupOrphanConvergence
  readonly statusLabel: '已中断' | '结果待核对'
  readonly dispatchUnknownRecorded: boolean
  readonly autoResend: false
  readonly reason: string
}

export interface StartupOrphanRecoveryReport {
  readonly processStartedAt: string
  readonly scannedMatters: number
  readonly recoveredBindingsCount: number
  readonly interruptedCount: number
  readonly timeoutUnknownCount: number
  readonly settledFromDurableEndCount: number
  readonly auditEventsRecorded: number
  readonly items: readonly StartupOrphanRecoveryItem[]
}

export interface StartupOrphanRecoveryOptions {
  readonly paths: SagePaths
  readonly attempts: SessionPromptAttemptStorePort
  readonly ledger?: LedgerSqliteStore
  readonly drafts?: Pick<DraftStore, 'list' | 'noteAttempt'>
  readonly signedIn?: () => boolean
  readonly pendingInputs?: Pick<PendingInputsStore, 'snapshot' | 'revertDispatch'>
  readonly sessionTurnClose?: SessionTurnClose
  readonly callBridge?: BridgeCaller
  readonly matterIds?: readonly string[]
  readonly processStartedAt?: string
  readonly now?: () => string
  readonly writeLog?: (line: string) => void
}

/**
 * Dialogue / model-stream scopes whose `external-write` classification in `ACTION_AUTHORITY_TABLE`
 * denotes prompt text egress to the configured LLM rather than an external business mutation.
 */
const DIALOGUE_GENERATION_SCOPES = new Set([
  'session.prompt',
  'session.prepare',
  'session.stop',
  'session.resume',
  'session.clarification',
  'session.plan-mode',
  'session.side-chat',
  'session.edits',
  'session.message-flags',
  'session.pending',
  'session.queue',
  'session.title',
  'draft.kickoff',
])

const READ_ONLY_TOOL_NAME_RE = /^(?:read|glob|grep|ls|find|cat|head|tail|search|web_search|web_fetch|subagent|list|get|describe|inspect|explain|query|count|calculate|verify|check)(?:[._:/-]|$)/iu

const EXTERNAL_MUTATION_TOOL_RE = /(?:^|[._:/-])(?:write|edit|apply_patch|patch|create|update|delete|remove|publish|submit|push|post|put|mutate|adjust|sync|upload|revoke|install|uninstall|approve|refund|cancel_order|modify|writeback|storefront|connector)(?:$|[._:/-])/iu

export function isExternalSideEffectToolName(toolName: string): boolean {
  const normalized = toolName.trim()
  if (normalized === '') return false
  if (WRITE_LIKE_TOOLS.has(normalized)) return true
  if ( normalized.startsWith('sage.commerce.') && !EXTERNAL_MUTATION_TOOL_RE.test(normalized) ) {
    return false
  }
  if (EXTERNAL_MUTATION_TOOL_RE.test(normalized)) return true
  if (READ_ONLY_TOOL_NAME_RE.test(normalized)) return false
  // Unknown non-read connector / extension tool calls fail closed as external side-effect unknown.
  return normalized.includes('connector') || normalized.includes('store') || normalized.includes('shopify')
}

export function classifyOrphanExternalSideEffect(input: {
  readonly attempt?: Pick<AttemptProjection, 'dispatchUnknown' | 'actionScopes' | 'actionPolicies'>
  readonly openToolNames?: readonly string[]
  readonly openLedgerActions?: readonly string[]
}): { readonly externalSideEffectUnknown: boolean; readonly cause: string } {
  if (input.attempt?.dispatchUnknown === true) {
    return { externalSideEffectUnknown: true, cause: 'attempt-dispatch-unknown' }
  }
  const policies: readonly ActionPolicy[] = input.attempt?.actionPolicies ?? []
  for (const policy of policies) {
    if (policy.requiresDecision === true || policy.effectClass === 'privileged') {
      return { externalSideEffectUnknown: true, cause: `policy:${policy.actionScope}` }
    }
    if (policy.effectClass === 'external-write' && !DIALOGUE_GENERATION_SCOPES.has(policy.actionScope)) {
      return { externalSideEffectUnknown: true, cause: `external-write:${policy.actionScope}` }
    }
  }
  for (const scope of input.attempt?.actionScopes ?? []) {
    if (!DIALOGUE_GENERATION_SCOPES.has(scope) && !scope.endsWith('.read')) {
      const matchingPolicy = policies.find((entry) => entry.actionScope === scope)
      if (matchingPolicy === undefined || (matchingPolicy.effectClass !== 'local-read' && matchingPolicy.effectClass !== 'external-read')) {
        return { externalSideEffectUnknown: true, cause: `scope:${scope}` }
      }
    }
  }
  for (const toolName of input.openToolNames ?? []) {
    if (isExternalSideEffectToolName(toolName)) {
      return { externalSideEffectUnknown: true, cause: `open-tool:${toolName}` }
    }
  }
  for (const actionName of input.openLedgerActions ?? []) {
    if (actionName !== 'session/compact' && actionName !== 'session/startup-orphan-recovery') {
      if (isExternalSideEffectToolName(actionName) || !READ_ONLY_TOOL_NAME_RE.test(actionName)) {
        return { externalSideEffectUnknown: true, cause: `open-ledger:${actionName}` }
      }
    }
  }
  return { externalSideEffectUnknown: false, cause: 'readonly-dialogue-generation' }
}

function discoverPersistedMatterIds(paths: SagePaths, extraIds: readonly string[] = []): readonly string[] {
  const discovered = new Set<string>(extraIds.filter((id) => nonEmpty(id)))
  const dbPath = join(paths.root, 'data', 'business-matter', BUSINESS_MATTER_STORE_FILENAME)
  if (existsSync(dbPath)) {
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const rows = db
        .prepare('SELECT matter_id FROM business_matter_streams ORDER BY matter_id ASC')
        .all() as Array<{ readonly matter_id?: unknown }>
      for (const row of rows) {
        if (nonEmpty(row.matter_id)) discovered.add(row.matter_id)
      }
    } catch {
      // Unopenable DB fails closed through `attempts.readMatter` without crashing boot.
    } finally {
      try { db?.close() } catch { /* best-effort */ }
    }
  }
  return [...discovered].sort()
}

interface UnclosedLedgerAction {
  readonly eventId: string
  readonly matterId: string
  readonly toolOrAction: string
  readonly checkpoint: string
  readonly recordedAt: string
}

function scanUnclosedPreBootLedgerActions(
  ledger: LedgerSqliteStore | undefined,
  processStartedAt: string,
): ReadonlyMap<string, readonly UnclosedLedgerAction[]> {
  const byMatter = new Map<string, UnclosedLedgerAction[]>()
  if (ledger === undefined) return byMatter
  try {
    const rows = ledger.rawDb
      .prepare(`
        SELECT event_id, matter_id, checkpoint, tool_or_action, recorded_at
        FROM audit_events
        WHERE recorded_at <= ?
        ORDER BY recorded_at ASC
      `)
      .all(processStartedAt) as Array<{
        readonly event_id?: unknown
        readonly matter_id?: unknown
        readonly checkpoint?: unknown
        readonly tool_or_action?: unknown
        readonly recorded_at?: unknown
      }>
    const openByKey = new Map<string, UnclosedLedgerAction>()
    for (const row of rows) {
      if (!nonEmpty(row.event_id) || !nonEmpty(row.matter_id) || !nonEmpty(row.checkpoint)
        || !nonEmpty(row.tool_or_action) || !nonEmpty(row.recorded_at)) {
        continue
      }
      const actionKey = `${row.matter_id}::${row.tool_or_action}`
      if (row.checkpoint === 'TERMINAL') {
        openByKey.delete(actionKey)
        openByKey.delete(`${row.matter_id}::event:${row.event_id}`)
      } else if (row.checkpoint === 'INITIATED' || row.checkpoint === 'APPROVED' || row.checkpoint === 'ASYNC_HANDOFF') {
        openByKey.set(actionKey, {
          eventId: row.event_id,
          matterId: row.matter_id,
          toolOrAction: row.tool_or_action,
          checkpoint: row.checkpoint,
          recordedAt: row.recorded_at,
        })
      }
    }
    for (const open of openByKey.values()) {
      const list = byMatter.get(open.matterId) ?? []
      list.push(open)
      byMatter.set(open.matterId, list)
    }
  } catch {
    // Non-fatal: ledger table scan is advisory to matter stream authority.
  }
  return byMatter
}

async function readHostSessionRecordsBounded(
  callBridge: BridgeCaller | undefined,
  sessionId: string,
): Promise<readonly unknown[] | null> {
  if (callBridge === undefined) return null
  const records: unknown[] = []
  let beforeSeq: number | undefined
  for (let pageIndex = 0; pageIndex < 3; pageIndex += 1) {
    let answer
    try {
      answer = asBridgeAnswer(await callBridge('session/page', [{
        sessionId,
        maxMessages: 200,
        ...(beforeSeq === undefined ? {} : { beforeSeq }),
      }]))
    } catch {
      return records.length > 0 ? records : null
    }
    if (!answer.ok || !isRecord(answer.result) || !Array.isArray(answer.result.records)) {
      return records.length > 0 ? records : null
    }
    records.unshift(...answer.result.records)
    if (answer.result.hasMore !== true) return records
    const earliest = answer.result.records[0]
    const seq = isRecord(earliest) && isRecord(earliest.event) && typeof earliest.event.seq === 'number'
      ? earliest.event.seq
      : undefined
    if (seq === undefined || seq < 1 || (beforeSeq !== undefined && seq >= beforeSeq)) return records
    beforeSeq = seq
  }
  return records
}

function extractSubagentIdsFromToolResults(
  toolResults: readonly { readonly tool: string; readonly text: string }[],
): readonly string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const entry of toolResults) {
    if (!/subagent/iu.test(entry.tool)) continue
    let candidate: string | null = null
    try {
      const parsed: unknown = JSON.parse(entry.text)
      if (isRecord(parsed) && nonEmpty(parsed.subagentId)) candidate = parsed.subagentId
    } catch {
      const matched = entry.text.match(/\bsubagentId\b["']?\s*[:=]\s*["']?([A-Za-z0-9_-]{6,})/u)
      candidate = matched?.[1] ?? null
    }
    if (candidate !== null && !seen.has(candidate)) {
      seen.add(candidate)
      ids.push(candidate)
      if (ids.length >= 20) break
    }
  }
  return ids
}

export async function runStartupOrphanRecovery(
  options: StartupOrphanRecoveryOptions,
): Promise<StartupOrphanRecoveryReport> {
  const now = options.now ?? (() => new Date().toISOString())
  const processStartedAt = options.processStartedAt ?? now()
  const bindingsFile = join(options.paths.root, DATA_FILES.sessionsBindings)

  // 1. Replay pre-binding session journal (`bindings.json.journal`) before scanning sessions/matters.
  const bindingRecovery = reconcilePendingSessionBindings(bindingsFile, { now })
  const recoveredBindingsCount = Object.keys(bindingRecovery.recoveredBindings).length

  const bindingsRead = readSessionBindings({ bindingsFile })
  const boundSessions = bindingsRead.state === 'read' ? bindingsRead.bindings : {}

  const recordUnknown = createSessionDispatchUnknownRecorder({ attempts: options.attempts, now })
  const closeOrphan = createSessionControlCloseRecorder({ attempts: options.attempts, now })

  const unclosedLedgerByMatter = scanUnclosedPreBootLedgerActions(options.ledger, processStartedAt)
  const discoveredMatters = new Set<string>([
    ...discoverPersistedMatterIds(options.paths, options.matterIds),
    ...Object.keys(boundSessions),
    ...unclosedLedgerByMatter.keys(),
  ])

  const items: StartupOrphanRecoveryItem[] = []
  const coveredLedgerMatters = new Set<string>()
  const inspectedSubRuns = new Set<string>()
  let settledFromDurableEndCount = 0
  let auditEventsRecorded = 0

  const recordRecoveryAudit = (item: StartupOrphanRecoveryItem, index: number): void => {
    if (options.ledger === undefined) return
    const matterId = item.matterRef ?? `system:boot-recovery:${item.kind}`
    try {
      options.ledger.recordAuditCheckpoint(
        {
          eventId: `boot-orphan-recovery:${processStartedAt}:${String(index)}:${item.targetId}`.slice(0, 160),
          matterId,
          checkpoint: 'TERMINAL',
          actor: 'startup-orphan-recovery',
          toolOrAction: 'session/startup-orphan-recovery',
          eventData: {
            kind: item.kind,
            targetId: item.targetId,
            previousState: item.previousState,
            convergedTo: item.convergedTo,
            statusLabel: item.statusLabel,
            dispatchUnknownRecorded: item.dispatchUnknownRecorded,
            autoResend: false,
            reason: item.reason,
            processStartedAt,
          },
          recordedAt: now(),
        },
        { autoRegisterMatter: true },
      )
      auditEventsRecorded += 1
    } catch {
      // Best-effort audit recording.
    }
  }

  // 2. Scan persisted BusinessMatter active attempts & bound Host session folds / sub-runs.
  for (const matterId of [...discoveredMatters].sort()) {
    const sessionId = boundSessions[matterId]
    const sessionRecords = sessionId !== undefined
      ? await readHostSessionRecordsBounded(options.callBridge, sessionId)
      : null
    const sessionFold = sessionRecords !== null ? foldSessionRecords(sessionRecords) : null

    const openToolNames: string[] = []
    if (sessionFold !== null) {
      for (const toolName of sessionFold.openToolCalls.values()) openToolNames.push(toolName)
      for (const turnItem of sessionFold.turnProcess.items) {
        if (turnItem.state === 'running') openToolNames.push(turnItem.name)
      }
      // Inspect spawned sub-runs for this session so orphaned `running` child sessions are also converged.
      const subRunIds = extractSubagentIdsFromToolResults(sessionFold.toolResults)
      for (const subSessionId of subRunIds) {
        if (inspectedSubRuns.has(subSessionId)) continue
        inspectedSubRuns.add(subSessionId)
        const subRecords = await readHostSessionRecordsBounded(options.callBridge, subSessionId)
        if (subRecords === null) continue
        const subFold = foldSessionRecords(subRecords)
        if (subFold.lastTurnEnd !== null) continue
        const subOpenTools: string[] = [...subFold.openToolCalls.values()]
        for (const subTurnItem of subFold.turnProcess.items) {
          if (subTurnItem.state === 'running') subOpenTools.push(subTurnItem.name)
        }
        for (const toolName of subOpenTools) openToolNames.push(toolName)
        if (options.callBridge !== undefined) {
          try { await options.callBridge('session/cancel', [{ sessionId: subSessionId }]) } catch { /* best-effort */ }
        }
        const subClass = classifyOrphanExternalSideEffect({ openToolNames: subOpenTools })
        const convergedTo: StartupOrphanConvergence = subClass.externalSideEffectUnknown ? 'timeout_unknown' : 'interrupted'
        items.push({
          kind: 'sub-run',
          targetId: subSessionId,
          matterRef: matterId,
          previousState: subFold.assistantText !== null && subFold.assistantText !== '' ? 'streaming' : 'running',
          convergedTo,
          statusLabel: convergedTo === 'timeout_unknown' ? '结果待核对' : '已中断',
          dispatchUnknownRecorded: convergedTo === 'timeout_unknown',
          autoResend: false,
          reason: convergedTo === 'timeout_unknown'
            ? `结果待核对（timeout_unknown）：子代理会话在外部操作（${subClass.cause}）期间随上次进程退出，已禁止自动重发。`
            : '子代理只读分析/生成因上次进程退出而中断（interrupted），可一键继续。',
        })
      }
    }

    const readMatter = options.attempts.readMatter(matterId)
    if (readMatter === undefined || 'denied' in readMatter) continue
    let activeAttempt: AttemptProjection | undefined
    try {
      const projection = projectBusinessMatter(readMatter.matter)
      if (projection.activeAttemptId !== undefined) {
        activeAttempt = projection.attempts.find((entry) => entry.attemptId === projection.activeAttemptId)
      }
    } catch {
      continue
    }
    if (activeAttempt === undefined || activeAttempt.status !== 'running') continue
    if (activeAttempt.startedAt > processStartedAt) continue

    // If the Host session log already committed a durable turn/end for this attempt before termination,
    // let the domain turn-close runner settle it with its proven terminal evidence first.
    if (
      options.sessionTurnClose !== undefined
      && sessionFold !== null
      && sessionFold.executingTurn === null
      && sessionFold.lastTurnEnd !== null
      && sessionFold.lastTurnEndEdge !== null
      && sessionFold.lastTurnEndEdge !== activeAttempt.observedTurnEndEdge
    ) {
      try {
        const closedDurably = await options.sessionTurnClose({
          matterRef: matterId,
          endKind: sessionFold.lastTurnEnd,
          edge: sessionFold.lastTurnEndEdge,
        })
        if (closedDurably) {
          settledFromDurableEndCount += 1
          coveredLedgerMatters.add(matterId)
          continue
        }
      } catch {
        // Fall through to deterministic orphan convergence.
      }
    }

    if (sessionId !== undefined && sessionFold?.executingTurn !== null && options.callBridge !== undefined) {
      try { await options.callBridge('session/cancel', [{ sessionId }]) } catch { /* best-effort */ }
    }

    const openLedgerActions = (unclosedLedgerByMatter.get(matterId) ?? []).map((entry) => entry.toolOrAction)
    const classification = classifyOrphanExternalSideEffect({
      attempt: activeAttempt,
      openToolNames,
      openLedgerActions,
    })
    coveredLedgerMatters.add(matterId)

    if (classification.externalSideEffectUnknown) {
      await recordUnknown({ matterRef: matterId, attemptId: activeAttempt.attemptId })
      const reason = '结果待核对（timeout_unknown）：外部写操作或连接器派发在上次进程退出前未收到最终回执，外部真实结果未知'
      await closeOrphan({
        matterRef: matterId,
        attemptId: activeAttempt.attemptId,
        outcome: {
          state: 'failed',
          code: 'timeout_unknown',
          source: 'tool',
          reason,
          impact: '结果待核对：已严格禁止自动重发，请先核对外部真实状态后再决定后续操作。',
        },
      })
      items.push({
        kind: 'matter-attempt',
        targetId: activeAttempt.attemptId,
        matterRef: matterId,
        previousState: 'dispatching',
        convergedTo: 'timeout_unknown',
        statusLabel: '结果待核对',
        dispatchUnknownRecorded: true,
        autoResend: false,
        reason,
      })
    } else {
      const wasStreaming = sessionFold !== null && (sessionFold.executingTurn !== null || (sessionFold.assistantText !== null && sessionFold.assistantText !== ''))
      const reason = '对话生成因上次进程退出而中断（interrupted），未触发外部写副作用；可一键继续'
      await closeOrphan({
        matterRef: matterId,
        attemptId: activeAttempt.attemptId,
        outcome: {
          state: 'failed',
          code: 'interrupted',
          source: 'runtime',
          reason,
          impact: '已收敛为已中断（interrupted）可恢复状态；同一事项可直接继续发送。',
        },
      })
      items.push({
        kind: 'matter-attempt',
        targetId: activeAttempt.attemptId,
        matterRef: matterId,
        previousState: wasStreaming ? 'streaming' : 'running',
        convergedTo: 'interrupted',
        statusLabel: '已中断',
        dispatchUnknownRecorded: false,
        autoResend: false,
        reason,
      })
    }
  }

  // 3. Scan pending-inputs stuck in `dispatching` from the prior process.
  if (options.pendingInputs !== undefined) {
    const pendingDir = join(options.paths.root, 'pending-inputs')
    for (const fileName of listPendingMatters({ pendingDir })) {
      const snap = options.pendingInputs.snapshot(fileName)
      // `listPendingMatters` returns hashed `.pending` filenames; also inspect known discovered matterRefs directly.
      void snap
    }
    for (const matterId of discoveredMatters) {
      const snap = options.pendingInputs.snapshot(matterId)
      if (snap.state !== 'read') continue
      const hasBoundSession = boundSessions[matterId] !== undefined
      for (const entry of snap.items) {
        if (entry.state !== 'dispatching' || entry.updatedAt > processStartedAt) continue
        if (!hasBoundSession) {
          options.pendingInputs.revertDispatch(matterId, entry.itemId)
          items.push({
            kind: 'pending-input',
            targetId: entry.itemId,
            matterRef: matterId,
            previousState: 'dispatching',
            convergedTo: 'interrupted',
            statusLabel: '已中断',
            dispatchUnknownRecorded: false,
            autoResend: false,
            reason: '待继续输入在会话创建落盘前随进程中断（interrupted），已回退为待继续状态。',
          })
        } else {
          // Bound session exists: keep frozen in `dispatching` so it NEVER auto-resends on boot;
          // explicit user resume reconciles against the authoritative session queue by dispatchRequestId.
          items.push({
            kind: 'pending-input',
            targetId: entry.itemId,
            matterRef: matterId,
            previousState: 'dispatching',
            convergedTo: 'timeout_unknown',
            statusLabel: '结果待核对',
            dispatchUnknownRecorded: true,
            autoResend: false,
            reason: '结果待核对（timeout_unknown）：待继续输入在派发途中遇进程终止，已冻结并禁止自动重发。',
          })
        }
      }
    }
  }

  // 4. Scan device drafts with orphaned pre-boot conversion attempts (`dispatching` / `pending`).
  if (options.drafts !== undefined && (options.signedIn?.() ?? false)) {
    const draftGate = options.drafts.list(true)
    if (draftGate.state === 'ready') {
      for (const draft of draftGate.drafts) {
        const attempt = draft.attempt
        if (attempt === undefined || attempt.at > processStartedAt) continue
        if (attempt.state === 'dispatching') {
          options.drafts.noteAttempt(draft.draftId, attempt.correlation, 'unknown')
          items.push({
            kind: 'draft-conversion',
            targetId: draft.draftId,
            matterRef: draft.matterRef,
            previousState: 'dispatching',
            convergedTo: 'timeout_unknown',
            statusLabel: '结果待核对',
            dispatchUnknownRecorded: true,
            autoResend: false,
            reason: '结果待核对（timeout_unknown）：草稿转正式事项在外部托管派发途中遇进程终止，已转入核对状态。',
          })
        } else if (attempt.state === 'pending') {
          options.drafts.noteAttempt(draft.draftId, attempt.correlation, 'failed')
          items.push({
            kind: 'draft-conversion',
            targetId: draft.draftId,
            matterRef: draft.matterRef,
            previousState: 'running',
            convergedTo: 'interrupted',
            statusLabel: '已中断',
            dispatchUnknownRecorded: false,
            autoResend: false,
            reason: '草稿确认在外部派发前因上次进程退出而中断（interrupted），可重新确认继续。',
          })
        }
      }
    }
  }

  // 5. Scan persisted extension / connector / KB operation receipts stuck in `pending` pre-boot.
  const receiptsFile = join(options.paths.root, DATA_FILES.extensionsOperationReceipts)
  if (existsSync(receiptsFile)) {
    const receiptStore = createOperationReceiptStore({ filePath: receiptsFile, now })
    for (const receipt of receiptStore.list()) {
      if (receipt.updatedAt > processStartedAt) continue
      if (!receipt.steps.some((step) => step.state === 'pending')) continue
      const convergedSteps = receipt.steps.map((step) =>
        step.state !== 'pending'
          ? step
          : {
              ...step,
              state: 'unknown_timeout' as const,
              retryableSingleStep: false,
              reasonCode: 'timeout_unknown',
              retainedObjectSummary: '结果待核对：上次进程退出前未收到最终回执，请先核对真实状态，切勿重复提交。',
            })
      receiptStore.record({
        operationId: receipt.operationId,
        targetType: receipt.targetType,
        targetRef: receipt.targetRef,
        steps: convergedSteps,
      })
      items.push({
        kind: 'operation-receipt',
        targetId: receipt.operationId,
        matterRef: null,
        previousState: 'dispatching',
        convergedTo: 'timeout_unknown',
        statusLabel: '结果待核对',
        dispatchUnknownRecorded: true,
        autoResend: false,
        reason: '结果待核对（timeout_unknown）：外部扩展或连接器变更在上次进程退出前未收到最终回执。',
      })
    }
  }

  // 6. Converge any standalone unclosed pre-boot external ledger dispatches not tied to an open matter attempt.
  for (const [matterId, openActions] of unclosedLedgerByMatter.entries()) {
    if (coveredLedgerMatters.has(matterId)) continue
    for (const open of openActions) {
      if (open.toolOrAction === 'session/startup-orphan-recovery') continue
      const classification = classifyOrphanExternalSideEffect({ openLedgerActions: [open.toolOrAction] })
      const convergedTo: StartupOrphanConvergence = classification.externalSideEffectUnknown ? 'timeout_unknown' : 'interrupted'
      items.push({
        kind: 'ledger-dispatch',
        targetId: open.eventId,
        matterRef: matterId,
        previousState: 'dispatching',
        convergedTo,
        statusLabel: convergedTo === 'timeout_unknown' ? '结果待核对' : '已中断',
        dispatchUnknownRecorded: convergedTo === 'timeout_unknown',
        autoResend: false,
        reason: convergedTo === 'timeout_unknown'
          ? `结果待核对（timeout_unknown）：账本外部动作 ${open.toolOrAction} 在上次进程退出前未达终态，禁止自动重发。`
          : `账本只读动作 ${open.toolOrAction} 因上次进程退出而中断（interrupted）。`,
      })
    }
  }

  for (const [index, item] of items.entries()) {
    recordRecoveryAudit(item, index)
  }

  let interruptedCount = 0
  let timeoutUnknownCount = 0
  for (const item of items) {
    if (item.convergedTo === 'interrupted') interruptedCount += 1
    else timeoutUnknownCount += 1
  }

  if ((items.length > 0 || recoveredBindingsCount > 0) && options.writeLog !== undefined) {
    options.writeLog(
      `sage shell: startup orphan recovery settled interrupted=${String(interruptedCount)} timeout_unknown=${String(timeoutUnknownCount)} bindings=${String(recoveredBindingsCount)}\n`,
    )
  }

  return {
    processStartedAt,
    scannedMatters: discoveredMatters.size,
    recoveredBindingsCount,
    interruptedCount,
    timeoutUnknownCount,
    settledFromDurableEndCount,
    auditEventsRecorded,
    items,
  }
}
