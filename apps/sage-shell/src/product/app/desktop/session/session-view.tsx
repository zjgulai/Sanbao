import { ArtifactPreviewControls, ArtifactRail } from './session-artifact-rail.js'
import { stabilizeInFlightMarkdownStream } from './stream-frame-coalescer.js'
import { useSessionScrollLock } from './use-session-scroll-lock.js'
import { useSessionPreviewLayout } from './use-session-preview-layout.js'
import { SessionTitleEdit } from './session-title-edit.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { fetchSessionSubRuns, forkDesktopDraft, type DesktopSubRuns } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { SessionCompanionBrowserPanel } from './session-companion-browser.js'
import { SessionArtifactStageHost, SessionStageInlineTrigger, useArtifactStageController, useDeliverableStageAutoOpen } from './artifact-stage-pane.js'
import { SessionHeaderState } from './session-header-actions.js'
import { deriveWorkflowProgressSteps, SessionWorkflowProgressRail } from './session-workflow-progress-rail.js'
import { TerminalSection, JobsSection, SideChatsSection, SessionArchiveSection, MaterialsSection, OrchestrationSection } from './session-rail-sections.js'
import { SessionActionDock } from './session-action-dock.js'
import { SessionQuoteCard, buildQuoteAdminReminder, copyAdminReminderText, resolveQuoteClosureContexts } from './session-quote-card.js'
import type { StoreQuoteFormInput, StoreQuoteView, StoreRunView } from '../extensions/store-run-contract.js'
import type { BillingQuoteBlockContext } from '../../../../domain/billing-account-state.js'
import { MAX_VISIBLE_TURNS, SessionMainColumn } from './session-main-column.js'
import { assembleConversation, type FailureAction } from './session-assembly.js'
import {
  buildDeliveryAcceptanceViewModel,
  buildReviewReportViewModel,
  explainDesktopTurnFailure,
  resolveSideChatQuotedExcerpt,
  resolveStageAutoOpenCandidate,
  turnFailureSummary,
} from './session-view-helpers.js'
export { explainDesktopTurnFailure }
import { useArtifactAutopen } from './use-artifact-autopen.js'
import { useSessionSuggestions } from './use-session-suggestions.js'
import { useSideChatLocalState } from './side-chat-local-state.js'; import { dispatchSteerQueuedFollowUp, promoteSideChatToTask } from './side-chats.js'; import type { DesktopContextUsage } from './session-compaction.js'; import { DEFAULT_PRESERVED_RULES } from './context-compaction-divider.js'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { DesktopAcceptance, DesktopArtifacts, DesktopReadoutKnowledge, DesktopReviews, DesktopUsage } from '../client/client.js'
import type { DesktopApprovalGrantScope, DesktopApprovals, DesktopClarificationAnswer, DesktopClarifications, DesktopJobs, DesktopModelQueue, DesktopPendingItem, DesktopPlans, DesktopQueue, DesktopSideChats, DesktopTerminal, DesktopToolResults, DesktopTurnProcess } from './session.js'
import type { DesktopTurnStream } from './session-turns.js'
import type { ContentReviewReportDTO, DiagnosticAction } from '../../../../domain/evo-contracts.js'
import { firstKnowledgeCoverage } from './session-tool-results.js'
import type {
  DesktopAnchorLocateOutcome,
  DesktopAnchorOutcome,
  DesktopRunDetail,
  DesktopRunOutcome,
  DesktopSelectedRef,
  DesktopSelectionOutcome,
} from './session-family.js'
import type { DesktopJobRead } from './jobs.js'
import type { DesktopTerminalRead } from './terminal.js'
import type { DesktopAttachmentStatus } from '../composer/attachments.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'
import type { StreamRenderPhase } from './session-stream-buffer.js'
import type { PendingSendEcho, SettlingStaleSnapshot } from './session-controller.js'
import { consumeUiChromeRecoveryField, writeUiChromeRecoveryBag } from './session-window-bag.js'
import type { DesktopObserveOutcome } from './run-log.js'
import type { SessionControlResult } from './session-controls.js'
import type { DesktopSessionEditRecord } from './session-edits.js'
import { useSessionMessageFlags } from './session-message-flag.js'
import { readGeneralToggle } from '../settings/settings-view.js'
import { postMemory } from '../settings/memory-directory.js'
import { dispatchSessionNativeContextAction, useNativeContextActionListener, useRightPaneCoordinator } from './stage/right-pane-coordinator.js'

import { recordRelayFailure } from '../../../models/relay-hub-engine.js'

const EXPERT_BY_ID = new Map(EXPERT_REGISTRY.experts.map((expert) => [expert.id, expert]))

