/** R11 UI half: the automation run ledger and the three schedule writes.
 *
 *  Two facts drive every word here: `schedulerState` is main's live timer, and a definition
 *  without a `playbookRef` can never fire. So the panel refuses to print 「已调度」 for an unbound
 *  definition even when the stored `enabled` flag is true, and a `skipped`/`executor-not-wired`
 *  run is named as a skip — never folded into 成功.
 */
import { useState, type ReactNode } from 'react'

import {
  writeDesktopAutomation,
  type DesktopAutomation,
  type DesktopAutomationDefinition,
  type DesktopAutomationRun,
  type DesktopAutomationWriteRequest,
} from '../lifecycle-actions.js'
import { AutomationRuleDetail } from './automation-rule-detail.js'
import { AtelierEmptyState } from '../ui/atelier-empty-state.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { describeReasonFamily, explainRefusal } from '../ui/reason-copy.js'

const RUN_OUTCOME_TEXT: Record<DesktopAutomationRun['outcome'], string> = {
  running: '运行中',
  succeeded: '成功',
  failed: '失败',
  skipped: '跳过',
}

function formatMoment(value: string): string {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('zh-CN', { hour12: false })
}

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const

function scheduleText(definition: DesktopAutomationDefinition): string {
  const s = definition.schedule
  if (s.kind === 'minutes') return `每 ${String(s.everyMinutes)} 分钟`
  if (s.kind === 'daily') return `每日 ${s.time}`
  if (s.kind === 'monthly') return `每月 ${String(s.day)} 日 ${s.time}`
  if (s.kind === 'weekly') return `每周${s.weekdays.map((d) => WEEKDAY_NAMES[d] ?? String(d)).join('·')} ${s.time}`
  if (s.kind === 'cron') return `自定义时间 ${s.expression}`
  return '手动'
}

/** An enabled definition without a Playbook must never read as scheduled: it cannot fire. */
function scheduleStatus(definition: DesktopAutomationDefinition): string {
  if (definition.playbookRef === null && definition.workflow === undefined) return '还没有绑定流程模板，不会触发'
  if (!definition.enabled) return '已暂停'
  if (definition.schedule.kind === 'manual') return '手动触发'
  return definition.nextRunAt === null ? '已开启，等待排期' : `已调度 · 下次 ${formatMoment(definition.nextRunAt)}`
}

function runRoutingBadge(run: DesktopAutomationRun): { readonly label: string; readonly routeKey: string } {
  if (run.outcome === 'running') return { label: '运行中', routeKey: 'running' }
  if (run.reason === 'threshold-met') return { label: '触发阈值 · 已推收件', routeKey: 'inbox' }
  if (run.reason === 'sample-insufficient') return { label: '样本不足 · 未扣费', routeKey: 'sample-insufficient' }
  if (run.reason === 'workflow-executor-not-wired') return { label: '待云端通道 · 未扣费', routeKey: 'workflow-pending' }
  if (run.outcome === 'succeeded' || run.reason === 'delivered-no-threshold' || run.reason === 'threshold-not-met') {
    return { label: '正常完成 · 已存入成果', routeKey: 'deliverable' }
  }
  if (run.outcome === 'failed') return { label: '失败 · 仅记历史', routeKey: 'failed' }
  return { label: '已跳过 · 仅记历史', routeKey: 'skipped' }
}

