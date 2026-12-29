import { useEffect, useState, type ReactNode } from 'react'

import type { ConversationNode } from './session-assembly.js'
import { ThinkingTraceRail } from './thinking-trace-rail.js'

/**
 * X-C06 + CUX-04 + CUX-08 + Wave D3 (ADR-0723): the turn-status card — one process home per turn.
 * Delegates live breathing ThinkingDot + collapsed settled micro-bar to ThinkingTraceRail.
 */
export function SessionTurnStatus({ node, knowledgeRefCount, onFocusActionDock }: {
  readonly node: Extract<ConversationNode, { kind: 'turn-status' }>
  readonly knowledgeRefCount?: number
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

  return <div className="session-turn-status sage-chat-turn-status sage-chat-card-l0"
    data-node-kind="turn-status"
    data-status={state}
    data-executing={state === 'running' ? 'true' : 'false'}
    data-turn={node.turn === null ? undefined : String(node.turn)}>
    <ThinkingTraceRail
      node={node}
      elapsedSeconds={elapsedSeconds}
      {...(knowledgeRefCount === undefined ? {} : { knowledgeRefCount })}
      {...(onFocusActionDock === undefined ? {} : { onFocusActionDock })}
    />
  </div>
}
