import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import type { DesktopInputPlugin, DesktopInputSkill, DesktopSessionPlanMode } from '../client/client.js'
import { EXPERT_RUNTIME_LABEL, type ExpertRuntimeState } from '../experts/expert-runtime-state.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { useDesktopCopy } from '../ui/i18n.js'

/**
 * W5 O02 composer context extras (QDR.O02.goal.mode.active / plan.mode.active):
 * the mode/skill/plugin/expert chips live here so `page.tsx` keeps owning only the wiring.
 * ADR-0474 deleted the 站点 chip and the 站点起步模板 panel — the cross-border deterministic
 * toolbox stays reachable through the composer slash-command registry.
 */

/** The goal/plan mode chip (QB5-01/02): the observed exit control is 关闭目标模式 / 关闭计划模式;
 *  goal and plan are mutually exclusive — activating one clears the other. When the
 *  `sessionPlanMode` slot of `GET /.sage/state` is present, its read/unavailable status is
 *  carried on the chip so the consumer reflects the authoritative projection. */
export function ComposerModeChip({ mode, planMode, onClose }: {
  readonly mode: 'goal' | 'plan'
  readonly planMode?: DesktopSessionPlanMode
  readonly onClose: () => void
}): ReactNode {
  const label = mode === 'goal' ? '目标' : '计划'
  const icon = mode === 'goal' ? 'bolt' : 'file'
  const statusNote = planMode === undefined ? null
    : planMode.state === 'read' ? (planMode.active ? '已同步' : planMode.pending ? '待同步' : '本地')
    : planMode.state === 'no-session' ? '无会话'
    : planMode.reason
  return <span className="composer-mode-chip" aria-label={`${label}模式已开启`}
    data-plan-mode-state={planMode?.state}>
    <Icon name={icon} size={16} />{label}
    {statusNote !== null ? <small className="composer-site-tag">{statusNote}</small> : null}
    <button type="button" aria-label={mode === 'goal' ? '关闭目标模式' : '关闭计划模式'} onClick={onClose}><Icon name="close" size={12} /></button>
  </span>
}

/** The selected-skill chip: a local composer fact — nothing was posted, so the chip never
 *  claims the skill is attached to a request. */
export function ComposerSkillChip({ skill, onRemove }: {
  readonly skill: DesktopInputSkill
  readonly onRemove: () => void
}): ReactNode {
  return <span className="composer-mode-chip" aria-label={`已选技能 ${skill.name}`}>
    <Icon name="bolt" size={16} />{skill.name}
    <button type="button" aria-label={`移除技能 ${skill.name}`} onClick={onRemove}><Icon name="close" size={12} /></button>
  </span>
}

export function ComposerPluginChip({ plugin, onRemove }: {
  readonly plugin: DesktopInputPlugin
  readonly onRemove: () => void
}): ReactNode {
  return <span className="composer-mode-chip" aria-label={`已选插件 ${plugin.identity}`}>
    <Icon name="grid" size={16} />{plugin.identity}
    <button type="button" aria-label={`移除插件 ${plugin.identity}`} onClick={onRemove}><Icon name="close" size={12} /></button>
  </span>
}

export function ComposerExpertChip({ expert, presetId, runtimeState, locked = false, onRemove, onCreatePlan, onForkWithSummary }: {
  readonly expert: { readonly id: string; readonly alias: string; readonly title: string }
  readonly presetId?: string
  readonly runtimeState?: ExpertRuntimeState
  readonly locked?: boolean
  readonly onRemove: () => void
  readonly onCreatePlan?: () => void
  readonly onForkWithSummary?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  return <span className="composer-mode-chip" aria-label={`已选专家 ${expert.alias}`}
    title={locked ? '专家在任务开始时确定' : undefined}
    data-expert-locked={locked ? 'true' : undefined}>
    <Icon name="bolt" size={16} />{expert.alias} · {expert.title}
    {presetId !== undefined ? <small className="composer-site-tag">{presetId}</small> : null}
    {isMgtAdvisoryRef(expert.id) || isMgtAdvisoryRef(presetId) ? <small className="composer-site-tag" data-mgt-advisory="true">{copy.experts.mgtAdvisoryBadge}</small> : null}
    {runtimeState !== undefined && runtimeState !== 'runnable' ? <small className="composer-site-tag">{EXPERT_RUNTIME_LABEL[runtimeState]}</small> : null}
    {onCreatePlan !== undefined
      ? <button type="button" className="text-button" aria-label={`生成 ${expert.alias} 三步计划`} onClick={onCreatePlan}>+三步计划</button>
      : null}
    {locked && onForkWithSummary !== undefined
      ? <button type="button" className="text-button" aria-label="带摘要派生新任务" onClick={onForkWithSummary}>带摘要新建</button>
      : null}
    {locked ? null : <button type="button" aria-label={`移除专家 ${expert.alias}`} onClick={onRemove}><Icon name="close" size={12} /></button>}
  </span>
}
