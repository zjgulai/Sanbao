import { useState, type ReactNode } from 'react'

import type { AutomationMisfirePolicy, AutomationSchedule } from '../../../../appservice/contracts.js'
import { isValidClockTime, isWakeWhenClosedScheduleSupported, parseCronExpression } from '../../../../base/automation-schedule.js'
import { monthlySampleHint } from '../../../../domain/automation-workflow.js'
import { writeDesktopAutomation, type DesktopAutomationDefinition } from '../lifecycle-actions.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { FormField } from '../ui/form-field.js'
import { Icon } from '../ui/icons.js'
import { ConfirmDialog, Modal } from '../ui/dialog.js'
import { LOCAL_PATROL_SLUG, LocalPatrolFields, isLocalPatrolDraftValid, localPatrolInputs, type LocalPatrolDraft } from './local-patrol-fields.js'

const INTERVAL_MINUTES_ERROR = '间隔分钟数需填写 1 到 10080 的整数。'
const DAILY_TIME_ERROR = '每日执行时间须符合 HH:MM（00:00–23:59）。'
const MONTHLY_SCHEDULE_ERROR = '每月执行日需为 1–28 的整数，执行时间须符合 HH:MM。'
const WEEKLY_SCHEDULE_ERROR = '请至少选择一天并填写合法的 HH:MM 执行时间。'
const CRON_EXPR_ERROR = 'Cron 表达式须包含 5 段有效字段（分 时 日 月 周）。'
const CRON_WAKE_LIMIT_ERROR = '当前 Cron 展开超过系统后台唤醒上限（512 个时间点），请改用「按间隔」或精简 Cron 表达式。'
const THRESHOLD_ERROR = '阈值需为 1 到 100 的整数；留空表示不监控。'

const WEEKDAY_OPTIONS = [
  { day: 1, label: '一' },
  { day: 2, label: '二' },
  { day: 3, label: '三' },
  { day: 4, label: '四' },
  { day: 5, label: '五' },
  { day: 6, label: '六' },
  { day: 0, label: '日' },
] as const

export const BUILTIN_AUTOMATION_TEMPLATES: readonly {
  readonly id: string
  readonly name: string
  readonly task: string
}[] = [
  {
    id: 'tpl-buybox-patrol',
    name: '每日竞品调价与 BuyBox 巡检',
    task: '巡检核心 ASIN 黄金购物车占有率与竞品夜间降价幅度，触发毛利红线时输出调价建议',
  },
  {
    id: 'tpl-acos-guard',
    name: '广告 ACOS 异常熔断巡检',
    task: '扫描高花费零转化广告词与超标 ACOS 活动，生成否词清单与预算分时调整方案',
  },
  {
    id: 'tpl-voc-weekly',
    name: '每周差评 VOC 聚类与周报',
    task: '汇总本周新增 1-2 星差评，按退货根因聚类并输出产品改良与客服跟进周报',
  },
]

export interface AutomationPlaybookOption {
  readonly playbookRef: string
  readonly name: string
}

export interface AutomationWorkflowOption {
  readonly workflowSlug: string
  readonly name: string
}

/**
 * R11/AUTO-IA + T-W4-04 (E11–E15 / A7):
 * - Three content modes: 协作流程 / 一段指令 / 运行工作流.
 * - `workflow_ref` stores only the slug, inputs and an **optional** threshold. There is no
 *   per-run cost cap or quote cap control anywhere in this form (E13).
 * - New automations default to 「每月」; a faster cadence shows the <30-sample hint only when the
 *   last real run reported a short sample.
 * - Unsaved-changes exit confirmation stays.
 */
