import { useEffect, useRef, useState, type ReactNode } from 'react'
import { adoptDesktopAttachmentBlob, cancelDesktopAttachment, pickDesktopAttachments, uploadDesktopAttachment, type DesktopAttachmentItem, type DesktopAttachmentStatus } from './attachments.js'
import type { DesktopInputPlugin, DesktopInputSelections, DesktopInputSkill, DesktopLocalTokenLimits, DesktopReadoutKnowledge, DesktopSessionPlanMode } from '../client/client.js'
import { ComposerBindingsRow } from './composer-bindings-row.js'
import type { KnowledgeSelectionIntent } from '../../../../domain/evo-contracts.js'
import { ComposerChipStrip } from './composer-chip-strip.js'
import { FirstConnectGuide } from './first-connect-guide.js'
import { ComposerHints } from './composer-hints.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import { useComposerKnowledgeState } from './composer-knowledge-chips.js'
import { ComposerExpertEntry } from './composer-expert-picker.js'
import { ComposerInputsEntry } from './composer-inputs-entry.js'
import { ComposerMaterialsEntry } from './composer-materials-entry.js'
import { buildComposerSlashSuggestions, ComposerPreSendPreviewBar, ComposerSlashMenu, formatWorkspaceFileReference, type SlashMenuItem } from './composer-slash-and-preview.js'
import { composerStateOf, composerStatusLineOf } from './composer-state.js'
import type { Page } from '../desktop-home-content.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { makeWorkspaceRulesInjector } from './composer-workspace-rules.js'
import { DownloadsIntakePill } from './downloads-intake-pill.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import { ALL_CROSS_BORDER_RELAY_STORIES, buildCrossBorderGoalConvergence, buildCrossBorderLoopSchedule, buildCrossBorderSpecContract, buildCrossBorderWakerFlow, CROSS_BORDER_RELAY_STORIES, computeCrossBorderMargin, computeVolumetricShipping, distillCrossBorderMemoryDream, evaluateBetterHarnessAudit, evaluateCrossBorderTeamInsights, evaluateMatterOutcomeRubric, evaluateUltraReviewTriad, formatSlashCommandHelpMarkdown, generateTieredQuotationCsv, optimizeCrossBorderPrompt, scanListingCompliance, SLASH_COMMAND_REGISTRY, type ExtendedRelayStoryId } from '../../../commerce/overseas-commerce-engine.js'
import { switchDesktopPlanMode } from '../session/plan-mode.js'
import { createDesktopPlan } from '../session/plans.js'
import { estimateSessionUsageLedger, evaluateModelRoutingMatrix } from '../../../models/relay-hub-engine.js'
import { selectDesktopInput } from '../session/session-family.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { SUBMIT_GATE_LABEL, type DesktopQueue, type DesktopSubmitGate } from '../session/session.js'
import { readPreferredSendShortcut } from '../settings/settings-view.js'

export function receiptCode(value: unknown): string | null {
  return value !== null && typeof value === 'object' && typeof (value as { readonly code?: unknown }).code === 'string'
    ? (value as { readonly code: string }).code
    : null
}

