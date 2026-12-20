import { useEffect, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import type { ConversationNode, StepItem } from './session-assembly.js'
import { ReasoningDisclosure } from './session-message-items.js'

/**
 * X-C06 + CUX-04 + CUX-08: the turn-status card — one process home per turn (D4 / ADR-0585 §6 #3).
 * Linear state icons (with executing-only breathing dot and running-only elapsed timer),
 * optional step-0 reasoning fold, and per-step `[data-tech-detail="true"]` for raw tool names & diffs.
 */

function StatusGlyph({ status }: { readonly status: Extract<ConversationNode, { kind: 'turn-status' }>['status'] }): ReactNode {
  if (status.type === 'running') {
    return <span className="sage-status-dot" aria-hidden="true" />
  }
  if (status.type === 'complete') {
    return <Icon name="check" size={14} />
  }
  if (status.type === 'requires-action') {
    return <Icon name="clock" size={14} />
  }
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

export function SessionTurnStatus({ node, onFocusActionDock }: {
  readonly node: Extract<ConversationNode, { kind: 'turn-status' }>
  readonly onFocusActionDock?: () => void
}): ReactNode {
  const state = node.status.type
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  useEffect(() => {
    if (state !== 'running') {
      setElapsedSeconds(0)
      return undefined
    }
    const timer = setInterval(() => setElapsedSeconds((prev) => prev + 1), 1000)
    return () => clearInterval(timer)
  }, [state])

  const reasoning = node.reasoning ?? []
  const hasDisclosure = node.steps.length > 0 || reasoning.length > 0
  return <div className="session-turn-status sage-chat-turn-status sage-chat-card-l0"
    data-node-kind="turn-status"
    data-status={state}
    data-executing={state === 'running' ? 'true' : 'false'}
    data-turn={node.turn === null ? undefined : String(node.turn)}>
    <p className="session-turn-headline">
      <StatusGlyph status={node.status} />
      <span>{node.headline}</span>
      {state === 'running' && elapsedSeconds > 0 ? <span className="sage-tech-inline">{` · ${String(elapsedSeconds)}s`}</span> : null}
      {state === 'requires-action' && onFocusActionDock !== undefined
        ? <button type="button" className="text-button" aria-label="前往处理待确认事项" onClick={onFocusActionDock}>
          去处理 <Icon name="down" size={14} />
        </button>
        : null}
    </p>
    {hasDisclosure
      ? <details className="session-turn-steps">
        <summary>{`查看步骤（${String(node.steps.length)}）`}</summary>
        <ul className="session-step-list">
          {reasoning.map((block) => <li className="session-step-reasoning" key={`reasoning-${String(block.index)}`}>
            <ReasoningDisclosure block={block} running={state === 'running'} />
          </li>)}
          {node.steps.map((step) => <StepRow step={step} key={step.callId} />)}
        </ul>
      </details>
      : null}
  </div>
}
