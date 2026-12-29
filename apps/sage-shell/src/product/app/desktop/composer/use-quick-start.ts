/** ADR-0449 quick start (frame 03 → 04): the first message with no session prepares a matter draft
 *  and shows the 开工确认卡; 开始执行 converts, adopts 「未关联工作区」, links, selects, then sends.
 *  quick-start.ts owns the route chain; this hook owns only the card's UI state. The confirm card's
 *  交付物/责任方 are user-editable declarations — edited values re-fingerprint the confirmation
 *  before convert, so what the card showed is what the matter records. */
import { useEffect, useRef, useState } from 'react'
import type { DesktopReadState } from '../session/session-controller.js'
import type { DesktopSession, DesktopSessionAction } from '../session/session.js'
import type { ComposerWorkspacePick } from './composer-workspace-pick.js'
import type { QuickStartView } from '../desktop-home-content.js'
import { prepareQuickStart, startQuickMatter, fetchKickoffPlan, QUICK_START_FIELDS, type KickoffPlanState, type QuickStartPrepared } from './quick-start.js'
import { parseKnowledgeSelectionIntent, type KnowledgeSelectionIntent } from '../../../../domain/evo-contracts.js'
import { describeReasonFamily, recordRefusal } from '../ui/reason-copy.js'
import { useDesktopCopy } from '../ui/i18n.js'

interface QuickSendTarget {
  readonly matterRef: string
  readonly text: string
  readonly agentPreset?: string
  readonly knowledgeSelection?: KnowledgeSelectionIntent
}

