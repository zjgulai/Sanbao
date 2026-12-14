/**
 * T-W4-04 (E11/E12): the 「定期运行」 block on the 工作流 page.
 *
 * It lists only real `workflow_ref` definitions from the automation state slot. A definition
 * with an empty threshold must read as 不监控阈值 — the block never invents a default. Each row
 * links back to the automation list; the automation row links forward through its own
 * 「打开工作流」 action, so the two surfaces navigate both ways.
 */
import type { ReactNode } from 'react'

import type { DesktopAutomation, DesktopAutomationDefinition } from '../lifecycle-actions.js'

function cadenceText(definition: DesktopAutomationDefinition): string {
  const schedule = definition.schedule
  if (schedule.kind === 'monthly') return `每月 ${String(schedule.day)} 日 ${schedule.time}`
  if (schedule.kind === 'daily') return `每日 ${schedule.time}`
  if (schedule.kind === 'weekly') return `每周 ${schedule.time}`
  if (schedule.kind === 'minutes') return `每 ${String(schedule.everyMinutes)} 分钟`
  if (schedule.kind === 'cron') return `Cron ${schedule.expression}`
  return '手动触发'
}

export function WorkflowCadenceSection({ automation, onOpenAutomationForWorkflow, onOpenAutomation }: {
  readonly automation?: DesktopAutomation | undefined
  readonly onOpenAutomationForWorkflow?: ((workflowSlug: string) => void) | undefined
  readonly onOpenAutomation?: (() => void) | undefined
}): ReactNode {
  if (automation === undefined) return null
  if (automation.state === 'unavailable') {
    return <section className="usage-card workflow-cadence" aria-label="定期运行">
      <h2>定期运行</h2>
      <p className="page-note" role="status" data-reason={automation.reason}>定期运行列表暂时读不出来；这不代表没有定期任务。</p>
    </section>
  }
  const definitions = automation.definitions.filter((definition) => definition.workflow !== undefined)
  return <section className="usage-card workflow-cadence" aria-label="定期运行">
    <div className="settings-observed-row">
      <div>
        <h2>定期运行</h2>
        <small className="page-note">默认每月；阈值留空表示不监控。</small>
      </div>
      {onOpenAutomation === undefined ? null
        : <button type="button" className="text-button" aria-label="打开自动化" onClick={onOpenAutomation}>打开自动化</button>}
    </div>
    {definitions.length === 0
      ? <p className="page-note" role="status">还没有为工作流设置定期运行。</p>
      : <ul className="workspace-list" aria-label="工作流定期运行列表">
        {definitions.map((definition) => {
          const workflow = definition.workflow!
          const threshold = workflow.threshold
          return <li key={definition.definitionId} className="matter-row" data-workflow-cadence={workflow.workflowSlug}>
            <div className="settings-observed-row">
              <span className="settings-row-text">
                <strong>{definition.name}</strong>
                <small>{[
                  workflow.workflowSlug,
                  cadenceText(definition),
                  definition.enabled ? '已开启' : '已暂停',
                  threshold === undefined ? '不监控阈值' : `阈值 负面占比 ≥ ${String(threshold.atLeast)}%`,
                ].join(' · ')}</small>
              </span>
              {onOpenAutomationForWorkflow === undefined ? null : <button type="button" className="text-button"
                aria-label={`管理定期运行 ${definition.name}`}
                onClick={() => onOpenAutomationForWorkflow(workflow.workflowSlug)}>管理定期运行</button>}
            </div>
          </li>
        })}
      </ul>}
  </section>
}
