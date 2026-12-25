import type { ReactNode } from 'react'

import type { DesktopMatterListItem } from '../client/client.js'
import { MATTER_TRIGGER_LABEL } from './matter-trigger-copy.js'
import { formatRelativeTime } from '../ui/relative-time.js'

/**
 * app_15 / app_a22_a22b: 3-column In-Progress Kanban Board + stalled detection.
 */

export const STALE_MATTER_THRESHOLD_MS = 24 * 60 * 60 * 1000

export function isMatterStalled(item: DesktopMatterListItem, nowMs = Date.now()): boolean {
  if (item.triggers.some((t) => t.kind === 'attempt-failed' || t.kind === 'attempt-unknown')) return true
  const updatedMs = Date.parse(item.updatedAt)
  if (!Number.isNaN(updatedMs) && nowMs - updatedMs > STALE_MATTER_THRESHOLD_MS && item.acceptanceCandidateCount === 0) {
    return true
  }
  return false
}

export function isWorkflowTaskStalled(item: DesktopMatterListItem): boolean {
  return item.triggers.some((t) => t.kind === 'attempt-failed' || t.kind === 'attempt-unknown')
}

export function isWorkflowTaskAppealing(item: DesktopMatterListItem): boolean {
  return item.itemId.includes('appeal') || item.title.includes('申诉')
}

export function needsUserAttention(item: DesktopMatterListItem): boolean {
  return item.triggers.some((t) => t.kind === 'pending-inputs') || item.acceptanceCandidateCount > 0
}

export type InProgressBoardColumn = 'running' | 'attention' | 'deliverable'

export function classifyInProgressColumn(item: DesktopMatterListItem, nowMs = Date.now()): InProgressBoardColumn {
  if (item.acceptanceCandidateCount > 0) return 'deliverable'
  if (isMatterStalled(item, nowMs) || needsUserAttention(item)) return 'attention'
  return 'running'
}

const COLUMNS: ReadonlyArray<{ readonly id: InProgressBoardColumn; readonly title: string; readonly empty: string }> = [
  { id: 'running', title: '正在推进', empty: '暂无正在推进事项' },
  { id: 'attention', title: '需关注 / 卡住', empty: '暂无卡住或待处理事项' },
  { id: 'deliverable', title: '已有候选成果', empty: '暂无候选成果' },
]

export function InProgressKanbanBoard({
  items,
  onOpenMatter,
  onGoInbox,
  renderExpertStack,
}: {
  readonly items: readonly DesktopMatterListItem[]
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onGoInbox: () => void
  readonly renderExpertStack: (expertIds: readonly string[]) => ReactNode
}): ReactNode {
  return (
    <div className="inprogress-kanban-board" data-view="看板" aria-label="进行中三列看板">
      {COLUMNS.map((col) => {
        const colItems = items.filter((item) => classifyInProgressColumn(item) === col.id)
        return (
          <section key={col.id} className="inprogress-kanban-col" data-kanban-column={col.id} aria-label={col.title}>
            <header className="inprogress-kanban-head">
              <strong>{col.title}</strong>
              <span className="sage-tone-badge" data-tone={col.id === 'attention' && colItems.length > 0 ? 'warning' : 'brand'}>
                {String(colItems.length)}
              </span>
            </header>
            {colItems.length === 0
              ? <p className="control-note">{col.empty}</p>
              : colItems.map((item) => {
                const openable = onOpenMatter !== undefined && item.matterRef !== null && item.lifecycle === 'active'
                const updated = formatRelativeTime(item.updatedAt)
                const pendingInput = item.triggers.some((t) => t.kind === 'pending-inputs')
                return (
                  <article key={item.itemId} className="inprogress-kanban-card" data-matter-id={item.itemId}>
                    <strong>{item.title}</strong>
                    <div className="inbox-decision-meta">
                      <span className="control-item-badge">{item.workspaceTitle ?? '未关联工作区'}</span>
                      {updated !== null ? <span className="control-note">{updated}</span> : null}
                    </div>
                    {item.triggers.length > 0
                      ? <div className="inbox-decision-meta">
                        {item.triggers.map((t, idx) => (
                          <span key={`${t.ref}:${String(idx)}`} className="sage-tone-badge" data-tone="warning">
                            {MATTER_TRIGGER_LABEL[t.kind] ?? t.kind}
                          </span>
                        ))}
                      </div>
                      : null}
                    {renderExpertStack(item.expertIds ?? [])}
                    <div className="control-actions">
                      {openable
                        ? <button type="button" className="text-button" aria-label={`打开进行中事项 ${item.title}`}
                          onClick={() => onOpenMatter(item.matterRef!)}>进入会话</button>
                        : null}
                      {col.id === 'attention' && pendingInput
                        ? <button type="button" className="text-button" onClick={onGoInbox}>去收件</button>
                        : null}
                    </div>
                  </article>
                )
              })}
          </section>
        )
      })}
    </div>
  )
}
