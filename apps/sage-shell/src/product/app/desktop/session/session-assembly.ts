/**
 * ADR-0546 D2 (X-C05) + ADR-0585 (CUX-04): unified 13-kind conversation assembly layer.
 * Pure projection fold into ordered ConversationNode items with stable deterministic keys.
 */

import { toolTarget, toolVerb } from './session-copy.js'
import { uncoveredUserRowSplit } from './session-transcript-coverage.js'
import { businessCardNodesOf } from './session-business-cards.js'
import {
  artifactSummaryText,
  FAILURE_FALLBACK,
  formatMs,
  headlineOf,
  reasoningOf,
  shouldShowModelQueue,
  statsOf,
  stepsOf,
  turnStatusOf,
} from './session-assembly-helpers.js'
import type {
  AssemblyInput,
  ConversationNode,
  FailureAction,
  NodeStatus,
  StepItem,
  TurnStats,
} from './session-assembly-types.js'

export type {
  AssemblyInput,
  BusinessActionsNode,
  CommandResultNode,
  CommerceDiagnosticsNode,
  ContentReviewNode,
  ConversationNode,
  DeliveryAcceptanceNode,
  DeliveryAcceptanceViewModel,
  DeterministicCalculatorNode,
  FailureAction,
  FailureCopyNode,
  MarketInsightsNode,
  ModelQueueNode,
  NodeStatus,
  ParallelSubRunsNode,
  ReviewReportNode,
  ReviewReportViewModel,
  SessionArtifactItem,
  StepItem,
  TurnStats,
} from './session-assembly-types.js'

/** The ordered assembly: per turn — user → turn-status → answer → artifacts → business cards → receipts → failure → suggestions.
 *  Keys are stable across polls: same fact, same key; an appended part never renumbers
 *  an earlier node (C05 acceptance). */