export function Composer({ draft, changeDraft, notice, setNotice, navigate, busy, uncertain, hasSession, executing, paused, contextUsage, localTokenLimits, workspaceRoot, onAction, modelRoutesController, catalogDefault, onConfigureModels, matterRef, canSubmit, submitBlocked, inputSelections, sessionPlanMode, attachments, activeExpert, expertRoster, expertLocked = false, onClearExpert, onForkWithSummary, onPickExpert, onRefreshState, observedArtifactCount = 0, acceptedPlanStepCount = 0, queue, onAddWorkspace, pendingWorkspace = null, onClearWorkspacePick, sessionCommands, sessionGoal, sessionColumn = false, readoutKnowledge, pendingKnowledgeBaseIds, pendingKnowledgeExcludedBaseIds, onTogglePendingKnowledgeBase, onClearPendingKnowledgeBaseIds, initialSelection = null, restoreFocusOnMount = false, onSelectionTrack, onOpenConnectors, companionBrowserOpen, onToggleCompanionBrowser }: {
  readonly draft: string; readonly changeDraft: (text: string) => void
  readonly notice: string; readonly setNotice: (text: string) => void; readonly navigate: (page: Page) => void
  readonly busy: boolean; readonly uncertain: boolean; readonly hasSession: boolean
  readonly executing: boolean; readonly paused: boolean
  readonly contextUsage: DesktopContextUsage | null; readonly localTokenLimits?: DesktopLocalTokenLimits | null
  readonly workspaceRoot: string | undefined
  readonly onAction: (kind: 'send' | 'stop' | 'resume', options?: { readonly mode?: 'queue' | 'steer'; readonly knowledgeSelection?: KnowledgeSelectionIntent; readonly knowledgeSummary?: string }) => Promise<void>
  /** ADR-0340: the composer model selector's catalog/default port. */
  readonly modelRoutesController: ModelRoutesController
  /** P7-O4: the default model name read at mount for the first-screen label. */
  readonly catalogDefault?: string
  /** Deep link: opens Settings on the 模型 pane from the selector's 前往模型设置 entry. */
  readonly onConfigureModels?: () => void
  /** The active matter: main binds a file reference to it, so the renderer cannot invent one. */
  readonly matterRef?: string
  /** The session's own submit gate (session.ts). Absent = no session slot; the click reaches the
   *  controller, which answers '发送尚未接通'. `false` disables the button and names the reason. */
  readonly canSubmit?: boolean
  readonly submitBlocked?: DesktopSubmitGate | null
  /** W5 O02: the input-area projections the context submenus render (GET /.sage/state slots). */
  readonly inputSelections?: DesktopInputSelections
  readonly sessionPlanMode?: DesktopSessionPlanMode
  readonly attachments?: DesktopAttachmentStatus
  readonly activeExpert?: ExpertRecord | null
  /** A09 D21: the live preset roster; absent keeps every expert badge at 未核验. */
  readonly expertRoster?: DesktopExpertRoster
  /** C11 / CUX-16: lock the expert selector read-only once the task session starts. */
  readonly expertLocked?: boolean
  readonly onClearExpert?: () => void
  readonly onForkWithSummary?: () => void
  /** Figma 专家 entry + 主责 binding: pick writes the same activeExpert slot the chip clears. */
  readonly onPickExpert?: (expert: ExpertRecord | null) => void
  readonly onRefreshState?: () => void
  readonly observedArtifactCount?: number
  readonly acceptedPlanStepCount?: number
  /** The live queue snapshot (session.queue): the badge renders only a real `read` count —
   *  `no-session`/`unavailable` never display as zero. */
  readonly queue?: DesktopQueue
  /** C1: adopt any local directory as the NEXT task's workspace (pre-session only — a bound
   *  session's cwd is fixed at creation). Page owns the adopt→pending→kickoff chain. */
  readonly onAddWorkspace?: () => void
  /** The directory the user picked for the next task; rendered as a removable chip. */
  readonly pendingWorkspace?: { readonly workspaceId: string, readonly title: string, readonly path: string } | null
  readonly onClearWorkspacePick?: () => void
  /** Batch C / T12: the live agent's mounted slash commands (the `/` palette's session half —
   *  dispatching rides the same send path; the channel routes a leading `/` to
   *  `commands/execute`, never to the model). Empty when no agent is live. */
  readonly sessionCommands?: readonly { readonly name: string, readonly description: string, readonly hint?: string }[]
  /** Batch C / T12: the session's durable goal for the composer goal chip (null = none). */
  readonly sessionGoal?: { readonly objective: string, readonly phase: string, readonly roundsStarted: number | null, readonly maxGoalRounds: number | null, readonly activation: string | null } | null
  readonly sessionColumn?: boolean
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  /** T-W2-04 / WP8.2: navigate to 扩展 › 连接器 without opening OAuth inside the conversation. */
  readonly onOpenConnectors?: () => void
  readonly pendingKnowledgeBaseIds?: readonly string[]
  readonly pendingKnowledgeExcludedBaseIds?: readonly string[]
  readonly onTogglePendingKnowledgeBase?: (baseId: string, nextSelected: boolean) => void
  readonly onClearPendingKnowledgeBaseIds?: () => void
  readonly initialSelection?: { readonly start: number; readonly end: number } | null
  readonly restoreFocusOnMount?: boolean
  readonly onSelectionTrack?: (selection: { readonly start: number; readonly end: number }) => void
  readonly companionBrowserOpen?: boolean
  readonly onToggleCompanionBrowser?: (next: boolean) => void
}): ReactNode {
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
  const composing = useRef(false); const inputRef = useRef<HTMLTextAreaElement>(null); const focusInput = () => inputRef.current?.focus({ preventScroll: true })
  // W5 O02 composer-local modes (QB5-01..02): goal/plan are mutually exclusive and purely local.
  // ADR-0474 deleted the 站点 chip + 起步模板 panel; the cross-border toolbox stays reachable
  // through the slash-command registry. None of these post anything — the exits are local
  // restores, never a task send.
  const [mode, setMode] = useState<'goal' | 'plan' | null>(null)
  // Figma composer card: three context entries (资料/专家/技能), at most one menu open.
  const [openEntry, setOpenEntry] = useState<'materials' | 'expert' | 'inputs' | null>(null)
  const [slashActive, setSlashActive] = useState(0)
  const [reasoningDepth, setReasoningDepth] = useState<'fast' | 'deep'>('fast')
  const [skill, setSkill] = useState<DesktopInputSkill | null>(null)
  const [plugin, setPlugin] = useState<DesktopInputPlugin | null>(null)
  const prevSelectedCount = useRef<number>(inputSelections?.state === 'read' ? inputSelections.selected.length : 0)
  useEffect(() => {
    if (inputSelections?.state !== 'read') return
    const selSkill = inputSelections.selected.find((s) => s.kind === 'skill')
    const selPlugin = inputSelections.selected.find((s) => s.kind === 'plugin')
    if (selSkill !== undefined && skill === null) {
      const matched = inputSelections.skills.find((k) => k.name === selSkill.ref)
      setSkill(matched ?? { name: selSkill.ref, description: null, source: 'user', provider: 'local', userInvocable: true, modelInvocable: true })
    } else if (selSkill === undefined && prevSelectedCount.current > 0 && inputSelections.selected.length === 0) {
      setSkill(null)
    }
    if (selPlugin !== undefined && plugin === null) {
      const matched = inputSelections.plugins.find((p) => p.identity === selPlugin.ref)
      setPlugin(matched ?? { identity: selPlugin.ref, version: null, digestShort: null })
    } else if (selPlugin === undefined && prevSelectedCount.current > 0 && inputSelections.selected.length === 0) {
      setPlugin(null)
    }
    prevSelectedCount.current = inputSelections.selected.length
  }, [inputSelections])
  useEffect(() => {
    if (sessionPlanMode?.state === 'read' && sessionPlanMode.active && mode === null) {
      setMode('plan')
    }
  }, [sessionPlanMode])
  useEffect(() => {
    setLocalAttachments([])
    setPickNote('')
  }, [matterRef])
  useEffect(() => { if (!hasSession) focusInput() }, [hasSession]) // A31: fresh-composer mount/edge claims focus; deps stop poll re-fires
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
  const pickMode = (picked: 'goal' | 'plan') => {
    const previous = mode
    setMode(picked)
    focusInput()
    const planTarget = picked === 'plan' ? true : (picked === 'goal' && previous === 'plan' ? false : null)
    if (planTarget !== null && hasSession) {
      void switchDesktopPlanMode(planTarget).then((outcome) => {
        if (outcome.kind === 'settled') { onRefreshState?.(); return }
        if (outcome.kind === 'refused' && outcome.code !== 'plan-mode-result-unrecognised') {
          setMode(previous)
          setNotice(explainRefusal('切换计划模式未生效', outcome.code))
        }
      })
    }
  }
  const closeMode = () => {
    const previous = mode
    setMode(null)
    focusInput()
    if (previous === 'plan' && hasSession) {
      void switchDesktopPlanMode(false).then((outcome) => {
        if (outcome.kind === 'settled') { onRefreshState?.(); return }
        if (outcome.kind === 'refused' && outcome.code !== 'plan-mode-result-unrecognised') {
          setMode(previous)
          setNotice(explainRefusal('退出计划模式未生效', outcome.code))
        }
      })
    }
  }
  // Attachment pick. The route opens the OS dialog, so it gets its own long budget and its own
  // honesty rule: `cancelled` is a user decision (not a failure), and a timeout is `unknown`
  // because the dialog cannot be aborted from here — main may still seal candidates afterwards.
  const [pickBusy, setPickBusy] = useState(false)
  const [pickNote, setPickNote] = useState('')
  const [localAttachments, setLocalAttachments] = useState<readonly DesktopAttachmentItem[]>([])
  const [attBusyId, setAttBusyId] = useState<string | null>(null)
  const visibleAttachments: readonly DesktopAttachmentItem[] = (() => {
    const byId = new Map<string, DesktopAttachmentItem>()
    for (const item of localAttachments) byId.set(item.itemId, item)
    if (attachments?.state === 'read') {
      for (const item of attachments.items) byId.set(item.itemId, item)
    }
    return [...byId.values()].filter((item) => item.stage !== 'cancelled' && item.stage !== 'sent')
  })()
  const pickFiles = async (workspaceRoot: string, matterRef: string) => {
    if (pickBusy) return
    setPickBusy(true)
    setPickNote('picking')
    try {
      const outcome = await pickDesktopAttachments(workspaceRoot, matterRef)
      if (outcome.kind === 'picked') {
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          for (const item of outcome.items) map.set(item.itemId, item)
          return [...map.values()]
        })
        const refused = outcome.refused.length
        setPickNote(outcome.items.length === 0 && refused === 0
          ? '没有选中任何文件，草稿已保留。'
          : `已选 ${String(outcome.items.length)} 个文件${refused === 0 ? '' : `（${String(refused)} 个不符合要求）`}，点「上传」发送。`)
        onRefreshState?.()
      } else if (outcome.kind === 'cancelled') {
        setPickNote('已取消选文件，草稿已保留。')
      } else if (outcome.kind === 'unknown') {
        setPickNote('选文件超时了，请刷新状态再试。')
      } else {
        setPickNote(explainRefusal('选文件没成功', outcome.code, '没有添加附件。'))
      }
    } finally {
      setPickBusy(false)
    }
  }
  const uploadAttachmentItem = async (itemId: string) => {
    if (attBusyId !== null || matterRef === undefined || workspaceRoot === undefined) return
    setAttBusyId(itemId)
    try {
      const outcome = await uploadDesktopAttachment(itemId, matterRef, workspaceRoot)
      if (outcome.kind === 'stored') {
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(itemId, outcome.item)
          return [...map.values()]
        })
        setNotice(`附件「${outcome.item.name}」已准备好，会随下一条消息发出。`)
        onRefreshState?.()
      } else if (outcome.kind === 'unknown') {
        setNotice('上传超时了，请刷新核对。')
      } else {
        setNotice(explainRefusal('上传附件没成功', outcome.code))
      }
    } finally {
      setAttBusyId(null)
    }
  }
  const cancelAttachmentItem = async (itemId: string, name: string) => {
    if (attBusyId !== null) return
    setAttBusyId(itemId)
    try {
      const outcome = await cancelDesktopAttachment(itemId)
      if (outcome.kind === 'cancelled') {
        setLocalAttachments((prev) => {
          const existing = prev.find((x) => x.itemId === itemId) ?? attachments?.items.find((x) => x.itemId === itemId)
          if (existing === undefined) return prev
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(itemId, { ...existing, stage: 'cancelled' as const })
          return [...map.values()]
        })
        setNotice(`已移出附件「${name}」。`)
        onRefreshState?.()
      } else if (outcome.kind === 'unknown') {
        setNotice('取消附件超时了，请再试一次。')
      } else {
        setNotice(explainRefusal('移出附件没成功', outcome.code))
      }
    } finally {
      setAttBusyId(null)
    }
  }
  // Drag/paste adopt: the drop IS the attach act, so each adopted candidate uploads immediately —
  // the same candidate→upload→stored lifecycle pick uses, without the second click. Sequential:
  // one adopt session and one upload at a time, capped at the pick dialog's 8-file batch.
  const [dragActive, setDragActive] = useState(false)
  useEffect(() => {
    if (!dragActive) return undefined
    const clear = () => setDragActive(false)
    window.addEventListener('dragend', clear)
    window.addEventListener('blur', clear)
    return () => { window.removeEventListener('dragend', clear); window.removeEventListener('blur', clear) }
  }, [dragActive])
  const adoptDroppedFiles = async (files: readonly File[]) => {
    if (pickBusy || files.length === 0) return
    if (workspaceRoot === undefined || matterRef === undefined) {
      setPickNote('请先进入事项再添加附件；草稿已保留。')
      return
    }
    const batch = files.slice(0, 8)
    const overflow = files.length - batch.length
    setPickBusy(true)
    setPickNote('picking')
    let storedCount = 0
    let candidateCount = 0
    let refusedCount = 0
    let unknownCount = 0
    try {
      for (const file of batch) {
        const adopted = await adoptDesktopAttachmentBlob(file)
        if (adopted.kind === 'refused') { refusedCount += 1; continue }
        if (adopted.kind === 'unknown') { unknownCount += 1; continue }
        candidateCount += 1
        setLocalAttachments((prev) => {
          const map = new Map(prev.map((x) => [x.itemId, x]))
          map.set(adopted.item.itemId, adopted.item)
          return [...map.values()]
        })
        const uploaded = await uploadDesktopAttachment(adopted.item.itemId, matterRef, workspaceRoot)
        if (uploaded.kind === 'stored') {
          storedCount += 1
          setLocalAttachments((prev) => {
            const map = new Map(prev.map((x) => [x.itemId, x]))
            map.set(adopted.item.itemId, uploaded.item)
            return [...map.values()]
          })
        }
      }
    } finally {
      setPickBusy(false)
    }
    const parts = [`共选 ${String(batch.length)} 个文件`]
    if (storedCount > 0) parts.push(`${String(storedCount)} 个已上传`)
    if (candidateCount - storedCount > 0) parts.push(`${String(candidateCount - storedCount)} 个待上传`)
    if (refusedCount > 0) parts.push(`${String(refusedCount)} 个未通过`)
    if (unknownCount > 0) parts.push(`${String(unknownCount)} 个超时`)
    if (overflow > 0) parts.push(`${String(overflow)} 个超出单次上限`)
    setPickNote(`${parts.join('，')}；附件将随下一条非空消息一同发送。`)
    onRefreshState?.()
  }
  // X-C03: the /rules flow moved to composer-workspace-rules.ts (composer under the line gate);
  // the closure binds the exact same composer facts, no behavior change.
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
            setNotice(`已创建 Spec 规格驱动计划「${spec.specTitle}」（${res.planId}）。`)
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
    if (trimmed.startsWith('/harness')) {
      const payload = trimmed.slice('/harness'.length).trim() || '（先写下商品与成本数据，再做检查）'
      const realArtifactCount = observedArtifactCount > 0 ? observedArtifactCount : visibleAttachments.length
      const realPlanSteps = acceptedPlanStepCount > 0 ? acceptedPlanStepCount : (mode !== null || (sessionPlanMode?.state === 'read' && sessionPlanMode.active) ? 3 : 0)
      const h = evaluateBetterHarnessAudit({ text: payload, hasWorkspace: Boolean(workspaceRoot), artifactCount: realArtifactCount, planStepCount: realPlanSteps })
      changeDraft(`【方案可靠度自检】总分 ${String(h.score)}/100（等级：${h.grade}）。\n${payload}`)
      return true
    }
    if (trimmed.startsWith('/margin')) {
      const nums = trimmed.slice('/margin'.length).match(/\d+(?:\.\d+)?/gu)?.map(Number) ?? []
      if (nums.length < 2 || (nums[0] ?? 0) <= 0 || (nums[1] ?? -1) < 0) {
        changeDraft('【/margin 跨境毛利与保本 ROAS 测算】缺少必填参数：请按 `/margin <售价USD> <采购CNY> [头程CNY]` 输入真实数值（例如：`/margin 39.99 52 18`）。')
        return true
      }
      const priceUsd = nums[0]!
      const sourcingCny = nums[1]!
      const shipCny = nums[2] !== undefined && nums[2] >= 0 ? nums[2] : 0
      const shipNote = nums[2] === undefined ? '（未填头程按 ¥0 计）' : ''
      const r = computeCrossBorderMargin({ priceUsd, sourcingCostCny: sourcingCny, firstLegShippingCny: shipCny })
      changeDraft(`【/margin 跨境毛利与保本 ROAS 测算】售价 $${String(r.revenueUsd)} / 采购 ¥${String(sourcingCny)} / 头程 ¥${String(shipCny)}${shipNote} -> 毛利率 ${String(r.grossMarginRate)}%，保本 ROAS = ${String(r.breakEvenRoas)}x。`)
      return true
    }
    if (trimmed.startsWith('/shipping')) {
      const tail = trimmed.slice('/shipping'.length).trim()
      const dm = tail.match(/(\d+(?:\.\d+)?)\s*[*x×]\s*(\d+(?:\.\d+)?)\s*[*x×]\s*(\d+(?:\.\d+)?)/u)
      if (dm === null) {
        changeDraft('【/shipping 头程材积重测算】缺少外箱尺寸：请按 `/shipping <长>×<宽>×<高> [实重kg]` 输入真实规格（例如：`/shipping 40×30×20 2.5kg`）。')
        return true
      }
      const l = Number(dm[1])
      const w = Number(dm[2])
      const h = Number(dm[3])
      const afterDim = dm.index !== undefined ? tail.slice(dm.index + dm[0].length) : tail
      const wm = afterDim.match(/(\d+(?:\.\d+)?)\s*(?:kg)?/iu)
      const actualWeightKg = wm !== null && Number(wm[1]) > 0 ? Number(wm[1]) : 0
      const s = computeVolumetricShipping({ lengthCm: l, widthCm: w, heightCm: h, actualWeightKg })
      const weightNote = actualWeightKg > 0 ? `实重 ${String(actualWeightKg)}kg` : '未填实重，仅按材积重测算'
      changeDraft(`【/shipping 头程材积重测算】${String(l)}×${String(w)}×${String(h)}cm（${weightNote}） -> 材积重 ${String(s.volumetricWeightKg)}kg，计费重 ${String(s.chargeableWeightKg)}kg，运费 ¥${String(s.shippingCostCny)}。`)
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
      const tail = trimmed.slice('/quote'.length).trim()
      const costMatch = tail.match(/(\d+(?:\.\d+)?)\s*$/u)
      const hasCustomCost = costMatch !== null && Number(costMatch[1]) > 0
      const baseCost = hasCustomCost ? Number(costMatch[1]) : 55
      const namePart = costMatch !== null && costMatch.index !== undefined ? tail.slice(0, costMatch.index).trim() : tail
      const prodName = namePart !== '' ? namePart : '跨境主推商品'
      const q = generateTieredQuotationCsv(prodName, baseCost)
      changeDraft(`【/quote 1688 阶梯 FOB 报价单 CSV${hasCustomCost ? '' : '（示例基准）'}】\n${q.csvText}`)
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
      changeDraft(`【Ultra Review 三视角跨境评审】当前裁决：${rev.verdict}（通过 ${String(rev.passedLenses)}/3 视角）。\n${payload}`)
      return true
    }
    if (trimmed.startsWith('/dream')) {
      const payload = trimmed.slice('/dream'.length).trim()
      if (payload === '') {
        changeDraft('【Dreams 记忆睡眠整合与知识卡片提炼】请在 `/dream` 后粘贴需要蒸馏沉淀的真实分析或定价复盘文本。')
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
            setNotice(`已创建 WakerFlow 七要素业务流计划「${wf.flowTitle}」（${res.planId}）。`)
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
  const submit = () => {
    if (!draft.trim() || busy || uncertain) return
    if (kb.strictBlocked) { setNotice(`${kb.strictBlockReason ?? '知识范围严格能力缺失'}；请先在知识中心为该连接器设置范围，或取消选择。草稿已保留。`); return }
    if (executing) {
      if (!paused && hasSession) void onAction('send', { mode: 'queue', knowledgeSummary: '执行中补充：仅追加指令文字，不改变当前任务的知识范围' })
      return
    }
    if (draft.trim() === '/') {
      const firstCmd = SLASH_COMMAND_REGISTRY[0]?.command
      if (firstCmd !== undefined && expandSlashCommand(firstCmd)) {
        focusInput()
      }
      return
    }
    if (expandSlashCommand(draft)) { return }
    const pendingCandidates = visibleAttachments.filter((item) => item.stage === 'candidate')
    if (pendingCandidates.length > 0 && matterRef !== undefined && workspaceRoot !== undefined) {
      void (async () => {
        for (const candidate of pendingCandidates) {
          const uploaded = await uploadDesktopAttachment(candidate.itemId, matterRef, workspaceRoot)
          if (uploaded.kind === 'stored') {
            setLocalAttachments((prev) => {
              const map = new Map(prev.map((x) => [x.itemId, x]))
              map.set(candidate.itemId, uploaded.item)
              return [...map.values()]
            })
          }
        }
        await onAction('send', { ...(kb.knowledgeSelection === undefined ? {} : { knowledgeSelection: kb.knowledgeSelection }), knowledgeSummary: kb.knowledgeSummary })
      })()
      return
    }
    void onAction('send', { ...(kb.knowledgeSelection === undefined ? {} : { knowledgeSelection: kb.knowledgeSelection }), knowledgeSummary: kb.knowledgeSummary })
  }
  // P7-O2: named send readiness — the reason the send button is blocked, for honest UX.
  // `null` = sendable. The order is the precedence when several hold at once. A `false` submit
  // gate is the session's own fact (capability roster unverified / runtime not ready / matter not
  // ready / stream broken) and comes last so an in-flight turn still reads as 执行中.
  const sendBlocked: string | null =
    executing ? '执行中' :
    uncertain ? '结果未知' :
    kb.strictBlocked ? (kb.strictBlockReason ?? '知识范围严格能力缺失') :
    // ADR-0449: with no session the first message starts a matter (quick start) instead of being refused.
    !hasSession ? (busy ? '正在处理' : null) :
    !draft.trim() ? null :
    busy ? '正在处理' :
    canSubmit === false ? SUBMIT_GATE_LABEL[submitBlocked ?? 'matter-not-ready'] :
    null
  const slashPrefix = draft.trimStart().startsWith('/') && !draft.includes('\n') ? draft.trimStart().split(/\s+/u)[0]!.toLowerCase() : null
  const slashSuggestions = slashPrefix !== null
    ? buildComposerSlashSuggestions({
      slashPrefix, sessionCommands, registry: SLASH_COMMAND_REGISTRY.filter((item) => item.command.startsWith(slashPrefix)),
      inputSelections, readoutKnowledge, activeSkillName: skill?.name ?? null,
    })
    : []
  const activeSlashIndex = slashSuggestions.length > 0
    ? Math.min(slashActive, slashSuggestions.length - 1)
    : 0
  const activeSlash = slashSuggestions[activeSlashIndex]
  const composerState = composerStateOf({ executing, paused, busy, uncertain, sendBlocked, draft })
  const statusLine = composerStatusLineOf({ executing, paused, busy, uncertain, sendBlocked, hasSession, draft })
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
  return <div className={sessionColumn ? 'home-composer home-composer--session' : 'home-composer'} data-send-readiness={sendBlocked !== null ? sendBlocked : undefined} data-composer-state={composerState}>
    {sessionColumn ? null : <FirstConnectGuide expert={activeExpert ?? null} {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} {...(onOpenConnectors === undefined ? {} : { onOpenConnectors })} />}
    <div className={dragActive ? 'composer composer-with-context composer-drop-hover' : 'composer composer-with-context'}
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
      {slashSuggestions.length > 0 && <div className="composer-slash-menu" role="listbox" aria-label="斜杠指令候选列表">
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
        {...(onRefreshState === undefined ? {} : { onRefreshState })}
        focusInput={focusInput}
      />
      <textarea ref={inputRef} aria-label="任务输入" placeholder={activeExpert !== undefined && activeExpert !== null ? `回复${activeExpert.alias}，或补充要求…` : '描述你想完成的任务…'} value={draft}
        onPaste={(event) => {
          const files = [...event.clipboardData.files]
          if (files.length === 0) return
          event.preventDefault()
          void adoptDroppedFiles(files)
        }}
        aria-activedescendant={activeSlash !== undefined ? `slash-opt-${activeSlash.command.slice(1)}` : undefined}
        onChange={event => { setSlashActive(0); changeDraft(event.target.value); reportSelection(event.currentTarget) }}
        onSelect={event => reportSelection(event.currentTarget)} onClick={event => reportSelection(event.currentTarget)}
        onKeyUp={event => reportSelection(event.currentTarget)}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          const ime = isImeComposing(event) || composing.current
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
        <button type="button" className="composer-entry composer-plan-toggle" aria-label="切换规划模式"
          aria-pressed={mode === 'plan' || sessionPlanMode?.active === true}
          onClick={() => { if (mode === 'plan') closeMode(); else pickMode('plan'); focusInput() }}>
          <Icon name="file" size={16} />规划
        </button>
        {workspaceRoot !== undefined && matterRef !== undefined
          ? <button type="button" className="composer-entry" aria-label="快速添加本地附件" disabled={pickBusy || pickNote === 'picking'}
              onClick={() => { void pickFiles(workspaceRoot, matterRef) }}><Icon name="file" size={16} />上传</button>
          : null}
      </div>
        {queue?.state === 'read' && queue.occurrences.length > 0
          ? <span className="composer-queue-badge" title="排队中的消息">队列 {queue.occurrences.length}</span>
          : null}
        {/* C1: one morphing primary control — send / queue / stop / resume share a single slot,
            same position, mutually exclusive states (Devin composer pattern). */}
        {(() => {
          const kind = paused ? 'resume' : executing ? (draft.trim() === '' ? 'stop' : 'queue') : 'send'
          if (kind === 'resume') {
            return <button type="button" className="send-button" data-composer-action="resume"
              aria-label="继续会话" title="继续会话" disabled={busy || uncertain}
              onClick={() => { void onAction('resume') }}><Icon name="progress" size={18} /></button>
          }
          if (kind === 'queue') {
            return <span className="composer-send-group">
              <button type="button" className="composer-steer-button" data-composer-action="steer"
                aria-label="插话" title="立即插话（下一推理步插入）" disabled={busy || uncertain}
                onClick={() => { void onAction('send', { mode: 'steer', knowledgeSummary: '执行中插话：仅追加指令文字，不改变当前任务的知识范围' }) }}>插话</button>
              <button type="button" className="send-button" data-composer-action="queue"
                aria-label="追加到队列" title="执行中 · 追加到队列" disabled={busy || uncertain}
                onClick={() => { void onAction('send', { mode: 'queue', knowledgeSummary: '执行中补充：仅追加指令文字，不改变当前任务的知识范围' }) }}><Icon name="arrow" size={18} /></button>
            </span>
          }
          if (kind === 'stop') {
            return <button type="button" className="send-button" data-composer-action="stop"
              aria-label="停止生成" title="停止生成" disabled={busy || uncertain}
              onClick={() => { void onAction('stop') }}><Icon name="stop" size={18} /></button>
          }
          // P7-O2: show named readiness on the send button's data attribute so tests and tools can see the reason without changing the accessible label. `disabled` consumes the same conditions `submit` refuses on, plus the session's submit gate (`canSubmit === false`) — previously it omitted `executing`, so a running turn left the button enabled and the click round-tripped to a backend `session-send-not-idle` refusal.
          return <button type="button" className="send-button" data-composer-action="send"
            aria-label="发送任务" title={sendBlocked ?? '发送任务'}
            data-send-readiness={sendBlocked !== null ? sendBlocked : undefined}
            disabled={!draft.trim() || busy || uncertain || executing || kb.strictBlocked || (hasSession && canSubmit === false)}
            onClick={submit}><Icon name="arrow" size={18} /></button>
        })()}
      </div>
      {pickNote !== '' && pickNote !== 'picking' && !notice && <p className="composer-local-note" role="status">{pickNote}</p>}
      {notice && <p className="composer-local-note" role="status">{notice}</p>}
      <DownloadsIntakePill matterRef={matterRef} hasSession={hasSession} onRefreshState={onRefreshState} />
      <ComposerPreSendPreviewBar expertAlias={activeExpert?.alias ?? null} skillNames={[...(skill !== null ? [skill.name] : []), ...(inputSelections?.state === 'read' ? inputSelections.selected.filter((s) => s.kind === 'skill' && s.ref !== skill?.name).map((s) => s.ref) : [])]} attachmentCount={visibleAttachments.length} mode={mode} hasDraft={draft.trim() !== ''} knowledgeSummary={kb.knowledgeSummary} strictBlocked={kb.strictBlocked} />
      <ComposerHints contextUsage={contextUsage} localTokenLimits={localTokenLimits ?? null} />
      <ComposerBindingsRow activeExpert={activeExpert}
        {...(onPickExpert === undefined ? {} : { onPickExpert })}
        expertLocked={expertLocked}
        {...(expertRoster === undefined ? {} : { presetRoster: expertRoster })}
        contextUsage={contextUsage} modelRoutesController={modelRoutesController}
        {...(catalogDefault !== undefined ? { catalogDefault } : {})}
        {...(onConfigureModels === undefined ? {} : { onConfigureModels })}
        reasoningDepth={reasoningDepth} onChangeReasoningDepth={setReasoningDepth}
        {...(onToggleCompanionBrowser === undefined ? {} : { companionBrowserOpen: companionBrowserOpen === true, onToggleCompanionBrowser })}
        knowledgeBoundarySummary={kb.knowledgeSummary} />
    </div>
    {statusLine !== null ? <p role="status" className="composer-status-line" data-composer-status={composerState}>{statusLine}</p> : null}
  </div>
}
