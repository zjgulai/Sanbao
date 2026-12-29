import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ComposerBindingsRow } from './composer-bindings-row.js'; import { ComposerMultimodalSoftHint } from './composer-runtime-bar.js'; import { isComposerMultimodalBlocked, restoreComposerMultimodalModel, useComposerDshPermission } from './composer-dsh-wiring.js'
import { ComposerChipStrip } from './composer-chip-strip.js'
import { FirstConnectGuide } from './first-connect-guide.js'
import { ComposerHints } from './composer-hints.js'
import { useComposerKnowledgeState } from './composer-knowledge-chips.js'
import { ComposerExpertEntry } from './composer-expert-picker.js'
import { ComposerInputsEntry } from './composer-inputs-entry.js'
import { ComposerMaterialsEntry } from './composer-materials-entry.js'
import { buildComposerSlashSuggestions, ComposerPreSendPreviewBar, ComposerSlashMenu, formatWorkspaceFileReference, type SlashMenuItem } from './composer-slash-and-preview.js'
import { composerLifecycle10StateOf, composerStateOf, composerStatusLineOf } from './composer-state.js'
import { ComposerDropOverlay, ComposerPasteChips, mergeFoldedPastesWithDraft, useComposerFoldedPastes } from './composer-paste-and-drop.js'
import { makeWorkspaceRulesInjector } from './composer-workspace-rules.js'
import { DownloadsIntakePill } from './downloads-intake-pill.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { ALL_CROSS_BORDER_RELAY_STORIES, buildCrossBorderGoalConvergence, buildCrossBorderLoopSchedule, buildCrossBorderSpecContract, buildCrossBorderWakerFlow, CROSS_BORDER_RELAY_STORIES, distillCrossBorderMemoryDream, evaluateBetterHarnessAudit, evaluateCrossBorderTeamInsights, evaluateMatterOutcomeRubric, evaluateUltraReviewTriad, formatSlashCommandHelpMarkdown, expandCommerceSlash, optimizeCrossBorderPrompt, scanListingCompliance, SLASH_COMMAND_REGISTRY, type ExtendedRelayStoryId } from '../../../commerce/overseas-commerce-engine.js'
import { createDesktopPlan } from '../session/plans.js'
import { estimateSessionUsageLedger, evaluateModelRoutingMatrix } from '../../../models/relay-hub-engine.js'
import { selectDesktopInput } from '../session/session-family.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { DesktopAttachmentStatus } from './attachments.js'
import type { DesktopInputSelections, DesktopLocalTokenLimits, DesktopReadoutKnowledge, DesktopSessionPlanMode } from '../client/client.js'
import type { KnowledgeSelectionIntent } from '../../../../domain/evo-contracts.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import type { Page } from '../desktop-home-content.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import { SUBMIT_GATE_LABEL, type DesktopQueue, type DesktopSubmitGate } from '../session/session.js'
import { readPreferredSendShortcut } from '../settings/settings-view.js'
import { receiptCode, useComposerAttachments, useComposerModeAndSelections } from './use-composer-attachments.js'

export { receiptCode, expandCommerceSlash }

export interface DesktopComposerProps {
  readonly draft: string; readonly changeDraft: (text: string) => void
  readonly notice: string; readonly setNotice: (text: string) => void; readonly navigate: (page: Page) => void
  readonly busy: boolean; readonly uncertain: boolean; readonly hasSession: boolean
  readonly executing: boolean; readonly paused: boolean
  readonly contextUsage: DesktopContextUsage | null; readonly localTokenLimits?: DesktopLocalTokenLimits | null
  readonly workspaceRoot: string | undefined
  readonly onAction: (kind: 'send' | 'stop' | 'resume', options?: { readonly mode?: 'queue' | 'steer'; readonly knowledgeSelection?: KnowledgeSelectionIntent; readonly knowledgeSummary?: string }) => Promise<void>
  readonly modelRoutesController: ModelRoutesController
  readonly catalogDefault?: string
  readonly onConfigureModels?: () => void
  readonly matterRef?: string
  readonly canSubmit?: boolean
  readonly submitBlocked?: DesktopSubmitGate | null
  readonly inputSelections?: DesktopInputSelections
  readonly sessionPlanMode?: DesktopSessionPlanMode
  readonly attachments?: DesktopAttachmentStatus
  readonly activeExpert?: ExpertRecord | null
  readonly expertRoster?: DesktopExpertRoster
  readonly expertLocked?: boolean
  readonly onClearExpert?: () => void
  readonly onForkWithSummary?: () => void
  readonly onPickExpert?: (expert: ExpertRecord | null) => void
  readonly onRefreshState?: () => void
  readonly observedArtifactCount?: number
  readonly acceptedPlanStepCount?: number
  readonly queue?: DesktopQueue
  readonly onAddWorkspace?: () => void
  readonly pendingWorkspace?: { readonly workspaceId: string, readonly title: string, readonly path: string } | null
  readonly onClearWorkspacePick?: () => void
  readonly sessionCommands?: readonly { readonly name: string, readonly description: string, readonly hint?: string }[]
  readonly sessionGoal?: { readonly objective: string, readonly phase: string, readonly roundsStarted: number | null, readonly maxGoalRounds: number | null, readonly activation: string | null } | null
  readonly sessionColumn?: boolean
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly onOpenConnectors?: () => void
  readonly pendingKnowledgeBaseIds?: readonly string[]
  readonly pendingKnowledgeExcludedBaseIds?: readonly string[]
  readonly onTogglePendingKnowledgeBase?: (baseId: string, nextSelected: boolean) => void
  readonly onClearPendingKnowledgeBaseIds?: () => void
  readonly initialSelection?: { readonly start: number; readonly end: number } | null; readonly restoreFocusOnMount?: boolean; readonly onSelectionTrack?: (selection: { readonly start: number; readonly end: number }) => void; readonly companionBrowserOpen?: boolean; readonly onToggleCompanionBrowser?: (next: boolean) => void; readonly sandboxMode?: 'workspace-write' | 'read-only'
}

