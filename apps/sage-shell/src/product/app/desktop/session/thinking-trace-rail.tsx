import type { ReactNode } from 'react'

import type { ConversationNode } from './session-assembly.js'
import { UnifiedTurnTrace } from './unified-turn-trace.js'

export interface ThinkingTraceRailProps {
  readonly node: Extract<ConversationNode, { kind: 'turn-status' }>
  readonly elapsedSeconds: number
  readonly knowledgeRefCount?: number
  readonly hasAnswerText?: boolean
  readonly onFocusActionDock?: () => void
}

/** Wave D3 (ADR-0723) + Wave D9.6 (Loop 02): delegates to unified 4-in-1 UnifiedTurnTrace. */
export function ThinkingTraceRail({
  node,
  elapsedSeconds,
  knowledgeRefCount,
  hasAnswerText = true,
  onFocusActionDock,
}: ThinkingTraceRailProps): ReactNode {
  const stats = node.stats as Partial<typeof node.stats> | undefined
  return (
    <UnifiedTurnTrace
      status={node.status}
      headline={node.headline}
      steps={node.steps}
      reasoningBlocks={node.reasoning ?? []}
      elapsedSeconds={elapsedSeconds}
      durationMs={stats?.durationMs ?? null}
      knowledgeRefCount={knowledgeRefCount ?? stats?.sourcesRead ?? 0}
      hasAnswerText={hasAnswerText}
      onFocusActionDock={onFocusActionDock}
    />
  )
}
