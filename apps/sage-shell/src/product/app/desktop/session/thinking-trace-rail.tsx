import type { ReactNode } from 'react'

import { ThinkingDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import type { ConversationNode, StepItem } from './session-assembly.js'
import { ReasoningDisclosure } from './session-message-items.js'

export interface ThinkingTraceRailProps {
  readonly node: Extract<ConversationNode, { kind: 'turn-status' }>
  readonly elapsedSeconds: number
  readonly onFocusActionDock?: () => void
}

function StatusGlyph({ status }: { readonly status: ThinkingTraceRailProps['node']['status'] }): ReactNode {
  if (status.type === 'running') return <ThinkingDot className="sage-status-dot" />
  if (status.type === 'complete') return <Icon name="check" size={14} />
  if (status.type === 'requires-action') return <Icon name="clock" size={14} />
  return <Icon name={status.reason === 'stopped' ? 'stop' : 'close'} size={14} />
}

function StepRow({ step }: { readonly step: StepItem }): ReactNode {
  const hunks = step.hunks ?? []
  return <li className="session-step-row" data-step-state={step.state} data-step-ref={step.detailRef}>
    <Icon name={step.state === 'running' ? 'progress' : step.state === 'done' ? 'check' : 'close'} size={14} />
    <span className="session-step-verb">{step.verb}</span>
    {step.target !== null ? <span className="session-step-target">{step.target}</span> : null}
    <span className="session-step-state">{step.state === 'running' ? '进行中' : step.state === 'done' ? '完成' : '没成功'}</span>
    {(step.techDetail !== undefined && step.techDetail !== '') || hunks.length > 0
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        {step.techDetail !== undefined && step.techDetail !== '' ? <span>{step.techDetail}</span> : null}
        {hunks.map((hunk, hunkIdx) => <div className="diff-hunk" key={hunkIdx}>
          {hunk.old !== null
            ? <pre className="diff-old">{hunk.old.split('\n').map((line, lineIdx) => <div key={lineIdx}>{`- ${line}`}</div>)}</pre>
            : null}
          {hunk.new !== null
            ? <pre className="diff-new">{hunk.new.split('\n').map((line, lineIdx) => <div key={lineIdx}>{`+ ${line}`}</div>)}</pre>
            : null}
        </div>)}
      </details>
      : null}
  </li>
}

/** Wave D3 (ADR-0723): Collapsible breathing thinking trace rail.
 *  Running: quiet single-line terracotta ThinkingDot + live step headline (+ optional collapsed trace).
 *  Settled: single collapsed micro-bar (<details class="session-turn-steps thinking-trace-rail">) preserving
 *  node.headline and expanding .session-step-row entries inside .thinking-trace-body. */
export function ThinkingTraceRail({ node, elapsedSeconds, onFocusActionDock }: ThinkingTraceRailProps): ReactNode {
  const state = node.status.type
  const reasoning = node.reasoning ?? []
  const hasDisclosure = node.steps.length > 0 || reasoning.length > 0

  const renderStepBody = (running: boolean): ReactNode => (
    <div className="thinking-trace-body">
      <ul className="session-step-list">
        {reasoning.map((block) => <li className="session-step-reasoning" key={`reasoning-${String(block.index)}`}>
          <ReasoningDisclosure block={block} running={running} />
        </li>)}
        {node.steps.map((step) => <StepRow step={step} key={step.callId} />)}
      </ul>
    </div>
  )

  if (state === 'running') {
    return <>
      <p className="session-turn-headline thinking-trace-summary">
        <ThinkingDot className="sage-status-dot" />
        <span>{node.headline}</span>
        {elapsedSeconds > 0 ? <span className="sage-tech-inline">{` · ${String(elapsedSeconds)}s`}</span> : null}
      </p>
      {hasDisclosure
        ? <details className="session-turn-steps thinking-trace-rail">
          <summary className="thinking-trace-summary">{`查看步骤（${String(node.steps.length)}）`}</summary>
          {renderStepBody(true)}
        </details>
        : null}
    </>
  }

  const actionButton = state === 'requires-action' && onFocusActionDock !== undefined
    ? <button type="button" className="text-button" aria-label="前往处理待确认事项" onClick={(event) => {
      event.preventDefault()
      event.stopPropagation()
      onFocusActionDock()
    }}>
      去处理 <Icon name="down" size={14} />
    </button>
    : null

  if (!hasDisclosure) {
    return <p className="session-turn-headline thinking-trace-summary">
      <StatusGlyph status={node.status} />
      <span>{node.headline}</span>
      {actionButton}
    </p>
  }

  return <details className="session-turn-steps thinking-trace-rail">
    <summary className="thinking-trace-summary">
      <span className="session-turn-headline">
        <StatusGlyph status={node.status} />
        <span>{node.headline}</span>
        {node.steps.length > 0 ? <span className="sage-tech-inline">{` · 查看步骤（${String(node.steps.length)}）`}</span> : null}
      </span>
      {actionButton}
    </summary>
    {renderStepBody(false)}
  </details>
}