export interface DesktopSessionViewProps {
  readonly title: string
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly paused: boolean
  readonly streamBroken: boolean
  readonly readOnlyOffline?: boolean
  readonly onReconnect?: () => void
  readonly messages: readonly { role: 'user' | 'assistant'; text: string, at?: string | null }[]
  readonly turns?: readonly DesktopTurnStream[]
  readonly messageEditableRefs?: readonly (string | null)[]
  readonly sessionEdits?: readonly DesktopSessionEditRecord[]
  readonly messageFlags?: readonly string[]
  readonly onMessageFlagsChanged?: () => void
  readonly replyError?: { readonly code: string, readonly message: string }
  readonly lastCommand?: { readonly kind: string, readonly text: string | null } | null
  readonly streaming?: string | null
  readonly streamPhase?: StreamRenderPhase
  readonly streamingReasoning?: readonly SessionStreamReasoningBlock[]
  readonly pendingSend?: PendingSendEcho | null
  readonly settlingStale?: SettlingStaleSnapshot | null
  readonly turnProcess?: DesktopTurnProcess
  readonly approvals?: DesktopApprovals | null
  readonly clarifications?: DesktopClarifications | null
  readonly modelQueue?: DesktopModelQueue | null
  readonly pending?: readonly DesktopPendingItem[]
  readonly queue?: DesktopQueue
  readonly queueKnowledgeScopes?: Readonly<Record<string, string>>
  readonly terminal?: DesktopTerminal | null
  readonly jobs?: DesktopJobs | null
  readonly onTerminalRead?: (terminalId: string) => Promise<DesktopTerminalRead>
  readonly onJobRead?: (jobId: string, range?: { readonly offset?: number }) => Promise<DesktopJobRead>
  readonly toolResults?: DesktopToolResults | null
  readonly plans?: DesktopPlans | null
  readonly onPlansChanged?: () => void
  readonly sideChats?: DesktopSideChats | null
  readonly matterRef?: string
  readonly onTitleCommit?: (title: string) => Promise<{ readonly ok: boolean, readonly code: string | null }>
  readonly sessionId?: string | null
  readonly agentPreset?: string | null
  readonly onSideChatChanged?: () => void
  readonly reviews?: DesktopReviews
  readonly onReviewsChanged?: () => void
  readonly onApprovalAnswer?: (requestId: string, outcome: 'allowed-once' | 'rejected', grantScopes?: readonly DesktopApprovalGrantScope[], capabilityLease?: boolean) => Promise<SessionControlResult>
  readonly onApprovalWithdraw?: (requestId: string) => Promise<SessionControlResult>
  readonly onGrantRevoke?: (grantId: string) => Promise<SessionControlResult>
  readonly workspaceRoot?: string
  readonly onClarificationAnswer?: (requestId: string, answers: readonly DesktopClarificationAnswer[]) => Promise<SessionControlResult>
  readonly onPendingChange?: (action: { readonly kind: 'edit', readonly itemId: string, readonly text: string } | { readonly kind: 'remove', readonly itemId: string }) => Promise<SessionControlResult>
  readonly onQueueChange?: (action: { readonly kind: 'edit', readonly itemId: string, readonly text: string } | { readonly kind: 'remove', readonly itemId: string }) => Promise<SessionControlResult>
  readonly onVerifyQueue?: () => void
  readonly artifacts?: DesktopArtifacts
  readonly acceptance?: DesktopAcceptance
  readonly onAcceptanceChanged?: () => void
  readonly attachments?: DesktopAttachmentStatus
  readonly participants?: readonly { readonly id: string, readonly name: string, readonly role: string }[]
  readonly companionBrowserEnabled?: boolean
  readonly workspace?: { readonly title: string; readonly path: string }
  readonly onArtifactOpen?: (artifactId: string) => void | Promise<unknown>
  readonly onArtifactRetry?: () => void
  readonly onArtifactClose?: () => void
  readonly onArtifactFullscreen?: (on: boolean) => void
  readonly onArtifactWindow?: (action: 'open' | 'close') => void
  readonly runs?: DesktopRunOutcome | null
  readonly anchors?: DesktopAnchorOutcome | null
  readonly selectedInputs?: readonly DesktopSelectedRef[]
  readonly onReadRuns?: () => Promise<DesktopRunOutcome>
  readonly onMoreRuns?: (beforeSeq: number) => Promise<DesktopRunOutcome>
  readonly onReadRunDetail?: (runSeq: number) => Promise<DesktopRunDetail>
  readonly onReadAnchors?: () => Promise<DesktopAnchorOutcome>
  readonly onLocateAnchor?: (runSeq: number) => Promise<DesktopAnchorLocateOutcome>
  readonly onSelectInput?: (kind: 'skill' | 'plugin', ref: string) => Promise<DesktopSelectionOutcome>
  readonly onClearInput?: (kind: 'skill' | 'plugin', ref?: string) => Promise<DesktopSelectionOutcome>
  readonly onObserve?: () => Promise<DesktopObserveOutcome>
  readonly observeBusy?: boolean
  readonly observeNote?: string | null
  readonly onOpenExternal?: (url: string) => void
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
  /** T-W6-01: a ready business action prepares its pending approval through main. */
  readonly onBusinessAction?: (action: DiagnosticAction) => void
  readonly onApplyContentReview?: (report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>
  readonly onRetryTurn?: (text: string) => void
  readonly onConfigureModels?: () => void
  readonly onOpenOrchestration?: () => void
  readonly dockInComposer?: boolean
  readonly localTokenWarning?: string | null
  readonly suggestions?: readonly string[]
  readonly promptSuggestionsEnabled?: boolean
  readonly openRailOrchestrationTick?: number
  readonly currentDraft?: string
  readonly onStopExecution?: () => void
  readonly initialWorkflowIntakeTitle?: string | null
  readonly usage?: DesktopUsage
  readonly onOpenBilling?: () => void
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly onOpenConnectors?: () => void
  readonly companionInitialUrl?: string
  readonly headerZone0?: ReactNode
  readonly contextWarningPercent?: 75 | 90
  readonly contextUsageRatio?: number | null
  readonly billingQuoteBlock?: BillingQuoteBlockContext | null
  readonly activeQuote?: StoreQuoteView | null
  readonly activeQuoteInput?: StoreQuoteFormInput | null
  readonly activeQuoteAccountId?: string | null
  readonly activeBillingAccountId?: string | null
  readonly activeBillingAccountLabel?: string
  readonly availableCredits?: number | null
  readonly cachedInputFilenames?: readonly string[]
  readonly onQuoteUpdated?: (quote: StoreQuoteView) => void
  readonly onRunStarted?: (run: StoreRunView) => void
  readonly onRefreshBilling?: () => void | Promise<void>
  readonly onSwitchPersonalAccount?: () => void
  readonly onNotifyAdmin?: () => void
  readonly onOpenWebsiteCredits?: () => void
  readonly foldReplyProcess?: boolean; readonly memoryHints?: readonly string[]; readonly newMemoryReceipt?: import('./session-memory-receipt-bar.js').NewMemoryReceipt | null; readonly contextUsage?: DesktopContextUsage | null; readonly expectedContextGeneration?: number; readonly workspaceId?: string; readonly onPromoteMatterCreated?: (matterRef: string, carriedSummary: string) => void; readonly onSteerFollowUp?: (preview: string) => Promise<void> | void
}

export { TerminalSection, JobsSection, SideChatsSection, SessionArchiveSection, MaterialsSection, OrchestrationSection }

const MODEL_SETTINGS_FAILURE_KINDS: ReadonlySet<string> = new Set(['quota', 'throttled', 'credential', 'license', 'model-unavailable'])

export function DesktopSessionView({
  title, execution, lastTurnEnd, paused, streamBroken, readOnlyOffline = false, onReconnect, messages, turns, messageEditableRefs, sessionEdits, messageFlags, onMessageFlagsChanged, replyError, lastCommand = null, streaming = null, streamPhase = 'idle', streamingReasoning = [], pendingSend = null, settlingStale = null,
  turnProcess, artifacts, acceptance, onAcceptanceChanged, attachments, participants, companionBrowserEnabled, workspace, onArtifactOpen, onArtifactRetry, onArtifactClose, onArtifactFullscreen, onArtifactWindow,
  approvals = null, clarifications = null, modelQueue = null, pending = [], queue = { state: 'read', occurrences: [], reason: null }, queueKnowledgeScopes,
  terminal = null, jobs = null, toolResults = null, plans = null, onPlansChanged, sideChats = null, matterRef, sessionId = null, agentPreset = null, onSideChatChanged, reviews, onReviewsChanged, onTitleCommit,
  onApprovalAnswer, onApprovalWithdraw, onGrantRevoke, workspaceRoot, onClarificationAnswer, onPendingChange, onQueueChange, onVerifyQueue, onTerminalRead, onJobRead,
  runs = null, anchors = null, selectedInputs = [], onReadRuns, onMoreRuns, onReadRunDetail, onReadAnchors, onLocateAnchor,
  onSelectInput, onClearInput, onObserve, observeBusy, observeNote, onOpenExternal, onSuggest, onBusinessAction, onApplyContentReview, onRetryTurn, onConfigureModels, onOpenOrchestration, onStopExecution, initialWorkflowIntakeTitle = null, usage, onOpenBilling,
  readoutKnowledge, onOpenConnectors, companionInitialUrl,
  dockInComposer = false, localTokenWarning = null, suggestions, promptSuggestionsEnabled, openRailOrchestrationTick = 0, currentDraft, headerZone0, contextWarningPercent = 75, contextUsageRatio = null, billingQuoteBlock = null, activeQuote = null, activeQuoteInput = null, activeQuoteAccountId = null, activeBillingAccountId = null, activeBillingAccountLabel, availableCredits = null, cachedInputFilenames, onQuoteUpdated, onRunStarted, onRefreshBilling, onSwitchPersonalAccount, onNotifyAdmin, onOpenWebsiteCredits, foldReplyProcess = true, memoryHints, newMemoryReceipt = null, contextUsage = null, expectedContextGeneration = 0, workspaceId, onPromoteMatterCreated, onSteerFollowUp,
}: DesktopSessionViewProps): ReactNode {
  const hasDesktopRailContent = (artifacts?.state === 'read' && artifacts.cards.length > 0)
    || (attachments?.state === 'read' && attachments.items.length > 0)
    || (plans?.state === 'read' && plans.plans.length > 0)
    || (participants !== undefined && participants.length > 0)
    || messages.length > 0
    || (turns !== undefined && turns.length > 0)
    || execution === 'executing'
  const [railClosed, setRailClosed] = useState(() => {
    const saved = consumeUiChromeRecoveryField('rightRailClosed')
    if (saved !== undefined && saved !== null) return saved
    if (typeof window !== 'undefined' && window.innerWidth >= 1100 && hasDesktopRailContent) return false
    return true
  })
  const railClosedRef = useRef(railClosed)
  railClosedRef.current = railClosed
  useEffect(() => {
    if (typeof window === 'undefined') return
    const flushRail = () => writeUiChromeRecoveryBag({ rightRailClosed: railClosedRef.current })
    window.addEventListener('pagehide', flushRail)
    window.addEventListener('beforeunload', flushRail)
    return () => {
      window.removeEventListener('pagehide', flushRail)
      window.removeEventListener('beforeunload', flushRail)
    }
  }, [])
  const [sideChatDrawerOpen, setSideChatDrawerOpen] = useState(false)
  const [sideChatOpenTick, setSideChatOpenTick] = useState(0)
  const [sideChatSelection, setSideChatSelection] = useState<string | null>(null)
  const sideChatLocal = useSideChatLocalState(matterRef)
  const sideChatOpener = useRef<{ node: HTMLElement | null; matterRef: string | undefined } | null>(null)
  const stage = useArtifactStageController({ matterRef, defaultArtifactTitle: artifacts?.state === 'read' ? artifacts.cards[0]?.name : undefined })
  const rightPane = useRightPaneCoordinator({ onExternalClose: (slot) => { setSideChatDrawerOpen(false); if (stage.open) stage.closeStage(); if (slot !== 'legacy-preview') onArtifactClose?.() } })
  const openSideChat = (opener?: HTMLElement, explicitSelection?: string) => {
    if (!sideChatLocal.isCurrent()) return
    preserveScrollBeforeLayout()
    if (stage.open) stage.closeStage()
    onArtifactClose?.(); rightPane.claim('side-chat')
    const sel = explicitSelection !== undefined ? explicitSelection.trim() : (typeof window !== 'undefined' ? window.getSelection()?.toString().trim() ?? '' : '')
    setSideChatSelection(sel !== '' ? sel : null)
    const active = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    sideChatOpener.current = { node: active?.closest('.reply-more-wrap')?.querySelector<HTMLElement>('button[aria-label="更多回复操作"]') ?? active, matterRef }
    setRailClosed(false); setSideChatOpenTick(value => value + 1); setSideChatDrawerOpen(true)
  }
  const closeSideChat = () => { setSideChatDrawerOpen(false); rightPane.release('side-chat') }
  useEffect(() => { if (stage.open) { setSideChatDrawerOpen(false); rightPane.claim('artifact-stage') } }, [stage.open, rightPane.claim])
  useEffect(() => {
    if (sideChatDrawerOpen) return
    const opener = sideChatOpener.current
    sideChatOpener.current = null
    if (opener === null || opener.matterRef !== matterRef) return
    if (opener.node?.isConnected) opener.node.focus()
    else scroller.current?.closest('.session-page')?.querySelector<HTMLElement>('.side-panel-toggle')?.focus()
  }, [sideChatDrawerOpen, matterRef])
  const [replyMenuOpen, setReplyMenuOpen] = useState(false)
  const [replyNote, setReplyNote] = useState('')
  const [feedbackRequestId, setFeedbackRequestId] = useState<string | null>(null)
  const [subRuns, setSubRuns] = useState<DesktopSubRuns | null>(null)
  const [workflowIntakeTitle, setWorkflowIntakeTitle] = useState<string | null>(initialWorkflowIntakeTitle)
  const [, bumpFallbackDock] = useState(0)
  const ctxDeps = { onSuggest, saveMemory: (content: string) => postMemory({ action: 'item-create', category: 'lessons', content }), onNote: setReplyNote, explainError: explainRefusal }
  useNativeContextActionListener({ onSideChatSelection: (t) => dispatchSessionNativeContextAction('side-chat-selection', t, { ...ctxDeps, hasMatterSideChats: matterRef !== undefined && sideChats !== null, onOpenSideChatWithText: (s) => openSideChat(undefined, s) }), onSaveLongTermMemory: (t) => dispatchSessionNativeContextAction('save-long-term-memory', t, { ...ctxDeps, hasMatterSideChats: false, onOpenSideChatWithText: () => undefined }) })

  const seenDockPendingIdsRef = useRef<Set<string>>(new Set())
  const dismissedDockLapsedRef = useRef<Set<string>>(new Set())
  const lastMatterForDockRef = useRef<string | undefined>(matterRef)
  if (lastMatterForDockRef.current !== matterRef) {
    lastMatterForDockRef.current = matterRef
    seenDockPendingIdsRef.current = new Set()
    dismissedDockLapsedRef.current = new Set()
  }

  useEffect(() => { setSideChatDrawerOpen(false) }, [matterRef])

  const { previewActive, previewSingle, previewLayoutRef: previewLayout, previewToolbarRef: previewToolbar } = useSessionPreviewLayout({
    artifacts, matterRef, railClosed, setRailClosed, openRailOrchestrationTick, stageOpen: stage.open,
  })
  const effectivePreviewActive = previewActive && !stage.open
  const effectivePreviewSingle = previewSingle && !stage.open
  const lastTurn = turns !== undefined && turns.length > 0 ? turns[turns.length - 1] : undefined
  const hasPendingDock = (approvals?.state === 'read' && approvals.pending.length > 0)
    || (clarifications?.state === 'read' && clarifications.pending.length > 0)
  const suggestionsEnabled = promptSuggestionsEnabled ?? readGeneralToggle('提示建议', true)
  const fetchedSuggestions = useSessionSuggestions({
    enabled: suggestionsEnabled,
    matterRef,
    execution,
    lastTurnEnd,
    runSeq: lastTurn?.runSeq ?? null,
    turn: lastTurn?.turn ?? null,
    streamBroken,
    hasPendingDock,
    hasExternalSuggestions: suggestions !== undefined,
  })
  const effectiveSuggestions = suggestions !== undefined
    ? suggestions
    : (promptSuggestionsEnabled === false ? undefined : fetchedSuggestions)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia('(max-width: 950px)')
    const onChange = (ev: MediaQueryListEvent) => { if (ev.matches && !previewActive) setRailClosed(true) }
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [previewActive])

