import { ArtifactRail } from './session-artifact-rail.js'
import { distanceFromTranscriptEnd, followDecision, followTargetScrollTop, isAnchoredToEnd, isExplicitSend } from './session-scroll.js'
import { SessionTitleEdit } from './session-title-edit.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { fetchSessionSubRuns, forkDesktopDraft, type DesktopSubRuns } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { SessionCompanionBrowserPanel } from './session-companion-browser.js'
import { SessionHeaderState } from './session-header-actions.js'
import { TerminalSection, JobsSection, SideChatsSection, SessionArchiveSection, MaterialsSection, OrchestrationSection } from './session-rail-sections.js'
import { SessionActionDock } from './session-action-dock.js'
import { MAX_VISIBLE_TURNS, SessionMainColumn } from './session-main-column.js'
import { assembleConversation, type DeliveryAcceptanceViewModel, type FailureAction, type ReviewReportViewModel } from './session-assembly.js'
import { useArtifactAutopen } from './use-artifact-autopen.js'
import { useSessionSuggestions } from './use-session-suggestions.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { DesktopAcceptance, DesktopArtifacts, DesktopReviews } from '../client/client.js'
import type { DesktopApprovalGrantScope, DesktopApprovals, DesktopClarificationAnswer, DesktopClarifications, DesktopJobs, DesktopModelQueue, DesktopPendingItem, DesktopQueue, DesktopSideChats, DesktopTerminal, DesktopToolResults, DesktopTurnProcess } from './session.js'
import type { DesktopTurnStream } from './session-turns.js'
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
import type { DesktopObserveOutcome } from './run-log.js'
import type { SessionControlResult } from './session-controls.js'
import type { DesktopSessionEditRecord } from './session-edits.js'
import { useSessionMessageFlags } from './session-message-flag.js'
import { explainTurnFailure } from '../../turn-failure.js'
import { recordRelayFailure } from '../../../models/relay-hub-engine.js'
import { readGeneralToggle } from '../settings/settings-view.js'

export interface DesktopSessionViewProps {
  readonly title: string
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly paused: boolean
  readonly streamBroken: boolean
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
  readonly turnProcess?: DesktopTurnProcess
  readonly approvals?: DesktopApprovals | null
  readonly clarifications?: DesktopClarifications | null
  readonly modelQueue?: DesktopModelQueue | null
  readonly pending?: readonly DesktopPendingItem[]
  readonly queue?: DesktopQueue
  readonly terminal?: DesktopTerminal | null
  readonly jobs?: DesktopJobs | null
  readonly onTerminalRead?: (terminalId: string) => Promise<DesktopTerminalRead>
  readonly onJobRead?: (jobId: string, range?: { readonly offset?: number }) => Promise<DesktopJobRead>
  readonly toolResults?: DesktopToolResults | null
  readonly sideChats?: DesktopSideChats | null
  readonly matterRef?: string
  readonly onTitleCommit?: (title: string) => Promise<{ readonly ok: boolean, readonly code: string | null }>
  readonly sessionId?: string | null
  readonly agentPreset?: string | null
  readonly onSideChatChanged?: () => void
  readonly reviews?: DesktopReviews
  readonly onReviewsChanged?: () => void
  readonly onApprovalAnswer?: (requestId: string, outcome: 'allowed-once' | 'rejected', grantScopes?: readonly DesktopApprovalGrantScope[]) => Promise<SessionControlResult>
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
  readonly onRetryTurn?: (text: string) => void
  readonly onConfigureModels?: () => void
  readonly onOpenOrchestration?: () => void
  readonly dockInComposer?: boolean
  readonly localTokenWarning?: string | null
  readonly suggestions?: readonly string[]
  readonly promptSuggestionsEnabled?: boolean
  readonly openRailOrchestrationTick?: number
  readonly currentDraft?: string
}

export { TerminalSection, JobsSection, SideChatsSection, SessionArchiveSection, MaterialsSection, OrchestrationSection }

