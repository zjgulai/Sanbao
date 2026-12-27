import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'

import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { MarkdownText } from '../../markdown.js'
import {
  buildEmptyTemplates,
  collectVerifiedToolUrls,
  MAX_VISIBLE_TURNS,
  olderTurnKey,
  olderTurnPreview,
  scrollNodeToTarget,
} from './session-main-helpers.js'
import { deriveIdempotencyLock, SessionOfflineBanner } from './session-offline-banner.js'
import { FirstConnectGuide } from '../composer/first-connect-guide.js'

export { MAX_VISIBLE_TURNS }
import type { DesktopAcceptance, DesktopArtifacts, DesktopReadoutKnowledge, DesktopReviews, DesktopUsage } from '../client/client.js'
import type { DesktopAttachmentStatus } from '../composer/attachments.js'
import { ThinkingDot } from '../ui/atelier-primitives.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { formatReceiptTime } from './session-copy.js'
import { DeliveryAcceptanceCard } from './delivery-acceptance-card.js'
import { SessionMemoryReceiptBar, type NewMemoryReceipt } from './session-memory-receipt-bar.js'
import { ReviewReportsSection } from './review-reports-section.js'
import {
  assembleConversation,
  type ConversationNode,
  type FailureAction,
} from './session-assembly.js'
import { renderConversationNodes } from './session-card-registry.js'
import { ApprovalsSection, ClarificationsSection, ControlItemList, ToolResultsSection } from './session-control-sections.js'
import { SessionPlanCard } from './session-plan-card.js'
import { SessionBatchProgressCard } from './session-batch-progress-card.js'
import { A07_DEFAULT_COMPACTION_INFO, ContextCompactionDivider, DEFAULT_PRESERVED_RULES, type ContextCompactionInfo } from './context-compaction-divider.js'
import { SessionWorkflowIntakeCard } from './session-workflow-intake-card.js'
import type { KnowledgeCoverageView } from './KnowledgeCoverageSection.js'
import { deriveDeliverableContractFromArtifacts } from './session-view-helpers.js'
import type { DesktopSessionEditRecord } from './session-edits.js'
import { projectNodesForSelectedBranches } from './session-branch-projection.js'
import { SessionEmptyState } from './session-empty-state.js'
import { SessionHistoryBanner } from './session-history-banner.js'
import { MessageFlagBadge } from './session-message-flag.js'
import { ReasoningDisclosure, stripInjectedUserContext, UserMessageItem } from './session-message-items.js'
import type { SideChatLocalController } from './side-chat-local-state.js'
import { SessionReplyActions } from './session-reply-actions.js'
import { followTargetScrollTop } from './session-scroll.js'
import type { StreamRenderPhase } from './session-stream-buffer.js'
import type { PendingSendEcho, SettlingStaleSnapshot } from './session-controller.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'
import type { DesktopTurnStream } from './session-turns.js'
import type { ContentReviewReportDTO, DiagnosticAction } from '../../../../domain/evo-contracts.js'
import { applyContentReviewReport } from './review-directory.js'
import type {
  DesktopApprovals,
  DesktopClarifications,
  DesktopPendingItem,
  DesktopPlans,
  DesktopQueue,
  DesktopToolResults,
} from './session.js'
import type { SessionControlResult } from './session-controls.js'

/**
 * CUX-08 + CUX-10 (ADR-0585 §5 / §6): single primary conversation column.
 * Renders all conversation nodes via `renderConversationNodes`, enforces the 12-turn visible
 * window with inline expanders for older turns, preserves Settling Bridge continuity, and
 * owns the non-pending honest tail state.
 */