  useEffect(() => {
    if (!replyMenuOpen) return
    const onKey = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape' && !ev.defaultPrevented) { ev.preventDefault(); setReplyMenuOpen(false) } }
    const onPointer = (ev: PointerEvent) => { if (ev.target instanceof Element && !ev.target.closest('.reply-more-wrap')) setReplyMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer) }
  }, [replyMenuOpen])

  const assistantTurn = turnProcess?.turn ?? null
  const { flagControls, assistantFlagged, assistantFlagPending, userFlagProps, userFlagPropsForRef, toggleAssistantFlag } = useSessionMessageFlags({
    messageFlags, messageEditableRefs, assistantTurn, onChanged: onMessageFlagsChanged, onNote: setReplyNote,
  })

  const previousTurnEnd = useRef(lastTurnEnd)
  useEffect(() => {
    const prev = previousTurnEnd.current
    previousTurnEnd.current = lastTurnEnd
    if (prev === 'error' || lastTurnEnd !== 'error' || replyError === undefined) return
    const status = replyError.code === 'RATE_LIMIT' ? 429
      : replyError.code === 'SERVER' ? 503
      : replyError.code === 'TIMEOUT' || replyError.code === 'TRANSPORT' ? 'timeout'
      : null
    if (status === null) return
    const retries = modelQueue?.retries ?? []
    for (let i = retries.length - 1; i >= 0; i -= 1) {
      const r = retries[i]
      if (r !== undefined && r.failureCode === replyError.code && r.provider.trim() !== '') {
        recordRelayFailure({ provider: r.provider, status })
        break
      }
    }
  }, [lastTurnEnd, replyError, modelQueue])

  const turnStreams = turns ?? []
  const hasSubagentClue = turnStreams.some((t) => t.parts.some((p) => p.kind === 'tool' && /subagent|task|agent/iu.test(p.name)))
  useEffect(() => {
    if (!hasSubagentClue || sessionId === undefined || sessionId === null || sessionId === '') {
      setSubRuns(null)
      return
    }
    let cancelled = false
    void fetchSessionSubRuns().then((res) => { if (!cancelled) setSubRuns(res) })
    return () => { cancelled = true }
  }, [sessionId, execution, hasSubagentClue])

  const railVisibleForLock = !railClosed
  const {
    scrollerRef: scroller,
    transcriptEndRef: transcriptEnd,
    showScrollBottom,
    measureDistance,
    markAnchoredBottom,
    preserveScrollBeforeLayout,
  } = useSessionScrollLock({
    matterRef,
    messages,
    streaming,
    turnsLength: turnStreams.length,
    layoutDeps: [railVisibleForLock, sideChatDrawerOpen, sideChatOpenTick, artifacts?.preview.state],
  })

  const lastAssistantIndex = (() => {
    for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
      if (messages[idx]?.role === 'assistant') return idx
    }
    return -1
  })()

  useEffect(() => {
    const onForkKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.repeat || ev.isComposing) return
      if (!((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.key.toLowerCase() === 'f')) return
      if (sessionId === undefined || sessionId === null || sessionId === '' || lastAssistantIndex < 0) return
      ev.preventDefault()
      const msg = messages[lastAssistantIndex]
      if (msg === undefined) return
      void forkDesktopDraft(msg.text, { sessionId, turn: lastAssistantIndex }).then((out) => {
        setReplyNote(out.ok ? '已根据本轮回复新建任务草稿。' : explainRefusal('新建任务未完成', out.code ?? 'draft-unavailable'))
      })
    }
    window.addEventListener('keydown', onForkKey)
    return () => window.removeEventListener('keydown', onForkKey)
  }, [sessionId, lastAssistantIndex, messages])

  const state = paused ? 'paused'
    : streamBroken ? 'interrupted'
    : execution === 'executing' ? 'executing'
    : lastTurnEnd === 'error' ? 'error'
    : lastTurnEnd !== null ? 'ended' : 'idle'
  const label = { paused: '已暂停', interrupted: '连接中断', executing: '正在执行', error: '回合失败', ended: '本轮已结束', idle: '待命' }[state]
  const showCompletedReplyActions = execution === 'idle' && !paused && !streamBroken
    && (lastTurnEnd === 'completed' || (lastTurnEnd === null && lastAssistantIndex >= 0))

  let lastFlatUser: string | null = null
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') { lastFlatUser = messages[i]!.text; break }
  }
  let lastTurnUser: string | null = null
  if (lastFlatUser === null) {
    for (let i = turnStreams.length - 1; i >= 0 && lastTurnUser === null; i -= 1) {
      const parts = turnStreams[i]!.parts
      for (let j = parts.length - 1; j >= 0; j -= 1) {
        const part = parts[j]!
        if (part.kind === 'user') { lastTurnUser = part.text; break }
      }
    }
  }
  const lastUserPrompt = lastFlatUser ?? lastTurnUser
  const visibleTurns = useMemo(
    () => (!streamBroken && turnStreams.length > MAX_VISIBLE_TURNS ? turnStreams.slice(-MAX_VISIBLE_TURNS) : turnStreams),
    [streamBroken, turnStreams],
  )

  const explainedFailure = lastTurnEnd === 'error' || replyError !== undefined ? explainDesktopTurnFailure(replyError) : null
  const hasRetryAction = lastUserPrompt !== null && onRetryTurn !== undefined
  const hasModelSettingsAction = onConfigureModels !== undefined && replyError !== undefined && explainedFailure !== null && MODEL_SETTINGS_FAILURE_KINDS.has(explainedFailure.kind)
  const failureActions = useMemo<FailureAction[]>(() => {
    const out: FailureAction[] = []
    if (hasRetryAction) out.push('retry')
    if (hasModelSettingsAction) out.push('open-settings')
    return out
  }, [hasRetryAction, hasModelSettingsAction])
  const failureCopy = useMemo(
    () => (explainedFailure === null ? undefined : { title: explainedFailure.label, body: turnFailureSummary(replyError), action: '重试' }),
    [explainedFailure, replyError],
  )

  const deliveryAcceptance = useMemo(
    () => buildDeliveryAcceptanceViewModel({
      ...(artifacts === undefined ? {} : { artifacts }),
      visibleTurns,
      messagesCount: messages.length,
      lastAssistantIndex,
      ...(matterRef === undefined ? {} : { matterRef }),
      ...(acceptance === undefined ? {} : { acceptance }),
    }),
    [artifacts, visibleTurns, messages.length, lastAssistantIndex, matterRef, acceptance],
  )

  const reviewReport = useMemo(
    () => buildReviewReportViewModel(reviews, matterRef),
    [reviews, matterRef],
  )

  const knowledgeCoverage = useMemo(() => firstKnowledgeCoverage(toolResults), [toolResults])

  const nodes = useMemo(() => assembleConversation({
    executing: execution === 'executing',
    turns: visibleTurns,
    coverageTurns: turnStreams,
    messages,
    ...(messageEditableRefs === undefined ? {} : { messageEditableRefs }),
    ...(turnProcess === undefined ? {} : { turnProcess }),
    lastTurnEnd,
    ...(replyError === undefined ? {} : { replyError }),
    ...(failureCopy === undefined ? {} : { failureCopy }),
    failureActions,
    streamBroken,
    ...(approvals?.state === 'read' && (approvals.receipts?.length ?? 0) > 0
      ? {
          approvalReceipts: approvals.receipts!.map((r) => ({
            requestId: r.requestId, state: r.state, outcome: r.outcome, submittedAt: r.submittedAt, verifyOnly: r.verifyOnly, ...(r.revisionId === undefined ? {} : { revisionId: r.revisionId }),
          })),
        }
      : {}),
    ...(clarifications?.state === 'read' && clarifications.receipts.length > 0
      ? {
          clarificationReceipts: clarifications.receipts.map((r) => ({
            requestId: r.requestId,
            acceptedCount: r.state === 'accepted' || r.state === 'effective' ? 1 : 0,
            submittedAt: r.submittedAt,
            state: r.state,
          })),
        }
      : {}),
    ...(approvals?.state === 'read' && approvals.pending.length > 0
      ? { pendingApprovals: approvals.pending.map((c) => ({ requestId: c.requestId, callId: c.callId ?? null })) }
      : {}),
    ...(clarifications?.state === 'read' && clarifications.pending.length > 0
      ? { pendingClarifications: clarifications.pending.map((c) => ({ requestId: c.requestId })) }
      : {}),
    ...(effectiveSuggestions === undefined ? {} : { suggestions: effectiveSuggestions }),
    ...(artifacts?.state === 'read' && artifacts.cards.length > 0 ? { artifacts: artifacts.cards } : {}),
    parallelSubRuns: subRuns,
    deliveryAcceptance,
    reviewReport,
    modelQueue,
    toolResults,
    commandResult: lastCommand === null ? null : {
      command: lastCommand.kind,
      title: lastCommand.kind === 'success' ? '命令已完成' : '命令失败',
      body: lastCommand.text ?? '',
      status: lastCommand.kind === 'success' ? 'ok' : 'error',
    },
    mgtAdvisor: isMgtAdvisoryRef(agentPreset),
    localTokenWarning,
    failureTechDetail: replyError?.message ?? null,
  }), [execution, visibleTurns, turnStreams, messages, messageEditableRefs, turnProcess, lastTurnEnd, replyError, failureCopy, failureActions, streamBroken, approvals, clarifications, effectiveSuggestions, artifacts, subRuns, deliveryAcceptance, reviewReport, modelQueue, lastCommand, agentPreset, localTokenWarning, toolResults])

  const stageCandidate = useMemo(() => resolveStageAutoOpenCandidate({ toolResults, nodes, artifacts }), [toolResults, nodes, artifacts])
  const { suppressLegacyAutopen } = useDeliverableStageAutoOpen({ stage, matterRef, execution, candidate: stageCandidate, previewState: artifacts?.preview.state, onArtifactClose })
  const autopen = useArtifactAutopen({
    matterRef: matterRef ?? null, suppressed: suppressLegacyAutopen,
    ...(artifacts === undefined ? {} : { artifacts }),
    ...(onArtifactOpen === undefined ? {} : { onAutoOpen: (id) => { setRailClosed(false); void onArtifactOpen(id) } }),
  })
  const effectiveParticipants = useMemo(() => (
    participants !== undefined ? participants : (reviews?.state === 'read' && matterRef !== undefined
      ? [...new Set(reviews.reports.filter((r) => r.matterId === matterRef).flatMap((r) => r.expertIds))].map((eid) => {
          const exp = EXPERT_BY_ID.get(eid)
          return { id: eid, name: exp?.alias ?? eid, role: exp?.title ?? '协同审核专家' }
        })
      : undefined)
  ), [participants, reviews, matterRef])

  const railVisible = !railClosed
  const railAttention = railClosed && ((artifacts?.state === 'read' && artifacts.cards.length > 0) || (attachments?.state === 'read' && attachments.items.length > 0))
  const turnStatusNodes = useMemo(
    () => nodes.filter((n): n is Extract<typeof n, { kind: 'turn-status' }> => n.kind === 'turn-status'),
    [nodes],
  )
  const turnStatusSummary = turnStatusNodes.at(-1)?.headline ?? null

  const pendingApprovals = approvals?.state === 'read' ? approvals.pending : []
  for (const card of pendingApprovals) seenDockPendingIdsRef.current.add(card.requestId)
  const pendingClarifications = clarifications?.state === 'read' ? clarifications.pending : []
  const activeNewlyLapsed = (approvals?.state === 'read' ? (approvals.lapsed ?? []) : [])
    .filter((item) => seenDockPendingIdsRef.current.has(item.requestId) && !dismissedDockLapsedRef.current.has(item.requestId))
  const fallbackDockVisible = dockInComposer !== true && (pendingApprovals.length > 0 || pendingClarifications.length > 0 || activeNewlyLapsed.length > 0)
  const attachmentCount = attachments?.state === 'read' ? attachments.items.filter((i) => i.stage !== 'cancelled').length : 0
  const hasAcceptedPlan = plans?.state === 'read' && plans.plans.some((p) => p.state === 'accepted')
  const readyArtifactCount = artifacts?.state === 'read' ? artifacts.cards.filter((c) => c.state === 'ready').length : 0
  const acceptanceDecided = acceptance?.state === 'read' && acceptance.decisions.length > 0
  const showWorkflowProgress = attachmentCount > 0 || hasAcceptedPlan || readyArtifactCount > 0 || execution === 'executing' || acceptanceDecided || workflowIntakeTitle !== null
  const workflowSteps = showWorkflowProgress
    ? deriveWorkflowProgressSteps({ attachmentCount, hasAcceptedPlan, executing: execution === 'executing', artifactCount: readyArtifactCount, acceptanceDecided })
    : null
  const workflowDoneCount = workflowSteps === null ? 0 : workflowSteps.filter((s) => s.state === 'done').length

  const quoteClosure = useMemo(() => resolveQuoteClosureContexts({
    quote: activeQuote, quoteInput: activeQuoteInput, quoteAccountId: activeQuoteAccountId, activeBillingAccountId, availableCredits,
    ...(activeBillingAccountLabel !== undefined ? { activeBillingAccountLabel } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(cachedInputFilenames !== undefined ? { cachedFiles: cachedInputFilenames } : {}),
    ...(onQuoteUpdated !== undefined ? { onQuoteUpdated } : {}),
    ...(onRunStarted !== undefined ? { onRunStarted } : {}),
    ...(onRefreshBilling !== undefined ? { onRefreshBilling } : {}),
    ...(onSwitchPersonalAccount !== undefined ? { onSwitchAccount: onSwitchPersonalAccount } : {}),
  }), [activeQuote, activeQuoteInput, activeQuoteAccountId, activeBillingAccountId, activeBillingAccountLabel, availableCredits, usage, cachedInputFilenames, onQuoteUpdated, onRunStarted, onRefreshBilling, onSwitchPersonalAccount])
  const showQuoteBanner = billingQuoteBlock !== null || quoteClosure.expiredContext !== null || quoteClosure.topupResumeContext !== null

  const focusActionDock = () => {
    const dock = document.querySelector<HTMLElement>('.sage-action-dock')
    if (dock === null) return
    dock.focus({ preventScroll: true })
    dock.scrollIntoView?.({ block: 'nearest' })
  }

  return <section className={stage.open ? 'session-page is-stage-open' : 'session-page'} aria-label="当前会话" data-rail={!stage.open && railVisible ? 'open' : 'closed'} data-stage-open={stage.open ? 'true' : 'false'} data-preview-mode={effectivePreviewActive ? (effectivePreviewSingle ? 'single' : 'parallel') : undefined}>
    <header className="session-header">
      <SessionTitleEdit title={title} {...(matterRef === undefined ? {} : { matterRef })} {...(onTitleCommit === undefined ? {} : { onCommit: onTitleCommit })} {...(onSuggest === undefined ? {} : { onNote: (text: string) => setReplyNote(text) })} />
      <SessionHeaderState state={state} label={label} {...(agentPreset === undefined ? {} : { agentPreset })} />
      {onOpenOrchestration !== undefined
        ? <div className="sage-session-mode-switch" role="tablist" aria-label="会话视图切换">
          <button type="button" role="tab" aria-selected="true" className="sage-session-mode-tab" data-mode="chat" onClick={(event) => { event.currentTarget.focus() }}>对话</button>
          <button type="button" role="tab" aria-selected="false" className="sage-session-mode-tab" data-mode="orchestration" aria-label="切换至编排视图" onClick={onOpenOrchestration}>编排</button>
        </div>
        : null}
      {workflowSteps !== null ? <button type="button" className="sage-rail-progress-pill" data-narrow-progress="true" aria-label="运行进度" aria-pressed={railVisible} onClick={() => { preserveScrollBeforeLayout(); setRailClosed(false) }}>{`运行进度 ${String(workflowDoneCount)}/4`}</button> : null}
      <button type="button" className="text-button side-panel-toggle" aria-label="侧面板"
        aria-pressed={railVisible} data-attention={railAttention ? 'true' : undefined}
        onClick={() => {
          preserveScrollBeforeLayout()
          setRailClosed((value) => {
            const next = !value
            if (next) autopen.markManuallyClosed()
            return next
          })
        }}>侧面板{railAttention ? <span className="rail-attention-dot" aria-hidden="true" /> : null}</button>
      {headerZone0 !== undefined ? <div className="session-header-zone0" data-zone0-status="true">{headerZone0}</div> : null}
    </header>
    {contextUsageRatio !== null && contextUsageRatio >= contextWarningPercent ? (
      <div className="session-context-warning" role="status" aria-live="polite" data-context-warning-pct={String(contextWarningPercent)}>
        <span>{`当前会话上下文占用已达 ${String(contextUsageRatio)}%（预警水位 ${String(contextWarningPercent)}%），建议压缩历史摘要或开启新任务以降低额度消耗。`}</span>
        {onOpenBilling !== undefined
          ? <button type="button" className="text-button" onClick={onOpenBilling}>调整预警水位</button>
          : null}
      </div>
    ) : null}
    {showQuoteBanner ? <div className="ds1-quote-banner">
      <SessionQuoteCard title={billingQuoteBlock?.workflowTitle ?? activeQuote?.workflow ?? '工作流报价'} deliverableSummary={billingQuoteBlock?.workflowTitle ?? activeQuote?.summary ?? ''} basisSummary="计费账户报价校验"
        quoteBlockContext={billingQuoteBlock} expiredContext={quoteClosure.expiredContext} topupResumeContext={quoteClosure.topupResumeContext}
        onNotifyAdmin={() => { if (onNotifyAdmin !== undefined) { onNotifyAdmin(); return } if (billingQuoteBlock !== null) void copyAdminReminderText(buildQuoteAdminReminder(billingQuoteBlock)).then(setReplyNote) }}
        {...(onOpenBilling === undefined ? {} : { onOpenBilling })} {...(onSwitchPersonalAccount === undefined ? {} : { onSwitchPersonal: onSwitchPersonalAccount })} {...(onOpenWebsiteCredits === undefined ? {} : { onOpenWebsiteCredits })} />
    </div> : null}
    {effectivePreviewActive ? <div ref={previewToolbar} className="session-preview-toolbar">
      <ArtifactPreviewControls artifacts={artifacts} onArtifactClose={onArtifactClose} onArtifactFullscreen={onArtifactFullscreen} onArtifactWindow={onArtifactWindow} />
    </div> : null}
    <div ref={previewLayout} className={`session-layout${effectivePreviewActive ? ' preview-open' : ''}`}>
      <div className="session-main" inert={effectivePreviewSingle}>
        <SessionMainColumn
          scrollerRef={scroller}
          transcriptEndRef={transcriptEnd}
          measureDistance={measureDistance}
          onAnchoredScrollBottom={markAnchoredBottom}
          showScrollBottom={showScrollBottom}
          turns={turnStreams}
          nodes={nodes}
          messages={messages}
          {...(sessionEdits === undefined ? {} : { sessionEdits })}
          userFlagProps={userFlagProps}
          userFlagPropsForRef={userFlagPropsForRef}
          flagControls={flagControls}
          assistantTurn={assistantTurn}
          assistantFlagged={assistantFlagged}
          assistantFlagPending={assistantFlagPending}
          onToggleAssistantFlag={toggleAssistantFlag}
          execution={execution}
          lastTurnEnd={lastTurnEnd}
          streamBroken={streamBroken}
          readOnlyOffline={readOnlyOffline}
          {...(onReconnect === undefined ? {} : { onReconnect })}
          streaming={streaming === null ? streaming : stabilizeInFlightMarkdownStream(streaming)}
          streamingReasoning={streamingReasoning}
          streamPhase={streamPhase}
          foldReplyProcess={foldReplyProcess}
          {...(memoryHints === undefined ? {} : { memoryHints })}
          newMemoryReceipt={newMemoryReceipt}
          {...(turnProcess === undefined ? {} : { turnProcess })}
          {...(contextUsage?.compaction !== undefined && contextUsage.compaction.error === null ? { compactionInfo: { compactedTurns: Math.max(1, turnStreams.length), preservedRules: DEFAULT_PRESERVED_RULES } } : {})}
          onSteerQueued={(item) => dispatchSteerQueuedFollowUp({ item, matterRef, workspaceRoot, onQueueChange, onSteerFollowUp, onVerifyQueue })}
          pendingSend={pendingSend}
          settlingStale={settlingStale}
          approvals={approvals}
          clarifications={clarifications}
          pending={pending}
          queue={queue}
          {...(queueKnowledgeScopes === undefined ? {} : { queueKnowledgeScopes })}
          toolResults={toolResults}
          {...(knowledgeCoverage === undefined ? {} : { knowledgeCoverage })}
          plans={plans}
          {...(onPlansChanged === undefined ? {} : { onPlansChanged })}
          {...(artifacts === undefined ? {} : { artifacts })}
          {...(acceptance === undefined ? {} : { acceptance })}
          {...(onAcceptanceChanged === undefined ? {} : { onAcceptanceChanged })}
          {...(reviews === undefined ? {} : { reviews })}
          {...(onReviewsChanged === undefined ? {} : { onReviewsChanged })}
          {...(matterRef === undefined ? {} : { matterRef })}
          sessionId={sessionId}
          agentPreset={agentPreset}
          {...(workspace === undefined ? {} : { workspace })}
          {...(currentDraft === undefined ? {} : { currentDraft })}
          showCompletedReplyActions={showCompletedReplyActions}
          replyMenuOpen={replyMenuOpen}
          onReplyMenuOpenChange={setReplyMenuOpen}
          replyNote={replyNote}
          onReplyNote={setReplyNote}
          feedbackRequestId={feedbackRequestId}
          onFeedbackRequestId={setFeedbackRequestId}
          {...(onSideChatChanged === undefined ? {} : { onSideChatChanged })}
          sideChatLocal={sideChatLocal}
          {...(sideChats !== null ? { onOpenSideChat: openSideChat } : {})}
          {...(onSuggest === undefined ? {} : { onSuggest })}
          {...(lastUserPrompt !== null && onRetryTurn !== undefined ? { onRegenerate: () => { onRetryTurn(lastUserPrompt) } } : {})}
          {...(onOpenExternal === undefined ? {} : { onOpenExternal })}
          {...(onArtifactOpen === undefined ? {} : {
            onArtifactPreview: (id) => { preserveScrollBeforeLayout(); if (stage.open) stage.closeStage(); setRailClosed(false); void onArtifactOpen(id) },
            onArtifactOpen: (id) => { preserveScrollBeforeLayout(); void onArtifactOpen(id) },
          })}
          {...(onVerifyQueue === undefined ? {} : { onVerifyQueue })}
          {...(onApprovalWithdraw === undefined ? {} : { onApprovalWithdraw })}
          {...(onGrantRevoke === undefined ? {} : { onGrantRevoke })}
          {...(onPendingChange === undefined ? {} : { onPendingChange })}
          {...(onQueueChange === undefined ? {} : { onQueueChange })}
          onFailureAction={(action) => {
            if (action === 'retry' && lastUserPrompt !== null) onRetryTurn?.(lastUserPrompt)
            else if (action === 'open-settings') onConfigureModels?.()
            else if (action === 'verify') onVerifyQueue?.()
          }}
          {...(lastUserPrompt !== null && onSuggest !== undefined ? { onRecoverFailurePrompt: () => onSuggest(lastUserPrompt, true) } : {})}
          onFocusActionDock={focusActionDock}
          {...(onBusinessAction === undefined ? {} : { onBusinessAction })}
          {...(onApplyContentReview === undefined ? {} : { onApplyContentReview })}
          {...(attachments === undefined ? {} : { attachments })}
          {...(onStopExecution === undefined ? {} : { onStopExecution })}
          {...(usage === undefined ? {} : { usage })}
          {...(onOpenBilling === undefined ? {} : { onOpenBilling })}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
          {...(onOpenConnectors === undefined ? {} : { onOpenConnectors })}
          {...(replyError === undefined ? {} : { replyErrorCode: replyError.code })}
          {...(workflowIntakeTitle === null ? {} : { workflowIntakeTitle, onDismissWorkflowIntake: () => setWorkflowIntakeTitle(null) })}
        />
        <SessionStageInlineTrigger stageOpen={stage.open} companionBrowserEnabled={companionBrowserEnabled === true} companionInitialUrl={companionInitialUrl} artifacts={artifacts} hasArtifactNodeInThread={nodes.some((n) => n.kind === 'artifact')} />
        {fallbackDockVisible
          ? <SessionActionDock
            approvals={approvals?.state === 'read' ? { ...approvals, lapsed: activeNewlyLapsed } : approvals}
            clarifications={clarifications}
            {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
            {...(onApprovalAnswer === undefined ? {} : {
              onAnswerApproval: (card, outcome, scopes, capabilityLease) => capabilityLease === true ? onApprovalAnswer(card.requestId, outcome, scopes, true) : onApprovalAnswer(card.requestId, outcome, scopes),
            })}
            {...(onApprovalWithdraw === undefined ? {} : {
              onWithdrawApproval: (card) => onApprovalWithdraw(card.requestId),
            })}
            {...(onClarificationAnswer === undefined ? {} : {
              onAnswerClarification: (card, answers) => onClarificationAnswer(card.requestId, answers),
            })}
            onAcknowledgeLapsed={(item) => {
              dismissedDockLapsedRef.current.add(item.requestId)
              bumpFallbackDock((t) => t + 1)
            }}
          />
          : null}
      </div>
      {stage.open
        ? <SessionArtifactStageHost stage={stage} artifacts={artifacts} subRuns={subRuns} sessionId={sessionId} matterRef={matterRef} execution={execution} companionBrowserEnabled={companionBrowserEnabled === true} companionInitialUrl={companionInitialUrl} toolResults={toolResults} {...(reviews === undefined ? {} : { reviews })} {...(onBusinessAction === undefined ? {} : { onBusinessAction })} {...(onApplyContentReview === undefined ? {} : { onApplyContentReview })} onSuggest={onSuggest} onArtifactOpen={onArtifactOpen} onArtifactClose={onArtifactClose} onArtifactFullscreen={onArtifactFullscreen} onArtifactWindow={onArtifactWindow} onObserve={onObserve} observeBusy={observeBusy} />
        : railVisible
          ? <ArtifactRail title={title} {...(turnProcess === undefined ? {} : { turnProcess })} turnStatusSummary={turnStatusSummary}
          {...(workflowSteps === null ? {} : { workflowProgress: <SessionWorkflowProgressRail steps={workflowSteps} /> })}
          {...(artifacts === undefined ? {} : { artifacts })}
          {...(onArtifactOpen === undefined ? {} : { onArtifactOpen })} {...(onArtifactRetry === undefined ? {} : { onArtifactRetry })}
          {...(onArtifactClose === undefined ? {} : { onArtifactClose })} {...(onArtifactFullscreen === undefined ? {} : { onArtifactFullscreen })}
          {...(effectivePreviewActive ? { previewControlsInToolbar: true, inert: effectivePreviewSingle } : {})}
          {...(onArtifactWindow === undefined ? {} : { onArtifactWindow })} {...(onObserve === undefined ? {} : { onObserve })}
          {...(observeBusy === undefined ? {} : { observeBusy })} {...(observeNote === undefined ? {} : { observeNote })}
          materialsContent={<MaterialsSection {...(attachments === undefined ? {} : { attachments })} />}
          {...(attachments !== undefined && attachments.state === 'read' ? { materialsCount: attachments.items.length } : {})}
          {...(effectiveParticipants === undefined ? {} : { participants: effectiveParticipants })}
          {...(companionBrowserEnabled === true ? { companionBrowser: <SessionCompanionBrowserPanel {...(companionInitialUrl === undefined ? {} : { initialUrl: companionInitialUrl })} {...(onSuggest === undefined ? {} : { onInsertExcerpt: (txt) => onSuggest(txt, true) })} /> } : {})}
          {...(turnStatusNodes.length > 0 ? {
            trajectory: <ul className="workspace-list sage-turn-trajectory" aria-label="执行轨迹">
              {turnStatusNodes.map((item) => <li className="matter-row" key={item.key} data-turn={item.turn === null ? undefined : String(item.turn)}>
                <strong>{item.turn === null ? '本轮' : `第 ${String(item.turn)} 轮`}</strong>
                <span>{item.headline}</span>
              </li>)}
            </ul>,
          } : {})}
          {...(sideChats !== null ? {
            ...(sideChats.state === 'read' ? { sideChatCount: sideChats.items.length } : {}),
            onOpenSideChatDrawer: openSideChat,
            sideChatDrawer: {
              open: sideChatDrawerOpen,
              openTick: sideChatOpenTick,
              localState: sideChatLocal,
              sideChats,
              quotedExcerpt: resolveSideChatQuotedExcerpt({ selection: sideChatSelection, messages, turns: turnStreams }),
              ...(onSuggest === undefined ? {} : { onAdoptToMain: (text: string) => onSuggest(text, true) }),
              onPromoteToTask: async (carriedSummary: string) => {
                if (matterRef !== undefined && matterRef !== '') {
                  const sourceSessionId = sessionId !== null && sessionId !== '' ? sessionId : matterRef
                  const sourceTurn = Math.max(0, turnStreams.length - 1)
                  const promoted = await promoteSideChatToTask({ carriedSummary, sourceSessionId, sourceTurn, expectedContextGeneration, ...(workspaceId === undefined ? {} : { preferredWorkspaceRef: workspaceId }) })
                  if (promoted.ok) { setReplyNote('已将侧边追问转为独立任务并切换至新会话。'); closeSideChat(); onPromoteMatterCreated?.(promoted.matterRef, promoted.carriedSummary); return }
                  const out = await forkDesktopDraft(carriedSummary, { sessionId: sourceSessionId, turn: sourceTurn })
                  if (out.ok) { setReplyNote('已将侧边追问转为独立任务草稿。'); closeSideChat(); return }
                }
                onSuggest?.(carriedSummary, false); closeSideChat()
              },
              ...(matterRef === undefined ? {} : { matterRef }),
              onClose: closeSideChat,
              ...(onSideChatChanged === undefined ? {} : { onChanged: onSideChatChanged }),
            },
          } : {})}
          techDetailOpenTick={openRailOrchestrationTick}
          techDetailSections={[
            ...(terminal !== null ? [{ id: 'terminal', label: '终端', content: <TerminalSection terminal={terminal} {...(onTerminalRead === undefined ? {} : { onRead: onTerminalRead })} /> }] : []),
            ...(jobs !== null ? [{ id: 'jobs', label: `任务${jobs.state === 'read' && jobs.jobs.length > 0 ? ` ${String(jobs.jobs.length)}` : ''}`, content: <JobsSection jobs={jobs} {...(onJobRead === undefined ? {} : { onRead: onJobRead })} /> }] : []),
            { id: 'archive', label: '档案', content: <SessionArchiveSection runs={runs} anchors={anchors} selected={selectedInputs} sessionId={sessionId} agentPreset={agentPreset} messages={messages} {...(onReadRuns === undefined ? {} : { onReadRuns })} {...(onMoreRuns === undefined ? {} : { onMoreRuns })} {...(onReadRunDetail === undefined ? {} : { onReadDetail: onReadRunDetail })} {...(onReadAnchors === undefined ? {} : { onReadAnchors })} {...(onLocateAnchor === undefined ? {} : { onLocateAnchor })} {...(onSelectInput === undefined ? {} : { onSelect: onSelectInput })} {...(onClearInput === undefined ? {} : { onClear: onClearInput })} /> },
            { id: 'orchestration', label: '协作流程', content: <OrchestrationSection {...(onOpenOrchestration === undefined ? {} : { onOpen: onOpenOrchestration })} /> },
          ]}
        />
        : null}
      {effectivePreviewActive ? <div className="session-preview-slot" data-preview-slot="true" aria-hidden="true" /> : null}
    </div>
  </section>
}