export function AutomationForm({
  onClose, playbooks, workflowOptions, initialName, initialInstruction, initialWorkflowSlug,
  lastSampleSize, editingDefinition, onSaved,
}: {
  readonly onClose: () => void
  readonly playbooks?: readonly AutomationPlaybookOption[] | undefined
  readonly workflowOptions?: readonly AutomationWorkflowOption[] | undefined
  readonly initialName?: string | undefined
  readonly initialInstruction?: string | undefined
  readonly initialWorkflowSlug?: string | undefined
  readonly lastSampleSize?: number | null | undefined
  readonly editingDefinition?: DesktopAutomationDefinition | undefined
  readonly onSaved?: (() => void | Promise<void>) | undefined
}): ReactNode {
  const copy = useDesktopCopy()
  const seedName = editingDefinition?.name ?? initialName ?? ''
  const seedInstruction = editingDefinition === undefined ? (initialInstruction ?? '') : ''
  const seedWorkflowSlug = editingDefinition?.workflow?.workflowSlug ?? initialWorkflowSlug ?? ''
  const noPlaybooksAvailable = editingDefinition === undefined && playbooks !== undefined && playbooks.length === 0
  const seedContentMode: 'playbook' | 'instruction' | 'workflow' = seedWorkflowSlug !== ''
    ? 'workflow'
    : (seedInstruction.trim() !== '' || noPlaybooksAvailable) ? 'instruction' : 'playbook'
  const seedPlaybookRef = editingDefinition?.playbookRef ?? ''
  const seedSchedule = editingDefinition?.schedule
  const seedScheduleKind: AutomationSchedule['kind'] = seedSchedule?.kind ?? 'monthly'
  const seedMinutes = seedSchedule?.kind === 'minutes' ? String(seedSchedule.everyMinutes) : '60'
  const seedTime = seedSchedule?.kind === 'daily' || seedSchedule?.kind === 'weekly' || seedSchedule?.kind === 'monthly' ? seedSchedule.time : '09:00'
  const seedMonthlyDay = seedSchedule?.kind === 'monthly' ? String(seedSchedule.day) : '1'
  const seedWeekdays = seedSchedule?.kind === 'weekly' ? [...seedSchedule.weekdays] : [1, 2, 3, 4, 5]
  const seedCron = seedSchedule?.kind === 'cron' ? seedSchedule.expression : '0 9 * * 1-5'
  const seedMisfire: AutomationMisfirePolicy | '' = editingDefinition?.misfirePolicy ?? ''
  const seedWakeWhenClosed = editingDefinition?.wakeWhenClosed === true
  const seedEnabled = editingDefinition?.enabled ?? true
  const seedThreshold = editingDefinition?.workflow?.threshold === undefined
    ? '' : String(editingDefinition.workflow.threshold.atLeast)
  const seedProductRef = typeof editingDefinition?.workflow?.inputs.productRef === 'string'
    ? editingDefinition.workflow.inputs.productRef : ''

  const [name, setName] = useState(seedName)
  const [contentMode, setContentMode] = useState<'playbook' | 'instruction' | 'workflow'>(seedContentMode)
  const [playbookRef, setPlaybookRef] = useState(seedPlaybookRef)
  const [instructionText, setInstructionText] = useState(seedInstruction)
  const [workflowSlug, setWorkflowSlug] = useState(seedWorkflowSlug)
  const [productRef, setProductRef] = useState(seedProductRef)
  const [localPatrol, setLocalPatrol] = useState<LocalPatrolDraft>(() => ({
    matterRef: String(editingDefinition?.workflow?.inputs.matterRef ?? ''),
    skuCode: String(editingDefinition?.workflow?.inputs.skuCode ?? ''),
    market: String(editingDefinition?.workflow?.inputs.market ?? 'US'),
    minInventoryCoveragePct: String(editingDefinition?.workflow?.inputs.minInventoryCoveragePct ?? 90),
    minMarginPct: String(editingDefinition?.workflow?.inputs.minMarginPct ?? 15),
  }))
  const isLocalPatrol = workflowSlug === LOCAL_PATROL_SLUG
  const [threshold, setThreshold] = useState(seedThreshold)
  const [scheduleKind, setScheduleKind] = useState<AutomationSchedule['kind']>(seedScheduleKind)
  const [everyMinutes, setEveryMinutes] = useState(seedMinutes)
  const [timeOfDay, setTimeOfDay] = useState(seedTime)
  const [monthlyDay, setMonthlyDay] = useState(seedMonthlyDay)
  const [weekdays, setWeekdays] = useState<readonly number[]>(seedWeekdays)
  const [cronExpression, setCronExpression] = useState(seedCron)
  const [misfirePolicy, setMisfirePolicy] = useState<AutomationMisfirePolicy | ''>(seedMisfire)
  const [wakeWhenClosed, setWakeWhenClosed] = useState(seedWakeWhenClosed)
  const [enabled, setEnabled] = useState(seedEnabled)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmExitOpen, setConfirmExitOpen] = useState(false)

  const isDirty = name !== seedName
    || playbookRef !== seedPlaybookRef
    || instructionText !== seedInstruction
    || workflowSlug !== seedWorkflowSlug
    || productRef !== seedProductRef
    || threshold !== seedThreshold
    || scheduleKind !== seedScheduleKind
    || everyMinutes !== seedMinutes
    || timeOfDay !== seedTime
    || monthlyDay !== seedMonthlyDay
    || weekdays.join(',') !== seedWeekdays.join(',')
    || cronExpression !== seedCron
    || misfirePolicy !== seedMisfire
    || wakeWhenClosed !== seedWakeWhenClosed
    || enabled !== seedEnabled
  const requestClose = () => {
    if (isDirty && !busy) {
      setConfirmExitOpen(true)
      return
    }
    onClose()
  }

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
        ? (!Number.isSafeInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28 || !isValidClockTime(timeOfDay)
          ? MONTHLY_SCHEDULE_ERROR : null)
        : scheduleKind === 'weekly'
          ? (weekdays.length === 0 || !isValidClockTime(timeOfDay) ? WEEKLY_SCHEDULE_ERROR : null)
          : scheduleKind === 'cron'
            ? (parseCronExpression(cronExpression) === null
              ? CRON_EXPR_ERROR
              : (wakeWhenClosed && !isWakeWhenClosedScheduleSupported({ kind: 'cron', expression: cronExpression })
                ? CRON_WAKE_LIMIT_ERROR
                : null))
            : null
  const scheduleValid = scheduleError === null
  const intervalInvalid = scheduleKind === 'minutes' && !scheduleValid
  const playbookReady = playbooks !== undefined && playbooks.length > 0
  const workflowReady = isLocalPatrol || (workflowOptions !== undefined && workflowOptions.length > 0)
  const blocked = busy
    ? copy.common.saving
    : name.trim() === ''
      ? '先填写自动化名称。'
      : contentMode === 'workflow'
        ? (isLocalPatrol ? (isLocalPatrolDraftValid(localPatrol) ? scheduleError : '请填写有效的事项、商品与巡检阈值。') : workflowOptions === undefined
          ? copy.common.loading
          : !workflowReady
            ? '还没有可定期运行的工作流。'
            : workflowSlug === ''
              ? '请选择要定期运行的工作流。'
              : productRef.trim() === ''
                ? '请填写商品链接或 ASIN。'
                : thresholdInvalid
                  ? THRESHOLD_ERROR
                  : scheduleError)
        : contentMode === 'playbook'
          ? (!playbookReady
            ? (playbooks === undefined
              ? copy.common.loading
              : copy.automation.noWorkflows)
            : playbookRef === ''
              ? '请选择要定时运行的协作流程。'
              : scheduleError)
          : instructionText.trim() === ''
            ? '请填写到点要执行的指令内容。'
            : scheduleError
  const canSave = blocked === null
  const sampleHint = contentMode === 'workflow' ? monthlySampleHint(scheduleKind, lastSampleSize ?? null) : null

  const toggleWeekday = (day: number): void => {
    setWeekdays((prev) => prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b))
  }

  return <Modal onClose={requestClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label={editingDefinition === undefined ? '新建自动化' : '编辑自动化'} className="automation-dialog"
    backdropClassName="settings-modal-backdrop"
    initialFocus='input[aria-label="自动化名称"]'>
    <header className="knowledge-dialog-header">
      <strong>{editingDefinition === undefined ? '新建自动化' : '编辑自动化'}</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={requestClose}><Icon name="close" size={16} /></button>
    </header>
    <FormField label="名称" variant="mcp">
      <input aria-label="自动化名称" placeholder="例如：每月用户情绪分析" value={name} disabled={busy}
        onChange={(event) => setName(event.target.value)} />
    </FormField>
    <fieldset className="page-tools" aria-label="运行内容模式">
      <button type="button" aria-pressed={contentMode === 'playbook'} className={contentMode === 'playbook' ? 'active' : ''}
        disabled={busy} onClick={() => setContentMode('playbook')}>{copy.automation.modeWorkflow}</button>
      <button type="button" aria-pressed={contentMode === 'instruction'} className={contentMode === 'instruction' ? 'active' : ''}
        disabled={busy} onClick={() => setContentMode('instruction')}>{copy.automation.modePrompt}</button>
      {<button type="button" aria-pressed={contentMode === 'workflow'}
        className={contentMode === 'workflow' ? 'active' : ''} disabled={busy}
        onClick={() => setContentMode('workflow')}>运行工作流</button>}
    </fieldset>
    {contentMode === 'workflow'
      ? <>
        <FormField label="工作流" variant="mcp">
          <select aria-label="选择工作流" value={workflowSlug} disabled={busy}
            onChange={(event) => setWorkflowSlug(event.target.value)}>
            <option value="">{'选择工作流'}</option>
            <option value={LOCAL_PATROL_SLUG}>本地已核准指标巡检</option>
            {(workflowOptions ?? []).map((option) => <option key={option.workflowSlug} value={option.workflowSlug}>{option.name}</option>)}
          </select>
        </FormField>
        {isLocalPatrol ? <LocalPatrolFields draft={localPatrol} onChange={setLocalPatrol} busy={busy} /> : <>
        <FormField label="商品链接或 ASIN" variant="mcp">
          <input aria-label="定期运行的商品链接或 ASIN" placeholder="https://www.amazon.com/dp/… 或 10 位 ASIN"
            value={productRef} disabled={busy} onChange={(event) => setProductRef(event.target.value)} />
        </FormField>
        <FormField label="阈值（负面评论占比 ≥ %，选填）" variant="mcp">
          <input aria-label="触发阈值" type="number" min={1} max={100} placeholder="留空表示不监控"
            value={threshold} disabled={busy} aria-invalid={thresholdInvalid || undefined}
            onChange={(event) => setThreshold(event.target.value)} />
        </FormField>
        <p className="page-note">阈值留空表示不监控；只有填了阈值且真正触发时，才会在「收件」生成一条待处理。</p></>}
      </>
      : contentMode === 'playbook'
        ? <FormField label="协作流程" variant="mcp">
          <select aria-label="选择协作流程" value={playbookRef} disabled={busy || !playbookReady}
            onChange={(event) => setPlaybookRef(event.target.value)}>
            <option value="">{playbooks === undefined ? copy.common.loading : '选择协作流程'}</option>
            {(playbooks ?? []).map((book) => <option key={book.playbookRef} value={book.playbookRef}>{book.name}</option>)}
          </select>
        </FormField>
        : <FormField label="运行内容 · 指令正文" variant="mcp">
          <textarea aria-label="运行指令内容" rows={3} placeholder="输入到点要自动执行的任务指令…" value={instructionText} disabled={busy}
            onChange={(event) => setInstructionText(event.target.value)} />
        </FormField>}
    <fieldset className="page-tools" aria-label="调度方式">
      {([
        ['manual', '手动触发'],
        ['minutes', '按间隔'],
        ['daily', '每日'],
        ['monthly', '每月'],
        ['weekly', '每周'],
        ['cron', 'Cron 表达式'],
      ] as const).map(([kind, label]) => (
        <button key={kind} type="button" aria-pressed={scheduleKind === kind} className={scheduleKind === kind ? 'active' : ''}
          disabled={busy} onClick={() => setScheduleKind(kind)}>{label}</button>
      ))}
    </fieldset>
    {scheduleKind === 'minutes'
      ? <FormField label="每多少分钟运行一次" variant="mcp">
        <input aria-label="间隔分钟数" type="number" min={1} max={10080} value={everyMinutes} disabled={busy}
          aria-invalid={intervalInvalid || undefined}
          aria-describedby={blocked === INTERVAL_MINUTES_ERROR ? 'automation-interval-error' : undefined}
          onChange={(event) => setEveryMinutes(event.target.value)} />
      </FormField>
      : scheduleKind === 'daily'
        ? <FormField label="每日执行时间（HH:MM）" variant="mcp">
          <input aria-label="每日执行时间" type="time" value={timeOfDay} disabled={busy}
            onChange={(event) => setTimeOfDay(event.target.value)} />
        </FormField>
        : scheduleKind === 'monthly'
          ? <>
            <FormField label="每月执行日（1–28）" variant="mcp">
              <input aria-label="每月执行日" type="number" min={1} max={28} value={monthlyDay} disabled={busy}
                aria-invalid={(scheduleError === MONTHLY_SCHEDULE_ERROR) || undefined}
                onChange={(event) => setMonthlyDay(event.target.value)} />
            </FormField>
            <FormField label="执行时间（HH:MM）" variant="mcp">
              <input aria-label="每月执行时间" type="time" value={timeOfDay} disabled={busy}
                onChange={(event) => setTimeOfDay(event.target.value)} />
            </FormField>
          </>
          : scheduleKind === 'weekly'
            ? <>
              <fieldset className="page-tools" aria-label="选择每周运行日">
                {WEEKDAY_OPTIONS.map((item) => (
                  <button key={item.day} type="button" aria-pressed={weekdays.includes(item.day)}
                    className={weekdays.includes(item.day) ? 'active' : ''}
                    aria-label={`周${item.label}`}
                    disabled={busy} onClick={() => toggleWeekday(item.day)}>周{item.label}</button>
                ))}
              </fieldset>
              <FormField label="执行时间（HH:MM）" variant="mcp">
                <input aria-label="每周执行时间" type="time" value={timeOfDay} disabled={busy}
                  onChange={(event) => setTimeOfDay(event.target.value)} />
              </FormField>
            </>
            : scheduleKind === 'cron'
              ? <FormField label="5 段 Cron 表达式（分 时 日 月 周）" variant="mcp">
                <input aria-label="Cron 表达式" type="text" value={cronExpression} placeholder="例如：0 9 * * 1-5" disabled={busy}
                  onChange={(event) => setCronExpression(event.target.value)} />
              </FormField>
              : <p className="page-note">手动触发的自动化不会到点运行，只能在定义列表里点「立即运行」。</p>}
    {sampleHint === null ? null : <p className="page-note" role="status">{sampleHint}</p>}
    {scheduleKind !== 'manual'
      ? <FormField label="漏跑策略" variant="mcp">
        <select aria-label="漏跑策略" value={misfirePolicy} disabled={busy}
          onChange={(event) => setMisfirePolicy(event.target.value as AutomationMisfirePolicy | '')}>
          <option value="">默认策略（按窗口推进）</option>
          <option value="skip">跳过错过窗口</option>
          <option value="run-once">恢复后补跑一次</option>
        </select>
      </FormField>
      : null}
    <label className="automation-check"><input type="checkbox" aria-label="开启调度" checked={enabled} disabled={busy}
      onChange={(event) => setEnabled(event.target.checked)} />开启调度（关闭后保留定义但不会触发）</label>
    {scheduleKind !== 'manual'
      ? <label className="automation-check"><input type="checkbox" aria-label="应用关闭时后台定时唤醒" checked={wakeWhenClosed} disabled={busy}
        onChange={(event) => setWakeWhenClosed(event.target.checked)} />应用关闭时由系统后台定时唤醒执行（macOS LaunchAgents）</label>
      : null}
    <p className="page-note">保存后进入「规则」列表；到点或手动运行都会记入「运行记录」。</p>
    <FeatureGateNotice gateId="automation.computer-use" variant="inline" compact />
    {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
    {blocked !== null && blocked !== INTERVAL_MINUTES_ERROR ? <p className="page-note" role="note">{blocked}</p> : null}
    {blocked === INTERVAL_MINUTES_ERROR ? <p id="automation-interval-error" className="page-note" role="alert">{blocked}</p> : null}
    {confirmExitOpen
      ? <ConfirmDialog title="放弃未保存的修改？"
        message="当前填写的自动化内容尚未保存，离开后不会保留。"
        confirmLabel="放弃修改" cancelLabel="继续编辑"
        onConfirm={onClose} onCancel={() => setConfirmExitOpen(false)}
        variant="danger" busy={busy}
        className="knowledge-dialog automation-unsaved-confirm"
        backdropClassName="settings-modal-backdrop" />
      : null}
    <footer className="mcp-form-footer">
      <button type="button" className="text-button" aria-label="取消" onClick={requestClose}>取消</button>
      <button type="button" className="primary-button" aria-label="保存自动化" disabled={!canSave}
        title={blocked ?? undefined}
        onClick={() => {
          if (!canSave) return
          setBusy(true); setNotice('')
          void (async () => {
            let targetPlaybookRef = playbookRef
            if (contentMode === 'instruction') {
              const pbRes = await fetch('/.sage/playbook', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  action: 'save',
                  name: `${name.trim()}（指令自动生成）`,
                  steps: [{ ordinal: 1, instruction: instructionText.trim(), expertRef: null }],
                  savedFrom: 'orchestration',
                }),
              }).catch(() => null)
              const pbBody = pbRes === null ? null : await pbRes.json().catch(() => null) as { state?: string; code?: string; playbook?: { playbookRef?: string } } | null
              if (pbBody?.state !== 'saved' || typeof pbBody.playbook?.playbookRef !== 'string') {
                setBusy(false)
                setNotice(explainRefusal('保存指令内容未生效', pbBody?.code ?? 'playbook-not-saved'))
                return
              }
              targetPlaybookRef = pbBody.playbook.playbookRef
            }
            const schedule: DesktopAutomationDefinition['schedule'] = scheduleKind === 'manual'
              ? { kind: 'manual' }
              : scheduleKind === 'minutes'
                ? { kind: 'minutes', everyMinutes: minutes }
                : scheduleKind === 'daily'
                  ? { kind: 'daily', time: timeOfDay }
                  : scheduleKind === 'monthly'
                    ? { kind: 'monthly', day: dayOfMonth, time: timeOfDay }
                    : scheduleKind === 'weekly'
                      ? { kind: 'weekly', weekdays, time: timeOfDay }
                      : { kind: 'cron', expression: cronExpression.trim() }
            const workflow = contentMode === 'workflow'
              ? {
                workflowSlug,
                inputs: isLocalPatrol ? localPatrolInputs(localPatrol) : { productRef: productRef.trim(), reviewWindowDays: 90 },
                ...(isLocalPatrol || thresholdValue === null ? {} : { threshold: { metric: 'negative_ratio_pct' as const, atLeast: thresholdValue } }),
              }
              : undefined
            const outcome = await writeDesktopAutomation({
              operation: 'save',
              definition: {
                ...(editingDefinition === undefined ? {} : { definitionId: editingDefinition.definitionId }),
                name: name.trim(),
                schedule,
                playbookRef: contentMode === 'workflow' ? null : targetPlaybookRef,
                ...(contentMode === 'workflow' ? { contentKind: 'workflow_ref' as const } : {}),
                enabled,
                ...(workflow === undefined ? {} : { workflow }),
                ...(misfirePolicy === '' ? {} : { misfirePolicy }),
                ...(scheduleKind !== 'manual' && wakeWhenClosed ? { wakeWhenClosed: true } : editingDefinition?.wakeWhenClosed ? { wakeWhenClosed: false } : {}),
              },
            })
            setBusy(false)
            if (outcome.kind === 'saved') { await onSaved?.(); onClose(); return }
            if (outcome.kind === 'refused') { setNotice(explainRefusal('自动化保存未生效', outcome.code)); return }
            setNotice('自动化存储不可用；本次保存没有生效。')
          })()
        }}>保存</button>
    </footer>
  </Modal>
}
