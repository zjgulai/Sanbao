import { useState, type ReactNode } from 'react'

import type { DesktopMatterLinks, DesktopMatterList, DesktopMatterListItem } from '../client/client.js'
import { NewMatterPanel } from '../matter/new-matter.js'
import { matterTriggerText } from '../matter/matter-trigger-copy.js'
import { Button } from '../ui/button.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { describeRosterUnavailable } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import { TaskRow, type TaskRowBadge } from '../ui/task-row.js'

export interface WorkspaceTasksTabProps {
  readonly workspaceId: string
  readonly workspaceTitle: string
  readonly matterList: DesktopMatterList | undefined
  readonly matterLinks?: DesktopMatterLinks
  readonly activeMatterRef?: string | null
  readonly hasActiveContext?: boolean
  readonly tasksNotice?: string
  readonly busy?: boolean
  readonly onOpenMatter: (matterRef: string) => void
  readonly onEnterActiveSession?: () => void
  readonly onBindMatter?: (matterRef: string, workspaceId: string) => void
  readonly onMatterCreated?: (matterRef: string) => void
  readonly onRetry?: () => void
}

function partitionBadge(item: DesktopMatterListItem): TaskRowBadge {
  if (item.partition === 'action') return { label: '待我处理', tone: 'warning' }
  if (item.partition === 'in-progress') return { label: '进行中', tone: 'brand' }
  return { label: '待验收', tone: 'default' }
}

/** WSX-03 (ADR-0587): scoped workspace tasks tab keeping `.matter-roster` & 新建事项 probe selectors. */
export function WorkspaceTasksTab({
  workspaceId,
  workspaceTitle,
  matterList,
  matterLinks,
  activeMatterRef = null,
  hasActiveContext = false,
  tasksNotice = '',
  busy = false,
  onOpenMatter,
  onEnterActiveSession,
  onBindMatter,
  onMatterCreated,
  onRetry,
}: WorkspaceTasksTabProps): ReactNode {
  const copy = useDesktopCopy()
  const [creating, setCreating] = useState(false)

  const linksUnavailable = matterLinks !== undefined && matterLinks.state !== 'read'
    ? (
      <p className="workspace-note" role="status" data-reason={matterLinks.code ?? 'matter-links-unavailable'}>
        事项与工作区的关联暂时读不出来。
      </p>
    )
    : null

  if (matterList === undefined) {
    return (
      <>
        {linksUnavailable}
        <p className="workspace-note" role="status">正在读取本工作区事项…</p>
      </>
    )
  }

  if (matterList.state !== 'read') {
    return (
      <>
        {linksUnavailable}
        <StatePanel
          tone="unavailable"
          icon="refresh"
          reason={matterList.code ?? 'matter-list-unavailable'}
          {...describeRosterUnavailable(matterList.code)}
          {...(onRetry === undefined ? {} : {
            primary: { label: copy.common.retry, ariaLabel: '重新读取事项列表', onClick: onRetry },
          })}
        />
      </>
    )
  }

  const links = matterLinks?.state === 'read' ? matterLinks.links : []
  const linkedToHere = new Set(
    links.filter((link) => link.workspaceRef === workspaceId).map((link) => link.matterRef),
  )
  const linkedAnywhere = new Set(links.map((link) => link.matterRef))

  const activeItems = matterList.items.filter((item) => item.lifecycle === 'active')
  const scopedItems = activeItems.filter((item) => (
    item.workspaceRef === workspaceId
    || (item.matterRef !== null && linkedToHere.has(item.matterRef))
  ))
  const unlinkedItems = activeItems.filter((item) => (
    (item.workspaceRef === null || item.workspaceRef === '')
    && item.matterRef !== null
    && !linkedAnywhere.has(item.matterRef)
  ))

  return (
    <div className="matter-roster" aria-label={`工作区 ${workspaceTitle} 事项名册`}>
      {linksUnavailable}
      <div className="ws-toolbar">
        <span className="page-note">{`当前工作区进行中与待处理事项 ${String(scopedItems.length)} 个`}</span>
        <div className="ws-detail-actions">
          <button
            type="button"
            className="text-button"
            aria-label="新建事项"
            disabled={busy}
            onClick={() => setCreating((current) => !current)}
          >
            ＋ 新建事项
          </button>
          {hasActiveContext && onEnterActiveSession !== undefined ? (
            <button
              type="button"
              className="text-button"
              aria-label="进入当前事项会话"
              onClick={onEnterActiveSession}
            >
              进入当前事项会话
            </button>
          ) : null}
        </div>
      </div>

      {tasksNotice === '' ? null : (
        <p className="workspace-note" role="status">{tasksNotice}</p>
      )}

      {!creating ? null : (
        <NewMatterPanel
          onCreated={(matterRef) => {
            setCreating(false)
            onMatterCreated?.(matterRef)
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      {scopedItems.length === 0 ? (
        <StatePanel
          tone="empty"
          icon="file"
          title="这个工作区还没有关联任务"
          detail="点击上方「＋ 新建事项」直接开工，或把下方尚未归属的事项关联到这里。"
        />
      ) : (
        <ul className="ws-files-list" aria-label="本工作区任务列表">
          {scopedItems.map((item) => {
            const badges: TaskRowBadge[] = [partitionBadge(item)]
            const trigger = matterTriggerText(item.triggers)
            if (trigger !== null) {
              badges.push({
                label: trigger,
                tone: item.triggers.some((t) => t.kind === 'attempt-failed') ? 'danger' : 'warning',
              })
            }
            const matterRef = item.matterRef
            const openable = matterRef !== null
            return (
              <li key={item.itemId}>
                <TaskRow
                  title={item.title}
                  badges={badges}
                  updatedAt={item.updatedAt}
                  selected={matterRef !== null && matterRef === activeMatterRef}
                  disabled={!openable}
                  onOpen={() => {
                    if (matterRef !== null) onOpenMatter(matterRef)
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}

      {unlinkedItems.length === 0 || onBindMatter === undefined ? null : (
        <section className="workspace-block" aria-label="未归属工作区的事项">
          <h3>尚未关联工作区的事项</h3>
          <ul className="ws-files-list">
            {unlinkedItems.map((item) => {
              const ref = item.matterRef!
              return (
                <li key={item.itemId} className="ws-files-row">
                  <span>{item.title}</span>
                  <Button
                    variant="secondary"
                    aria-label={`关联事项 ${item.title}`}
                    disabled={busy}
                    onClick={() => onBindMatter(ref, workspaceId)}
                  >
                    关联到当前工作区
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
