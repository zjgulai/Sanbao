/**
 * Wave R3 (Stitch 2.7 `app_56`): 成果页就地「将流程存为自动化」弹窗。
 *
 * Aligns with Stitch 2.7 `app_56` and C7 governance:
 * - Zero per-run cost cap or quote cap controls anywhere.
 * - Defaults cadence to `每月` (`monthly`); faster cadences show a gentle low-sample hint.
 * - Optional threshold defaults to empty (`留空表示不监控`).
 * - Preserves Sage-unique Cron, interval minutes, misfire policy, and macOS wake-from-sleep options.
 */
import { useState, type ReactNode } from 'react'

import type { AutomationMisfirePolicy } from '../../../../appservice/contracts.js'
import { isValidClockTime, isWakeWhenClosedScheduleSupported, parseCronExpression } from '../../../../base/automation-schedule.js'
import { monthlySampleHint } from '../../../../domain/automation-workflow.js'
import { writeDesktopAutomation, type DesktopAutomationDefinition } from '../lifecycle-actions.js'
import type { AutomationWorkflowOption } from './automation-form.js'
import { Modal } from '../ui/dialog.js'
import { FormField } from '../ui/form-field.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'

export interface DeliverableAutomationModalSeed {
  readonly name: string
  readonly instruction: string
  readonly artifactName: string
  readonly categoryLabel: string
  readonly matterTitle?: string | null
}

const WEEKDAY_OPTIONS = [
  { day: 1, label: '一' },
  { day: 2, label: '二' },
  { day: 3, label: '三' },
  { day: 4, label: '四' },
  { day: 5, label: '五' },
  { day: 6, label: '六' },
  { day: 0, label: '日' },
] as const

const PRIMARY_FREQUENCY_CARDS: readonly {
  readonly kind: 'monthly' | 'weekly' | 'daily'
  readonly label: string
  readonly desc: string
  readonly badge?: string
}[] = [
  { kind: 'monthly', label: '每月', badge: '默认', desc: '样本充足，月度复盘更稳妥' },
  { kind: 'weekly', label: '每周', desc: '每周固定日复跑核查' },
  { kind: 'daily', label: '每天', desc: '高频巡检价格与异常' },
]

const THRESHOLD_ERROR = '阈值需为 1 到 100 的整数；留空表示不监控。'
const INTERVAL_MINUTES_ERROR = '间隔分钟数需填写 1 到 10080 的整数。'
const DAILY_TIME_ERROR = '每日执行时间须符合 HH:MM（00:00–23:59）。'
const MONTHLY_SCHEDULE_ERROR = '每月执行日需为 1–28 的整数，执行时间须符合 HH:MM。'
const WEEKLY_SCHEDULE_ERROR = '请至少选择一天并填写合法的 HH:MM 执行时间。'
const CRON_EXPR_ERROR = 'Cron 表达式须包含 5 段有效字段（分 时 日 月 周）。'
const CRON_WAKE_LIMIT_ERROR = '当前 Cron 展开超过系统后台唤醒上限（512 个时间点），请改用「按间隔」或精简 Cron 表达式。'