function runNote(run: DesktopAutomationRun): string | null {
  if (run.outcome === 'skipped' && run.reason === 'executor-not-wired') return '历史跳过记录（触发时未接通执行器）'
  if (run.outcome === 'skipped' && run.reason === 'workflow-executor-not-wired') return '工作流定期触发已就绪；待云端执行通道接入后自动跑单（未扣费）'
  if (run.outcome === 'skipped' && run.reason === 'previous-run-in-flight') return '上一次运行还没结束，本次跳过'
  if (run.outcome === 'skipped' && run.reason === 'missed-window') return '已错过执行窗口，按漏跑跳过策略跳过'
  if (run.reason === 'sample-insufficient') return '有效样本不足，本次已免扣费并仅记入运行历史与通知'
  if (run.reason === 'threshold-met') return '已超过设定监测阈值：成果已存档，并同步推送「收件」待处理'
  if (run.reason === 'threshold-unmeasured') return '成果已存档，本次未测得可对比阈值指标'
  if (run.reason === 'delivered-no-threshold' || run.reason === 'threshold-not-met') return '正常完成，成果已存入工作区成果库'
  if (run.reason === 'no-playbook') return '还没有绑定流程模板，没有可运行的内容'
  if (run.outcome === 'failed' && run.reason?.startsWith('step-') === true) return `流程步骤未完成：${run.reason}`
  if (run.outcome === 'failed' && run.reason === 'executor-interrupted') return '上次运行被应用退出中断'
  if (run.outcome === 'failed' && run.reason === 'executor-failed') return '自动执行器报错，流程未完成'
  if (run.outcome === 'succeeded' && run.playbookRunRef != null) return `已运行流程模板：${run.playbookRunRef}`
  return null
}

/** endedAt − startedAt, rendered only when both ends are real instants. */
function runDuration(run: DesktopAutomationRun): string | null {
  if (run.outcome === 'running') return '进行中'
  if (run.endedAt === null) return null
  const started = Date.parse(run.startedAt)
  const ended = Date.parse(run.endedAt)
  if (Number.isNaN(started) || Number.isNaN(ended) || ended < started) return null
  const seconds = Math.round((ended - started) / 1000)
  if (seconds < 60) return `${String(seconds)} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${String(minutes)} 分 ${String(seconds % 60)} 秒`
  return `${String(Math.floor(minutes / 60))} 小时 ${String(minutes % 60)} 分`
}

const DAY_MS = 86_400_000

/** Local-day bucket label: 今天 / 昨天 / M月D日. Runs arrive newest-first, so the first
 *  bucket seen for a day is also that day's newest run. */
function dayLabel(startedAt: string, now: Date): string {
  const started = new Date(startedAt)
  if (Number.isNaN(started.getTime())) return '时间未知'
  const startDay = new Date(started.getFullYear(), started.getMonth(), started.getDate()).getTime()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (startDay === today) return '今天'
  if (startDay === today - DAY_MS) return '昨天'
  return `${String(started.getMonth() + 1)}月${String(started.getDate())}日`
}

function dayKey(startedAt: string): string {
  const started = new Date(startedAt)
  if (Number.isNaN(started.getTime())) return 'unknown'
  return `${String(started.getFullYear())}-${String(started.getMonth() + 1)}-${String(started.getDate())}`
}

function refusalText(code: string): string {
  switch (code) {
    case 'automation-not-found': return '自动化不存在'
    case 'automation-no-playbook': return '还没有绑定流程模板，不能执行此操作'
    case 'automation-invalid': return '自动化参数无效'
    default: return describeReasonFamily(code)
  }
}

export interface D97MissedSchedulePromptItem {
  readonly ruleId: string
  readonly name: string
  readonly scheduledHHmm: string
  readonly missedCount: number
  readonly scheduledAt?: string | undefined
}