export function useQuickStart({ state, session, actOnSession, refreshNow, setNotice, pendingWorkspace, clearWorkspacePick, agentPreset, pendingKbIds, pendingKbExcludedIds, clearPendingKb, changeDraft, onStartedMatter }: {
  readonly state: DesktopReadState
  readonly session: DesktopSession | undefined
  readonly actOnSession: (kind: DesktopSessionAction['kind'], options?: { readonly mode?: 'queue' | 'steer'; readonly agentPreset?: string; readonly knowledgeSelection?: KnowledgeSelectionIntent }) => Promise<void>
  readonly refreshNow: () => void
  readonly setNotice: (message: string) => void
  readonly pendingWorkspace: ComposerWorkspacePick | null
  readonly clearWorkspacePick: () => void
  readonly agentPreset?: string
  readonly pendingKbIds?: readonly string[]
  readonly pendingKbExcludedIds?: readonly string[]
  readonly clearPendingKb?: () => void
  readonly changeDraft?: (text: string) => void
  readonly onStartedMatter?: (matterRef: string) => void
}): { readonly begin: (text: string) => Promise<void>, readonly view: QuickStartView | undefined } {
  const copy = useDesktopCopy()
  const [quickStart, setQuickStart] = useState<{ readonly phase: 'preparing' } | { readonly phase: 'confirm', readonly prepared: QuickStartPrepared } | { readonly phase: 'starting' } | null>(null)
  const [kickoffFields, setKickoffFields] = useState<{ readonly deliverable: string, readonly responsibility: string }>({ deliverable: QUICK_START_FIELDS.deliverable, responsibility: QUICK_START_FIELDS.responsibility })
  const [kickoffPlan, setKickoffPlan] = useState<KickoffPlanState>({ state: 'loading' })
  // Lock the exact newly created matterRef and send snapshot so an existing session (Task #1)
  // can never consume Task #2's first message while refreshNow() is still in flight.
  const quickSendTargetRef = useRef<QuickSendTarget | null>(null)
  const pendingTextRef = useRef('')
  // 取消/重开后迟到的规划回包不得覆盖新卡片——draftId 代次就是令牌。
  const planToken = useRef(0)
  useEffect(() => {
    const target = quickSendTargetRef.current
    if (target === null || session === undefined || session.context.matterRef !== target.matterRef) return
    quickSendTargetRef.current = null
    setQuickStart(null)
    onStartedMatter?.(target.matterRef)
    // session-controller swaps draft text to the destination matter's saved draft (empty for a new
    // matter), so write the snapshotted prompt into the new matter synchronously before send.
    if (target.text !== '') changeDraft?.(target.text)
    void actOnSession('send', {
      ...(target.agentPreset === undefined ? {} : { agentPreset: target.agentPreset }),
      ...(target.knowledgeSelection === undefined ? {} : { knowledgeSelection: target.knowledgeSelection }),
    })
  }, [session, actOnSession, changeDraft, onStartedMatter])
  const begin = async (text: string): Promise<void> => {
    if (quickStart !== null) return
    pendingTextRef.current = text
    setKickoffFields({ deliverable: QUICK_START_FIELDS.deliverable, responsibility: QUICK_START_FIELDS.responsibility })
    setKickoffPlan({ state: 'loading' })
    setQuickStart({ phase: 'preparing' })
    const prepared = await prepareQuickStart(text)
    if (prepared.state === 'refused') {
      setQuickStart(null)
      recordRefusal(`开工确认卡 ${prepared.step}`, prepared.code)
      setNotice(`未能生成开工确认卡：${describeReasonFamily(prepared.code)}。草稿已保留。`)
      return
    }
    setQuickStart({ phase: 'confirm', prepared: prepared.value })
    // 帧 04：规划是一次有界模型回合，与确认卡并行——卡片先到，计划段随后填入或具名失败。
    const token = ++planToken.current
    void fetchKickoffPlan(prepared.value.draftId).then((plan) => {
      if (planToken.current === token) setKickoffPlan(plan)
    })
  }
  const confirm = async (): Promise<void> => {
    if (quickStart === null || quickStart.phase !== 'confirm') return
    const gen = state.kind === 'read' ? state.activeContext?.contextGeneration ?? null : null
    if (gen === null) { setNotice('当前上下文代次未读到，暂不能开始；请稍后重试。'); return }
    const deliverable = kickoffFields.deliverable.trim()
    const responsibility = kickoffFields.responsibility.trim()
    if (deliverable === '' || responsibility === '') { setNotice(copy.home.kickoffFieldsEmpty); return }
    const edited = deliverable !== QUICK_START_FIELDS.deliverable || responsibility !== QUICK_START_FIELDS.responsibility
    const toSelect = pendingKbIds ?? []
    const toExclude = pendingKbExcludedIds ?? []
    const rawSelection = toSelect.length > 0
      ? { mode: 'explicit_selected', selectedKbIds: toSelect.filter((id) => id !== ''), strictFailClosed: true }
      : toExclude.length > 0
        ? { mode: 'explicit_none' }
        : undefined
    const selection: KnowledgeSelectionIntent | null = rawSelection === undefined
      ? null
      : parseKnowledgeSelectionIntent(rawSelection)
    const promptText = pendingTextRef.current !== '' ? pendingTextRef.current : quickStart.prepared.goal
    const presetSnapshot = agentPreset
    setQuickStart({ phase: 'starting' })
    const started = await startQuickMatter(quickStart.prepared, gen, pendingWorkspace?.workspaceId,
      edited ? { deliverable, responsibility } : undefined)
    if (started.state === 'refused') {
      setQuickStart(null)
      recordRefusal(`开工受理 ${started.step}`, started.code)
      setNotice(`开工未受理：${describeReasonFamily(started.code)}。草稿已保留。`)
      return
    }
    quickSendTargetRef.current = {
      matterRef: started.value.matterRef,
      text: promptText,
      ...(presetSnapshot === undefined ? {} : { agentPreset: presetSnapshot }),
      ...(selection === null ? {} : { knowledgeSelection: selection }),
    }
    if (toSelect.length > 0 || toExclude.length > 0) clearPendingKb?.()
    clearWorkspacePick()
    // Clear the previous matter's draft slot so Task #2's prompt never lingers on Task #1.
    if (session !== undefined) changeDraft?.('')
    refreshNow()
  }
  const view: QuickStartView | undefined = quickStart === null ? undefined
    : quickStart.phase === 'confirm'
      ? { phase: 'confirm', goal: quickStart.prepared.goal, plan: kickoffPlan,
        deliverable: kickoffFields.deliverable, responsibility: kickoffFields.responsibility,
        onDeliverableChange: (value) => setKickoffFields((current) => ({ ...current, deliverable: value })),
        onResponsibilityChange: (value) => setKickoffFields((current) => ({ ...current, responsibility: value })),
        ...(pendingWorkspace === null ? {} : { workspaceTitle: pendingWorkspace.title }),
        onStart: () => { void confirm() }, onCancel: () => setQuickStart(null) }
      : { phase: quickStart.phase }
  return { begin, view }
}