const DESKTOP_LICENSE_AUTH_PATTERN = /\b(?:403|permission|forbidden|license|subscription|seat|entitlement|plan)\b|许可证|权限|订阅|席位/iu
const MODEL_SETTINGS_FAILURE_KINDS: ReadonlySet<string> = new Set(['quota', 'throttled', 'credential', 'license', 'model-unavailable'])

/** ADR-0409 (QDR.S12): map canonical base LLM failure codes to user-readable explanations. */
export function explainDesktopTurnFailure(error: { readonly code: string, readonly message: string } | undefined): {
  readonly kind: string
  readonly label: string
  readonly summary: string
  readonly nextStep: string | null
} {
  if (error !== undefined) {
    if (error.code === 'QUOTA' || error.code === 'ACCOUNT_QUOTA') {
      return {
        kind: 'quota',
        label: '配额耗尽',
        summary: '当前模型服务商报告配额或余额不足，这一轮没有完成。',
        nextStep: '到模型设置里切换到其他可用模型，或在服务商侧补充额度后再发送。',
      }
    }
    if (error.code === 'RATE_LIMIT') {
      return {
        kind: 'throttled',
        label: '请求受限',
        summary: '模型服务提示请求太频繁，这一轮没有完成。',
        nextStep: '稍等几秒再发送，或在模型设置里换一个服务商。',
      }
    }
    if (error.code === 'AUTH') {
      if (DESKTOP_LICENSE_AUTH_PATTERN.test(error.message)) {
        return {
          kind: 'license',
          label: '账号授权受限',
          summary: '当前账号或套餐没有调用权限，这一轮没有完成。',
          nextStep: '去「设置 › 模型」检查授权，或改用其他模型。',
        }
      }
      return {
        kind: 'credential',
        label: '缺少凭证',
        summary: '这次调用提供的凭证未被模型服务接受，这一轮没有完成。',
        nextStep: '到设置的模型配置里核对凭证后重新发送。',
      }
    }
    if (error.code === 'INVALID_CREDENTIAL' || error.code === 'ACCOUNT_SIGN_IN_REQUIRED' || error.code === 'ACCOUNT_TOKEN_INVALID') {
      return {
        kind: 'credential',
        label: '缺少凭证',
        summary: '这次调用没有可用的有效凭证，请求没有发出去。',
        nextStep: '到设置的模型配置里补上凭证后重新发送。',
      }
    }
    if (error.code === 'SERVER') {
      return {
        kind: 'model-unavailable',
        label: '模型不可用',
        summary: '当前模型暂时无法响应，这一轮没有完成。',
        nextStep: '换一个模型，或稍后重新发送。',
      }
    }
  }
  return explainTurnFailure(error)
}

function turnFailureSummary(error: { readonly code: string, readonly message: string } | undefined): string {
  const explained = explainDesktopTurnFailure(error)
  return explained.nextStep === null ? explained.summary : `${explained.summary} ${explained.nextStep}`
}

