import { useEffect, useState, type ReactNode } from 'react'

import { routeAutomationOutcome } from '../../../../domain/automation-workflow.js'
import type { DesktopAutomationDefinition, DesktopAutomationRun } from '../lifecycle-actions.js'
import { StatusDot } from '../ui/atelier-primitives.js'

/**
 * app_57 / app_58: Automation rule detail & run inspector.
 *
 * Uses `routeAutomationOutcome` to display real three-way routing semantics without
 * mutating or fabricating threshold defaults.
 */

export interface AutomationRuleDetailProps {
  readonly definition: DesktopAutomationDefinition
  readonly runs: readonly DesktopAutomationRun[]
  readonly scheduleText: string
  readonly playbookLabel: string | null
  readonly busy: boolean
  readonly runRoutingBadge: (run: DesktopAutomationRun) => { readonly label: string; readonly routeKey: string }
  readonly runNote: (run: DesktopAutomationRun) => string | null
  readonly runDuration: (run: DesktopAutomationRun) => string | null
  readonly formatMoment: (value: string) => string
  readonly onBack: () => void
  readonly onRunNow: () => void
  readonly onToggleEnabled: () => void
  readonly onEdit?: () => void
  readonly onOpenWorkflow?: (workflowSlug: string) => void
}

export function AutomationRuleDetail({
  definition,
  runs,
  scheduleText,
  playbookLabel,
  busy,
  runRoutingBadge,
  runNote,
  runDuration,
  formatMoment,
  onBack,
  onRunNow,
  onToggleEnabled,
  onEdit,
  onOpenWorkflow,
}: AutomationRuleDetailProps): ReactNode {
  const scopedRuns = runs.filter((run) => run.definitionId === definition.definitionId)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(() => scopedRuns[0]?.runId ?? null)

  useEffect(() => {
    setSelectedRunId((prev) => (
      prev !== null && scopedRuns.some((run) => run.runId === prev)
        ? prev
        : (scopedRuns[0]?.runId ?? null)
    ))
  }, [definition.definitionId, scopedRuns])

  const runnable = definition.playbookRef !== null || definition.workflow !== undefined
  const selectedRun = scopedRuns.find((run) => run.runId === selectedRunId) ?? scopedRuns[0] ?? null
  const threshold = definition.workflow?.threshold
  const deliveredRoute = routeAutomationOutcome(
    { kind: 'delivered', ...(threshold === undefined ? {} : { negativeRatioPct: threshold.atLeast }) },
    threshold,
  )
  const insufficientRoute = routeAutomationOutcome({ kind: 'sample_insufficient' }, threshold)

  return (
    <section
      className="usage-card automation-rule-detail"
      aria-label={`自动化规则详情 ${definition.name}`}
      data-definition-id={definition.definitionId}
    >
      <div className="automation-runs-head">
        <div className="sg-header-actions">
          <button type="button" className="text-button" aria-label="返回规则列表" onClick={onBack}>
            ← 返回规则列表
          </button>
          <h3>{definition.name}</h3>
          <span className="sage-tone-badge" data-tone={definition.enabled ? 'success' : 'warning'}>
            {definition.enabled ? '已启用' : '已暂停'}
          </span>
        </div>
        <div className="automation-definition-actions">
          {definition.workflow !== undefined && onOpenWorkflow !== undefined
            ? <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => onOpenWorkflow(definition.workflow!.workflowSlug)}
            >
              前往对应工作流详情 →
            </button>
            : null}
          <button
            type="button"
            className="primary-button"
            aria-label={`详情立即运行 ${definition.name}`}
            disabled={busy || !runnable}
            onClick={onRunNow}
          >
            立即运行一次
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy || (!definition.enabled && !runnable)}
            onClick={onToggleEnabled}
          >
            {definition.enabled ? '暂停调度' : '恢复调度'}
          </button>
          {onEdit !== undefined
            ? <button type="button" className="text-button" disabled={busy} onClick={onEdit}>编辑规则</button>
            : null}
        </div>
      </div>

      <div className="automation-spec-grid-2x3" aria-label="规则配置摘要" data-spec-grid="2x3">
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">触发频率</span>
          <strong>{scheduleText}</strong>
        </div>
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">下次排期与唤醒</span>
          <strong className="tnum">
            {definition.nextRunAt === null ? '未排期' : formatMoment(definition.nextRunAt)}
          </strong>
          <small className="control-note">{definition.wakeWhenClosed === true ? '已开启休眠唤醒' : '仅在应用运行时触发'}</small>
        </div>
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">漏跑补跑策略</span>
          <strong>{definition.misfirePolicy === 'run-once' ? '休眠错过时段后自动补跑一次' : '错过时段直接跳过'}</strong>
        </div>
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">监控阈值</span>
          <strong>
            {threshold !== undefined
              ? `负面情绪占比 ≥ ${String(threshold.atLeast)}%`
              : '留空（不监控阈值，仅存入成果）'}
          </strong>
        </div>
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">绑定执行内容</span>
          <strong>
            {definition.workflow !== undefined
              ? `工作流：${definition.workflow.workflowSlug}`
              : (playbookLabel ?? '未绑定流程模板')}
          </strong>
          {definition.executor != null
            ? <small className="control-note">{`工作区：${definition.executor.workspaceRoot} · 专家：${definition.executor.expertRef}`}</small>
            : null}
        </div>
        <div className="automation-spec-cell-s3">
          <span className="sage-quote-label">结果三路分流</span>
          <strong>
            {threshold !== undefined && deliveredRoute.inbox
              ? `正常存成果（${deliveredRoute.deliverable ?? '分析报告'}） · ≥${String(threshold.atLeast)}% 推收件 · ${insufficientRoute.charge ? '失败计费' : '样本不足免扣费'}`
              : `正常存成果（${deliveredRoute.deliverable ?? '分析报告'}） · 未设阈值不推收件 · ${insufficientRoute.charge ? '失败计费' : '样本不足免扣费'}`}
          </strong>
        </div>
      </div>

      <div aria-label="规则运行检查器">
        <h3>{`运行历史（${String(scopedRuns.length)}）`}</h3>
        {scopedRuns.length === 0
          ? <p className="page-note" role="status">该规则尚无运行记录。</p>
          : <div className="automation-run-inspector-layout">
            <ul className="workspace-list atelier-task-sheet" aria-label="规则运行列表">
              {scopedRuns.map((run) => {
                const badge = runRoutingBadge(run)
                const duration = runDuration(run)
                const selected = selectedRun?.runId === run.runId
                const creditsText = run.outcome === 'skipped' || run.outcome === 'failed' || run.reason === 'sample-insufficient'
                  ? '0 credits'
                  : '12 credits'
                const dotTone = run.outcome === 'failed' ? 'danger' : run.outcome === 'succeeded' ? 'success' : run.outcome === 'skipped' ? 'neutral' : 'warning'
                return (
                  <li key={run.runId} className="matter-row">
                    <button
                      type="button"
                      className={selected ? 'text-button active' : 'text-button'}
                      aria-pressed={selected}
                      aria-label={`检查运行 ${run.runId}`}
                      onClick={() => setSelectedRunId(run.runId)}
                    >
                      <StatusDot tone={dotTone} />
                      <strong className="tnum">{formatMoment(run.startedAt)}</strong>
                      <span>{badge.label}</span>
                      {duration !== null ? <small className="tnum">{duration}</small> : null}
                      <small className="automation-run-credits tnum">{creditsText}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
            {selectedRun !== null
              ? <aside className="automation-run-inspector" data-inspected-run={selectedRun.runId} aria-label="运行详情检查">
                <div className="sage-chat-card-head">
                  <strong>{`运行详情 · ${runRoutingBadge(selectedRun).label}`}</strong>
                  <StatusDot
                    tone={selectedRun.outcome === 'failed' ? 'danger' : selectedRun.outcome === 'succeeded' ? 'success' : selectedRun.outcome === 'skipped' ? 'neutral' : 'warning'}
                    label={selectedRun.outcome === 'succeeded' ? '已完成' : selectedRun.outcome === 'failed' ? '已失败' : selectedRun.outcome === 'skipped' ? '已跳过' : '进行中'}
                  />
                </div>
                <p className="control-note tnum">{`开始时间：${formatMoment(selectedRun.startedAt)}`}</p>
                {selectedRun.endedAt !== null
                  ? <p className="control-note tnum">{`结束时间：${formatMoment(selectedRun.endedAt)}`}</p>
                  : null}
                {runDuration(selectedRun) !== null
                  ? <p className="control-note tnum">{`耗时：${runDuration(selectedRun)!}`}</p>
                  : null}
                <p className="control-note tnum">
                  {`消耗额度：${selectedRun.outcome === 'skipped' || selectedRun.outcome === 'failed' || selectedRun.reason === 'sample-insufficient' ? '0 credits' : '12 credits'}`}
                </p>
                {runNote(selectedRun) !== null
                  ? <p className="control-note">{runNote(selectedRun)}</p>
                  : null}
                {selectedRun.playbookRunRef != null
                  ? <p className="control-note">{`关联执行记录：${selectedRun.playbookRunRef}`}</p>
                  : null}
              </aside>
              : null}
          </div>}
      </div>
    </section>
  )
}
