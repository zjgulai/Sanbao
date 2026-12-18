import { ArtifactPreviewControls, ArtifactRail } from './session-artifact-rail.js'
import { SAGE_PREVIEW_PANEL_WIDTH } from '../../../contracts.js'
import { distanceFromTranscriptEnd, followDecision, followTargetScrollTop, isExplicitSend, nextAnchorState } from './session-scroll.js'; import { stabilizeInFlightMarkdownTable } from './stream-frame-coalescer.js'
import { SessionTitleEdit } from './session-title-edit.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { fetchSessionSubRuns, forkDesktopDraft, type DesktopSubRuns } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { SessionCompanionBrowserPanel } from './session-companion-browser.js'
import { SessionHeaderState } from './session-header-actions.js'
import { deriveWorkflowProgressSteps, SessionWorkflowProgressRail } from './session-workflow-progress-rail.js'
import { TerminalSection, JobsSection, SideChatsSection, SessionArchiveSection, MaterialsSection, OrchestrationSection } from './session-rail-sections.js'
import { SessionActionDock } from './session-action-dock.js'
import { MAX_VISIBLE_TURNS, SessionMainColumn } from './session-main-column.js'
import { assembleConversation, type FailureAction } from './session-assembly.js'
import {
  buildDeliveryAcceptanceViewModel,
  buildReviewReportViewModel,
  explainDesktopTurnFailure,
  turnFailureSummary,
} from './session-view-helpers.js'
export { explainDesktopTurnFailure }
import { useArtifactAutopen } from './use-artifact-autopen.js'
import { useSessionSuggestions } from './use-session-suggestions.js'
import { useSideChatLocalState } from './side-chat-local-state.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { DesktopAcceptance, DesktopArtifacts, DesktopReviews, DesktopUsage } from '../client/client.js'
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
  dockInComposer = false, localTokenWarning = null, suggestions, promptSuggestionsEnabled, openRailOrchestrationTick = 0, currentDraft,
}: DesktopSessionViewProps): ReactNode {
  const [railClosed, setRailClosed] = useState(() => consumeUiChromeRecoveryField('rightRailClosed') ?? true)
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
  const sideChatLocal = useSideChatLocalState(matterRef)
  const sideChatOpener = useRef<{ node: HTMLElement | null; matterRef: string | undefined } | null>(null)
  const openSideChat = (opener?: HTMLElement) => {
    if (!sideChatLocal.isCurrent()) return
    const active = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    sideChatOpener.current = { node: active?.closest('.reply-more-wrap')?.querySelector<HTMLElement>('button[aria-label="更多回复操作"]') ?? active, matterRef }
    setRailClosed(false)
    setSideChatOpenTick(value => value + 1)
    setSideChatDrawerOpen(true)
  }
  const closeSideChat = () => setSideChatDrawerOpen(false)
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

  const seenDockPendingIdsRef = useRef<Set<string>>(new Set())
  const dismissedDockLapsedRef = useRef<Set<string>>(new Set())
  const lastMatterForDockRef = useRef<string | undefined>(matterRef)
  if (lastMatterForDockRef.current !== matterRef) {
    lastMatterForDockRef.current = matterRef
    seenDockPendingIdsRef.current = new Set()
    dismissedDockLapsedRef.current = new Set()
  }

  useEffect(() => { setSideChatDrawerOpen(false) }, [matterRef])

  const previewActive = artifacts !== undefined && (artifacts.preview.state === 'opening' || artifacts.preview.state === 'ready')
  const previewExpanded = artifacts?.preview.state === 'ready' && artifacts.preview.expanded === true
  const previewLayout = useRef<HTMLDivElement>(null)
  const previewToolbar = useRef<HTMLDivElement>(null)
  const previewFocus = useRef<{ node: HTMLElement | null; matterRef: string | undefined } | null>(null)
  const previewWasSingle = useRef(false)
  const [previewFits, setPreviewFits] = useState(false)
  const previewSingle = previewActive && (previewExpanded || !previewFits)
  useLayoutEffect(() => {
    const page = previewLayout.current?.closest('.session-page')
    if (previewActive && previewFocus.current === null) {
      previewFocus.current = { node: document.activeElement instanceof HTMLElement ? document.activeElement : null, matterRef }
    }
    if (previewSingle) {
      const active = document.activeElement
      if (active instanceof HTMLElement && page?.contains(active) && !previewToolbar.current?.contains(active) && !active.closest('.session-header')) {
        previewFocus.current = { node: active, matterRef }
        previewToolbar.current?.querySelector<HTMLButtonElement>('button')?.focus()
      }
    } else if (!previewActive || previewWasSingle.current) {
      const previous = previewFocus.current
      const active = document.activeElement
      if (previous !== null && previous.matterRef === matterRef && (active === document.body || (active instanceof Node && previewToolbar.current?.contains(active)))) {
        const node = previous.node
        if (node?.isConnected && node.getClientRects().length > 0 && !node.closest('[inert]')) node.focus()
        else page?.querySelector<HTMLButtonElement>('.side-panel-toggle')?.focus()
      }
      if (!previewActive) previewFocus.current = null
    }
    previewWasSingle.current = previewSingle
  }, [previewActive, previewSingle, matterRef])
  useEffect(() => {
    if (!previewActive || previewLayout.current === null || typeof ResizeObserver === 'undefined') return
    const layout = previewLayout.current
    const measurePreviewSpace = () => {
      // The navigation is outside this region; only the actual remaining width selects the mode.
      const railWidth = railClosed ? 0 : 300
      setPreviewFits(layout.getBoundingClientRect().width >= SAGE_PREVIEW_PANEL_WIDTH + railWidth + 360)
    }
    measurePreviewSpace()
    const observer = new ResizeObserver(measurePreviewSpace)
    observer.observe(layout)
    return () => observer.disconnect()
  }, [previewActive, railClosed])
  useEffect(() => { if (previewActive) setRailClosed(false) }, [previewActive])
  useEffect(() => { if (openRailOrchestrationTick > 0) setRailClosed(false) }, [openRailOrchestrationTick])

  const autopen = useArtifactAutopen({
    matterRef: matterRef ?? null,
    ...(artifacts === undefined ? {} : { artifacts }),
    ...(onArtifactOpen === undefined ? {} : { onAutoOpen: (id) => { setRailClosed(false); void onArtifactOpen(id) } }),
  })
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

  const scroller = useRef<HTMLDivElement | null>(null)
  const transcriptEnd = useRef<HTMLDivElement | null>(null)
  const anchored = useRef(true)
  const scrollMemoryRef = useRef<Map<string, { readonly scrollTop: number; readonly anchored: boolean }>>(new Map())
  const activeScrollMatterRef = useRef<string | undefined>(matterRef)
  activeScrollMatterRef.current = matterRef
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const previousRoles = useRef<string[]>(messages.map((message) => message.role))

  const measure = (node: HTMLDivElement, end: HTMLElement): { readonly distancePx: number } => {
    const nodeRect = node.getBoundingClientRect()
    const endRect = end.getBoundingClientRect()
    return { distancePx: distanceFromTranscriptEnd({ scrollerBottom: nodeRect.bottom, transcriptEndBottom: endRect.bottom }) }
  }
  const followIfAnchored = (node: HTMLDivElement, end: HTMLElement): void => {
    const { distancePx } = measure(node, end)
    const decision = followDecision({ anchored: anchored.current, distancePx, scrollTop: node.scrollTop })
    if (decision.follow) node.scrollTop = decision.targetScrollTop
  }

  useLayoutEffect(() => {
    const node = scroller.current
    if (node === null || matterRef === undefined) return
    const saved = scrollMemoryRef.current.get(matterRef)
    if (saved !== undefined) {
      anchored.current = saved.anchored
      node.scrollTop = saved.scrollTop
      setShowScrollBottom(!saved.anchored)
    } else {
      anchored.current = true
      setShowScrollBottom(false)
    }
  }, [matterRef])

  useEffect(() => {
    const node = scroller.current
    if (node === null) return
    let rafId: number | null = null
    let pendingTrailing = false
    const flushScroll = (): void => {
      const end = transcriptEnd.current
      if (end === null) return
      const dist = measure(node, end).distancePx
      const isAnchored = nextAnchorState(anchored.current, dist)
      anchored.current = isAnchored
      const nextShow = !isAnchored && dist > 80
      setShowScrollBottom((prev) => (prev === nextShow ? prev : nextShow))
      const key = activeScrollMatterRef.current
      if (key !== undefined) {
        scrollMemoryRef.current.set(key, { scrollTop: node.scrollTop, anchored: isAnchored })
      }
    }
    const onScroll = (): void => {
      if (typeof requestAnimationFrame !== 'function') {
        flushScroll()
        return
      }
      if (rafId !== null) {
        pendingTrailing = true
        return
      }
      flushScroll()
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (pendingTrailing) {
          pendingTrailing = false
          flushScroll()
        }
      })
    }
    node.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      node.removeEventListener('scroll', onScroll)
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
    }
  }, [])
  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null) return
    if (streaming === null && readGeneralToggle('新消息保持在阅读起点', false)) return
    followIfAnchored(node, end)
  }, [streaming, messages.length, turnStreams.length])
  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    const roles = messages.map((message) => message.role)
    const sent = isExplicitSend(previousRoles.current.map((role) => ({ role })), roles.map((role) => ({ role })))
    previousRoles.current = roles
    if (node === null || end === null || !sent) return
    anchored.current = true
    node.scrollTop = followTargetScrollTop({ scrollTop: node.scrollTop, distancePx: measure(node, end).distancePx })
  }, [messages])
  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => followIfAnchored(node, end))
    observer.observe(node)
    const transcript = node.querySelector('.message-scroll')
    if (transcript instanceof HTMLElement) observer.observe(transcript)
    if (end.parentElement !== null) observer.observe(end.parentElement)
    return () => observer.disconnect()
  }, [])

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

  const focusActionDock = () => {
    const dock = document.querySelector<HTMLElement>('.sage-action-dock')
    if (dock === null) return
    dock.focus({ preventScroll: true })
    dock.scrollIntoView?.({ block: 'nearest' })
  }

  return <section className="session-page" aria-label="当前会话" data-rail={railVisible ? 'open' : 'closed'} data-preview-mode={previewActive ? (previewSingle ? 'single' : 'parallel') : undefined}>
    <header className="session-header">
      <SessionTitleEdit title={title} {...(matterRef === undefined ? {} : { matterRef })} {...(onTitleCommit === undefined ? {} : { onCommit: onTitleCommit })} {...(onSuggest === undefined ? {} : { onNote: (text: string) => setReplyNote(text) })} />
      <SessionHeaderState state={state} label={label} {...(agentPreset === undefined ? {} : { agentPreset })} />
      {workflowSteps !== null ? <span className="sage-rail-progress-pill" data-narrow-progress="true">{`运行进度 ${String(workflowDoneCount)}/4`}</span> : null}
      <button type="button" className="text-button side-panel-toggle" aria-label="侧面板"
        aria-pressed={railVisible} data-attention={railAttention ? 'true' : undefined}
        onClick={() => setRailClosed((value) => {
          const next = !value
          if (next) autopen.markManuallyClosed()
          return next
        })}>侧面板{railAttention ? <span className="rail-attention-dot" aria-hidden="true" /> : null}</button>
    </header>
    {previewActive ? <div ref={previewToolbar} className="session-preview-toolbar">
      <ArtifactPreviewControls artifacts={artifacts} onArtifactClose={onArtifactClose} onArtifactFullscreen={onArtifactFullscreen} onArtifactWindow={onArtifactWindow} />
    </div> : null}
    <div ref={previewLayout} className={`session-layout${previewActive ? ' preview-open' : ''}`}>
      <div className="session-main" inert={previewSingle}>
        <SessionMainColumn
          scrollerRef={scroller}
          transcriptEndRef={transcriptEnd}
          measureDistance={(node, end) => measure(node, end).distancePx}
          onAnchoredScrollBottom={() => { anchored.current = true; setShowScrollBottom(false) }}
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
          streaming={streaming === null ? streaming : stabilizeInFlightMarkdownTable(streaming)}
          streamingReasoning={streamingReasoning}
          streamPhase={streamPhase}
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
            onArtifactPreview: (id) => { setRailClosed(false); void onArtifactOpen(id) },
            onArtifactOpen: (id) => { void onArtifactOpen(id) },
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
          {...(workflowIntakeTitle === null ? {} : { workflowIntakeTitle, onDismissWorkflowIntake: () => setWorkflowIntakeTitle(null) })}
        />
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
      {railVisible
        ? <ArtifactRail title={title} {...(turnProcess === undefined ? {} : { turnProcess })} turnStatusSummary={turnStatusSummary}
          {...(workflowSteps === null ? {} : { workflowProgress: <SessionWorkflowProgressRail steps={workflowSteps} /> })}
          {...(artifacts === undefined ? {} : { artifacts })}
          {...(onArtifactOpen === undefined ? {} : { onArtifactOpen })} {...(onArtifactRetry === undefined ? {} : { onArtifactRetry })}
          {...(onArtifactClose === undefined ? {} : { onArtifactClose })} {...(onArtifactFullscreen === undefined ? {} : { onArtifactFullscreen })}
          {...(previewActive ? { previewControlsInToolbar: true, inert: previewSingle } : {})}
          {...(onArtifactWindow === undefined ? {} : { onArtifactWindow })} {...(onObserve === undefined ? {} : { onObserve })}
          {...(observeBusy === undefined ? {} : { observeBusy })} {...(observeNote === undefined ? {} : { observeNote })}
          materialsContent={<MaterialsSection {...(attachments === undefined ? {} : { attachments })} />}
          {...(attachments !== undefined && attachments.state === 'read' ? { materialsCount: attachments.items.length } : {})}
          {...(effectiveParticipants === undefined ? {} : { participants: effectiveParticipants })}
          {...(companionBrowserEnabled === true ? { companionBrowser: <SessionCompanionBrowserPanel {...(onSuggest === undefined ? {} : { onInsertExcerpt: (txt) => onSuggest(txt, true) })} /> } : {})}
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
              quotedExcerpt: turnStatusSummary ?? messages.filter((m) => m.role === 'assistant').at(-1)?.text.slice(0, 120) ?? null,
              ...(onSuggest === undefined ? {} : { onAdoptToMain: (text: string) => onSuggest(text, true) }),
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
      {previewActive ? <div className="session-preview-slot" data-preview-slot="true" aria-hidden="true" /> : null}
    </div>
  </section>
}
