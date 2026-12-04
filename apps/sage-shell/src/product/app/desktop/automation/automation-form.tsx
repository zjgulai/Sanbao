import { useState, type ReactNode } from 'react'

import { writeDesktopAutomation, type DesktopAutomationDefinition } from '../lifecycle-actions.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { FormField } from '../ui/form-field.js'
import { Icon } from '../ui/icons.js'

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

/**
 * R11/AUTO-IA + Wave 5 F08 (Figma 帧 58–59 · 2818:43..3156:714):
 * - Dual-mode execution content (`运行 Playbook` vs `运行一段指令`): switching modes preserves both
 *   `playbookRef` and `instructionText` in memory so toggling never discards user input.
 * - `运行一段指令` saves a governed 1-step Playbook first (`POST /.sage/playbook`), then binds the
 *   automation definition to that `playbookRef`.
 * - Unsaved-changes exit confirmation modal (`296×200`, `role="alertdialog"`) when closing a dirty form.
 */
export function AutomationForm({ onClose, playbooks, initialName, editingDefinition, onSaved }: {
  readonly onClose: () => void
  readonly playbooks?: readonly AutomationPlaybookOption[] | undefined
  readonly initialName?: string | undefined
  readonly editingDefinition?: DesktopAutomationDefinition | undefined
  readonly onSaved?: (() => void | Promise<void>) | undefined
}): ReactNode {
  const seedName = editingDefinition?.name ?? initialName ?? ''
  const seedPlaybookRef = editingDefinition?.playbookRef ?? ''
  const seedScheduleKind = editingDefinition?.schedule.kind === 'minutes' ? 'minutes' : 'manual'
  const seedMinutes = editingDefinition?.schedule.kind === 'minutes' ? String(editingDefinition.schedule.everyMinutes) : '60'
  const seedEnabled = editingDefinition?.enabled ?? true
  const [name, setName] = useState(seedName)
  const [contentMode, setContentMode] = useState<'playbook' | 'instruction'>('playbook')
  const [playbookRef, setPlaybookRef] = useState(seedPlaybookRef)
  const [instructionText, setInstructionText] = useState('')
  const [scheduleKind, setScheduleKind] = useState<'manual' | 'minutes'>(seedScheduleKind)
  const [everyMinutes, setEveryMinutes] = useState(seedMinutes)
  const [enabled, setEnabled] = useState(seedEnabled)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmExitOpen, setConfirmExitOpen] = useState(false)

  const isDirty = name !== seedName
    || playbookRef !== seedPlaybookRef
    || instructionText.trim() !== ''
    || scheduleKind !== seedScheduleKind
    || everyMinutes !== seedMinutes
    || enabled !== seedEnabled
  const requestClose = () => {
    if (isDirty && !busy) {
      setConfirmExitOpen(true)
      return
    }
    onClose()
  }

  const minutes = Number.parseInt(everyMinutes, 10)
  const scheduleValid = scheduleKind === 'manual' || (Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 10080)
  const playbookReady = playbooks !== undefined && playbooks.length > 0
  const blocked = busy
    ? DESKTOP_COPY.common.saving
    : name.trim() === ''
      ? '先填写自动化名称。'
      : contentMode === 'playbook'
        ? (!playbookReady
            ? (playbooks === undefined
                ? DESKTOP_COPY.common.loading
                : DESKTOP_COPY.automation.noWorkflows)
            : playbookRef === ''
              ? '请选择要定时运行的协作流程。'
              : !scheduleValid
                ? '间隔分钟数需填写 1 到 10080 的整数。'
                : null)
        : instructionText.trim() === ''
          ? '请填写到点要执行的指令内容。'
          : !scheduleValid
            ? '间隔分钟数需填写 1 到 10080 的整数。'
            : null
  const canSave = blocked === null

  return <div className="automation-dialog" role="dialog" aria-label={editingDefinition === undefined ? '新建自动化' : '编辑自动化'}>
    <header className="knowledge-dialog-header">
      <strong>{editingDefinition === undefined ? '新建自动化' : '编辑自动化'}</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={requestClose}><Icon name="close" size={16} /></button>
    </header>
    <FormField label="名称" variant="mcp">
      <input aria-label="自动化名称" placeholder="例如：每日依赖检查" value={name} disabled={busy}
        onChange={(event) => setName(event.target.value)} />
    </FormField>
    <fieldset className="page-tools" aria-label="运行内容模式">
      <button type="button" aria-pressed={contentMode === 'playbook'} className={contentMode === 'playbook' ? 'active' : ''}
        disabled={busy} onClick={() => setContentMode('playbook')}>{DESKTOP_COPY.automation.modeWorkflow}</button>
      <button type="button" aria-pressed={contentMode === 'instruction'} className={contentMode === 'instruction' ? 'active' : ''}
        disabled={busy} onClick={() => setContentMode('instruction')}>{DESKTOP_COPY.automation.modePrompt}</button>
    </fieldset>
    {contentMode === 'playbook'
      ? <FormField label="协作流程" variant="mcp">
          <select aria-label="选择协作流程" value={playbookRef} disabled={busy || !playbookReady}
            onChange={(event) => setPlaybookRef(event.target.value)}>
            <option value="">{playbooks === undefined ? DESKTOP_COPY.common.loading : '选择协作流程'}</option>
            {(playbooks ?? []).map((book) => <option key={book.playbookRef} value={book.playbookRef}>{book.name}</option>)}
          </select>
        </FormField>
      : <FormField label="运行内容 · 指令正文" variant="mcp">
          <textarea aria-label="运行指令内容" rows={3} placeholder="输入到点要自动执行的任务指令…" value={instructionText} disabled={busy}
            onChange={(event) => setInstructionText(event.target.value)} />
        </FormField>}
    <fieldset className="page-tools" aria-label="调度方式">
      <button type="button" aria-pressed={scheduleKind === 'manual'} className={scheduleKind === 'manual' ? 'active' : ''}
        disabled={busy} onClick={() => setScheduleKind('manual')}>手动触发</button>
      <button type="button" aria-pressed={scheduleKind === 'minutes'} className={scheduleKind === 'minutes' ? 'active' : ''}
        disabled={busy} onClick={() => setScheduleKind('minutes')}>按间隔</button>
    </fieldset>
    {scheduleKind === 'minutes'
      ? <FormField label="每多少分钟运行一次" variant="mcp">
          <input aria-label="间隔分钟数" type="number" min={1} max={10080} value={everyMinutes} disabled={busy}
            onChange={(event) => setEveryMinutes(event.target.value)} />
        </FormField>
      : <p className="page-note">手动触发的自动化不会到点运行，只能在定义列表里点「立即运行」。</p>}
    <label className="automation-check"><input type="checkbox" aria-label="开启调度" checked={enabled} disabled={busy}
      onChange={(event) => setEnabled(event.target.checked)} />开启调度（关闭后保留定义但不会触发）</label>
    <p className="page-note">保存后进入「规则」列表；到点或手动运行都会记入「运行记录」。</p>
    {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
    {blocked !== null ? <p className="page-note" role="note">{blocked}</p> : null}
    {confirmExitOpen
      ? <div className="knowledge-dialog automation-unsaved-confirm" role="alertdialog" aria-label="放弃未保存的自动化修改" data-modal-size="296x200">
          <strong>放弃未保存的修改？</strong>
          <p className="page-note">当前填写的自动化内容尚未保存，离开后不会保留。</p>
          <div className="mcp-form-footer">
            <button type="button" className="text-button" aria-label="继续编辑自动化" onClick={() => setConfirmExitOpen(false)}>继续编辑</button>
            <button type="button" className="danger-button" aria-label="确认放弃自动化修改" onClick={onClose}>放弃修改</button>
          </div>
        </div>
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
              : { kind: 'minutes', everyMinutes: minutes }
            const outcome = await writeDesktopAutomation({
              operation: 'save',
              definition: {
                ...(editingDefinition === undefined ? {} : { definitionId: editingDefinition.definitionId }),
                name: name.trim(),
                schedule,
                playbookRef: targetPlaybookRef,
                enabled,
              },
            })
            setBusy(false)
            if (outcome.kind === 'saved') { await onSaved?.(); onClose(); return }
            if (outcome.kind === 'refused') { setNotice(explainRefusal('自动化保存未生效', outcome.code)); return }
            setNotice('自动化存储不可用；本次保存没有生效。')
          })()
        }}>保存</button>
    </footer>
  </div>
}