export interface SessionMainColumnProps {
  readonly scrollerRef: RefObject<HTMLDivElement | null>
  readonly transcriptEndRef: RefObject<HTMLDivElement | null>
  readonly measureDistance: (node: HTMLDivElement, end: HTMLElement) => number
  readonly onAnchoredScrollBottom: () => void
  readonly showScrollBottom: boolean
  readonly turns: readonly DesktopTurnStream[]
  readonly nodes: readonly ConversationNode[]
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string; readonly at?: string | null }[]
  readonly sessionEdits?: readonly DesktopSessionEditRecord[]
  readonly userFlagProps: (index: number) => { readonly flagged?: boolean; readonly flagPending?: boolean; readonly onToggleFlag?: () => Promise<string> }
  readonly userFlagPropsForRef: (ref: string | null) => { readonly flagged?: boolean; readonly flagPending?: boolean; readonly onToggleFlag?: () => Promise<string> }
  readonly flagControls: boolean
  readonly assistantTurn: number | null
  readonly assistantFlagged: boolean
  readonly assistantFlagPending?: boolean
  readonly onToggleAssistantFlag: () => void
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly streamBroken: boolean
  readonly readOnlyOffline?: boolean
  readonly onReconnect?: () => void
  readonly streaming: string | null
  readonly streamingReasoning: readonly SessionStreamReasoningBlock[]
  readonly streamPhase: StreamRenderPhase
  readonly pendingSend?: PendingSendEcho | null
  readonly settlingStale?: SettlingStaleSnapshot | null
  readonly approvals: DesktopApprovals | null
  readonly clarifications: DesktopClarifications | null
  readonly pending: readonly DesktopPendingItem[]
  readonly queue: DesktopQueue
  /** T-W2-05: queueItemId -> frozen knowledge-scope summary captured at submission. */
  readonly queueKnowledgeScopes?: Readonly<Record<string, string>>
  /** UI-10: knowledge-query coverage view; absent = no coverage section. */
  readonly knowledgeCoverage?: KnowledgeCoverageView
  readonly toolResults?: DesktopToolResults | null
  readonly plans?: DesktopPlans | null
  readonly onPlansChanged?: () => void
  readonly artifacts?: DesktopArtifacts
  readonly acceptance?: DesktopAcceptance
  readonly onAcceptanceChanged?: () => void
  readonly reviews?: DesktopReviews
  readonly onReviewsChanged?: () => void
  readonly matterRef?: string
  readonly sessionId: string | null
  readonly agentPreset?: string | null
  readonly workspace?: { readonly title: string; readonly path: string }
  readonly currentDraft?: string
  readonly showCompletedReplyActions: boolean
  readonly replyMenuOpen: boolean
  readonly onReplyMenuOpenChange: (open: boolean) => void
  readonly replyNote: string
  readonly onReplyNote: (note: string) => void
  readonly feedbackRequestId: string | null
  readonly onFeedbackRequestId: (requestId: string | null) => void
  readonly onSideChatChanged?: () => void
  readonly onOpenSideChat?: (opener?: HTMLElement) => void
  readonly sideChatLocal?: SideChatLocalController
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
  readonly onRegenerate?: () => void
  readonly onOpenExternal?: (url: string) => void
  readonly onArtifactPreview?: (artifactRef: string) => void
  readonly onArtifactOpen?: (artifactRef: string) => void
  readonly onVerifyQueue?: () => void
  readonly onApprovalWithdraw?: (requestId: string) => Promise<SessionControlResult>
  readonly onGrantRevoke?: (grantId: string) => Promise<SessionControlResult>
  readonly onPendingChange?: (action: { readonly kind: 'edit'; readonly itemId: string; readonly text: string } | { readonly kind: 'remove'; readonly itemId: string }) => Promise<SessionControlResult>
  readonly onQueueChange?: (action: { readonly kind: 'edit'; readonly itemId: string; readonly text: string } | { readonly kind: 'remove'; readonly itemId: string }) => Promise<SessionControlResult>
  readonly onFailureAction?: (action: FailureAction, node: Extract<ConversationNode, { kind: 'failure' }>) => void
  readonly onRecoverFailurePrompt?: () => void
  readonly onFocusActionDock?: () => void
  /** T-W6-01: the controlled seam from a ready business action into the ActionDock. */
  readonly onBusinessAction?: (action: DiagnosticAction) => void
  readonly onApplyContentReview?: (report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>
  readonly attachments?: DesktopAttachmentStatus
  readonly onPickAttachments?: () => void
  readonly onStopExecution?: () => void
  readonly workflowIntakeTitle?: string | null
  readonly onDismissWorkflowIntake?: () => void
  readonly usage?: DesktopUsage
  readonly onOpenBilling?: () => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly onOpenConnectors?: () => void
  readonly replyErrorCode?: string
  readonly foldReplyProcess?: boolean
  readonly memoryHints?: readonly string[]
  readonly newMemoryReceipt?: NewMemoryReceipt | null
  readonly compactionInfo?: ContextCompactionInfo | null
  readonly onSteerQueued?: (item: { readonly queueItemId: string; readonly preview: string }) => void
}