export function assembleConversation(input: AssemblyInput): readonly ConversationNode[] {
  if (input.streamBroken === true) {
    // C10: degraded mode — the flat transcript is the only honest shape.
    const nodes: ConversationNode[] = []
    for (const message of input.messages ?? []) {
      if (message.role === 'user') {
        nodes.push({
          kind: 'user',
          key: `u:flat:${String(nodes.length)}`,
          requestId: null,
          text: message.text,
          attachments: [],
          version: null,
        })
      } else {
        nodes.push({
          kind: 'answer',
          key: `answer:flat:${String(nodes.length)}`,
          turn: null,
          markdown: message.text,
          streaming: false,
          reasoning: null,
        })
      }
    }
    return nodes
  }

  const toolByCallId = new Map<string, string>()
  for (const turn of input.turns ?? []) {
    for (const part of turn.parts) {
      if (part.kind === 'tool') toolByCallId.set(part.callId, part.name)
    }
  }

  const hasPendingApproval = (input.pendingApprovals ?? []).length > 0
  const hasPendingClarification = (input.pendingClarifications ?? []).length > 0
  const executing = input.executing === true
  const turns = input.turns ?? []
  const nodes: ConversationNode[] = []

  if (input.historyGap !== null && input.historyGap !== undefined) {
    nodes.push({
      kind: 'history-gap',
      key: `history-gap:${String(input.historyGap.beforeSeq)}`,
      beforeSeq: input.historyGap.beforeSeq,
      ...(input.historyGap.hiddenCount === undefined ? {} : { hiddenCount: input.historyGap.hiddenCount }),
    })
  }

  const pushTailAdditions = (turnNumber: number | null, isLastTurn: boolean) => {
    // T-W6-01: a stamped structured result binds to its own turn, even when that turn is not the
    // tail; an unstamped result belongs to the tail only.
    for (const result of input.toolResults?.state === 'read' ? input.toolResults.results : []) {
      if (result.state !== 'read' || result.businessCard === undefined) continue
      if (result.turn === null) {
        if (!isLastTurn) continue
      } else if (result.turn !== turnNumber) continue
      nodes.push(...businessCardNodesOf(result, turnNumber))
    }
    if (!isLastTurn) return

    for (const card of input.artifacts ?? []) {
      nodes.push({
        kind: 'artifact',
        key: `a:${card.artifactId}`,
        turn: turnNumber,
        artifactRef: card.artifactId,
        title: card.name,
        artifactType: card.kind,
        state: card.state,
        bytes: card.bytes,
        summary: artifactSummaryText(card),
        techDetail: card.artifactId,
      })
    }

    if (input.parallelSubRuns !== null && input.parallelSubRuns !== undefined
      && input.parallelSubRuns.state === 'read' && input.parallelSubRuns.subRuns.length > 0) {
      nodes.push({
        kind: 'parallel-subruns',
        key: `subruns:${input.parallelSubRuns.parentSessionId || 'active'}`,
        turn: turnNumber,
        subRuns: input.parallelSubRuns,
        executing,
      })
    }

    if (input.deliveryAcceptance !== null && input.deliveryAcceptance !== undefined) {
      nodes.push({
        kind: 'delivery-acceptance',
        key: `accept:${input.deliveryAcceptance.matterRef ?? 'current'}`,
        turn: turnNumber,
        view: input.deliveryAcceptance,
      })
    }

    if (input.reviewReport !== null && input.reviewReport !== undefined) {
      nodes.push({
        kind: 'review-report',
        key: `review:${input.reviewReport.report.reportId}`,
        turn: turnNumber,
        view: input.reviewReport,
      })
    }

    if (shouldShowModelQueue(input.modelQueue)) {
      nodes.push({
        kind: 'model-queue',
        key: 'model-queue:current',
        turn: turnNumber,
        queue: input.modelQueue,
      })
    }

    if (input.commandResult !== null && input.commandResult !== undefined) {
      nodes.push({
        kind: 'command-result',
        key: `cmd:${input.commandResult.command}`,
        turn: turnNumber,
        command: input.commandResult.command,
        title: input.commandResult.title,
        body: input.commandResult.body,
        status: input.commandResult.status ?? 'info',
        ...(input.commandResult.techDetail === undefined ? {} : { techDetail: input.commandResult.techDetail }),
      })
    }

    if (input.diagnosticActions !== null && input.diagnosticActions !== undefined && input.diagnosticActions.length > 0) {
      nodes.push({
        kind: 'business-actions',
        key: `business-actions:${String(turnNumber ?? 'current')}`,
        turn: turnNumber,
        actions: input.diagnosticActions,
      })
    }

    if (input.commerceDiagnostics !== null && input.commerceDiagnostics !== undefined) {
      nodes.push({
        kind: 'commerce-diagnostics',
        key: `commerce-diagnostics:${String(turnNumber ?? 'current')}`,
        turn: turnNumber,
        diagnostics: input.commerceDiagnostics,
      })
    }

    if (input.marketInsights !== null && input.marketInsights !== undefined && input.marketInsights.length > 0) {
      nodes.push({
        kind: 'market-insights',
        key: `market-insights:${String(turnNumber ?? 'current')}`,
        turn: turnNumber,
        items: input.marketInsights,
      })
    }

    if (input.contentReview !== null && input.contentReview !== undefined) {
      nodes.push({
        kind: 'content-review',
        key: `content-review:${String(turnNumber ?? 'current')}:${input.contentReview.baselinePackageRevisionId}`,
        turn: turnNumber,
        report: input.contentReview,
      })
    }

    if (input.deterministicCalculator !== null && input.deterministicCalculator !== undefined) {
      nodes.push({
        kind: 'deterministic-calculator',
        key: `deterministic-calculator:${String(turnNumber ?? 'current')}`,
        turn: turnNumber,
        card: input.deterministicCalculator,
      })
    }

    // T-W6-01: a structured result with an unstamped turn is projected above, on the tail only.

    for (const receipt of input.approvalReceipts ?? []) {
      const pendingVerification = receipt.state === 'pending_verification' || (receipt.state === 'accepted' && receipt.verifyOnly === true)
      nodes.push({
        kind: 'receipt',
        key: `r:${receipt.requestId}`,
        turn: turnNumber,
        subject: 'approval',
        text: receipt.outcome === 'allowed-once' ? (pendingVerification ? '允许这一次 · 状态待核定' : '允许这一次 · 已执行')
          : receipt.outcome === 'rejected' ? '不允许 · 已记录'
            : receipt.outcome === 'withdrawn' ? '已撤回 · 等待项关闭'
              : receipt.verifyOnly ? '结果还没确认（动作：核对一下）' : '回执状态未知',
        at: receipt.submittedAt,
        requestId: receipt.requestId,
        ...(receipt.state === undefined ? {} : { receiptState: receipt.state }),
        ...(pendingVerification ? { pendingVerification: true } : {}),
        ...(receipt.revisionId === undefined ? {} : { revisionId: receipt.revisionId }),
        ...(receipt.withdrawable === undefined ? {} : { withdrawable: receipt.withdrawable }),
      })
    }
    for (const receipt of input.clarificationReceipts ?? []) {
      const text = receipt.state === 'unknown'
        ? '澄清结果未知（已记录，待核对，不自动重试）'
        : receipt.state === 'aborted'
          ? '澄清已中止'
          : receipt.acceptedCount > 0 ? '已回答 · 答案已随请求发送' : '澄清已处理'
      nodes.push({
        kind: 'receipt',
        key: `r:${receipt.requestId}`,
        turn: turnNumber,
        subject: 'clarification',
        text,
        at: receipt.submittedAt,
        requestId: receipt.requestId,
      })
    }
  }

  const buildTurnProcessStatusNode = (): Extract<ConversationNode, { kind: 'turn-status' }> | null => {
    const tp = input.turnProcess
    if (tp === undefined) return null
    const endKind = input.lastTurnEnd ?? null
    const activeWindow = endKind !== null || (executing && (tp.fileWrites.length > 0 || tp.iterations !== null))
    if (!activeWindow) return null
    const steps: StepItem[] = tp.fileWrites.map((item, idx) => {
      const diff = item.added !== null || item.removed !== null
        ? ` (+${String(item.added ?? 0)} -${String(item.removed ?? 0)})`
        : ''
      const dur = item.durationMs !== null ? ` · ${formatMs(item.durationMs)}` : ''
      return {
        callId: `tp:${String(idx)}:${item.name}:${item.file ?? ''}`,
        verb: toolVerb(item.name),
        target: item.file !== null ? toolTarget(item.name, item.file) : null,
        state: item.state,
        detailRef: `tp:${String(idx)}`,
        techDetail: `${item.name}${item.file !== null ? ` · ${item.file}` : ''}${diff}${dur}`,
        ...(item.hunks.length > 0 ? { hunks: item.hunks } : {}),
      }
    })
    const status: NodeStatus = hasPendingApproval
      ? { type: 'requires-action', reason: 'approval' }
      : hasPendingClarification
        ? { type: 'requires-action', reason: 'clarification' }
        : executing
          ? { type: 'running' }
          : endKind === 'error'
            ? { type: 'incomplete', reason: 'error' }
            : (endKind === 'aborted' || endKind === 'stopped' || endKind === 'cancelled' || endKind === 'blocked' || endKind === 'skipped')
              ? { type: 'incomplete', reason: 'stopped' }
              : endKind !== null
                ? { type: 'complete' }
                : { type: 'incomplete', reason: 'unknown' }
    const stats: TurnStats = {
      durationMs: tp.durationMs,
      sourcesRead: null,
      artifactsMade: input.artifacts !== undefined && input.artifacts.length > 0 ? input.artifacts.length : null,
      stepCount: tp.iterations,
    }
    const baseHeadline = headlineOf(status, steps, stats, endKind)
    const headline = status.type === 'complete' && stats.stepCount !== null
      ? `${baseHeadline} · ${String(stats.stepCount)} 步`
      : baseHeadline
    return {
      kind: 'turn-status',
      key: `turn-status:tp:${String(tp.turn ?? 'null')}`,
      turn: tp.turn,
      status,
      headline,
      stats,
      steps,
    }
  }

  const pushUncoveredUserRow = (flatIdx: number, bucket: 'before' | 'after') => {
    const msg = input.messages?.[flatIdx]
    if (msg === undefined || msg.role !== 'user') return
    const ref = input.messageEditableRefs?.[flatIdx] ?? null
    nodes.push({
      kind: 'user',
      key: ref !== null ? `u:${ref}` : `u:uncovered:${bucket}:${String(flatIdx)}`,
      requestId: ref,
      text: msg.text,
      attachments: [],
      version: null,
      flatIndex: flatIdx,
    })
  }

  const uncovered = turns.length > 0 && (input.messages?.length ?? 0) > 0
    ? uncoveredUserRowSplit(input.messages!, input.messageEditableRefs, input.coverageTurns ?? turns)
    : { before: [] as readonly number[], after: [] as readonly number[] }

  for (const idx of uncovered.before) pushUncoveredUserRow(idx, 'before')

  for (let turnIndex = 0; turnIndex < turns.length; turnIndex += 1) {
    const turn = turns[turnIndex]!
    const isLastTurn = turnIndex === turns.length - 1
    for (const part of turn.parts) {
      if (part.kind !== 'user') continue
      nodes.push({
        kind: 'user',
        key: part.requestId === null ? `u:null:${String(part.seq)}` : `u:${part.requestId}`,
        requestId: part.requestId,
        text: part.text,
        attachments: part.files,
        version: null,
      })
    }

    const steps = stepsOf(turn)
    const reasoning = reasoningOf(turn)
    const status = turnStatusOf(turn, executing, hasPendingApproval, hasPendingClarification, isLastTurn)
    const stats = statsOf(turn, steps, toolByCallId, isLastTurn && input.artifacts !== undefined ? input.artifacts.length : null)
    nodes.push({
      kind: 'turn-status',
      key: `turn-status:${String(turn.runSeq)}:${String(turn.turn ?? 'null')}`,
      turn: turn.turn,
      status,
      headline: headlineOf(status, steps, stats, turn.endKind),
      stats,
      steps,
      ...(reasoning.length === 0 ? {} : { reasoning }),
    })

    let textPartOrdinal = 0
    for (const part of turn.parts) {
      if (part.kind !== 'text') continue
      nodes.push({
        kind: 'answer',
        key: `answer:${String(turn.runSeq)}:${String(turn.turn ?? 'null')}:${String(textPartOrdinal)}`,
        turn: turn.turn,
        markdown: part.text,
        // C2: streaming is a display state only — the poll result replaces it at turn end.
        streaming: turn.endKind === null,
        reasoning: null,
        ...(isLastTurn && input.mgtAdvisor !== undefined ? { mgtAdvisor: input.mgtAdvisor } : {}),
        ...(isLastTurn && input.localTokenWarning !== undefined ? { localTokenWarning: input.localTokenWarning } : {}),
      })
      textPartOrdinal += 1
    }

    if (isLastTurn) {
      for (const idx of uncovered.after) pushUncoveredUserRow(idx, 'after')
    }
    pushTailAdditions(turn.turn, isLastTurn)

    if (status.type === 'incomplete' && status.reason === 'error') {
      const actions: FailureAction[] = input.failureActions !== undefined
        ? [...input.failureActions]
        : (() => {
            const base: FailureAction[] = ['open-settings']
            // C4: retry only when the wire carried it; C3: unknown adds verify and only verify.
            if (input.replyActions?.includes('retry') === true) base.unshift('retry')
            return base
          })()
      const detail = turn.endError?.message ?? input.replyError?.message ?? input.failureTechDetail
      nodes.push({
        kind: 'failure',
        key: `failure:${String(turn.runSeq)}:${String(turn.turn ?? 'null')}`,
        turn: turn.turn,
        copy: input.failureCopy ?? { ...FAILURE_FALLBACK },
        actions,
        ...(detail === undefined || detail === null || detail === '' ? {} : { techDetail: detail }),
      })
    }
  }

  if (turns.length === 0) {
    const flatMessages = input.messages ?? []
    const lastAssistantIdx = (() => {
      for (let idx = flatMessages.length - 1; idx >= 0; idx -= 1) {
        if (flatMessages[idx]?.role === 'assistant') return idx
      }
      return -1
    })()
    const tpNode = buildTurnProcessStatusNode()
    let tpInserted = false
    flatMessages.forEach((msg, idx) => {
      if (msg.role === 'user') {
        const ref = input.messageEditableRefs?.[idx] ?? null
        nodes.push({
          kind: 'user',
          key: ref !== null ? `u:${ref}` : `u:flat:${String(idx)}`,
          requestId: ref,
          text: msg.text,
          attachments: [],
          version: null,
          flatIndex: idx,
        })
      } else {
        if (tpNode !== null && !tpInserted && idx === lastAssistantIdx) {
          nodes.push(tpNode)
          tpInserted = true
        }
        const isLastAns = idx === lastAssistantIdx
        nodes.push({
          kind: 'answer',
          key: `answer:flat:${String(idx)}`,
          turn: null,
          markdown: msg.text,
          streaming: false,
          reasoning: null,
          flatIndex: idx,
          ...(isLastAns && input.mgtAdvisor !== undefined ? { mgtAdvisor: input.mgtAdvisor } : {}),
          ...(isLastAns && input.localTokenWarning !== undefined ? { localTokenWarning: input.localTokenWarning } : {}),
        })
      }
    })
    if (tpNode !== null && !tpInserted) {
      nodes.push(tpNode)
    }
    pushTailAdditions(input.turnProcess?.turn ?? null, true)
    if (input.lastTurnEnd === 'error') {
      const actions: FailureAction[] = input.failureActions !== undefined
        ? [...input.failureActions]
        : (() => {
            const base: FailureAction[] = ['open-settings']
            if (input.replyActions?.includes('retry') === true) base.unshift('retry')
            return base
          })()
      const detail = input.replyError?.message ?? input.failureTechDetail
      nodes.push({
        kind: 'failure',
        key: 'failure:flat:current',
        turn: input.turnProcess?.turn ?? null,
        copy: input.failureCopy ?? { ...FAILURE_FALLBACK },
        actions,
        ...(detail === undefined || detail === null || detail === '' ? {} : { techDetail: detail }),
      })
    }
  }

  if (input.suggestions !== undefined && input.suggestions.length > 0) {
    const lastTurn = turns[turns.length - 1]
    if (lastTurn !== undefined && lastTurn.turn !== null) {
      nodes.push({
        kind: 'suggestions',
        key: `suggestions:${String(lastTurn.turn)}`,
        turn: lastTurn.turn,
        items: [...input.suggestions],
      })
    }
  }

  return nodes
}
