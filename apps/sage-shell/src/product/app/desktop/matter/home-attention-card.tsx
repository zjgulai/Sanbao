import type { ReactNode } from 'react'

import type { DesktopMatterListItem } from '../client/client.js'
import { TaskRow, type TaskRowBadge } from '../ui/task-row.js'
import { matterTriggerText } from './matter-trigger-copy.js'

export interface HomeAttentionCardProps {
  readonly needsAction: readonly DesktopMatterListItem[]
  readonly inProgress: readonly DesktopMatterListItem[]
  readonly onOpenMatter: (matterRef: string) => void
  readonly onViewNeedsAction?: () => void
  readonly onViewInProgress?: () => void
}

const MAX_ATTENTION_ITEMS = 4

function byUpdatedDesc(left: DesktopMatterListItem, right: DesktopMatterListItem): number {
  if (left.updatedAt < right.updatedAt) return 1
  if (left.updatedAt > right.updatedAt) return -1
  return 0
}

/** SUI-03 (ADR-0589): merges Home needs-action and in-progress queues into one capped card (<= 4 rows). */
export function HomeAttentionCard({
  needsAction,
  inProgress,
  onOpenMatter,
  onViewNeedsAction,
  onViewInProgress,
}: HomeAttentionCardProps): ReactNode {
  if (needsAction.length === 0 && inProgress.length === 0) return null

  const seen = new Set<string>()
  const merged: Array<{ readonly kind: 'action' | 'progress'; readonly item: DesktopMatterListItem }> = []

  for (const item of [...needsAction].sort(byUpdatedDesc)) {
    if (seen.has(item.itemId)) continue
    seen.add(item.itemId)
    merged.push({ kind: 'action', item })
  }
  for (const item of [...inProgress].sort(byUpdatedDesc)) {
    if (seen.has(item.itemId)) continue
    seen.add(item.itemId)
    merged.push({ kind: 'progress', item })
  }

  const visible = merged.slice(0, MAX_ATTENTION_ITEMS)

  return (
    <section className="home-attention-card" aria-label="待关注事项">
      <header className="home-attention-head">
        <div className="home-attention-title">
          <h2>待关注事项</h2>
          <span className="partition-count">{String(merged.length)}</span>
        </div>
        <div className="home-attention-links">
          {onViewNeedsAction !== undefined && needsAction.length > 0 ? (
            <button
              type="button"
              className="text-button"
              aria-label="查看待处理"
              onClick={onViewNeedsAction}
            >
              {`查看待处理（${String(needsAction.length)}）`}
            </button>
          ) : null}
          {onViewInProgress !== undefined && inProgress.length > 0 ? (
            <button
              type="button"
              className="text-button"
              aria-label="查看进行中"
              onClick={onViewInProgress}
            >
              {`查看进行中（${String(inProgress.length)}）`}
            </button>
          ) : null}
        </div>
      </header>
      <ul className="home-attention-list">
        {visible.map(({ kind, item }) => {
          const trigger = matterTriggerText(item.triggers)
          const hasFailure = item.triggers.some((entry) => entry.kind === 'attempt-failed')
          const badges: TaskRowBadge[] = [
            kind === 'action'
              ? { label: '待我处理', tone: 'warning' }
              : { label: '进行中', tone: 'brand' },
          ]
          if (trigger !== null) {
            badges.push({ label: trigger, tone: hasFailure ? 'danger' : 'warning' })
          }
          if (item.inbox !== undefined) {
            badges.push({
              label: item.inbox.source.channelType === 'feishu' ? '飞书' : '企业微信',
              tone: 'default',
            })
          }
          const openable = item.matterRef !== null && item.lifecycle === 'active'
          return (
            <li key={item.itemId}>
              <TaskRow
                title={item.title}
                workspaceTitle={item.workspaceTitle}
                badges={badges}
                updatedAt={item.updatedAt}
                disabled={!openable}
                onOpen={() => {
                  if (openable && item.matterRef !== null) onOpenMatter(item.matterRef)
                }}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
