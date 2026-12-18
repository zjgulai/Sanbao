import type { ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import type { ConversationNode } from './session-assembly.js'
import { formatReceiptTime } from './session-copy.js'

/**
 * X-C06 + CUX-04: Level 0 receipt line — the settled wait stays in the transcript as one line.
 * The requestId stays strictly on `data-request-id`, never in any rendered DOM text node.
 */
export function SessionReceiptLine({ node, onWithdraw }: {
  readonly node: Extract<ConversationNode, { kind: 'receipt' }>
  readonly onWithdraw?: (requestId: string) => void
}): ReactNode {
  const requestId = node.requestId ?? (node.key.startsWith('r:') ? node.key.slice(2) : '')
  const timeText = formatReceiptTime(node.at)
  return <p className="session-receipt-line sage-chat-card-l0 sage-receipt-line"
    data-node-kind="receipt"
    data-subject={node.subject}
    {...(node.receiptState === undefined ? {} : { 'data-receipt-state': node.receiptState })}
    {...(requestId === '' ? {} : { 'data-request-id': requestId })}>
    {node.pendingVerification === true
      ? <span className="session-receipt-pending"><Icon name="clock" size={14} /></span>
      : <Icon name="check" size={14} />}
    <span className="session-receipt-text">{node.text}</span>
    {typeof node.revisionId === 'string' && node.revisionId !== ''
      ? <span className="session-receipt-revision">{node.revisionId}</span>
      : null}
    {timeText !== null ? <span className="sage-receipt-time">{timeText}</span> : null}
    {node.withdrawable === true && requestId !== '' && onWithdraw !== undefined
      ? <button type="button" className="text-button" aria-label="撤回授权确认"
        onClick={() => onWithdraw(requestId)}>撤回</button>
      : null}
  </p>
}
