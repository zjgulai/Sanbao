import type { ReactNode } from 'react'

import type { DesktopMatterListItem } from '../client/client.js'
import { MATTER_TRIGGER_LABEL } from '../matter/matter-trigger-copy.js'
import { formatRelativeTime } from '../ui/relative-time.js'

/**
 * app_48: Split-pane Inbox Decision Workbench inspector card.
 */

const CHANNEL_LABEL: Record<string, string> = { feishu: '飞书', wecom: '企业微信' }

function urgencyBadgeFor(item: DesktopMatterListItem): { readonly label: string; readonly tone: 'danger' | 'warning' | 'brand' } {
  if (item.triggers.some((t) => t.kind === 'attempt-failed')) return { label: '异常待重试', tone: 'danger' }
  if (item.triggers.some((t) => t.kind === 'attempt-unknown')) return { label: '结果未知', tone: 'warning' }
  if (item.triggers.some((t) => t.kind === 'pending-inputs')) return { label: '待你决定', tone: 'warning' }
  return { label: '待我处理', tone: 'brand' }
}

export interface InboxDecisionPaneProps {
  readonly item: DesktopMatterListItem
  readonly index: number
  readonly total: number
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onIgnoreAndNext: (itemId: string) => void
  readonly onPrev: () => void
  readonly onNext: () => void
}

export function InboxDecisionPane({
  item,
  index,
  total,
  onOpenMatter,
  onIgnoreAndNext,
  onPrev,
  onNext,
}: InboxDecisionPaneProps): ReactNode {
  const badge = urgencyBadgeFor(item)
  const openable = onOpenMatter !== undefined && item.matterRef !== null && item.lifecycle === 'active'
  const updated = formatRelativeTime(item.updatedAt)

  return (
    <aside className="inbox-decision-pane" aria-label="收件决策详情" data-selected-item={item.itemId}>
      <div className="sage-chat-card-head">
        <span className="sage-tone-badge" data-tone={badge.tone}>{badge.label}</span>
        <div className="inbox-decision-meta">
          <span className="control-note">{`${String(index + 1)} / ${String(total)}`}</span>
          <button
            type="button"
            className="text-button"
            aria-label="上一条收件"
            disabled={total <= 1}
            onClick={onPrev}
          >
            上一项
          </button>
          <button
            type="button"
            className="text-button"
            aria-label="下一条收件"
            disabled={total <= 1}
            onClick={onNext}
          >
            下一项
          </button>
        </div>
      </div>

      <h3>{item.title}</h3>
      <div className="inbox-decision-meta">
        <span className="control-item-badge">{item.workspaceTitle ?? '未关联工作区'}</span>
        {updated !== null ? <span className="control-note">{updated}</span> : null}
        {item.acceptanceCandidateCount > 0
          ? <span className="control-item-badge">{`候选成果 ${String(item.acceptanceCandidateCount)} 项`}</span>
          : null}
      </div>

      {item.triggers.length > 0
        ? <ul className="workspace-list" aria-label="待决定触发详情">
          {item.triggers.map((trigger, idx) => (
            <li key={`${trigger.ref}:${String(idx)}`} className="matter-row">
              <span>{MATTER_TRIGGER_LABEL[trigger.kind] ?? trigger.kind}</span>
              {trigger.count !== null ? <span className="control-item-badge">{`${String(trigger.count)} 项`}</span> : null}
            </li>
          ))}
        </ul>
        : null}

      {item.inbox !== undefined
        ? <div className="sage-quote-details" aria-label="外部渠道来源详情">
          <span className="composer-advanced-label">外部来源</span>
          <p className="control-note">
            {`${CHANNEL_LABEL[item.inbox.source.channelType] ?? item.inbox.source.channelType} · 发送人：${item.inbox.source.senderName}`}
          </p>
          {item.inbox.assignee !== null
            ? <p className="control-note">{`指派给：${item.inbox.assignee}`}</p>
            : null}
          {item.inbox.delegate !== null
            ? <p className="control-note">{`交接自：${item.inbox.delegate}${item.inbox.handoverNote ? `（${item.inbox.handoverNote}）` : ''}`}</p>
            : null}
        </div>
        : null}

      <div className="control-actions">
        <button
          type="button"
          className="primary-button"
          aria-label={`在决策台进入事项 ${item.title}`}
          disabled={!openable}
          onClick={() => {
            if (openable && item.matterRef !== null) onOpenMatter(item.matterRef)
          }}
        >
          进入会话处理
        </button>
        <button
          type="button"
          className="text-button"
          aria-label={`忽略并看下一项 ${item.title}`}
          onClick={() => onIgnoreAndNext(item.itemId)}
        >
          忽略并看下一项
        </button>
      </div>
      <p className="control-note">按 J / K 切换上下条待决定事项。</p>
    </aside>
  )
}
