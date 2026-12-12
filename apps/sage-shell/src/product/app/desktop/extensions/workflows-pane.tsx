import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { PageHeader } from '../ui/page-header.js'
import { StoreWorkflowSection } from './store-workflow-section.js'
import { WorkflowCadenceSection } from './workflow-cadence-section.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'

/**
 * T-W1-01 (ADR-0653 D2 / ADR-0652 D2): the 工作流 first-level page.
 *
 * Stitch A01 describes it as 「结果确定、可报价验收的标准交付流程；运行中的实例可在「进行中」追踪」,
 * with a 市场 / 工作流 tab pair. This cycle ships the shell only: the catalogue that would list
 * real workflows is not wired, so the page renders an honest unavailable state instead of a
 * fabricated list (red line 3).
 *
 * The distinction the A01 note draws — 「已启用 / 已保存」不等于「运行已验证」 — is carried in the
 * subtitle so it survives the day the catalogue lands.
 */

/** Why the catalogue could not be read. The code stays in `data-reason`; the sentence is for the user. */
export type WorkflowsPaneUnavailableReason =
  | 'workflow-catalogue-unwired'
  | 'workflow-catalogue-unreachable'

export interface WorkflowsPaneProps {
  /** Absent means no read was attempted yet; a reason means it was attempted and could not complete. */
  readonly unavailableReason?: WorkflowsPaneUnavailableReason
  /** Re-reads the catalogue. Absent keeps the 刷新 action disabled. */
  readonly onRefresh?: () => void
  readonly refreshing?: boolean
  /** Opens 进行中, where a running instance is tracked. */
  readonly onOpenInProgress?: () => void
  /** T-W4-02-WIRE: opens the expert page on a handoff seat. */
  readonly onOpenExpert?: (expertId: string) => void
  /** T-W4-04: the automation slot that owns `workflow_ref` definitions. */
  readonly automation?: DesktopAutomation | undefined
  readonly onOpenAutomationForWorkflow?: (workflowSlug: string) => void
  readonly onOpenAutomation?: () => void
}

const UNAVAILABLE_COPY: Readonly<Record<WorkflowsPaneUnavailableReason, string>> = {
  'workflow-catalogue-unwired': '工作流目录尚未接入，本轮只交付页面外壳。',
  'workflow-catalogue-unreachable': '工作流目录暂时读不出来，这不代表没有工作流。',
}

export function WorkflowsPane({
  unavailableReason,
  onRefresh,
  refreshing = false,
  onOpenInProgress,
  onOpenExpert,
  automation,
  onOpenAutomationForWorkflow,
  onOpenAutomation,
}: WorkflowsPaneProps): ReactNode {
  return (
    <section className="workflows-pane" aria-label="工作流">
      <PageHeader
        title="工作流"
        subtitle="结果确定、可报价验收的标准交付流程；运行中的实例可在「进行中」追踪"
        secondaryActions={
          <>
            <button
              type="button"
              className="text-button"
              disabled={onRefresh === undefined || refreshing}
              onClick={() => { onRefresh?.() }}
            >
              <Icon name="refresh" size={14} />
              刷新
            </button>
            {onOpenInProgress === undefined ? null : (
              <button type="button" className="text-button" onClick={onOpenInProgress}>
                去进行中
              </button>
            )}
          </>
        }
      />
      <p className="page-note">
        工作流入口：内置与市场工作流在此统一管理；“已启用 / 已保存”不等于“运行已验证”，仅在各自详情中执行验证与授权。
      </p>
      {unavailableReason === undefined ? null : (
        <div className="empty-card">
          <p className="page-note" role="status" data-reason={unavailableReason}>
            {UNAVAILABLE_COPY[unavailableReason]}
          </p>
          <p className="page-note">接入后此处显示市场与内置工作流列表。</p>
        </div>
      )}
      <StoreWorkflowSection {...(onOpenExpert === undefined ? {} : { onOpenExpert })} />
      <WorkflowCadenceSection
        {...(automation === undefined ? {} : { automation })}
        {...(onOpenAutomationForWorkflow === undefined ? {} : { onOpenAutomationForWorkflow })}
        {...(onOpenAutomation === undefined ? {} : { onOpenAutomation })}
      />
    </section>
  )
}
