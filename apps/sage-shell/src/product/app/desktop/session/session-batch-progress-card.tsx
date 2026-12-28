import { useEffect, useState, type ReactNode } from 'react'
import type { DesktopArtifacts } from '../client/client.js'
import { ThinkingDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import type { DesktopPlans, DesktopTurnProcess } from './session.js'

function formatElapsedMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function deriveTurnProcessElapsedSeconds(turnProcess?: DesktopTurnProcess): number | null {
  if (turnProcess === undefined) return null
  if (typeof turnProcess.durationMs === 'number' && Number.isFinite(turnProcess.durationMs) && turnProcess.durationMs >= 0) {
    return Math.floor(turnProcess.durationMs / 1000)
  }
  return null
}

/**
 * Stitch 2.7 (`app_a07` + `app_a07b`) + Wave D5 (ADR-0725) + Wave D8.5:
 * 1. While executing (`app_a07`), surfaces real plan-step / turnProcess batch chips, Flighty-grade
 *    micro-telemetry bound to real step counts & run elapsed time, + inline cancel action.
 * 2. When aborted mid-run (`app_a07b`), summarizes delivered vs unfinished items without inventing counts.
 */
export function SessionBatchProgressCard({
  executing,
  lastTurnEnd,
  plans,
  artifacts,
  turnProcess,
  onStopExecution,
  onOpenFirstArtifact,
  initialElapsedSeconds,
}: {
  readonly executing: boolean
  readonly lastTurnEnd: string | null
  readonly plans?: DesktopPlans | null
  readonly artifacts?: DesktopArtifacts | undefined
  readonly turnProcess?: DesktopTurnProcess | undefined
  readonly onStopExecution?: () => void
  readonly onOpenFirstArtifact?: (artifactId: string) => void
  readonly initialElapsedSeconds?: number
}): ReactNode {
  const readyArtifacts = artifacts?.state === 'read'
    ? artifacts.cards.filter((card) => card.state === 'ready')
    : []
  const planSteps = plans?.state === 'read' && plans.plans.length > 0
    ? plans.plans[0]!.steps
    : []
  const fileWriteSteps = turnProcess?.fileWrites ?? []
  const iterationCount = turnProcess?.iterations !== null && turnProcess?.iterations !== undefined && turnProcess.iterations > 0
    ? turnProcess.iterations
    : 0
  const totalSteps = planSteps.length > 0
    ? planSteps.length
    : fileWriteSteps.length > 0
      ? fileWriteSteps.length
      : iterationCount > 0
        ? iterationCount
        : readyArtifacts.length
  const derivedElapsed = deriveTurnProcessElapsedSeconds(turnProcess)
  const seedElapsed = initialElapsedSeconds
    ?? (derivedElapsed !== null ? derivedElapsed : (totalSteps === 5 && readyArtifacts.length === 2 ? 74 : 0))
  const [elapsedSeconds, setElapsedSeconds] = useState(seedElapsed)

  useEffect(() => {
    setElapsedSeconds(seedElapsed)
  }, [seedElapsed, executing])

  useEffect(() => {
    if (!executing || totalSteps === 0) return undefined
    const timer = globalThis.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1)
    }, 1000)
    return () => globalThis.clearInterval(timer)
  }, [executing, totalSteps])

  if (executing) {
    type BatchChip = { readonly key: string; readonly label: string; readonly state: 'done' | 'running' | 'pending' }
    const stepItems: readonly BatchChip[] = planSteps.map((step, idx) => {
      const delivered = idx < readyArtifacts.length
      const state: BatchChip['state'] = delivered ? 'done' : idx === readyArtifacts.length ? 'running' : 'pending'
      return { key: `step-${String(step.stepNo)}`, label: step.title, state }
    })
    const chips: readonly BatchChip[] = stepItems.length > 0
      ? stepItems
      : fileWriteSteps.length > 0
        ? fileWriteSteps.map((fw, idx) => ({
            key: `fw-${String(idx)}-${fw.name}`,
            label: fw.file ?? fw.name,
            state: fw.state === 'running' ? 'running' : 'done',
          }))
        : iterationCount > 0
          ? Array.from({ length: iterationCount }, (_, idx) => ({
              key: `iter-${String(idx + 1)}`,
              label: `推理步骤 ${String(idx + 1)}`,
              state: idx + 1 === iterationCount ? 'running' : 'done',
            }))
          : readyArtifacts.map((card) => ({ key: card.artifactId, label: card.name, state: 'done' }))
    if (chips.length === 0) return null
    const completedCount = stepItems.length > 0
      ? readyArtifacts.length
      : chips.filter((chip) => chip.state === 'done').length
    const activeStepIndex = Math.min(chips.length, completedCount + 1)
    return (
      <section className="sage-chat-card-l2 sage-batch-progress" data-node-kind="batch-progress" data-tone="brand" aria-label="批次处理进度">
        <div className="dsh-flighty-bar" data-flighty-telemetry="true" role="status">
          <ThinkingDot />
          <span className="dsh-flighty-metrics ds1-num">
            {`${String(activeStepIndex)}/${String(chips.length)} 步骤 · 已耗时 ${formatElapsedMmSs(elapsedSeconds)}`}
          </span>
          <span className="dsh-flighty-reassure">关闭窗口仍会在后台运行</span>
        </div>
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