export function DeliverableToAutomationModal({
  seed,
  workflowOptions,
  lastSampleSize,
  onClose,
  onSaved,
  onOpenWorkflow,
  onOpenAutomationPage,
}: {
  readonly seed: DeliverableAutomationModalSeed
  readonly workflowOptions?: readonly AutomationWorkflowOption[] | undefined
  readonly lastSampleSize?: number | null | undefined
  readonly onClose: () => void
  readonly onSaved?: (() => void | Promise<void>) | undefined
  readonly onOpenWorkflow?: ((workflowSlug: string) => void) | undefined
  readonly onOpenAutomationPage?: (() => void) | undefined
}): ReactNode {
  const hasWorkflows = workflowOptions !== undefined && workflowOptions.length > 0
  const [name, setName] = useState(seed.name)
  const [contentMode, setContentMode] = useState<'instruction' | 'workflow'>('instruction')
  const [instruction, setInstruction] = useState(seed.instruction)
  const [workflowSlug, setWorkflowSlug] = useState(() => workflowOptions?.[0]?.workflowSlug ?? '')
  const [productRef, setProductRef] = useState('')
  const [scheduleKind, setScheduleKind] = useState<'monthly' | 'weekly' | 'daily' | 'minutes' | 'cron'>('monthly')
  const [monthlyDay, setMonthlyDay] = useState('1')
  const [weekdays, setWeekdays] = useState<readonly number[]>([1, 3, 5])
  const [timeOfDay, setTimeOfDay] = useState('09:00')
  const [everyMinutes, setEveryMinutes] = useState('60')
  const [cronExpression, setCronExpression] = useState('0 9 * * 1-5')
  const [misfirePolicy, setMisfirePolicy] = useState<AutomationMisfirePolicy | ''>('')
  const [wakeWhenClosed, setWakeWhenClosed] = useState(false)
  const [threshold, setThreshold] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const minutes = Number.parseInt(everyMinutes, 10)
  const dayOfMonth = Number.parseInt(monthlyDay, 10)
  const thresholdValue = threshold.trim() === '' ? null : Number(threshold)
  const thresholdInvalid = thresholdValue !== null
    && (!Number.isSafeInteger(thresholdValue) || thresholdValue < 1 || thresholdValue > 100)

  const scheduleError = scheduleKind === 'minutes'
    ? (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 10080 ? INTERVAL_MINUTES_ERROR : null)
    : scheduleKind === 'daily'
      ? (!isValidClockTime(timeOfDay) ? DAILY_TIME_ERROR : null)
      : scheduleKind === 'monthly'
        ? (!Number.isSafeInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28 || !isValidClockTime(timeOfDay) ? MONTHLY_SCHEDULE_ERROR : null)
        : scheduleKind === 'weekly'
          ? (weekdays.length === 0 || !isValidClockTime(timeOfDay) ? WEEKLY_SCHEDULE_ERROR : null)
          : (parseCronExpression(cronExpression) === null
            ? CRON_EXPR_ERROR
            : (wakeWhenClosed && !isWakeWhenClosedScheduleSupported({ kind: 'cron', expression: cronExpression })
              ? CRON_WAKE_LIMIT_ERROR
              : null))

  const blocked = busy
    ? '正在创建并启用，请稍候。'
    : name.trim() === ''
      ? '请填写自动化规则名称。'
      : thresholdInvalid
        ? THRESHOLD_ERROR
        : contentMode === 'workflow'
          ? (workflowSlug === ''
            ? '请选择关联工作流。'
            : productRef.trim() === ''
              ? '请填写商品链接或 ASIN。'
              : scheduleError)
          : instruction.trim() === ''
            ? '请填写自动化复跑指令。'
            : scheduleError

  const showGentleSampleHint = scheduleKind !== 'monthly'
  const sampleHintText = showGentleSampleHint
    ? (lastSampleSize != null && lastSampleSize < 30
      ? monthlySampleHint(scheduleKind, lastSampleSize)
      : '较高频率可能导致单周期样本不足 30 条，结论稳定性下降；样本不足时仅记运行历史且不扣费，建议优先保持「每月」。')
    : null

  const toggleWeekday = (day: number): void => {
    setWeekdays((prev) => prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b))
  }

  const submit = async (): Promise<void> => {
    if (blocked !== null) return
    setBusy(true)
    setNotice('')
    const schedule: DesktopAutomationDefinition['schedule'] = scheduleKind === 'minutes'
      ? { kind: 'minutes', everyMinutes: minutes }
      : scheduleKind === 'daily'
        ? { kind: 'daily', time: timeOfDay }
        : scheduleKind === 'monthly'
          ? { kind: 'monthly', day: dayOfMonth, time: timeOfDay }
          : scheduleKind === 'weekly'
            ? { kind: 'weekly', weekdays, time: timeOfDay }
            : { kind: 'cron', expression: cronExpression.trim() }

    let targetPlaybookRef: string | null = null
    if (contentMode === 'instruction') {
      const enrichedInstruction = thresholdValue === null
        ? instruction.trim()
        : `${instruction.trim()}（触发阈值参考：负面占比 >= ${String(thresholdValue)}%）`
      const pbRes = await fetch('/.sage/playbook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          name: `${name.trim()}（成果沉淀）`,
          steps: [{ ordinal: 1, instruction: enrichedInstruction, expertRef: null }],
          savedFrom: 'orchestration',
        }),
      }).catch(() => null)
      const pbBody = pbRes === null
        ? null
        : await pbRes.json().catch(() => null) as { state?: string; code?: string; playbook?: { playbookRef?: string } } | null
      if (pbBody?.state !== 'saved' || typeof pbBody.playbook?.playbookRef !== 'string') {
        setBusy(false)
        setNotice(explainRefusal('保存流程指令未生效', pbBody?.code ?? 'playbook-not-saved'))
        return
      }
      targetPlaybookRef = pbBody.playbook.playbookRef
    }

    const workflow = contentMode === 'workflow'
      ? {
        workflowSlug,
        inputs: { productRef: productRef.trim(), reviewWindowDays: 90 },
        ...(thresholdValue === null ? {} : { threshold: { metric: 'negative_ratio_pct' as const, atLeast: thresholdValue } }),
      }
      : undefined

    const outcome = await writeDesktopAutomation({
      operation: 'save',
      definition: {
        name: name.trim(),
        schedule,
        playbookRef: targetPlaybookRef,
        ...(contentMode === 'workflow' ? { contentKind: 'workflow_ref' as const } : {}),
        enabled: true,
        ...(workflow === undefined ? {} : { workflow }),
        ...(misfirePolicy === '' ? {} : { misfirePolicy }),
        ...(wakeWhenClosed ? { wakeWhenClosed: true } : {}),
      },
    })
    setBusy(false)
    if (outcome.kind === 'saved') {
      await onSaved?.()
      onClose()
      return
    }
    if (outcome.kind === 'refused') {
      setNotice(explainRefusal('创建自动化未生效', outcome.code))
      return
    }
    setNotice('自动化存储不可用；本次保存没有生效。')
  }

  return (
    <Modal
      onClose={onClose}
      closeOnBackdrop={false}
      closeOnEsc={!busy}
      label="将流程存为自动化"
      className="automation-dialog deliverable-auto-modal"
      backdropClassName="settings-modal-backdrop"
      initialFocus='input[aria-label="自动化规则名称"]'
    >
      <header className="knowledge-dialog-header">
        <div>
          <strong>将流程存为自动化</strong>
          <p className="page-note">
            {`从已交付成果「${seed.artifactName}」创建定期复跑规则，正常产出归档至「成果」，触发阈值时推送「收件」。`}
          </p>
        </div>
        <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="deliverable-auto-body">
      <FormField label="自动化规则名称" variant="mcp">
        <input
          aria-label="自动化规则名称"
          placeholder="例如：德国站竞品格局月度复盘"
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </FormField>

      {hasWorkflows ? (
        <div className="page-tools" role="group" aria-label="执行来源切换">
          <button
            type="button"
            className={contentMode === 'instruction' ? 'sg-facet-chip' : 'text-button'}
            aria-pressed={contentMode === 'instruction'}
            disabled={busy}
            onClick={() => setContentMode('instruction')}
          >
            复用当前成果流程
          </button>
          <button
            type="button"
            className={contentMode === 'workflow' ? 'sg-facet-chip' : 'text-button'}
            aria-pressed={contentMode === 'workflow'}
            disabled={busy}
            onClick={() => setContentMode('workflow')}
          >
            关联工作流
          </button>
        </div>
      ) : null}

      {contentMode === 'workflow' && hasWorkflows ? (
        <>
          <div className="page-tools">
            <FormField label="关联工作流" variant="mcp">
              <select
                aria-label="关联工作流"
                value={workflowSlug}
                disabled={busy}
                onChange={(event) => setWorkflowSlug(event.currentTarget.value)}
              >
                {workflowOptions!.map((option) => (
                  <option key={option.workflowSlug} value={option.workflowSlug}>{option.name}</option>
                ))}
              </select>
            </FormField>
            {onOpenWorkflow !== undefined && workflowSlug !== '' ? (
              <button
                type="button"
                className="text-button"
                aria-label="查看关联工作流详情"
                onClick={() => { onClose(); onOpenWorkflow(workflowSlug) }}
              >
                查看工作流详情
              </button>
            ) : null}
          </div>
          <FormField label="商品链接或 ASIN" variant="mcp">
            <input
              aria-label="监控商品链接或 ASIN"
              placeholder="https://www.amazon.com/dp/… 或 10 位 ASIN"
              value={productRef}
              disabled={busy}
              onChange={(event) => setProductRef(event.currentTarget.value)}
            />
          </FormField>
        </>
      ) : null}

      <div className="deliverable-auto-freq-grid" role="group" aria-label="执行频率">
        {PRIMARY_FREQUENCY_CARDS.map((card) => (
          <button
            key={card.kind}
            type="button"
            className="deliverable-auto-freq-card"
            aria-pressed={scheduleKind === card.kind}
            disabled={busy}
            onClick={() => setScheduleKind(card.kind)}
          >
            <div>
              <strong>{card.label}</strong>
              {card.badge !== undefined ? <span className="market-badge" data-badge="info">{card.badge}</span> : null}
            </div>
            <small>{card.desc}</small>
          </button>
        ))}
      </div>

      {scheduleKind === 'monthly' ? (
        <div className="page-tools">
          <FormField label="每月执行日（1–28）" variant="mcp">
            <input
              aria-label="每月执行日"
              type="number"
              min={1}
              max={28}
              value={monthlyDay}
              disabled={busy}
              onChange={(event) => setMonthlyDay(event.currentTarget.value)}
            />
          </FormField>
          <FormField label="执行时间（HH:MM）" variant="mcp">
            <input
              aria-label="每月执行时间"
              type="time"
              value={timeOfDay}
              disabled={busy}
              onChange={(event) => setTimeOfDay(event.currentTarget.value)}
            />
          </FormField>
        </div>
      ) : scheduleKind === 'weekly' ? (
        <>
          <fieldset className="page-tools" aria-label="选择每周运行日">
            {WEEKDAY_OPTIONS.map((item) => (
              <button
                key={item.day}
                type="button"
                aria-pressed={weekdays.includes(item.day)}
                className={weekdays.includes(item.day) ? 'sg-facet-chip' : 'text-button'}
                aria-label={`周${item.label}`}
                disabled={busy}
                onClick={() => toggleWeekday(item.day)}
              >
                {`周${item.label}`}
              </button>
            ))}
          </fieldset>
          <FormField label="执行时间（HH:MM）" variant="mcp">
            <input
              aria-label="每周执行时间"
              type="time"
              value={timeOfDay}
              disabled={busy}
              onChange={(event) => setTimeOfDay(event.currentTarget.value)}
            />
          </FormField>
        </>
      ) : scheduleKind === 'daily' ? (
        <FormField label="每日执行时间（HH:MM）" variant="mcp">
          <input
            aria-label="每日执行时间"
            type="time"
            value={timeOfDay}
            disabled={busy}
            onChange={(event) => setTimeOfDay(event.currentTarget.value)}
          />
        </FormField>
      ) : null}

      {sampleHintText !== null ? (
        <p className="deliverable-auto-hint" role="status">{sampleHintText}</p>
      ) : null}

      <FormField label="监控阈值（负面评论占比 ≥ %，选填）" variant="mcp">
        <input
          aria-label="监控触发阈值"
          type="number"
          min={1}
          max={100}
          placeholder="留空表示不监控"
          value={threshold}
          disabled={busy}
          aria-invalid={thresholdInvalid || undefined}
          onChange={(event) => setThreshold(event.currentTarget.value)}
        />
      </FormField>
      <p className="page-note">阈值留空表示仅按周期归档成果；填写后仅在实际触达阈值时推送「收件」。</p>

      <section className="deliverable-auto-steps" aria-label="已提取流程步骤预览">
        <strong>已提取流程步骤</strong>
        <ol>
          <li>{`读取基线成果与上下文：${seed.artifactName}（${seed.categoryLabel}${seed.matterTitle ? ` · ${seed.matterTitle}` : ''}）`}</li>
          <li>{`按所选周期执行核查指令${contentMode === 'workflow' && workflowSlug !== '' ? '并调用关联工作流' : ''}`}</li>
          <li>{`正常产出自动归档至「成果」；${threshold.trim() !== '' ? `当负面占比 ≥ ${threshold.trim()}% 时推送「收件」` : '默认静默归档，不打扰「收件」'}`}</li>
        </ol>
        {contentMode === 'instruction' ? (
          <FormField label="复跑指令正文" variant="mcp">
            <textarea
              aria-label="自动化复跑指令"
              rows={3}
              value={instruction}
              disabled={busy}
              onChange={(event) => setInstruction(event.currentTarget.value)}
            />
          </FormField>
        ) : null}
      </section>

      <details className="deliverable-auto-advanced">
        <summary>高级调度（按间隔 / Cron / 漏跑策略 / 后台定时唤醒）</summary>
        <div className="page-tools">
          <button
            type="button"
            className={scheduleKind === 'minutes' ? 'sg-facet-chip' : 'text-button'}
            aria-pressed={scheduleKind === 'minutes'}
            disabled={busy}
            onClick={() => setScheduleKind('minutes')}
          >
            按间隔
          </button>
          <button
            type="button"
            className={scheduleKind === 'cron' ? 'sg-facet-chip' : 'text-button'}
            aria-pressed={scheduleKind === 'cron'}
            disabled={busy}
            onClick={() => setScheduleKind('cron')}
          >
            Cron 表达式
          </button>
        </div>
        {scheduleKind === 'minutes' ? (
          <FormField label="每多少分钟运行一次" variant="mcp">
            <input
              aria-label="高级间隔分钟数"
              type="number"
              min={1}
              max={10080}
              value={everyMinutes}
              disabled={busy}
              onChange={(event) => setEveryMinutes(event.currentTarget.value)}
            />
          </FormField>
        ) : null}
        {scheduleKind === 'cron' ? (
          <FormField label="5 段 Cron 表达式（分 时 日 月 周）" variant="mcp">
            <input
              aria-label="高级 Cron 表达式"
              type="text"
              value={cronExpression}
              placeholder="例如：0 9 * * 1-5"
              disabled={busy}
              onChange={(event) => setCronExpression(event.currentTarget.value)}
            />
          </FormField>
        ) : null}
        <FormField label="漏跑策略" variant="mcp">
          <select
            aria-label="漏跑策略"
            value={misfirePolicy}
            disabled={busy}
            onChange={(event) => setMisfirePolicy(event.currentTarget.value as AutomationMisfirePolicy | '')}
          >
            <option value="">默认策略（按窗口推进）</option>
            <option value="skip">跳过错过窗口</option>
            <option value="run-once">恢复后补跑一次</option>
          </select>
        </FormField>
        <label className="automation-check">
          <input
            type="checkbox"
            aria-label="应用关闭时后台定时唤醒"
            checked={wakeWhenClosed}
            disabled={busy}
            onChange={(event) => setWakeWhenClosed(event.currentTarget.checked)}
          />
          应用关闭时由系统后台定时唤醒执行（macOS LaunchAgents）
        </label>
      </details>

      {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
      {blocked !== null ? <p className="page-note" role="note">{blocked}</p> : null}
      </div>

      <footer className="mcp-form-footer">
        {onOpenAutomationPage !== undefined ? (
          <button
            type="button"
            className="text-button"
            aria-label="前往自动化页管理"
            onClick={() => { onClose(); onOpenAutomationPage() }}
          >
            前往自动化页
          </button>
        ) : null}
        <button type="button" className="text-button" aria-label="取消" onClick={onClose}>取消</button>
        <button
          type="button"
          className="primary-button"
          aria-label="创建并启用自动化"
          disabled={blocked !== null}
          title={blocked ?? undefined}
          onClick={() => { void submit() }}
        >
          {busy ? '正在创建…' : '创建并启用自动化'}
        </button>
      </footer>
    </Modal>
  )
}