export function DesktopSessionView({
  title, execution, lastTurnEnd, paused, streamBroken, messages, turns, messageEditableRefs, sessionEdits, messageFlags, onMessageFlagsChanged, replyError, lastCommand = null, streaming = null, streamPhase = 'idle', streamingReasoning = [],
  turnProcess, artifacts, acceptance, onAcceptanceChanged, attachments, participants, companionBrowserEnabled, workspace, onArtifactOpen, onArtifactRetry, onArtifactClose, onArtifactFullscreen, onArtifactWindow,
  approvals = null, clarifications = null, modelQueue = null, pending = [], queue = { state: 'read', occurrences: [], reason: null },
  terminal = null, jobs = null, sideChats = null, matterRef, sessionId = null, agentPreset = null, onSideChatChanged, reviews, onReviewsChanged, onTitleCommit,
  onApprovalAnswer, onApprovalWithdraw, onGrantRevoke, workspaceRoot, onClarificationAnswer, onPendingChange, onQueueChange, onVerifyQueue, onTerminalRead, onJobRead,
  runs = null, selectedInputs = [], onReadRuns, onMoreRuns, onReadRunDetail,
  onSelectInput, onClearInput, onObserve, observeBusy, observeNote, onOpenExternal, onSuggest, onRetryTurn, onConfigureModels, onOpenOrchestration,
  dockInComposer = false, localTokenWarning = null, suggestions, promptSuggestionsEnabled, openRailOrchestrationTick = 0, currentDraft,
}: DesktopSessionViewProps): ReactNode {
  const [railClosed, setRailClosed] = useState(true)
  const [sideChatDrawerOpen, setSideChatDrawerOpen] = useState(false)
  const [replyMenuOpen, setReplyMenuOpen] = useState(false)
  const [replyNote, setReplyNote] = useState('')
  const [feedbackRequestId, setFeedbackRequestId] = useState<string | null>(null)
  const [subRuns, setSubRuns] = useState<DesktopSubRuns | null>(null)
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
    const onChange = (ev: MediaQueryListEvent) => { if (ev.matches) setRailClosed(true) }
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    if (!replyMenuOpen) return
    const onKey = (ev: globalThis.KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); setReplyMenuOpen(false) } }
    const onPointer = (ev: PointerEvent) => { if (ev.target instanceof Element && !ev.target.closest('.reply-more-wrap')) setReplyMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer) }
  }, [replyMenuOpen])

  const assistantTurn = turnProcess?.turn ?? null
  const { flagControls, assistantFlagged, userFlagProps, userFlagPropsForRef, toggleAssistantFlag } = useSessionMessageFlags({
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

  useEffect(() => {
    const node = scroller.current
    if (node === null) return
    const onScroll = (): void => {
      const end = transcriptEnd.current
      if (end === null) return
      const dist = measure(node, end).distancePx
      const isAnchored = isAnchoredToEnd(dist)
      anchored.current = isAnchored
      setShowScrollBottom(!isAnchored && dist > 80)
    }
    node.addEventListener('scroll', onScroll, { passive: true })
    return () => node.removeEventListener('scroll', onScroll)
  })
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
      if (!((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.key.toLowerCase() === 'f')) return
      if (sessionId === undefined || sessionId === null || sessionId === '' || lastAssistantIndex < 0) return
      ev.preventDefault()
      const msg = messages[lastAssistantIndex]
      if (msg === undefined) return
      void forkDesktopDraft(msg.text, { sessionId, turn: lastAssistantIndex }).then((out) => {
        setReplyNote(out.ok ? `已新建任务草稿 ${out.draftId ?? ''}（来源：会话 ${sessionId} 第 ${String(lastAssistantIndex)} 轮）。` : explainRefusal('新建任务未完成', out.code ?? 'draft-unavailable'))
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

  const lastFlatUser = [...messages].reverse().find((item) => item.role === 'user')?.text ?? null
  const lastTurnUser = [...turnStreams].reverse().flatMap((t) => [...t.parts].reverse()).find((p) => p.kind === 'user')?.text ?? null
  const lastUserPrompt = lastFlatUser ?? lastTurnUser
  const visibleTurns = !streamBroken && turnStreams.length > MAX_VISIBLE_TURNS
    ? turnStreams.slice(-MAX_VISIBLE_TURNS)
    : turnStreams

  const explainedFailure = lastTurnEnd === 'error' || replyError !== undefined ? explainDesktopTurnFailure(replyError) : null
  const failureActions: FailureAction[] = []
  if (lastUserPrompt !== null && onRetryTurn !== undefined) failureActions.push('retry')
  if (onConfigureModels !== undefined && replyError !== undefined && explainedFailure !== null && MODEL_SETTINGS_FAILURE_KINDS.has(explainedFailure.kind)) {
    failureActions.push('open-settings')
  }
  const failureCopy = explainedFailure === null
    ? undefined
    : { title: explainedFailure.label, body: turnFailureSummary(replyError), action: '重试' }

  const deliveryAcceptance: DeliveryAcceptanceViewModel | null = artifacts?.state === 'read' && artifacts.cards.length > 0
    && (visibleTurns.length > 0 || (messages.length > 0 && lastAssistantIndex === messages.length - 1))
    ? {
        ...(matterRef === undefined ? {} : { matterRef }),
        summary: `本轮共生成 ${String(artifacts.cards.length)} 份成果`,
        verdict: matterRef !== undefined && acceptance?.state === 'read' && acceptance.locks.some((l) => l.matterRef === matterRef)
          ? 'locked'
          : matterRef !== undefined && acceptance?.state === 'read'
            ? (acceptance.decisions.filter((d) => d.matterRef === matterRef).at(-1)?.outcome ?? 'pending')
            : acceptance?.state === 'unavailable' ? 'unavailable' : 'pending',
        items: artifacts.cards.map((c) => ({ name: c.name, state: c.state })),
      }
    : null

  const scopedReports = reviews?.state === 'read' && matterRef !== undefined
    ? reviews.reports.filter((r) => r.matterId === matterRef)
    : []
  const reviewReport: ReviewReportViewModel | null = scopedReports.length > 0 && reviews?.state === 'read'
    ? { report: scopedReports[0]!, findings: reviews.findings.filter((f) => f.reportId === scopedReports[0]!.reportId) }
    : null

  const nodes = assembleConversation({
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
            requestId: r.requestId, outcome: r.outcome, submittedAt: r.submittedAt, verifyOnly: r.verifyOnly,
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
    commandResult: lastCommand === null ? null : {
      command: lastCommand.kind,
      title: lastCommand.kind === 'success' ? '命令已完成' : '命令失败',
      body: lastCommand.text ?? '',
      status: lastCommand.kind === 'success' ? 'ok' : 'error',
    },
    mgtAdvisor: isMgtAdvisoryRef(agentPreset),
    localTokenWarning,
    failureTechDetail: replyError?.message ?? null,
  })

  const effectiveParticipants = participants !== undefined ? participants : (reviews?.state === 'read' && matterRef !== undefined
    ? [...new Set(reviews.reports.filter((r) => r.matterId === matterRef).flatMap((r) => r.expertIds))].map((eid) => {
        const exp = EXPERT_REGISTRY.experts.find((e) => e.id === eid)
        return { id: eid, name: exp?.alias ?? eid, role: exp?.title ?? '协同审核专家' }
      })
    : undefined)

  const railVisible = !railClosed
  const railAttention = railClosed && ((artifacts?.state === 'read' && artifacts.cards.length > 0) || (attachments?.state === 'read' && attachments.items.length > 0))
  const turnStatusNodes = nodes.filter((n): n is Extract<typeof n, { kind: 'turn-status' }> => n.kind === 'turn-status')
  const turnStatusSummary = turnStatusNodes.at(-1)?.headline ?? null

  const pendingApprovals = approvals?.state === 'read' ? approvals.pending : []
  for (const card of pendingApprovals) seenDockPendingIdsRef.current.add(card.requestId)
  const pendingClarifications = clarifications?.state === 'read' ? clarifications.pending : []
  const activeNewlyLapsed = (approvals?.state === 'read' ? (approvals.lapsed ?? []) : [])
    .filter((item) => seenDockPendingIdsRef.current.has(item.requestId) && !dismissedDockLapsedRef.current.has(item.requestId))
  const fallbackDockVisible = dockInComposer !== true && (pendingApprovals.length > 0 || pendingClarifications.length > 0 || activeNewlyLapsed.length > 0)

  const focusActionDock = () => {
    const dock = document.querySelector<HTMLElement>('.sage-action-dock')
    if (dock === null) return
    dock.focus({ preventScroll: true })
    dock.scrollIntoView?.({ block: 'nearest' })
  }

  return <section className="session-page" aria-label="当前会话" data-rail={railVisible ? 'open' : 'closed'}>
    <header className="session-header">
      <SessionTitleEdit title={title} {...(matterRef === undefined ? {} : { matterRef })} {...(onTitleCommit === undefined ? {} : { onCommit: onTitleCommit })} {...(onSuggest === undefined ? {} : { onNote: (text: string) => setReplyNote(text) })} />
      <SessionHeaderState state={state} label={label} {...(agentPreset === undefined ? {} : { agentPreset })} />
      <button type="button" className="text-button side-panel-toggle" aria-label="侧面板"
        aria-pressed={railVisible} data-attention={railAttention ? 'true' : undefined}
        onClick={() => setRailClosed((value) => {
          const next = !value
          if (next) autopen.markManuallyClosed()
          return next
        })}>侧面板{railAttention ? <span className="rail-attention-dot" aria-hidden="true" /> : null}</button>
    </header>
    <div className={`session-layout${previewActive ? ' preview-open' : ''}`}>
      <div className="session-main">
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
          onToggleAssistantFlag={toggleAssistantFlag}
          execution={execution}
          lastTurnEnd={lastTurnEnd}
          streamBroken={streamBroken}
          streaming={streaming}
          streamingReasoning={streamingReasoning}
          streamPhase={streamPhase}
          approvals={approvals}
          clarifications={clarifications}
          pending={pending}
          queue={queue}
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
          {...(sideChats !== null ? { onOpenSideChat: () => { setRailClosed(false); setSideChatDrawerOpen(true) } } : {})}
          {...(onSuggest === undefined ? {} : { onSuggest })}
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
        />
        {fallbackDockVisible
          ? <SessionActionDock
            approvals={approvals?.state === 'read' ? { ...approvals, lapsed: activeNewlyLapsed } : approvals}
            clarifications={clarifications}
            {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
            {...(onApprovalAnswer === undefined ? {} : {
              onAnswerApproval: (card, outcome, scopes) => onApprovalAnswer(card.requestId, outcome, scopes),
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
          {...(artifacts === undefined ? {} : { artifacts })}
          {...(onArtifactOpen === undefined ? {} : { onArtifactOpen })} {...(onArtifactRetry === undefined ? {} : { onArtifactRetry })}
          {...(onArtifactClose === undefined ? {} : { onArtifactClose })} {...(onArtifactFullscreen === undefined ? {} : { onArtifactFullscreen })}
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
            onOpenSideChatDrawer: () => setSideChatDrawerOpen(true),
            sideChatDrawer: {
              open: sideChatDrawerOpen,
              sideChats,
              ...(matterRef === undefined ? {} : { matterRef }),
              onClose: () => setSideChatDrawerOpen(false),
              ...(onSideChatChanged === undefined ? {} : { onChanged: onSideChatChanged }),
            },
          } : {})}
          techDetailOpenTick={openRailOrchestrationTick}
          techDetailSections={[
            ...(terminal !== null ? [{ id: 'terminal', label: '终端', content: <TerminalSection terminal={terminal} {...(onTerminalRead === undefined ? {} : { onRead: onTerminalRead })} /> }] : []),
            ...(jobs !== null ? [{ id: 'jobs', label: `任务${jobs.state === 'read' && jobs.jobs.length > 0 ? ` ${String(jobs.jobs.length)}` : ''}`, content: <JobsSection jobs={jobs} {...(onJobRead === undefined ? {} : { onRead: onJobRead })} /> }] : []),
            { id: 'archive', label: '档案', content: <SessionArchiveSection runs={runs} selected={selectedInputs} {...(onReadRuns === undefined ? {} : { onReadRuns })} {...(onMoreRuns === undefined ? {} : { onMoreRuns })} {...(onReadRunDetail === undefined ? {} : { onReadDetail: onReadRunDetail })} {...(onSelectInput === undefined ? {} : { onSelect: onSelectInput })} {...(onClearInput === undefined ? {} : { onClear: onClearInput })} /> },
            { id: 'orchestration', label: '协作流程', content: <OrchestrationSection {...(onOpenOrchestration === undefined ? {} : { onOpen: onOpenOrchestration })} /> },
          ]}
        />
        : null}
    </div>
  </section>
}