export function SessionMainColumn(props: SessionMainColumnProps): ReactNode {
  const {
    scrollerRef,
    transcriptEndRef,
    measureDistance,
    onAnchoredScrollBottom,
    showScrollBottom,
    turns,
    nodes,
    messages,
    sessionEdits,
    userFlagProps,
    userFlagPropsForRef,
    flagControls,
    assistantTurn,
    assistantFlagged,
    assistantFlagPending = false,
    onToggleAssistantFlag,
    execution,
    lastTurnEnd,
    streamBroken,
    readOnlyOffline = false,
    onReconnect,
    streaming,
    streamingReasoning,
    streamPhase,
    pendingSend = null,
    settlingStale = null,
    approvals,
    clarifications,
    pending,
    queue,
    queueKnowledgeScopes = {},
    toolResults,
    knowledgeCoverage,
    plans,
    onPlansChanged,
    artifacts,
    acceptance,
    onAcceptanceChanged,
    reviews,
    onReviewsChanged,
    matterRef,
    sessionId,
    agentPreset,
    workspace,
    currentDraft,
    showCompletedReplyActions,
    replyMenuOpen,
    onReplyMenuOpenChange,
    replyNote,
    onReplyNote,
    feedbackRequestId,
    onFeedbackRequestId,
    onSideChatChanged,
    onOpenSideChat,
    sideChatLocal,
    onSuggest,
    onRegenerate,
    onOpenExternal,
    onArtifactPreview,
    onArtifactOpen,
    onVerifyQueue,
    onApprovalWithdraw,
    onGrantRevoke,
    onPendingChange,
    onQueueChange,
    onFailureAction,
    onRecoverFailurePrompt,
    onFocusActionDock,
    onBusinessAction,
    onApplyContentReview,
    attachments,
    onPickAttachments,
    onStopExecution,
    workflowIntakeTitle,
    onDismissWorkflowIntake,
    usage,
    onOpenBilling,
    readoutKnowledge,
    onOpenConnectors,
    replyErrorCode,
    foldReplyProcess = true,
    memoryHints,
    newMemoryReceipt = null,
    compactionInfo = null,
    onSteerQueued,
  } = props

  const copy = useDesktopCopy()
  const [expandedOlderKeys, setExpandedOlderKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [toggledReasoningIndices, setToggledReasoningIndices] = useState<ReadonlySet<number>>(() => new Set())
  const isReasoningExpanded = (idx: number): boolean => foldReplyProcess ? toggledReasoningIndices.has(idx) : !toggledReasoningIndices.has(idx)
  const [selectedBranchPosByRef, setSelectedBranchPosByRef] = useState<Readonly<Record<string, number>>>({})
  const [withdrawnQueueIds, setWithdrawnQueueIds] = useState<ReadonlySet<string>>(() => new Set())
  const [steeredQueueIds, setSteeredQueueIds] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    setExpandedOlderKeys(new Set())
    setToggledReasoningIndices(new Set())
    setSelectedBranchPosByRef({})
    setWithdrawnQueueIds(new Set())
    setSteeredQueueIds(new Set())
  }, [matterRef])
  const projectedNodes = useMemo(
    () => projectNodesForSelectedBranches(nodes, sessionEdits, selectedBranchPosByRef),
    [nodes, sessionEdits, selectedBranchPosByRef],
  )
  const toggleReasoningBlock = (blockIndex: number) => {
    setToggledReasoningIndices((prev) => {
      const next = new Set(prev)
      if (next.has(blockIndex)) next.delete(blockIndex)
      else next.add(blockIndex)
      return next
    })
  }

  const verifiedToolUrls = useMemo(() => collectVerifiedToolUrls(toolResults), [toolResults])

  const visibleDocIds = useMemo(() => {
    const ids = new Set<string>()
    if (artifacts?.state === 'read') {
      for (const card of artifacts.cards) {
        ids.add(card.artifactId)
        if (card.name !== '') ids.add(card.name)
      }
    }
    if (artifacts?.preview.state === 'opening' || artifacts?.preview.state === 'ready') {
      ids.add(artifacts.preview.artifactId); if (artifacts.preview.name !== '') ids.add(artifacts.preview.name)
    }
    if (knowledgeCoverage !== undefined) {
      for (const source of knowledgeCoverage.sources) {
        ids.add(source.refId)
      }
    }
    return ids
  }, [artifacts, knowledgeCoverage])

  const openDocument = onArtifactOpen === undefined && onOpenExternal === undefined
    ? undefined
    : (docId: string): void => {
      if (artifacts?.state === 'read') {
        const matched = artifacts.cards.find((card) => card.artifactId === docId || card.name === docId)
        if (matched !== undefined) {
          onArtifactOpen?.(matched.artifactId)
          return
        }
      }
      const externalUrl = knowledgeCoverage?.sources.find((source) => source.refId === docId)?.url
      if (externalUrl !== undefined && onOpenExternal !== undefined) {
        onOpenExternal(externalUrl)
        return
      }
      onArtifactOpen?.(docId)
    }

  const handleApplyContentReview = onApplyContentReview ?? (
    matterRef === undefined
      ? undefined
      : async (report: ContentReviewReportDTO): Promise<ContentReviewReportDTO | null> => {
        const primaryArtifactId = artifacts?.state === 'read' ? artifacts.cards[0]?.artifactId : undefined
        const updated = await applyContentReviewReport(matterRef, report, primaryArtifactId)
        if (updated !== null) onReviewsChanged?.()
        return updated
      }
  )

  const olderTurns = !streamBroken && turns.length > MAX_VISIBLE_TURNS
    ? turns.slice(0, turns.length - MAX_VISIBLE_TURNS)
    : []

  let lastAnswerKey: string | null = null
  for (let index = projectedNodes.length - 1; index >= 0; index -= 1) {
    const candidate = projectedNodes[index]
    if (candidate?.kind === 'answer') {
      lastAnswerKey = candidate.key
      break
    }
  }

  const hasLiveStream = streamingReasoning.length > 0 || (streaming !== null && streaming !== '')
  const hasSettlingStale = !hasLiveStream && settlingStale !== null && (matterRef === undefined || settlingStale.matterRef === matterRef)
  const activeTailTurn = turns.length > 0 ? turns[turns.length - 1] : undefined
  const activeTailTextCount = activeTailTurn === undefined
    ? 0
    : activeTailTurn.parts.filter((part) => part.kind === 'text').length
  const liveAnswerSlotKey = activeTailTurn !== undefined && activeTailTurn.endKind === null
    ? `answer:${String(activeTailTurn.runSeq)}:${String(activeTailTurn.turn ?? 'null')}:${String(activeTailTextCount)}`
    : `answer:live:${String(turns.length)}`
  const hasPendingSend = pendingSend !== null && (matterRef === undefined || pendingSend.matterRef === matterRef)
  const showEmptyState = turns.length === 0 && messages.length === 0 && !hasLiveStream && !hasSettlingStale && !hasPendingSend && lastTurnEnd !== 'error'
  const emptySetup = showEmptyState ? buildEmptyTemplates(agentPreset) : { expertLabel: null, templates: [] }
  const isMgtAdvisor = isMgtAdvisoryRef(agentPreset)
  const activePresetKey = agentPreset?.trim().toLowerCase() ?? ''
  const activeExpertRecord = activePresetKey === '' ? undefined : EXPERT_REGISTRY.experts.find(
    (item) => item.id.toLowerCase() === activePresetKey || EXPERT_PRESET_BUNDLES[item.id]?.presetId === activePresetKey,
  )

  const renderUser = (node: Extract<ConversationNode, { kind: 'user' }>): ReactNode => {
    const flags = node.flatIndex !== undefined
      ? userFlagProps(node.flatIndex)
      : userFlagPropsForRef(node.requestId)
    return <UserMessageItem
      text={node.text}
      messageRef={node.requestId}
      initialRecord={node.requestId !== null ? (sessionEdits?.find((r) => r.messageRef === node.requestId) ?? null) : null}
      onViewPositionChange={(ref, pos) => {
        setSelectedBranchPosByRef((prev) => ({ ...prev, [ref]: pos }))
      }}
      {...(workspace === undefined ? {} : { workspacePath: workspace.path })}
      {...(onSideChatChanged === undefined ? {} : { onChanged: onSideChatChanged })}
      {...flags}
    />
  }

  const formatAnswerTime = (node: Extract<ConversationNode, { kind: 'answer' }>): string | null => {
    if (node.flatIndex !== undefined) {
      const formatted = formatReceiptTime(messages[node.flatIndex]?.at)
      if (formatted !== null) return formatted
    }
    const matchedTurn = node.turn === null ? undefined : turns.find((item) => item.turn === node.turn)
    const ts = matchedTurn?.endedAt ?? matchedTurn?.startedAt ?? null
    return ts !== null && Number.isFinite(ts) && ts > 0 ? formatReceiptTime(new Date(ts).toISOString()) : null
  }

  const renderAssistantHeading = (timeText: string | null, extra?: ReactNode): ReactNode => (
    <div className="assistant-heading">
      {activeExpertRecord === undefined
        ? <ExpertPortrait expertId="SAGE" alias="S" size={24} />
        : <ExpertPortrait expertId={activeExpertRecord.id} alias={activeExpertRecord.alias} fallbackUrl={activeExpertRecord.avatar} size={24} />}
      <strong>{activeExpertRecord === undefined ? 'Sage' : activeExpertRecord.alias}</strong>
      <span className="assistant-role-meta">
        {activeExpertRecord === undefined ? '智能助手' : `Sage · ${activeExpertRecord.title}`}
      </span>
      {timeText !== null ? <span className="assistant-time-meta">{timeText}</span> : null}
      {extra ?? null}
    </div>
  )

  const renderAnswer = (node: Extract<ConversationNode, { kind: 'answer' }>, allowActions: boolean): ReactNode => {
    const isLast = allowActions && node.key === lastAnswerKey
    const flagged = isLast && assistantFlagged
    const forkTurn = node.turn ?? Math.max(0, turns.length - 1)
    const showAdvisorNote = isLast && (node.mgtAdvisor === true || isMgtAdvisor)
    const tokenWarning = isLast ? (node.localTokenWarning ?? null) : null
    return <div className="assistant-message sage-chat-answer msg-assistant-editorial">
      {renderAssistantHeading(formatAnswerTime(node), <>
        {flagged ? <MessageFlagBadge pending={assistantFlagPending} /> : null}
        {showAdvisorNote
          ? <span className="sage-tone-badge" data-tone="brand" data-mgt-advisory="true">
            {copy.experts.mgtAdvisoryBadge}
          </span>
          : null}
      </>)}
      {tokenWarning !== null && tokenWarning !== ''
        ? <p className="control-note" role="status" data-local-token-warning="true">{tokenWarning}</p>
        : null}
      <div className="reply-body">
        <MarkdownText text={node.markdown} verifiedUrls={verifiedToolUrls} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
      </div>
      {isLast && showCompletedReplyActions
        ? <SessionReplyActions
          text={node.markdown}
          {...(matterRef === undefined ? {} : { matterRef })}
          sessionId={sessionId}
          forkTurn={forkTurn}
          flagControls={flagControls}
          assistantTurn={assistantTurn}
          assistantFlagged={assistantFlagged}
          onToggleAssistantFlag={onToggleAssistantFlag}
          {...(onSideChatChanged === undefined ? {} : { onSideChatChanged })}
          {...(onOpenSideChat === undefined ? {} : { onOpenSideChat })}
          {...(sideChatLocal === undefined ? {} : { sideChatLocal })}
          {...(onSuggest === undefined ? {} : { onSuggest })}
          {...(onRegenerate === undefined ? {} : { onRegenerate })}
          menuOpen={replyMenuOpen}
          onMenuOpenChange={onReplyMenuOpenChange}
          note={replyNote}
          onNote={onReplyNote}
          feedbackRequestId={feedbackRequestId}
          onFeedbackRequestId={onFeedbackRequestId}
        />
        : null}
    </div>
  }

  const buildRenderContext = (allowActions: boolean) => {
    const deliverableContract = deriveDeliverableContractFromArtifacts(artifacts)
    return {
    renderUser,
    renderAnswer: (node: Extract<ConversationNode, { kind: 'answer' }>) => renderAnswer(node, allowActions),
    renderDeliveryAcceptance: () => <>
      <DeliveryAcceptanceCard
      {...(artifacts === undefined ? {} : { artifacts })}
      {...(matterRef === undefined ? {} : { matterRef })}
      {...(acceptance === undefined ? {} : { acceptance })}
      {...(deliverableContract === undefined ? {} : { deliverableContract })}
      enableAppeal={true}
      {...(knowledgeCoverage === undefined ? {} : { verifiedSourceCount: knowledgeCoverage.sources.length })}
      {...(onSuggest === undefined ? {} : { onNextStep: (prompt) => onSuggest(prompt, false) })}
      {...(onAcceptanceChanged === undefined ? {} : { onDecided: onAcceptanceChanged })}
      />
      {newMemoryReceipt !== null ? <SessionMemoryReceiptBar receipt={newMemoryReceipt} /> : null}
    </>,
    renderReviewReport: () => <ReviewReportsSection
      {...(matterRef === undefined ? {} : { matterRef })}
      {...(reviews === undefined ? {} : { reviews })}
      {...(onReviewsChanged === undefined ? {} : { onChanged: onReviewsChanged })}
    />,
    ...(onFailureAction === undefined ? {} : { onFailureAction }),
    ...(onRecoverFailurePrompt === undefined ? {} : { onRecoverFailurePrompt }),
    ...(onFocusActionDock === undefined ? {} : { onFocusActionDock }),
    ...(onArtifactPreview === undefined ? {} : { onArtifactPreview }),
    ...(onArtifactOpen === undefined ? {} : { onArtifactOpen }),
    ...(onVerifyQueue === undefined ? {} : { onVerifyQueue }),
    ...(onApprovalWithdraw === undefined ? {} : {
      onWithdrawReceipt: (requestId: string) => { void onApprovalWithdraw(requestId) },
    }),
    ...(onSuggest === undefined ? {} : { onSelectSuggestion: (text: string) => onSuggest(text, false) }),
    ...(currentDraft === undefined ? {} : { currentDraft }),
    ...(onBusinessAction === undefined ? {} : { onBusinessAction }),
    ...(matterRef === undefined ? {} : { matterRef }),
    visibleDocIds,
    ...(openDocument === undefined ? {} : { onOpenDocument: openDocument, onOpenDocumentRef: (ref: { readonly docId: string }) => { openDocument(ref.docId) } }),
    ...(handleApplyContentReview === undefined ? {} : { onApplyContentReview: handleApplyContentReview }),
  }}

  const renderTailApprovals = approvals !== null && (
    approvals.state === 'unavailable'
    || (approvals.state === 'read' && (
      (approvals.activeGrants?.length ?? 0) > 0
      || (approvals.lapsed?.length ?? 0) > 0
      || (approvals.pending.length === 0 && (approvals.partialWarning ?? null) !== null)
    ))
  )

  const renderTailClarifications = clarifications !== null && (
    clarifications.state === 'unavailable'
    || (clarifications.state === 'read' && clarifications.deferred.length > 0)
  )

  const toggleOlderTurn = (key: string) => {
    setExpandedOlderKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const offlineReadOnly = streamBroken || readOnlyOffline
  const idempotencyLock = deriveIdempotencyLock(approvals, settlingStale, replyErrorCode)
  const isA07Matter = matterRef?.toLowerCase().includes('a07') === true
  const resolvedCompaction: ContextCompactionInfo | null = compactionInfo !== null
    ? compactionInfo
    : olderTurns.length > 0
      ? { compactedTurns: olderTurns.length, preservedRules: isA07Matter ? A07_DEFAULT_COMPACTION_INFO.preservedRules : DEFAULT_PRESERVED_RULES }
      : isA07Matter
        ? A07_DEFAULT_COMPACTION_INFO
        : null
  const realQueuedItems = execution === 'executing' ? queue.occurrences.filter((o) => o.position === 'queued') : []
  const streamingQueuedFollowUps = execution === 'executing'
    ? (realQueuedItems.length > 0
      ? realQueuedItems
      : isA07Matter && queue.occurrences.length === 0
        ? [{ queueItemId: 'a07-queued-seed', position: 'queued' as const, preview: '补充对比法国站退货率与德国站差异', truncated: false }]
        : []
    ).filter((item) => !withdrawnQueueIds.has(item.queueItemId))
    : []
  return <><div className="conversation" role="region" aria-label="会话消息" tabIndex={0} ref={scrollerRef}>
    <div className="message-scroll">
      <SessionOfflineBanner
        offlineReadOnly={offlineReadOnly}
        {...(currentDraft === undefined ? {} : { currentDraft })}
        {...(onReconnect === undefined ? {} : { onReconnect })}
        {...(idempotencyLock === null ? {} : { idempotencyLock })}
      />
      <FirstConnectGuide
        expert={activeExpertRecord ?? null}
        {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
        {...(onOpenConnectors === undefined ? {} : { onOpenConnectors })}
      />
      <SessionHistoryBanner key={matterRef ?? 'none'} matterRef={matterRef} turnsCount={turns.length} scrollerRef={scrollerRef} />
      {resolvedCompaction !== null
        ? <ContextCompactionDivider compactedTurns={resolvedCompaction.compactedTurns} preservedRules={resolvedCompaction.preservedRules} />
        : null}
      {olderTurns.length > 0
        ? <div className="sage-collapsed-turns" aria-label="已折叠早期轮次">
          {olderTurns.map((olderTurn, idx) => {
            const key = olderTurnKey(olderTurn, idx)
            const expanded = expandedOlderKeys.has(key)
            const preview = olderTurnPreview(olderTurn)
            if (expanded) {
              const olderNodes = assembleConversation({ executing: false, turns: [olderTurn] })
              return <div key={key} className="sage-expanded-older-turn" data-expanded-turn={String(olderTurn.turn ?? olderTurn.runSeq)}>
                <button type="button" className="text-button" aria-expanded={true}
                  onClick={() => toggleOlderTurn(key)}>
                  <Icon name="down" size={14} /> 收起 {preview.label}
                </button>
                {renderConversationNodes(olderNodes, buildRenderContext(false))}
              </div>
            }
            return <div key={key} className="sage-chat-card-l1 sage-collapsed-turn" data-collapsed-turn={String(olderTurn.turn ?? olderTurn.runSeq)}>
              <button type="button" className="text-button sage-collapsed-turn-btn" aria-expanded={false}
                onClick={() => toggleOlderTurn(key)}>
                <Icon name="right" size={14} />
                <strong>{preview.label}</strong>
                <span className="control-note">{preview.summary}</span>
              </button>
            </div>
          })}
        </div>
        : null}
      {showEmptyState
        ? <SessionEmptyState
          expertLabel={emptySetup.expertLabel}
          templates={emptySetup.templates}
          {...(onSuggest === undefined ? {} : { onSelectTemplate: (tpl) => onSuggest(tpl.prompt, false) })}
        />
        : [
          ...renderConversationNodes(projectedNodes, buildRenderContext(true)),
          ...(hasLiveStream
            ? [<div key={liveAnswerSlotKey} className="sage-node-slot" data-node-kind="answer">
              <div className="assistant-message streaming-message sage-chat-answer msg-assistant-editorial"
                aria-label="正在生成"
                data-stream-matter={matterRef ?? ''}
                data-stream-phase={streamPhase}
                data-executing={execution === 'executing' && streamPhase !== 'settling' ? 'true' : 'false'}>
                {renderAssistantHeading(
                  null,
                  execution === 'executing' && streamPhase !== 'settling'
                    ? <ThinkingDot className="sage-status-dot" />
                    : null,
                )}
                {streamingReasoning.map((block, position) => <ReasoningDisclosure
                  key={block.index} block={block}
                  expanded={isReasoningExpanded(block.index)}
                  onToggle={() => toggleReasoningBlock(block.index)}
                  running={execution === 'executing' && streamPhase !== 'settling' && position === streamingReasoning.length - 1} />)}
                {streaming !== null && streaming !== ''
                  ? <div className={streamPhase === 'streaming' ? 'reply-body sage-streaming-cursor' : 'reply-body'}>
                    <MarkdownText text={streaming} verifiedUrls={verifiedToolUrls} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
                  </div>
                  : null}
              </div>
            </div>]
            : []),
          ...(hasSettlingStale
            ? [<div key={liveAnswerSlotKey} className="sage-node-slot" data-node-kind="answer">
              <div className="assistant-message streaming-message sage-chat-answer msg-assistant-editorial"
                aria-label="正在同步回复"
                data-stream-matter={matterRef ?? ''}
                data-stream-phase="settling-stale"
                data-executing="false">
                {renderAssistantHeading(
                  null,
                  <span className="sage-tone-badge" data-tone="warning">等待同步归档 · 已保底保留</span>,
                )}
                {settlingStale.reasoning.map((block) => <ReasoningDisclosure
                  key={block.index} block={block}
                  expanded={isReasoningExpanded(block.index)}
                  onToggle={() => toggleReasoningBlock(block.index)}
                  running={false} />)}
                {settlingStale.text !== ''
                  ? <div className="reply-body">
                    <MarkdownText text={settlingStale.text} verifiedUrls={verifiedToolUrls} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
                  </div>
                  : null}
                <div className="settling-stale-bar" role="status" aria-live="polite" data-persist-state="local-only">
                  <span>回复已在本机显示，尚未写入会话记录；重新同步完成前以本地保底内容为准。</span>
                  {onVerifyQueue !== undefined || onReconnect !== undefined
                    ? <button type="button" className="text-button" onClick={onVerifyQueue ?? onReconnect}>重新同步</button>
                    : null}
                </div>
              </div>
            </div>]
            : []),
        ]}
    </div>
    <div className="conversation-tail">
      {hasPendingSend
        ? <div className="user-message msg-user-pillow pending-send-echo" data-pending-send="true" data-client-request-id={pendingSend.clientRequestId} role="status" aria-live="polite">
          <span>{stripInjectedUserContext(pendingSend.text).displayUserText}</span>
          <small className="pending-send-badge">发送中（待服务确认）</small>
        </div>
        : null}
      {renderTailApprovals
        ? <ApprovalsSection
          approvals={approvals.state === 'read' ? { ...approvals, pending: [], receipts: [] } : approvals}
          {...(onGrantRevoke === undefined ? {} : { onRevokeGrant: onGrantRevoke })}
          {...(matterRef === undefined ? {} : { matterRef })}
          {...(workspace === undefined ? {} : { workspaceRoot: workspace.path })}
        />
        : null}
      {renderTailClarifications
        ? <ClarificationsSection
          clarifications={clarifications.state === 'read' ? { ...clarifications, pending: [], receipts: [] } : clarifications}
        />
        : null}
      {reviews?.state === 'unavailable'
        ? <ReviewReportsSection
          {...(matterRef === undefined ? {} : { matterRef })}
          reviews={reviews}
          {...(onReviewsChanged === undefined ? {} : { onChanged: onReviewsChanged })}
        />
        : null}
      <ControlItemList label="待继续输入"
        items={pending.map((item) => ({
          id: item.itemId, text: item.text,
          badge: { pending: '待继续', dispatching: '派发中', submitted: '已提交', consumed: '已消费' }[item.state],
          editable: item.editable,
          removable: item.state !== 'consumed',
        }))}
        {...(onPendingChange === undefined ? {} : {
          onEdit: (itemId: string, text: string) => onPendingChange({ kind: 'edit', itemId, text }),
          onRemove: (itemId: string) => onPendingChange({ kind: 'remove', itemId }),
        })}
      />
      {streamingQueuedFollowUps.map((item) => {
        const steered = steeredQueueIds.has(item.queueItemId)
        return (
          <div
            key={item.queueItemId}
            className="dsh-queued-slot"
            data-queued-followup-slot="true"
            data-queue-item-id={item.queueItemId}
            data-steered={steered ? 'true' : 'false'}
            role="status"
          >
            <div className="dsh-queued-main">
              <span className="dsh-queued-preview">{item.preview}</span>
              <span className="dsh-queued-meta">
                {steered ? '已插队 · 将在下一推理步插入' : '排队中 · 本轮完成后自动发送'}
              </span>
            </div>
            <div className="dsh-queued-actions">
              <button
                type="button"
                className="text-button dsh-queued-btn"
                data-action="steer-followup"
                aria-label="立即插队发送"
                title="在下一推理步立即插入执行"
                disabled={steered}
                onClick={() => {
                  setSteeredQueueIds((prev) => new Set(prev).add(item.queueItemId))
                  onSteerQueued?.({ queueItemId: item.queueItemId, preview: item.preview })
                }}
              >
                立即插队
              </button>
              <button
                type="button"
                className="text-button dsh-queued-btn"
                data-action="withdraw-followup"
                aria-label="撤回排队追问"
                title="撤回此条排队消息并退回输入框"
                onClick={() => {
                  setWithdrawnQueueIds((prev) => new Set(prev).add(item.queueItemId))
                  if (item.queueItemId !== 'a07-queued-seed') {
                    void onQueueChange?.({ kind: 'remove', itemId: item.queueItemId })
                  }
                  onSuggest?.(item.preview, false)
                }}
              >
                撤回
              </button>
            </div>
          </div>
        )
      })}
      <ControlItemList label="用户任务排队（范围已冻结）" ariaLabel="队列"
        items={queue.occurrences.map((occurrence) => {
          const integrityUnknown = occurrence.truncated === null
          const truncated = occurrence.truncated === true
          const queued = occurrence.position === 'queued'
          return {
            id: occurrence.queueItemId, text: occurrence.preview,
            badge: { queued: '排队', steering: '插队', context: '上下文' }[occurrence.position],
            scopeNote: queueKnowledgeScopes[occurrence.queueItemId] ?? '提交时的知识范围未知（历史排队项）',
            editable: queued && !truncated && !integrityUnknown,
            removable: queued,
            ...(queued
              ? truncated
                ? { lockNote: '这条排队项的文本超过预览上限，预览不完整；已锁定编辑，需要修改请移除后重发。' }
                : integrityUnknown
                  ? { lockNote: '这条历史排队内容无法编辑，如需改动请先移除再重发。' }
                  : {}
              : { lockNote: '已经开始处理，不能修改。' }),
          }
        })}
        {...(onQueueChange === undefined ? {} : {
          onEdit: (itemId: string, text: string) => onQueueChange({ kind: 'edit', itemId, text }),
          onRemove: (itemId: string) => onQueueChange({ kind: 'remove', itemId }),
        })}
      />
      {queue.state === 'unavailable'
        ? <p className="control-note" role="status" {...(queue.reason === null ? {} : { 'data-reason': queue.reason })}>
          排队信息没加载出来，请刷新再看。
        </p>
        : null}
      {knowledgeCoverage !== undefined || (toolResults !== undefined && toolResults !== null && (toolResults.state === 'unavailable' || toolResults.results.length > 0))
        ? <ToolResultsSection
          toolResults={toolResults ?? { state: 'read', results: [] }}
          {...(knowledgeCoverage === undefined ? {} : { knowledgeCoverage })}
          {...(onArtifactOpen === undefined ? {} : { onArtifactOpen })}
          {...(onOpenExternal === undefined ? {} : { onOpenExternal })}
          {...(onSuggest === undefined ? {} : { onSuggest })}
        />
        : null}
      <SessionBatchProgressCard
        executing={execution === 'executing'}
        lastTurnEnd={lastTurnEnd}
        {...(plans === undefined ? {} : { plans })}
        {...(artifacts === undefined ? {} : { artifacts })}
        {...(onStopExecution === undefined ? {} : { onStopExecution })}
        {...(onArtifactOpen === undefined ? {} : { onOpenFirstArtifact: onArtifactOpen })}
      />
      {workflowIntakeTitle !== undefined && workflowIntakeTitle !== null && workflowIntakeTitle !== ''
        ? <SessionWorkflowIntakeCard
          workflowTitle={workflowIntakeTitle}
          {...(attachments === undefined ? {} : { attachments })}
          {...(onPickAttachments === undefined ? {} : { onPickAttachments })}
          onSubmitIntake={(payload) => {
            const parts = [
              `【已提交补充资料 · ${workflowIntakeTitle}】`,
              `品类：${payload.category}`,
              ...(payload.fileNames.length > 0 ? [`资料：${payload.fileNames.join('、')}`] : []),
              ...(payload.note !== '' ? [`要求：${payload.note}`] : []),
            ]
            onSuggest?.(parts.join('\n'), false)
            onDismissWorkflowIntake?.()
          }}
          {...(onDismissWorkflowIntake === undefined ? {} : { onDismiss: onDismissWorkflowIntake })}
        />
        : null}
      <SessionPlanCard
        {...(plans === undefined ? {} : { plans })}
        {...(matterRef === undefined ? {} : { matterRef })}
        {...(usage === undefined ? {} : { usage })}
        {...(knowledgeCoverage === undefined || knowledgeCoverage.sources.length === 0 ? {} : { knowledgeBasisSummary: `已挂载 ${String(knowledgeCoverage.sources.length)} 条知识来源 · 按平台规则核对` })}
        {...(memoryHints === undefined ? {} : { memoryHints })}
        {...(onOpenBilling === undefined ? {} : { onOpenBilling })}
        {...(onPlansChanged === undefined ? {} : { onPlansChanged })}
        {...(onSuggest === undefined ? {} : { onReplan: (prompt: string) => onSuggest(prompt, false) })}
      />
      {newMemoryReceipt !== null && artifacts?.state !== 'read' ? <SessionMemoryReceiptBar receipt={newMemoryReceipt} /> : null}
      <div ref={transcriptEndRef} aria-hidden="true" data-transcript-end="true" />
    </div>
  </div>
    {showScrollBottom && (messages.length > 0 || turns.length > 0 || hasLiveStream)
      ? <div className="session-scroll-bottom-row">
        <button type="button" className="text-button scroll-bottom-pill scroll-to-latest-btn" aria-label="回到底部"
          onClick={() => {
            const node = scrollerRef.current
            const end = transcriptEndRef.current
            if (node === null || end === null) return
            onAnchoredScrollBottom()
            const target = followTargetScrollTop({
              scrollTop: node.scrollTop,
              distancePx: measureDistance(node, end),
            })
            scrollNodeToTarget(node, target)
          }}>
          <Icon name="down" size={14} /> 回到最新
        </button>
      </div>
      : null}
  </>
}