export function Composer({ draft, changeDraft, notice, setNotice, navigate, busy, uncertain, hasSession, executing, paused, contextUsage, localTokenLimits, workspaceRoot, onAction, modelRoutesController, catalogDefault, onConfigureModels, matterRef, canSubmit, submitBlocked, inputSelections, sessionPlanMode, attachments, activeExpert, expertRoster, expertLocked = false, onClearExpert, onForkWithSummary, onPickExpert, onRefreshState, observedArtifactCount = 0, acceptedPlanStepCount = 0, queue, onAddWorkspace, pendingWorkspace = null, onClearWorkspacePick, sessionCommands, sessionGoal, sessionColumn = false, readoutKnowledge, pendingKnowledgeBaseIds, pendingKnowledgeExcludedBaseIds, onTogglePendingKnowledgeBase, onClearPendingKnowledgeBaseIds, initialSelection = null, restoreFocusOnMount = false, onSelectionTrack, onOpenConnectors, companionBrowserOpen, onToggleCompanionBrowser, sandboxMode }: DesktopComposerProps): ReactNode {
  const kb = useComposerKnowledgeState({
    hasSession, setNotice, selectionLocked: executing && hasSession,
    ...(matterRef === undefined ? {} : { matterRef }),
    ...(activeExpert === undefined ? {} : { activeExpert }),
    ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
    ...(inputSelections === undefined ? {} : { inputSelections }),
    ...(pendingKnowledgeBaseIds === undefined ? {} : { pendingBaseIds: pendingKnowledgeBaseIds }),
    ...(pendingKnowledgeExcludedBaseIds === undefined ? {} : { pendingExcludedBaseIds: pendingKnowledgeExcludedBaseIds }),
    ...(onTogglePendingKnowledgeBase === undefined ? {} : { onTogglePendingBase: onTogglePendingKnowledgeBase }),
    ...(onClearPendingKnowledgeBaseIds === undefined ? {} : { onClearPendingBaseIds: onClearPendingKnowledgeBaseIds }),
    ...(onRefreshState === undefined ? {} : { onRefreshState }),
  })
  const composing = useRef(false); const composerCardRef = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLTextAreaElement>(null); const focusInput = () => inputRef.current?.focus({ preventScroll: true })
  const [openEntry, setOpenEntry] = useState<'materials' | 'expert' | 'inputs' | null>(null)
  const [slashActive, setSlashActive] = useState(0)
  const [slashDismissedFor, setSlashDismissedFor] = useState<string | null>(null)
  const [slashPlacement, setSlashPlacement] = useState<'above' | 'below'>('above')
  const [slashMaxHeight, setSlashMaxHeight] = useState<number>(320)
  const [reasoningDepth, setReasoningDepth] = useState<'fast' | 'deep'>('fast')
  const [focused, setFocused] = useState(false); const [imeActive, setImeActive] = useState(false)
  const { permissionPreset, changePermissionPreset } = useComposerDshPermission({ sandboxMode, setNotice, onRefreshState })
  const [multimodalModelLabel, setMultimodalModelLabel] = useState<string | null>(null)
  useEffect(() => { setMultimodalModelLabel(null) }, [catalogDefault])
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onDefaultChanged = (): void => { setMultimodalModelLabel(null) }
    window.addEventListener('sage:model-default-changed', onDefaultChanged)
    return () => { window.removeEventListener('sage:model-default-changed', onDefaultChanged) }
  }, [])
  const activeModelLabel = multimodalModelLabel ?? (catalogDefault !== undefined && catalogDefault.trim() !== '' ? catalogDefault.trim() : '自动')
  const pastes = useComposerFoldedPastes()
  const { mode, pickMode, closeMode, skill, setSkill, plugin, setPlugin } = useComposerModeAndSelections({
    inputSelections, sessionPlanMode, hasSession, focusInput, setNotice, onRefreshState,
  })
  const {
    pickBusy, pickNote, attBusyId, dragActive, setDragActive, visibleAttachments,
    pickFiles, uploadAttachmentItem, cancelAttachmentItem, adoptDroppedFiles, uploadPendingCandidates,
  } = useComposerAttachments({ attachments, matterRef, workspaceRoot, setNotice, onRefreshState })

  useEffect(() => { if (!hasSession) focusInput() }, [hasSession])
  useEffect(() => {
    if (!restoreFocusOnMount) return
    const el = inputRef.current
    if (el === null) return
    el.focus({ preventScroll: true })
    if (initialSelection !== null) {
      const start = Math.max(0, Math.min(initialSelection.start, el.value.length))
      const end = Math.max(start, Math.min(initialSelection.end, el.value.length))
      el.setSelectionRange?.(start, end)
    }
  }, [])
  const reportSelection = (el: HTMLTextAreaElement | null) => {
    if (el !== null) onSelectionTrack?.({ start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length })
  }
  const probeAndInjectWorkspaceRules = makeWorkspaceRulesInjector({ workspaceRoot, draft, matterRef, changeDraft, setNotice })
  const expandSlashCommand = (raw: string): boolean => {
    const trimmed = raw.trim()
    if (trimmed === '/help') {
      changeDraft(formatSlashCommandHelpMarkdown())
      return true
    }
    if (trimmed === '/plan') {
      pickMode('plan')
      changeDraft('')
      return true
    }
    if (trimmed.startsWith('/spec')) {
      const topic = trimmed.slice('/spec'.length).trim()
      const spec = buildCrossBorderSpecContract(topic, activeExpert?.title)
      changeDraft(spec.specMarkdown)
      if (matterRef !== undefined) {
        void createDesktopPlan({ matterRef, title: spec.specTitle, steps: [...spec.planSteps] }).then((res) => {
          if (res.kind === 'ok') {
            setNotice(`已创建四段式业务规格计划「${spec.specTitle}」（${res.planId}）。`)
            onRefreshState?.()
          } else {
            setNotice(res.kind === 'refused'
              ? `已生成执行方案草稿，${explainRefusal('保存计划没成功', res.code)}`
              : '已生成执行方案草稿，请在「协作流程」页确认是否保存成功。')
          }
        })
      }
      return true
    }
    if (trimmed.startsWith('/selfcheck') || trimmed.startsWith('/harness')) {
      const matchedPrefix = trimmed.startsWith('/selfcheck') ? '/selfcheck' : '/harness'
      const payload = trimmed.slice(matchedPrefix.length).trim() || '（先写下商品与成本数据，再做检查）'
      const realArtifactCount = observedArtifactCount > 0 ? observedArtifactCount : visibleAttachments.length
      const realPlanSteps = acceptedPlanStepCount > 0 ? acceptedPlanStepCount : (mode !== null || (sessionPlanMode?.state === 'read' && sessionPlanMode.active) ? 3 : 0)
      const h = evaluateBetterHarnessAudit({ text: payload, hasWorkspace: Boolean(workspaceRoot), artifactCount: realArtifactCount, planStepCount: realPlanSteps })
      changeDraft(`【方案可靠度自检】总分 ${String(h.score)}/100（等级：${h.grade}）。\n${payload}`)
      return true
    }
    if (trimmed.startsWith('/margin') || trimmed.startsWith('/shipping')) {
      changeDraft(expandCommerceSlash(trimmed) ?? '')
      return true
    }
    if (trimmed.startsWith('/compliance')) {
      const sample = trimmed.slice('/compliance'.length).trim()
      if (sample === '') {
        changeDraft('【欧美站点 Listing 合规扫描】请紧跟 `/compliance` 粘贴真实 Listing 标题或五点描述，再执行合规检测。')
        return true
      }
      const c = scanListingCompliance(sample)
      changeDraft(`【欧美站点 Listing 合规扫描】${c.summary}${c.hits.length > 0 ? ` 命中项：${c.hits.map((h) => `${h.term} -> 建议改为 ${h.replacement}`).join('；')}。` : ''}`)
      return true
    }
    if (trimmed.startsWith('/quote')) {
      changeDraft(expandCommerceSlash(trimmed) ?? '')
      return true
    }
    if (trimmed.startsWith('/relay')) {
      const digit = trimmed.slice('/relay'.length).match(/[1-6]/u)?.[0] ?? '1'
      const storyKey = `story-0${digit}` as ExtendedRelayStoryId
      const story = ALL_CROSS_BORDER_RELAY_STORIES[storyKey] ?? CROSS_BORDER_RELAY_STORIES['story-01']
      changeDraft(story.handoffPrompt)
      if (matterRef !== undefined) {
        void createDesktopPlan({ matterRef, title: story.title, steps: [...story.planSteps] }).then((res) => {
          if (res.kind === 'ok') {
            setNotice(`已启动多专家接力「${story.title}」（${res.planId}，接力链：${story.expertChain.join(' -> ')}）。`)
            onRefreshState?.()
          } else {
            setNotice(res.kind === 'refused'
              ? `已加载接力模板「${story.title}」，${explainRefusal('计划写入未生效', res.code)}`
              : `已加载接力模板「${story.title}」，计划写入结果未知——请在编排页核对。`)
          }
        })
      }
      return true
    }
    if (trimmed.startsWith('/outcome')) {
      const payload = trimmed.slice('/outcome'.length).trim() || '（当前未提供交付物与核算参数，请补充后再执行五类验收）'
      const realArtifactCount = observedArtifactCount > 0 ? observedArtifactCount : visibleAttachments.length
      const realPlanSteps = acceptedPlanStepCount > 0 ? acceptedPlanStepCount : (mode !== null || (sessionPlanMode?.state === 'read' && sessionPlanMode.active) ? 3 : 0)
      const rub = evaluateMatterOutcomeRubric({ text: payload, artifactCount: realArtifactCount, planStepCount: realPlanSteps })
      changeDraft(`【Outcome 5 类确定性交付验收】通过 ${String(rub.passedCount)}/5 项（状态：${rub.overallStatus}）。\n${payload}`)
      return true
    }
    if (trimmed.startsWith('/optimize')) {
      const payload = trimmed.slice('/optimize'.length).trim()
      changeDraft(optimizeCrossBorderPrompt(payload, activeExpert?.title))
      return true
    }
    if (trimmed.startsWith('/rules')) {
      void probeAndInjectWorkspaceRules()
      return true
    }
    if (trimmed.startsWith('/review')) {
      const payload = trimmed.slice('/review'.length).trim() || '（当前未提供待评审 Listing 或业务方案文本，请补充后再评审）'
      const rev = evaluateUltraReviewTriad({ text: payload })
      changeDraft(`【三视角交叉复核】当前裁决：${rev.verdict}（通过 ${String(rev.passedLenses)}/3 视角）。\n${payload}`)
      return true
    }
    if (trimmed.startsWith('/dream')) {
      const payload = trimmed.slice('/dream'.length).trim()
      if (payload === '') {
        changeDraft('【长期记忆归纳与知识卡片提炼】请在 `/dream` 后粘贴需要蒸馏沉淀的真实分析或定价复盘文本。')
        return true
      }
      const dream = distillCrossBorderMemoryDream({ text: payload })
      changeDraft(dream.dreamSummaryMarkdown)
      return true
    }
    if (trimmed.startsWith('/goal')) {
      const payload = trimmed.slice('/goal'.length).trim()
      const g = buildCrossBorderGoalConvergence(payload)
      pickMode('goal')
      changeDraft(g.goalMarkdown)
      if (matterRef !== undefined) {
        void createDesktopPlan({ matterRef, title: g.goalTitle, steps: [...g.planSteps] }).then((res) => {
          if (res.kind === 'ok') {
            setNotice(`已启动 Goal 目标收敛计划「${g.goalTitle}」（${res.planId}，maxRounds=${String(g.maxRounds)}）。`)
            onRefreshState?.()
          }
        })
      }
      return true
    }
    if (trimmed.startsWith('/loop')) {
      const l = buildCrossBorderLoopSchedule(trimmed)
      changeDraft(l.loopMarkdown)
      return true
    }
    if (trimmed.startsWith('/flow')) {
      const wf = buildCrossBorderWakerFlow(trimmed)
      changeDraft(wf.flowMarkdown)
      if (matterRef !== undefined) {
        void createDesktopPlan({ matterRef, title: wf.flowTitle, steps: [...wf.planSteps] }).then((res) => {
          if (res.kind === 'ok') {
            setNotice(`已创建跨境七步业务流计划「${wf.flowTitle}」（${res.planId}）。`)
            onRefreshState?.()
          }
        })
      }
      return true
    }
    if (trimmed.startsWith('/insights')) {
      const ins = evaluateCrossBorderTeamInsights({ text: trimmed.slice('/insights'.length).trim() })
      changeDraft(ins.insightsMarkdown)
      return true
    }
    if (trimmed.startsWith('/usage')) {
      const u = estimateSessionUsageLedger({ text: trimmed.slice('/usage'.length).trim() })
      changeDraft(u.usageMarkdown)
      return true
    }
    if (trimmed.startsWith('/model')) {
      const mr = evaluateModelRoutingMatrix(trimmed)
      changeDraft(mr.routingMarkdown)
      return true
    }
    return false
  }
  const flushFoldedPastes = (): string => {
    if (!pastes.hasItems) return draft
    const merged = mergeFoldedPastesWithDraft(draft, pastes.items)
    changeDraft(merged)
    pastes.clear()
    return merged
  }
  const multimodalBlocked = isComposerMultimodalBlocked(visibleAttachments, activeModelLabel)
  const submit = () => {
    if ((!draft.trim() && !pastes.hasItems) || busy || uncertain) return
    if (multimodalBlocked) { setNotice('当前纯文本模型不支持图片附件，请点击「切回多模态」后再发送，草稿与图片已保留。'); return }
    if (kb.strictBlocked) { setNotice(`${kb.strictBlockReason ?? '知识范围严格能力缺失'}；请先在知识中心为该连接器设置范围，或取消选择。草稿已保留。`); return }
    if (executing) {
      if (!paused && hasSession) { flushFoldedPastes(); void onAction('send', { mode: 'queue', knowledgeSummary: '执行中补充：仅追加指令文字，不改变当前任务的知识范围' }) }
      return
    }
    if (draft.trim() === '/' && !pastes.hasItems) {
      const firstCmd = SLASH_COMMAND_REGISTRY[0]?.command
      if (firstCmd !== undefined && expandSlashCommand(firstCmd)) {
        focusInput()
      }
      return
    }
    if (!pastes.hasItems) {
      if (expandSlashCommand(draft)) { return }
    } else if (expandSlashCommand(flushFoldedPastes())) {
      return
    }
    const pendingCandidates = visibleAttachments.filter((item) => item.stage === 'candidate')
    if (pendingCandidates.length > 0 && matterRef !== undefined && workspaceRoot !== undefined) {
      void (async () => {
        await uploadPendingCandidates(pendingCandidates)
        await onAction('send', { ...(kb.knowledgeSelection === undefined ? {} : { knowledgeSelection: kb.knowledgeSelection }), knowledgeSummary: kb.knowledgeSummary })
      })()
      return
    }
    void onAction('send', { ...(kb.knowledgeSelection === undefined ? {} : { knowledgeSelection: kb.knowledgeSelection }), knowledgeSummary: kb.knowledgeSummary })
  }
  const sendBlocked: string | null =
    executing ? '执行中' :
    uncertain ? '结果未知' :
    kb.strictBlocked ? (kb.strictBlockReason ?? '知识范围严格能力缺失') :
    multimodalBlocked ? '当前纯文本模型不支持图片附件' :
    !hasSession ? (busy ? '正在处理' : null) :
    !draft.trim() ? null :
    busy ? '正在处理' :
    canSubmit === false ? SUBMIT_GATE_LABEL[submitBlocked ?? 'matter-not-ready'] :
    null
  const slashPrefix = draft.trimStart().startsWith('/') && !draft.includes('\n') ? draft.trimStart().split(/\s+/u)[0]!.toLowerCase() : null
  const slashSuggestions = slashPrefix !== null && slashDismissedFor !== draft
    ? buildComposerSlashSuggestions({
      slashPrefix, sessionCommands, registry: SLASH_COMMAND_REGISTRY.filter((item) => item.command.startsWith(slashPrefix)),
      inputSelections, readoutKnowledge, activeSkillName: skill?.name ?? null,
    })
    : []
  const slashOpen = slashSuggestions.length > 0
  useLayoutEffect(() => {
    if (!slashOpen || typeof window === 'undefined') return
    const rect = composerCardRef.current?.getBoundingClientRect()
    const placeBelow = !sessionColumn || (rect !== undefined && rect.top < 380)
    setSlashPlacement(placeBelow ? 'below' : 'above')
    const avail = rect === undefined
      ? 320
      : placeBelow ? window.innerHeight - rect.bottom - 16 : rect.top - 56
    setSlashMaxHeight(Math.max(120, Math.min(320, Math.floor(avail))))
  }, [slashOpen, sessionColumn, draft])
  useEffect(() => {
    if (!slashOpen || typeof document === 'undefined') return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isImeComposing(event) || composing.current) return
      event.preventDefault(); event.stopPropagation(); setSlashDismissedFor(draft)
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [slashOpen, draft])
  const activeSlashIndex = slashSuggestions.length > 0
    ? Math.min(slashActive, slashSuggestions.length - 1)
    : 0
  const activeSlash = slashSuggestions[activeSlashIndex]
  const composerState = composerStateOf({ executing, paused, busy, uncertain, sendBlocked, draft })
  const lifecycle = composerLifecycle10StateOf({ executing, paused, busy, uncertain, sendBlocked, draft, focused, imeComposing: imeActive, slashOpen, hasFoldedPaste: pastes.hasItems, dragActive })
  const statusLine = composerStatusLineOf({ executing, paused, busy, uncertain, sendBlocked, hasSession, draft })
  const planActive = mode === 'plan' || sessionPlanMode?.active === true
  const hasPayload = draft.trim() !== '' || pastes.hasItems
  const handlePickSlashItem = (item: SlashMenuItem): void => {
    if ('session' in item && item.session === true) { changeDraft(`${item.command} `); focusInput(); return }
    if (item.kind === 'skill' && item.skillName !== undefined) {
      const matched = inputSelections?.state === 'read' ? inputSelections.skills.find((k) => k.name === item.skillName) : undefined
      if (matched !== undefined) {
        setSkill(matched)
        if (hasSession) void selectDesktopInput({ kind: 'skill', ref: matched.name }).then(() => onRefreshState?.())
      }
      changeDraft(''); focusInput(); return
    }
    const cur = draft.trimStart(); expandSlashCommand(cur.startsWith(item.command + ' ') ? cur : item.command); focusInput()
  }
  return <div className={sessionColumn ? 'home-composer home-composer--session' : 'home-composer'} data-send-readiness={sendBlocked !== null ? sendBlocked : undefined} data-composer-state={composerState} data-composer-lifecycle={lifecycle}>
    {sessionColumn ? null : <FirstConnectGuide expert={activeExpert ?? null} {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} {...(onOpenConnectors === undefined ? {} : { onOpenConnectors })} />}
    <div ref={composerCardRef} className={dragActive ? 'composer composer-with-context composer-atelier-island composer-drop-hover' : 'composer composer-with-context composer-atelier-island'}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragActive(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDragActive(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragActive(false)
        void adoptDroppedFiles([...event.dataTransfer.files])
      }}>
      {slashOpen && <div className="composer-slash-menu" role="listbox" aria-label="斜杠指令候选列表" data-placement={slashPlacement} style={{ maxHeight: `${String(slashMaxHeight)}px` }}>
        <ComposerSlashMenu items={slashSuggestions} activeIndex={activeSlashIndex} onPick={handlePickSlashItem} />
      </div>}
      <ComposerChipStrip
        mode={mode} closeMode={closeMode}
        {...(sessionPlanMode === undefined ? {} : { sessionPlanMode })}
        skill={skill} clearLocalSkill={() => setSkill(null)}
        plugin={plugin} clearLocalPlugin={() => setPlugin(null)}
        {...(inputSelections === undefined ? {} : { inputSelections })}
        {...(activeExpert === undefined ? {} : { activeExpert })}
        {...(expertRoster === undefined ? {} : { expertRoster })}
        expertLocked={expertLocked}
        {...(onClearExpert === undefined ? {} : { onClearExpert })}
        {...(onForkWithSummary === undefined ? {} : { onForkWithSummary })}
        visibleAttachments={visibleAttachments} attBusyId={attBusyId}
        {...(matterRef === undefined ? {} : { matterRef })}
        {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
        onUploadAttachment={(itemId) => { void uploadAttachmentItem(itemId) }}
        onCancelAttachment={(itemId, name) => { void cancelAttachmentItem(itemId, name) }}
        pendingWorkspace={pendingWorkspace}
        {...(onClearWorkspacePick === undefined ? {} : { onClearWorkspacePick })}
        {...(sessionGoal === undefined ? {} : { sessionGoal })}
        kbSelectedItems={kb.selectedItems} onToggleKb={kb.toggleBase}
        hasSession={hasSession} draft={draft} changeDraft={changeDraft} setNotice={setNotice}
        {...(onRefreshState === undefined ? {} : { onRefreshState })} focusInput={focusInput} />
      <ComposerMultimodalSoftHint attachments={visibleAttachments} activeModelId={activeModelLabel}
        onRestoreMultimodal={() => { void restoreComposerMultimodalModel({ modelRoutesController, setNotice, onRefreshState, onRestored: setMultimodalModelLabel }) }} />
      <ComposerPasteChips items={pastes.items} onToggle={pastes.toggle} onRemove={pastes.remove} />
      <textarea ref={inputRef} aria-label="任务输入" placeholder={activeExpert !== undefined && activeExpert !== null ? `回复${activeExpert.alias}，或补充要求…` : '描述你的目标，敲 / 调能力，@ 呼叫专家…'} value={draft}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onPaste={(event) => { pastes.handlePaste(event, (files) => { void adoptDroppedFiles(files) }) }}
        aria-activedescendant={activeSlash !== undefined ? `slash-opt-${activeSlash.command.slice(1)}` : undefined}
        onChange={event => { setSlashActive(0); changeDraft(event.target.value); reportSelection(event.currentTarget) }}
        onSelect={event => reportSelection(event.currentTarget)} onClick={event => reportSelection(event.currentTarget)}
        onKeyUp={event => reportSelection(event.currentTarget)}
        onCompositionStart={() => { composing.current = true; setImeActive(true) }} onCompositionEnd={() => { composing.current = false; setImeActive(false) }}
        onKeyDown={event => {
          const ime = isImeComposing(event) || composing.current
          if (!ime && event.key === 'Tab' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault()
            if (mode === 'plan') closeMode()
            else pickMode('plan')
            return
          }
          if (!ime && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const pos = event.currentTarget.selectionStart ?? draft.length
            const atBoundary = pos === 0 || /\s/u.test(draft[pos - 1] ?? '')
            if (event.key === '@' && atBoundary && onPickExpert !== undefined && !expertLocked) {
              event.preventDefault()
              setOpenEntry('expert')
              return
            }
            if (event.key === '#' && atBoundary) {
              event.preventDefault()
              setOpenEntry('materials')
              return
            }
          }
          if (slashSuggestions.length > 0 && !ime) {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setSlashActive((prev) => (prev + 1) % slashSuggestions.length)
              return
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setSlashActive((prev) => (prev - 1 + slashSuggestions.length) % slashSuggestions.length)
              return
            }
            if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.shiftKey && activeSlash !== undefined && !draft.trimStart().includes(' ')) {
              event.preventDefault()
              handlePickSlashItem(activeSlash)
              return
            }
          }
          if (event.key === 'Enter' && !ime) {
            const sendShortcut = readPreferredSendShortcut()
            const shouldSubmit = sendShortcut === '⌘ Enter'
              ? (event.metaKey || event.ctrlKey)
              : !event.shiftKey
            if (shouldSubmit) {
              event.preventDefault(); submit()
            }
          }
        }} />
      <div className="composer-toolbar"><div className="composer-tools">
        <ComposerMaterialsEntry open={openEntry === 'materials'} onOpenChange={(next) => setOpenEntry(next ? 'materials' : null)}
          badgeCount={visibleAttachments.length}
          notice={setNotice}
          {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
          {...(matterRef === undefined ? {} : { matterRef })}
          {...(workspaceRoot !== undefined && matterRef !== undefined
            ? { onPickAttachments: () => { void pickFiles(workspaceRoot, matterRef) }, attachmentsBusy: pickBusy || pickNote === 'picking' }
            : {})}
          onInsertFileText={(fileName, fileText) => changeDraft(formatWorkspaceFileReference(draft, fileName, fileText))}
          {...(onRefreshState === undefined ? {} : { onRefreshState })}
          {...(onAddWorkspace === undefined ? {} : { onAddWorkspace })}
          {...(hasSession ? { addWorkspaceDisabledReason: '会话的工作目录在创建时确定；如需使用其他目录，请新建任务。' } : {})}
          knowledgeItems={kb.items} activeExpertName={activeExpert?.alias ?? null} onToggleKnowledgeBase={kb.toggleBase} />
        {onPickExpert === undefined ? null : <ComposerExpertEntry current={activeExpert} onPick={onPickExpert} presetRoster={expertRoster} locked={expertLocked} onPickTeam={(team) => { const tag = `[@team:${team.teamId}] @团队:${team.name} `; changeDraft(draft.trim() === '' ? tag : `${tag}${draft}`); setNotice(`已载入协同团队「${team.name}」（${String(team.memberRefs.length)} 位专家），输入目标后即可交办。`); focusInput() }}
          open={openEntry === 'expert'} onOpenChange={(next) => setOpenEntry(next ? 'expert' : null)} />}
        <ComposerInputsEntry open={openEntry === 'inputs'} onOpenChange={(next) => setOpenEntry(next ? 'inputs' : null)}
          {...(inputSelections === undefined ? {} : { inputSelections })} navigate={navigate} onRefresh={onRefreshState}
          onPickSkill={(picked) => { setSkill(picked); focusInput(); if (hasSession) { void selectDesktopInput({ kind: 'skill', ref: picked.name }).then((res) => { if (res.kind === 'refused' && res.code === 'input-selections-limit-reached') { setSkill(null); setNotice(explainRefusal('技能挂载未生效', res.code)) } onRefreshState?.() }) } }}
          onPickPlugin={(picked) => { setPlugin(picked); focusInput(); if (hasSession) { void selectDesktopInput({ kind: 'plugin', ref: picked.identity }).then((res) => { if (res.kind === 'refused' && res.code === 'input-selections-limit-reached') { setPlugin(null); setNotice(explainRefusal('插件挂载未生效', res.code)) } onRefreshState?.() }) } }} />
        <button type="button" className={sessionColumn && !planActive ? 'composer-entry composer-plan-toggle composer-plan-toggle--quiet' : 'composer-entry composer-plan-toggle'}
          aria-label="切换规划模式" data-plan-prominent={!sessionColumn || planActive ? 'true' : 'false'} aria-pressed={planActive}
          onClick={() => { if (mode === 'plan') closeMode(); else pickMode('plan'); focusInput() }}>
          先规划
        </button>
      </div>
        <span className="composer-newline-hint" aria-hidden="true">Shift + ↵ 换行</span>
        {queue?.state === 'read' && queue.occurrences.length > 0
          ? <span className="composer-queue-badge" title="排队中的消息">队列 {queue.occurrences.length}</span>
          : null}
        {(() => {
          const kind = paused ? 'resume' : executing ? (!hasPayload ? 'stop' : 'queue') : 'send'
          if (kind === 'resume') {
            return <button type="button" className="send-button composer-send-circle" data-composer-action="resume"
              aria-label="继续会话" title="继续会话" disabled={busy || uncertain}
              onClick={() => { void onAction('resume') }}><Icon name="progress" size={18} /></button>
          }
          if (kind === 'queue') {
            return <span className="composer-send-group">
              <button type="button" className="composer-steer-button" data-composer-action="steer"
                aria-label="插话" title="立即插话（下一推理步插入）" disabled={busy || uncertain}
                onClick={() => { flushFoldedPastes(); void onAction('send', { mode: 'steer', knowledgeSummary: '执行中插话：仅追加指令文字，不改变当前任务的知识范围' }) }}>插话</button>
              <button type="button" className="send-button composer-send-circle" data-composer-action="queue"
                aria-label="追加到队列" title="执行中 · 追加到队列" disabled={busy || uncertain}
                onClick={() => { flushFoldedPastes(); void onAction('send', { mode: 'queue', knowledgeSummary: '执行中补充：仅追加指令文字，不改变当前任务的知识范围' }) }}><Icon name="arrow" size={18} /></button>
            </span>
          }
          if (kind === 'stop') {
            return <button type="button" className="send-button composer-stop-pill" data-composer-action="stop"
              aria-label="停止生成" title="停止生成"
              onClick={() => { void onAction('stop') }}><Icon name="stop" size={14} /><span>停止</span></button>
          }
          return <button type="button" className="send-button composer-send-circle" data-composer-action="send"
            aria-label="发送任务" title={sendBlocked ?? '发送任务'}
            data-send-readiness={sendBlocked !== null ? sendBlocked : undefined}
            disabled={!hasPayload || busy || uncertain || executing || kb.strictBlocked || (hasSession && canSubmit === false)}
            onClick={submit}><Icon name="arrow" size={18} /></button>
        })()}
      </div>
      <ComposerDropOverlay active={dragActive} />
      {pickNote !== '' && pickNote !== 'picking' && !notice && <p className="composer-local-note" role="status">{pickNote}</p>}
      {notice && <p className="composer-local-note" role="status">{notice}</p>}
      <DownloadsIntakePill matterRef={matterRef} hasSession={hasSession} onRefreshState={onRefreshState} />
      <ComposerPreSendPreviewBar expertAlias={activeExpert?.alias ?? null} skillNames={[...(skill !== null ? [skill.name] : []), ...(inputSelections?.state === 'read' ? inputSelections.selected.filter((s) => s.kind === 'skill' && s.ref !== skill?.name).map((s) => s.ref) : [])]} attachmentCount={visibleAttachments.length} mode={mode} hasDraft={draft.trim() !== ''} knowledgeSummary={kb.knowledgeSummary} strictBlocked={kb.strictBlocked} />
      <ComposerHints contextUsage={contextUsage} localTokenLimits={localTokenLimits ?? null} />
      <ComposerBindingsRow activeExpert={activeExpert} expertLocked={expertLocked} contextUsage={contextUsage} modelRoutesController={modelRoutesController}
        {...(onPickExpert === undefined ? {} : { onPickExpert })} {...(expertRoster === undefined ? {} : { presetRoster: expertRoster })}
        {...(catalogDefault !== undefined ? { catalogDefault } : {})} {...(onConfigureModels === undefined ? {} : { onConfigureModels })}
        reasoningDepth={reasoningDepth} onChangeReasoningDepth={setReasoningDepth} sessionColumn={sessionColumn && (expertLocked || executing || paused)}
        modelLabel={activeModelLabel} permissionPreset={permissionPreset} onChangePermissionPreset={changePermissionPreset}
        {...(onToggleCompanionBrowser === undefined ? {} : { companionBrowserOpen: companionBrowserOpen === true, onToggleCompanionBrowser })}
        knowledgeBoundarySummary={kb.knowledgeSummary} />
    </div>
    {statusLine !== null ? <p role="status" className="composer-status-line" data-composer-status={composerState}>{statusLine}</p> : null}
  </div>
}
