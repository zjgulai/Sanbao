import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { classifyThreePartError, ThreePartErrorCard, type D97ErrorCardActionKind } from '../ui/three-part-error-card.js'
import type { ConversationNode, FailureAction } from './session-assembly.js'

/**
 * X-C06 + CUX-04: Level 2 failure card (D6/§6.4) — one named failure per turn with
 * wire-gated actions (C3/C4) and folded `[data-tech-detail="true"]` troubleshooting text.
 */

const ACTION_LABEL: Readonly<Record<FailureAction, string>> = {
  retry: '重试',
  verify: '核对一下',
  'open-settings': '去设置',
}

const ACTION_ARIA_LABEL: Readonly<Record<FailureAction, string>> = {
  retry: '重新发送失败回合',
  verify: '核对回合状态',
  'open-settings': '前往模型设置',
}

function mapActionKind(kind: D97ErrorCardActionKind): FailureAction {
  if (kind === 'retry') return 'retry'
  if (kind === 'view-local-history') return 'verify'
  return 'open-settings'
}

export function SessionFailureCard({ node, onAction, onRecoverPrompt }: {
  readonly node: Extract<ConversationNode, { kind: 'failure' }>
  readonly onAction?: (action: FailureAction, node: Extract<ConversationNode, { kind: 'failure' }>) => void
  readonly onRecoverPrompt?: () => void
}): ReactNode {
  const classified = classifyThreePartError({ message: `${node.copy.title} ${node.copy.body}`, techDetail: node.techDetail ?? null })
  const isKnownThreePart = classified.code !== 'UNKNOWN'
  const heading = isKnownThreePart
    ? (node.copy.title !== '' && node.copy.title !== classified.title ? `${classified.title} · ${node.copy.title}` : classified.title)
    : node.copy.title
  const secondaryActions = isKnownThreePart
    ? node.actions.filter((action) => ACTION_ARIA_LABEL[action] !== classified.actionLabel)
    : node.actions
  return <div className="session-failure-card sage-chat-card-l2 sage-failure-card turn-failure-note"
    data-node-kind="failure"
    data-turn-failure="named"
    data-tone="danger"
    role="alert"
    data-turn={node.turn === null ? undefined : String(node.turn)}>
    <div className="sage-chat-card-head">
      <p className="session-failure-title turn-failure-label"><Icon name="close" size={16} /><span>{heading}</span></p>
    </div>
    {isKnownThreePart
      ? <ThreePartErrorCard
          info={classified}
          onPrimaryAction={(kind) => onAction?.(mapActionKind(kind), node)}
        />
      : <p className="session-failure-body turn-failure-summary">{node.copy.body}</p>}
    {secondaryActions.length > 0 || onRecoverPrompt !== undefined
      ? <div className="session-failure-actions">
        {secondaryActions.map((action) => <button type="button" key={action} className="text-button"
          data-failure-action={action}
          aria-label={ACTION_ARIA_LABEL[action]}
          onClick={onAction === undefined ? undefined : () => onAction(action, node)}>{ACTION_LABEL[action]}</button>)}
        {onRecoverPrompt !== undefined
          ? <button type="button" className="text-button" aria-label="恢复失败回合指令至输入框"
            onClick={onRecoverPrompt}>恢复失败指令至输入框</button>
          : null}
      </div>
      : null}
    {node.techDetail !== undefined && node.techDetail !== null && node.techDetail !== ''
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{node.techDetail}</span>
      </details>
      : null}
  </div>
}