export function AutomationRunsPanel({ automation, view = 'all', playbooks, missedWindows, onResolveMissed, onEdit, onCreateFirst, workflowSlugFilter, onOpenWorkflow, onRefresh }: {
  readonly automation: DesktopAutomation
  /** The 运行记录 tab shows the same ledger without the definition controls. */
  readonly view?: 'all' | 'runs'
  readonly playbooks?: readonly { readonly playbookRef: string, readonly name: string }[]
  readonly missedWindows?: readonly D97MissedSchedulePromptItem[] | undefined
  readonly onResolveMissed?: ((ruleId: string, decision: 'run-once' | 'skip') => void | Promise<void>) | undefined
  /** Retained for caller compatibility; E2E-06 converges row execution onto run-now. */
  readonly onRunPlaybook?: (playbookRef: string) => Promise<string | null>
  readonly onEdit?: (definition: DesktopAutomationDefinition) => void
  readonly onCreateFirst?: () => void
  readonly workflowSlugFilter?: string | null
  readonly onOpenWorkflow?: (workflowSlug: string) => void
  readonly onRefresh?: (() => void | Promise<void>) | undefined
}): ReactNode {
  const [pending, setPending] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | DesktopAutomationRun['outcome']>('all')
  const [definitionFilter, setDefinitionFilter] = useState('all')
  const [inspectedDefinitionId, setInspectedDefinitionId] = useState<string | null>(null)
  const [resolvedMissedIds, setResolvedMissedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [now] = useState(() => new Date())

  if (automation.state === 'unavailable') {
    return <section className="usage-card automation-runs-panel" aria-label="自动化运行记录">
      <p className="page-note" role="status">{explainRefusal('自动化列表没加载出来', automation.reason)}</p>
    </section>
  }

  const submit = async (key: string, request: DesktopAutomationWriteRequest): Promise<void> => {
    setPending(key)
    setNotice('')
    const outcome = await writeDesktopAutomation(request)
    setPending(null)
    if (outcome.kind === 'saved') {
      setNotice(`${outcome.definition.enabled ? '已开启定时' : '已暂停定时'}：${outcome.definition.name}`)
    } else if (outcome.kind === 'ran') {
      setNotice(`已记录一次运行：${RUN_OUTCOME_TEXT[outcome.run.outcome]}${outcome.run.reason === null ? '' : `，${describeReasonFamily(outcome.run.reason)}`}`)
    } else if (outcome.kind === 'deleted') {
      setConfirmDeleteId(null)
      setNotice(`已删除自动化 ${outcome.definitionId}（历史运行记录已保留）。`)
    } else if (outcome.kind === 'refused') {
      setNotice(`操作没成功：${refusalText(outcome.code)}`)
    } else {
      setNotice('保存没成功，请稍后重试。')
    }
    await onRefresh?.()
  }

  const names = new Map(automation.definitions.map((definition) => [definition.definitionId, definition.name]))
  const visibleDefinitions = workflowSlugFilter == null
    ? automation.definitions
    : automation.definitions.filter((definition) => definition.workflow?.workflowSlug === workflowSlugFilter)
  const inspectedDefinition = inspectedDefinitionId === null
    ? undefined
    : visibleDefinitions.find((definition) => definition.definitionId === inspectedDefinitionId)
  const runs = [...automation.runs].reverse()
  const runDefinitions = [...new Set(runs.map((run) => run.definitionId))]
  const filteredRuns = runs.filter((run) =>
    (outcomeFilter === 'all' || run.outcome === outcomeFilter)
    && (definitionFilter === 'all' || run.definitionId === definitionFilter))
  const dayGroups: { readonly key: string, readonly label: string, readonly runs: readonly DesktopAutomationRun[] }[] = []
  for (const run of filteredRuns) {
    const key = dayKey(run.startedAt)
    const last = dayGroups[dayGroups.length - 1]
    if (last !== undefined && last.key === key) {
      dayGroups[dayGroups.length - 1] = { ...last, runs: [...last.runs, run] }
    } else {
      dayGroups.push({ key, label: dayLabel(run.startedAt, now), runs: [run] })
    }
  }
  const outcomeCounts: Record<DesktopAutomationRun['outcome'], number> = { running: 0, succeeded: 0, failed: 0, skipped: 0 }
  for (const run of runs) outcomeCounts[run.outcome] += 1
  const pendingMissed = (missedWindows ?? []).filter((item) => !resolvedMissedIds.has(item.ruleId))

  const handleResolveMissed = async (item: D97MissedSchedulePromptItem, decision: 'run-once' | 'skip'): Promise<void> => {
    setPending(`missed:${item.ruleId}`)
    try {
      if (typeof fetch === 'function') {
        await fetch('/.sage/diagnostics/open-crash-dumps?d97=tray-and-missed-schedule', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ op: 'resolve-missed', ruleId: item.ruleId, decision, scheduledAt: item.scheduledAt }),
        }).catch(() => {})
      }
      await onResolveMissed?.(item.ruleId, decision)
      setResolvedMissedIds((prev) => new Set([...prev, item.ruleId]))
      setNotice(decision === 'run-once' ? `已补跑 1 次：${item.name}` : `已跳过本次补跑：${item.name}`)
      await onRefresh?.()
    } finally {
      setPending(null)
    }
  }

  return <section className="usage-card automation-runs-panel" aria-label="自动化运行记录">
    {pendingMissed.map((item) => (
      <div key={item.ruleId} className="automation-missed-banner" role="region" aria-label="错过定时补跑确认" data-missed-rule-id={item.ruleId}>
        <span className="automation-missed-copy">
          {`原定 ${item.scheduledHHmm} 未执行（${item.name}${item.missedCount > 1 ? ` · 合并 ${String(item.missedCount)} 次错过` : ''}）`}
        </span>
        <div className="automation-missed-actions">
          <button type="button" className="primary-button" data-action="missed-run-once" disabled={pending !== null}
            onClick={() => { void handleResolveMissed(item, 'run-once') }}>立即补跑 1 次</button>
          <button type="button" className="text-button" data-action="missed-skip" disabled={pending !== null}
            onClick={() => { void handleResolveMissed(item, 'skip') }}>跳过</button>
        </div>
      </div>
    ))}
    <header className="automation-runs-head">
      <h2>定时任务</h2>
      <span className="control-item-badge" data-scheduler-state={automation.schedulerState}>
        {automation.schedulerState === 'running' ? '定时已开启' : '定时已暂停'}
      </span>
    </header>
    <p className="page-note">{automation.schedulerState === 'running'
      ? '定时已开启，到点会自动运行规则。'
      : '定时已暂停，暂停期间不会自动运行。'}</p>
    {notice !== '' ? <p className="page-note" role="status">{notice}</p> : null}
    {view === 'all' && inspectedDefinition !== undefined
      ? <AutomationRuleDetail
        definition={inspectedDefinition}
        runs={runs}
        scheduleText={scheduleText(inspectedDefinition)}
        playbookLabel={inspectedDefinition.playbookRef === null
          ? null
          : (playbooks?.find((b) => b.playbookRef === inspectedDefinition.playbookRef)?.name ?? inspectedDefinition.playbookRef)}
        busy={pending !== null}
        runRoutingBadge={runRoutingBadge}
        runNote={runNote}
        runDuration={runDuration}
        formatMoment={formatMoment}
        onBack={() => setInspectedDefinitionId(null)}
        onRunNow={() => void submit(`${inspectedDefinition.definitionId}:run-now`, { operation: 'run-now', definitionId: inspectedDefinition.definitionId })}
        onToggleEnabled={() => void submit(
          `${inspectedDefinition.definitionId}:${inspectedDefinition.enabled ? 'disable' : 'enable'}`,
          { operation: inspectedDefinition.enabled ? 'disable' : 'enable', definitionId: inspectedDefinition.definitionId },
        )}
        {...(onEdit === undefined ? {} : { onEdit: () => onEdit(inspectedDefinition) })}
        {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
      />
      : view === 'all'
      ? visibleDefinitions.length === 0
        ? workflowSlugFilter == null
          ? <AtelierEmptyState
            surfaceCode="57"
            icon="clock"
            title="还没有保存过自动化"
            description="将常用核查或交付成果存为定期规则，到期自动运行并按三路分流归档。"
            {...(onCreateFirst === undefined ? {} : { actionLabel: '创建第一条规则', actionAriaLabel: '创建第一条规则', onAction: onCreateFirst })}
          />
          : <p className="page-note">这个工作流还没有定期运行。</p>
        : <ul className="workspace-list atelier-task-sheet" aria-label="自动化定义列表">
          {visibleDefinitions.map((definition) => {
            const busy = pending !== null
            const runnable = definition.playbookRef !== null || definition.workflow !== undefined
            const latestRun = runs.find((run) => run.definitionId === definition.definitionId)
            const latestBadge = latestRun === undefined ? null : runRoutingBadge(latestRun)
            const dotTone = latestBadge?.routeKey === 'inbox'
              ? 'warning'
              : latestBadge?.routeKey === 'failed'
                ? 'danger'
                : latestBadge?.routeKey === 'deliverable' || definition.enabled
                  ? 'success'
                  : 'neutral'
            const contentSummary = (() => {
              if (definition.workflow !== undefined) {
                const threshold = definition.workflow.threshold
                return `运行内容：工作流 ${definition.workflow.workflowSlug}${threshold === undefined ? ' · 不监控阈值' : ` · 阈值 负面占比 ≥ ${String(threshold.atLeast)}%`}`
              }
              if (definition.playbookRef === null) return '运行内容：未绑定流程模板'
              const matched = playbooks?.find((b) => b.playbookRef === definition.playbookRef)
              return matched !== undefined && matched.name !== definition.playbookRef
                ? `运行内容：${matched.name}（${definition.playbookRef}）`
                : `运行内容：${definition.playbookRef}`
            })()
            return <li className="matter-row automation-definition-row" key={definition.definitionId}
              data-definition-id={definition.definitionId} data-enabled={String(definition.enabled)}>
              <div className="automation-definition-row-linear">
                <div className="automation-definition-copy">
                  <div className="automation-def-line">
                    <StatusDot tone={dotTone} />
                    <strong>{definition.name}</strong>
                    <span className="tnum">{scheduleText(definition)}</span>
                    <span>{`${definition.enabled ? '已开启' : '已暂停'} · ${scheduleStatus(definition)}`}</span>
                  </div>
                  <div className="automation-def-sub">
                    <span>{contentSummary}</span>
                    {!runnable ? <span> · 恢复调度与立即运行不可用</span> : null}
                    {latestBadge === null ? null : (
                      <span data-routing-badge={latestBadge.routeKey}>{` · ${latestBadge.label}`}</span>
                    )}
                  </div>
                </div>
                <div className="automation-definition-actions">
                  <button
                    type="button"
                    role="switch"
                    className={`switch-pill${definition.enabled ? ' active' : ''}`}
                    aria-checked={definition.enabled}
                    aria-label={`切换规则开关 ${definition.name}`}
                    title={definition.enabled ? '暂停调度' : '恢复调度'}
                    disabled={busy || (!definition.enabled && !runnable)}
                    onClick={() => void submit(
                      `${definition.definitionId}:${definition.enabled ? 'disable' : 'enable'}`,
                      { operation: definition.enabled ? 'disable' : 'enable', definitionId: definition.definitionId },
                    )}
                  />
                  <button type="button" className="text-button" aria-label={`暂停调度 ${definition.name}`}
                    disabled={busy || !definition.enabled}
                    onClick={() => void submit(`${definition.definitionId}:disable`, { operation: 'disable', definitionId: definition.definitionId })}>暂停调度</button>
                  <button type="button" className="text-button" aria-label={`恢复调度 ${definition.name}`}
                    disabled={busy || definition.enabled || !runnable}
                    onClick={() => void submit(`${definition.definitionId}:enable`, { operation: 'enable', definitionId: definition.definitionId })}>恢复调度</button>
                  <button type="button" className="primary-button" aria-label={`立即运行 ${definition.name}`}
                    disabled={busy || !runnable}
                    onClick={() => void submit(`${definition.definitionId}:run-now`, { operation: 'run-now', definitionId: definition.definitionId })}>立即运行</button>
                  <button type="button" className="text-button" aria-label={`查看规则详情 ${definition.name}`}
                    disabled={busy}
                    onClick={() => setInspectedDefinitionId(definition.definitionId)}>规则详情</button>
                  {definition.workflow === undefined || onOpenWorkflow === undefined ? null : <button type="button" className="text-button"
                    aria-label={`打开工作流 ${definition.workflow.workflowSlug}`} disabled={busy}
                    onClick={() => onOpenWorkflow(definition.workflow!.workflowSlug)}>打开工作流</button>}
                  {onEdit === undefined ? null : <button type="button" className="text-button" aria-label={`编辑自动化 ${definition.name}`}
                    disabled={busy} onClick={() => onEdit(definition)}>编辑</button>}
                  {confirmDeleteId === definition.definitionId
                    ? <>
                      <button type="button" className="danger-button" aria-label={`确认删除自动化 ${definition.name}`}
                        disabled={busy}
                        onClick={() => void submit(`${definition.definitionId}:delete`, { operation: 'delete', definitionId: definition.definitionId })}>确认删除</button>
                      <button type="button" className="text-button" aria-label={`取消删除自动化 ${definition.name}`}
                        disabled={busy} onClick={() => setConfirmDeleteId(null)}>取消</button>
                    </>
                    : <button type="button" className="text-button" aria-label={`删除自动化 ${definition.name}`}
                      disabled={busy} onClick={() => setConfirmDeleteId(definition.definitionId)}>删除</button>}
                </div>
              </div>
            </li>
          })}
        </ul>
      : null}
    <h2>运行记录</h2>
    {runs.length === 0
      ? <p className="page-note">还没有运行记录，绑定协作流程并运行后会记在这里。</p>
      : <>
        <p className="page-note automation-run-summary" data-run-count={String(runs.length)}>
          {`共 ${String(runs.length)} 次运行 · 成功 ${String(outcomeCounts.succeeded)} · 失败 ${String(outcomeCounts.failed)} · 跳过 ${String(outcomeCounts.skipped)} · 运行中 ${String(outcomeCounts.running)}`}
        </p>
        <div className="page-tools automation-run-filters">
          <div className="page-tabs" role="group" aria-label="按结果筛选运行记录">
            {(['all', 'succeeded', 'failed', 'skipped', 'running'] as const).map((value) => (
              <button key={value} type="button" aria-pressed={outcomeFilter === value}
                className={outcomeFilter === value ? 'active' : ''}
                onClick={() => setOutcomeFilter(value)}>
                {value === 'all' ? '全部' : RUN_OUTCOME_TEXT[value]}
              </button>
            ))}
          </div>
          {runDefinitions.length > 1
            ? <label className="workspace-create-field">自动化
                <select aria-label="按自动化筛选运行记录" value={definitionFilter}
                  onChange={(event) => setDefinitionFilter(event.target.value)}>
                  <option value="all">全部自动化</option>
                  {runDefinitions.map((id) => <option key={id} value={id}>{names.get(id) ?? id}</option>)}
                </select>
              </label>
            : null}
        </div>
        {filteredRuns.length === 0
          ? <p className="page-note" role="status">没有符合当前筛选的运行记录。<button type="button" className="text-button"
              aria-label="清空筛选"
              onClick={() => { setOutcomeFilter('all'); setDefinitionFilter('all') }}>清空筛选</button></p>
          : <ul className="workspace-list automation-run-list" aria-label="自动化运行记录">
            {dayGroups.map((group) => <li key={group.key} className="automation-run-day" data-day={group.key}>
              <h3>{group.label}</h3>
              <ul className="automation-run-day-list">
                {group.runs.map((run) => {
                  const note = runNote(run)
                  const duration = runDuration(run)
                  const routingBadge = runRoutingBadge(run)
                  return <li className="matter-row automation-run-row" key={run.runId} data-outcome={run.outcome}>
                    <time dateTime={run.startedAt}>{formatMoment(run.startedAt)}</time>
                    <span className="automation-run-definition">
                      {names.get(run.definitionId) ?? `${run.definitionId}${run.definitionDeleted === true || !names.has(run.definitionId) ? '（定义已删除）' : ''}`}
                    </span>
                    <strong className="automation-run-outcome" data-outcome={run.outcome}>{RUN_OUTCOME_TEXT[run.outcome]}</strong>
                    <span className="control-item-badge" data-routing-badge={routingBadge.routeKey}>{routingBadge.label}</span>
                    {duration === null ? null : <small className="automation-run-duration">{duration}</small>}
                    <small className="automation-run-reason" {...(run.reason === null ? {} : { 'data-reason': run.reason })}>{note ?? (run.reason === null ? '' : describeReasonFamily(run.reason))}</small>
                  </li>
                })}
              </ul>
            </li>)}
          </ul>}
      </>}
  </section>
}
