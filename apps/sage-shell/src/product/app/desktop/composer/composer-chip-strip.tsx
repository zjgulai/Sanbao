/**
 * CUX-17 pre-split: the composer's active context chip bar (GoalBar, pending workspace,
 * active expert + C11 lock, mode/skill/plugin pills, attachment pills, knowledge base pills).
 */
import type { ReactNode } from 'react'

import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { deriveExpertDeliverableWorkflow } from '../../../commerce/overseas-commerce-engine.js'
import type { DesktopAttachmentItem } from './attachments.js'
import type {
  DesktopInputPlugin,
  DesktopInputSelections,
  DesktopInputSkill,
  DesktopSessionPlanMode,
} from '../client/client.js'
import { expertRuntimeState, type DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { createDesktopPlan } from '../session/plans.js'
import { clearDesktopInput } from '../session/session-family.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { ComposerExpertChip, ComposerModeChip, ComposerPluginChip, ComposerSkillChip } from './composer-context-extras.js'
import { ComposerKnowledgeChips } from './composer-knowledge-chips.js'
import type { ComposerKnowledgeItem } from './composer-knowledge-submenu.js'

export interface ComposerChipStripProps {
  readonly mode: 'goal' | 'plan' | null
  readonly closeMode: () => void
  readonly sessionPlanMode?: DesktopSessionPlanMode
  readonly skill: DesktopInputSkill | null
  readonly clearLocalSkill: () => void
  readonly plugin: DesktopInputPlugin | null
  readonly clearLocalPlugin: () => void
  readonly inputSelections?: DesktopInputSelections
  readonly activeExpert?: ExpertRecord | null
  readonly expertRoster?: DesktopExpertRoster
  readonly expertLocked?: boolean
  readonly onClearExpert?: () => void
  readonly visibleAttachments: readonly DesktopAttachmentItem[]
  readonly attBusyId: string | null
  readonly matterRef?: string
  readonly workspaceRoot?: string
  readonly onUploadAttachment: (itemId: string) => void
  readonly onCancelAttachment: (itemId: string, name: string) => void
  readonly pendingWorkspace: { readonly workspaceId: string; readonly title: string; readonly path: string } | null
  readonly onClearWorkspacePick?: () => void
  readonly sessionGoal?: {
    readonly objective: string
    readonly phase: string
    readonly roundsStarted: number | null
    readonly maxGoalRounds: number | null
    readonly activation: string | null
  } | null
  readonly kbSelectedItems: readonly ComposerKnowledgeItem[]
  readonly onToggleKb: (baseId: string, nextSelected: boolean) => void
  readonly hasSession: boolean
  readonly draft: string
  readonly changeDraft: (text: string) => void
  readonly setNotice: (text: string) => void
  readonly onRefreshState?: () => void
  readonly focusInput: () => void
}

export function ComposerChipStrip(props: ComposerChipStripProps): ReactNode {
  const {
    mode, closeMode, sessionPlanMode, skill, clearLocalSkill, plugin, clearLocalPlugin,
    inputSelections, activeExpert, expertRoster, expertLocked = false, onClearExpert,
    visibleAttachments, attBusyId, matterRef, workspaceRoot, onUploadAttachment, onCancelAttachment,
    pendingWorkspace, onClearWorkspacePick, sessionGoal, kbSelectedItems, onToggleKb,
    hasSession, draft, changeDraft, setNotice, onRefreshState, focusInput,
  } = props

  const visible = mode !== null
    || skill !== null
    || plugin !== null
    || (activeExpert !== undefined && activeExpert !== null)
    || visibleAttachments.length > 0
    || pendingWorkspace !== null
    || (sessionGoal !== undefined && sessionGoal !== null)
    || kbSelectedItems.length > 0

  if (!visible) return null

  return <div className="composer-chips">
    {/* T12 GoalBar: the durable goal's own facts (objective + phase + rounds) — read-only,
        writes stay with the /goal command, never duplicated here. */}
    {sessionGoal !== undefined && sessionGoal !== null && <span className="composer-mode-chip composer-goal-chip" aria-label={`目标 ${sessionGoal.objective}`} title={`${sessionGoal.objective}（阶段 ${sessionGoal.phase}${sessionGoal.roundsStarted === null ? '' : `，第 ${String(sessionGoal.roundsStarted)}${sessionGoal.maxGoalRounds === null ? '' : `/${String(sessionGoal.maxGoalRounds)}`} 轮`}${sessionGoal.activation === null ? '' : `，${sessionGoal.activation === 'armed' ? '续行已就绪' : '续行已暂停'}`}）`}>
      <Icon name="bolt" size={16} />{sessionGoal.objective.length <= 60 ? sessionGoal.objective : `${sessionGoal.objective.slice(0, 57)}…`}
      <small className="composer-site-tag">{sessionGoal.phase}</small>
    </span>}
    {pendingWorkspace !== null
      ? <span className="composer-mode-chip" aria-label={`工作区 ${pendingWorkspace.title}`} title={pendingWorkspace.path}>
        <Icon name="folder" size={16} />{pendingWorkspace.title}
        <small className="composer-site-tag">新任务工作区</small>
        {onClearWorkspacePick !== undefined
          ? <button type="button" aria-label={`移除工作区 ${pendingWorkspace.title}`} onClick={onClearWorkspacePick}><Icon name="close" size={12} /></button>
          : null}
      </span>
      : null}
    {activeExpert !== undefined && activeExpert !== null && <ComposerExpertChip
      expert={activeExpert}
      {...(EXPERT_PRESET_BUNDLES[activeExpert.id] === undefined ? {} : { presetId: EXPERT_PRESET_BUNDLES[activeExpert.id]!.presetId })}
      runtimeState={expertRuntimeState(activeExpert.id, expertRoster)}
      locked={expertLocked}
      onRemove={() => { onClearExpert?.(); focusInput() }}
      onCreatePlan={() => {
        const wf = deriveExpertDeliverableWorkflow(activeExpert)
        const tplBlock = `【${wf.planTitle} · 交付物模板 ${wf.deliverableName}】\n${wf.deliverableTemplate}`
        changeDraft(draft.trim() === '' ? tplBlock : `${draft}\n\n${tplBlock}`)
        if (matterRef !== undefined) {
          void createDesktopPlan({ matterRef, title: wf.planTitle, steps: [...wf.planSteps] }).then((res) => {
            if (res.kind === 'ok') {
              setNotice(`已为当前事项创建「${wf.planTitle}」（${res.planId}），并填入交付物模板「${wf.deliverableName}」。`)
              onRefreshState?.()
            } else {
              setNotice(res.kind === 'refused'
                ? `已将「${wf.deliverableName}」模板填入草稿，${explainRefusal('计划创建未生效', res.code)}`
                : `已将「${wf.deliverableName}」模板填入草稿，计划创建结果未知——请在编排页核对。`)
            }
          })
        } else {
          setNotice(`已将「${wf.planTitle}」与交付物模板「${wf.deliverableName}」填入草稿。`)
        }
        focusInput()
      }}
    />}
    {mode !== null && <ComposerModeChip mode={mode} {...(sessionPlanMode === undefined ? {} : { planMode: sessionPlanMode })} onClose={closeMode} />}
    {skill !== null && <ComposerSkillChip skill={skill} onRemove={() => { const removed = skill.name; clearLocalSkill(); focusInput(); if (hasSession) { void clearDesktopInput('skill', removed).then(() => onRefreshState?.()) } }} />}
    {inputSelections?.state === 'read'
      ? inputSelections.selected
        .filter((s) => s.kind === 'skill' && s.ref !== skill?.name)
        .map((s) => <ComposerSkillChip key={`sel-sk:${s.ref}`} skill={{ name: s.ref, description: null, source: 'user', provider: 'local', userInvocable: true, modelInvocable: true }} onRemove={() => { focusInput(); void clearDesktopInput('skill', s.ref).then(() => onRefreshState?.()) }} />)
      : null}
    {plugin !== null && <ComposerPluginChip plugin={plugin} onRemove={() => { const removed = plugin.identity; clearLocalPlugin(); focusInput(); if (hasSession) { void clearDesktopInput('plugin', removed).then(() => onRefreshState?.()) } }} />}
    {inputSelections?.state === 'read'
      ? inputSelections.selected
        .filter((s) => s.kind === 'plugin' && s.ref !== plugin?.identity)
        .map((s) => <ComposerPluginChip key={`sel-pl:${s.ref}`} plugin={{ identity: s.ref, version: null, digestShort: null }} onRemove={() => { focusInput(); void clearDesktopInput('plugin', s.ref).then(() => onRefreshState?.()) }} />)
      : null}
    {visibleAttachments.map((att) => <span key={att.itemId} className="composer-mode-chip" aria-label={`附件 ${att.name}`} data-attachment-stage={att.stage}
      {...(att.code === null || att.code === undefined ? {} : { 'data-reason': att.code })}>
      <Icon name="file" size={16} />{att.name}
      <small className="composer-site-tag">
        {att.stage === 'candidate' ? '待上传'
          : att.stage === 'uploading' ? `上传中${att.sentBytes === null ? '' : ` ${String(att.sentBytes)}B`}`
          : att.stage === 'stored' ? '已就绪（随下条消息发送）'
          : att.stage === 'source-changed' ? '源文件已变更，请重新选择后再上传'
          : '上传失败，可点「上传」重试'}
      </small>
      {(att.stage === 'candidate' || att.stage === 'failed') && matterRef !== undefined && workspaceRoot !== undefined
        ? <button type="button" className="text-button" aria-label={`上传附件 ${att.name}`} disabled={attBusyId !== null} onClick={() => { onUploadAttachment(att.itemId) }}>上传</button>
        : null}
      <button type="button" aria-label={`取消附件 ${att.name}`} disabled={attBusyId !== null} onClick={() => { onCancelAttachment(att.itemId, att.name) }}><Icon name="close" size={12} /></button>
    </span>)}
    <ComposerKnowledgeChips items={kbSelectedItems} onToggleBase={onToggleKb} />
  </div>
}
