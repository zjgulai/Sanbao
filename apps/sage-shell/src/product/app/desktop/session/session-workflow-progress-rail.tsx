import type { ReactNode } from 'react'

/**
 * Stitch 2.7 (`app_a06b` / `app_98_s5_1024`): 4-step workflow progress tracker derived from
 * real session signals (`attachments`, `plans`, `execution`, `artifacts`, `acceptance`).
 */
export interface WorkflowProgressStep {
  readonly id: 'intake' | 'quote' | 'execute' | 'accept'
  readonly label: string
  readonly detail: string
  readonly state: 'done' | 'active' | 'pending'
}

export function deriveWorkflowProgressSteps(input: {
  readonly attachmentCount: number
  readonly hasAcceptedPlan: boolean
  readonly executing: boolean
  readonly artifactCount: number
  readonly acceptanceDecided: boolean
}): readonly WorkflowProgressStep[] {
  const intakeDone = input.attachmentCount > 0 || input.hasAcceptedPlan || input.artifactCount > 0
  const quoteDone = input.hasAcceptedPlan || input.executing || input.artifactCount > 0
  const executeDone = !input.executing && (input.artifactCount > 0 || input.acceptanceDecided)
  return [
    {
      id: 'intake',
      label: '上传资料',
      detail: input.attachmentCount > 0 ? `已选 ${String(input.attachmentCount)} 份` : '待提交素材',
      state: intakeDone ? 'done' : 'active',
    },
    {
      id: 'quote',
      label: '确认报价',
      detail: input.hasAcceptedPlan ? '已确认方案' : intakeDone ? '等待确认' : '等待资料提交',
      state: quoteDone ? 'done' : intakeDone ? 'active' : 'pending',
    },
    {
      id: 'execute',
      label: '逐项执行',
      detail: input.executing ? '处理中…' : executeDone ? `已产出 ${String(input.artifactCount)} 份` : '未开始',
      state: executeDone ? 'done' : input.executing ? 'active' : 'pending',
    },
    {
      id: 'accept',
      label: '交付与验收',
      detail: input.acceptanceDecided ? '已验收' : executeDone ? '待你验收' : '未开始',
      state: input.acceptanceDecided ? 'done' : executeDone ? 'active' : 'pending',
    },
  ]
}

export function SessionWorkflowProgressRail({
  steps,
}: {
  readonly steps: readonly WorkflowProgressStep[]
}): ReactNode {
  if (steps.length === 0) return null
  const doneCount = steps.filter((step) => step.state === 'done').length
  return (
    <section className="sage-workflow-progress" data-workflow-progress="true" aria-label="运行进度">
      <div className="sage-workflow-progress-head">
        <strong>运行进度</strong>
        <span className="sage-tone-badge" data-tone={doneCount === steps.length ? 'success' : 'brand'}>
          {`${String(doneCount)} / ${String(steps.length)}`}
        </span>
      </div>
      <ol className="sage-workflow-progress-list">
        {steps.map((step, index) => (
          <li key={step.id} className="sage-workflow-progress-step" data-step-id={step.id} data-step-state={step.state}>
            <span className="sage-workflow-step-index">{String(index + 1)}</span>
            <span className="sage-workflow-step-label">{step.label}</span>
            <small className="page-note">{step.detail}</small>
          </li>
        ))}
      </ol>
    </section>
  )
}
