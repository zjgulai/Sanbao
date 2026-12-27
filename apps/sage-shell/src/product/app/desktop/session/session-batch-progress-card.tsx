import type { ReactNode } from 'react'
import type { DesktopArtifacts } from '../client/client.js'
import { ThinkingDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import type { DesktopPlans } from './session.js'

/**
 * Stitch 2.7 (`app_a07` + `app_a07b`):
 * 1. While executing (`app_a07`), surfaces real plan-step batch chips + inline cancel action.
 * 2. When aborted mid-run (`app_a07b`), summarizes delivered vs unfinished items without inventing counts.
 */
export function SessionBatchProgressCard({
  executing,
  lastTurnEnd,
  plans,
  artifacts,
  onStopExecution,
  onOpenFirstArtifact,
}: {
  readonly executing: boolean
  readonly lastTurnEnd: string | null
  readonly plans?: DesktopPlans | null
  readonly artifacts?: DesktopArtifacts | undefined
  readonly onStopExecution?: () => void
  readonly onOpenFirstArtifact?: (artifactId: string) => void
}): ReactNode {
  const readyArtifacts = artifacts?.state === 'read'
    ? artifacts.cards.filter((card) => card.state === 'ready')
    : []
  const planSteps = plans?.state === 'read' && plans.plans.length > 0
    ? plans.plans[0]!.steps
    : []

  if (executing) {
    const stepItems = planSteps.map((step, idx) => {
      const delivered = idx < readyArtifacts.length
      const state = delivered ? 'done' : idx === readyArtifacts.length ? 'running' : 'pending'
      return { key: `step-${String(step.stepNo)}`, label: step.title, state }
    })
    const chips = stepItems.length > 0
      ? stepItems
      : readyArtifacts.map((card) => ({ key: card.artifactId, label: card.name, state: 'done' as const }))
    if (chips.length === 0) return null
    return (
      <section className="sage-chat-card-l2 sage-batch-progress" data-node-kind="batch-progress" data-tone="brand" aria-label="批次处理进度">
        <header className="sage-chat-card-head">
          <strong><ThinkingDot /> {`分项处理进度 · 已产出 ${String(readyArtifacts.length)} / ${String(chips.length)}`}</strong>
          {onStopExecution !== undefined
            ? <button type="button" className="text-button" onClick={onStopExecution}>取消运行</button>
            : null}
        </header>
        <div className="sage-batch-chips">
          {chips.map((item) => (
            <span key={item.key} className="sage-batch-chip" data-batch-state={item.state}>
              {item.state === 'running' ? <ThinkingDot /> : null}
              {item.state === 'done' ? `${item.label} · 已完成` : item.state === 'running' ? `${item.label} · 进行中` : item.label}
            </span>
          ))}
        </div>
      </section>
    )
  }

  if (lastTurnEnd === 'aborted' && (readyArtifacts.length > 0 || planSteps.length > 0)) {
    const unfinishedSteps = planSteps.slice(readyArtifacts.length)
    return (
      <section className="sage-chat-card-l2 sage-partial-delivery" data-node-kind="partial-delivery" data-tone="warning" aria-label="运行中取消与部分交付摘要">
        <header className="sage-chat-card-head">
          <strong><Icon name="clock" size={14} /> {`运行中取消 · 已交付 ${String(readyArtifacts.length)} 项`}</strong>
          {unfinishedSteps.length > 0
            ? <span className="sage-tone-badge" data-tone="warning">{`未完成 ${String(unfinishedSteps.length)} 项不计费`}</span>
            : null}
        </header>
        <ul className="workspace-list" aria-label="部分交付清单">
          {readyArtifacts.map((card) => (
            <li key={card.artifactId} className="matter-row" data-delivery-state="delivered">
              <span>{card.name}</span>
              <span className="sage-tone-badge" data-tone="success">已交付</span>
            </li>
          ))}
          {unfinishedSteps.map((step) => (
            <li key={`unfinished-${String(step.stepNo)}`} className="matter-row" data-delivery-state="cancelled">
              <span>{step.title}</span>
              <span className="sage-tone-badge" data-tone="neutral">未审</span>
            </li>
          ))}
        </ul>
        {readyArtifacts.length > 0 && onOpenFirstArtifact !== undefined
          ? <div className="control-actions">
            <button type="button" className="primary-button" onClick={() => onOpenFirstArtifact(readyArtifacts[0]!.artifactId)}>
              {`查看 ${String(readyArtifacts.length)} 份产物`}
            </button>
          </div>
          : null}
      </section>
    )
  }

  return null
}
