import type { ReactNode } from 'react'

import type { DesktopPlaybookRunStep } from '../client/client.js'
import { Icon } from '../ui/icons.js'

/**
 * app_21: 5-phase orchestration header & right-hand Step Inspector panel.
 *
 * Preserves ADR-0493 D12: delivery acknowledgement (`ackRef`) is shown as delivery only,
 * never as step completion.
 */

export const ORCHESTRATION_PHASES = [
  '1 · 理解',
  '2 · 研究',
  '3 · 分析',
  '4 · 复核',
  '5 · 交付',
] as const

export interface SwimlaneStepInspectItem {
  readonly ordinal: number
  readonly instruction: string
  readonly expertRef: string | null
  readonly status: DesktopPlaybookRunStep['status']
  readonly outputRef: string | null
  readonly ackRef?: string | null
  readonly reason: string | null
  readonly dependsOn?: readonly number[]
}

const STEP_STATUS_LABEL: Readonly<Record<DesktopPlaybookRunStep['status'], string>> = {
  unrun: '未执行',
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  skipped: '已跳过',
}

const STEP_STATUS_TONE: Readonly<Record<DesktopPlaybookRunStep['status'], 'brand' | 'success' | 'warning' | 'danger'>> = {
  unrun: 'brand',
  running: 'brand',
  succeeded: 'success',
  failed: 'danger',
  skipped: 'warning',
}

export function classifyStepPhaseIndex(
  step: { readonly ordinal: number; readonly instruction: string },
  totalSteps: number,
): number {
  const text = step.instruction
  if (/理解|拆解|账本|目标/u.test(text)) return 0
  if (/研究|调研|检索|收集|竞品|关键词/u.test(text)) return 1
  if (/分析|估算|定价|核算|测算/u.test(text)) return 2
  if (/复核|审核|校验|合规|质检/u.test(text)) return 3
  if (/交付|汇总|报告|导出|上架/u.test(text)) return 4
  const ratio = ((step.ordinal - 1) * ORCHESTRATION_PHASES.length) / Math.max(1, totalSteps)
  return Math.max(0, Math.min(ORCHESTRATION_PHASES.length - 1, Math.floor(ratio)))
}

export function OrchestrationStepInspector({
  step,
  totalSteps,
  expertLabel,
  upstreamSteps,
  downstreamSteps,
  onFocusOrdinal,
  onRunPlaybook,
  runBusy = false,
  playbookName,
}: {
  readonly step: SwimlaneStepInspectItem
  readonly totalSteps: number
  readonly expertLabel: string
  readonly upstreamSteps: readonly SwimlaneStepInspectItem[]
  readonly downstreamSteps: readonly SwimlaneStepInspectItem[]
  readonly onFocusOrdinal: (ordinal: number) => void
  readonly onRunPlaybook?: () => void
  readonly runBusy?: boolean
  readonly playbookName?: string
}): ReactNode {
  const phaseIdx = classifyStepPhaseIndex(step, totalSteps)
  const phaseLabel = ORCHESTRATION_PHASES[phaseIdx] ?? ORCHESTRATION_PHASES[0]
  return (
    <aside
      className="orch-step-inspector"
      aria-label="步骤详情检查器"
      data-focused-step={String(step.ordinal)}
    >
      <div className="sage-chat-card-head">
        <strong>{`步骤 #${String(step.ordinal)} · ${expertLabel}`}</strong>
        <span className="sage-tone-badge" data-tone={STEP_STATUS_TONE[step.status]}>
          {STEP_STATUS_LABEL[step.status]}
        </span>
      </div>
      <div className="orch-inspector-deps">
        <span className="sage-tone-badge" data-tone="brand">{phaseLabel}</span>
        {playbookName !== undefined && playbookName !== ''
          ? <span className="control-note">{playbookName}</span>
          : null}
      </div>
      <p className="control-note">{step.instruction}</p>
      <div className="orch-inspector-deps" aria-label="步骤执行事实">
        {step.outputRef !== null
          ? <span className="control-note">{`产出引用：${step.outputRef}`}</span>
          : null}
        {step.ackRef !== undefined && step.ackRef !== null
          ? <span className="control-note">{`已投递 ${step.ackRef}（投递回执不代表已完成）`}</span>
          : null}
        {step.reason !== null
          ? <span className="control-note">{`状态说明：${step.reason}`}</span>
          : null}
        {step.outputRef === null && (step.ackRef === undefined || step.ackRef === null) && step.reason === null
          ? <span className="control-note">{step.status === 'unrun' ? '该步骤尚未执行，等待触发或前置条件满足。' : '当前无额外执行说明。'}</span>
          : null}
      </div>
      <div className="orch-inspector-deps">
        <span className="composer-advanced-label">前置依赖</span>
        {upstreamSteps.length === 0
          ? <span className="control-note">起始步骤（无前置）</span>
          : upstreamSteps.map((dep) => (
            <button
              key={dep.ordinal}
              type="button"
              className="sg-choice-chip"
              aria-label={`定位前置步骤 #${String(dep.ordinal)}`}
              onClick={() => onFocusOrdinal(dep.ordinal)}
            >
              {`#${String(dep.ordinal)} ${dep.instruction.slice(0, 12)}`}
            </button>
          ))}
      </div>
      <div className="orch-inspector-deps">
        <span className="composer-advanced-label">后续步骤</span>
        {downstreamSteps.length === 0
          ? <span className="control-note">终点步骤</span>
          : downstreamSteps.map((next) => (
            <button
              key={next.ordinal}
              type="button"
              className="sg-choice-chip"
              aria-label={`定位后续步骤 #${String(next.ordinal)}`}
              onClick={() => onFocusOrdinal(next.ordinal)}
            >
              {`#${String(next.ordinal)} ${next.instruction.slice(0, 12)}`}
            </button>
          ))}
      </div>
      {onRunPlaybook !== undefined
        ? <div className="control-actions">
          <button
            type="button"
            className="primary-button"
            aria-label="在检查器运行当前流程"
            disabled={runBusy}
            onClick={onRunPlaybook}
          >
            <Icon name="clock" size={14} /> 立即运行此流程
          </button>
        </div>
        : null}
    </aside>
  )
}
