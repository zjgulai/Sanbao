import { useState, type ReactNode } from 'react'

import type { DesktopWorkspaceEntry, DesktopWorkspaceList } from '../client/client.js'
import { PRODUCT_CLAIMS } from '../product-claims.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { PageHeader } from '../ui/page-header.js'
import { StatePanel } from '../ui/state-panel.js'
import { WorkspaceCard } from './workspace-card.js'

export interface WorkspaceOverviewProps {
  readonly workspaces: DesktopWorkspaceList | undefined
  readonly readKind?: 'loading' | 'read' | 'unavailable' | 'blocked'
  readonly taskCountsByWorkspace?: Readonly<Record<string, number>>
  readonly ruleCountsByWorkspace?: Readonly<Record<string, number>>
  readonly mutatingWorkspaceId?: string | null
  readonly adoptBusy?: boolean
  readonly notice?: string
  readonly unavailableDetail?: string
  readonly onStartAdopt: () => void
  readonly onRetry?: () => void
  readonly onEnterWorkspace: (workspaceId: string) => void
  readonly onManageRules: (workspaceId: string) => void
  readonly onEditWorkspace: (entry: DesktopWorkspaceEntry) => void
  readonly onRemoveWorkspace: (entry: DesktopWorkspaceEntry) => void
  readonly onMoveWorkspace?: (workspaceId: string, beforeWorkspaceId: string | null) => void
}

/** WSX-02 (ADR-0587): pure workspace overview grid without inline appearance form, Composer, or archive admin. */
export function WorkspaceOverview({
  workspaces,
  readKind = 'read',
  taskCountsByWorkspace,
  ruleCountsByWorkspace,
  mutatingWorkspaceId = null,
  adoptBusy = false,
  notice = '',
  unavailableDetail,
  onStartAdopt,
  onRetry,
  onEnterWorkspace,
  onManageRules,
  onEditWorkspace,
  onRemoveWorkspace,
  onMoveWorkspace,
}: WorkspaceOverviewProps): ReactNode {
  const [query, setQuery] = useState('')

  const entryById = new Map((workspaces?.entries ?? []).map((entry) => [entry.workspaceId, entry]))
  const ordered = workspaces?.state === 'read'
    ? workspaces.order.flatMap((id) => {
        const hit = entryById.get(id)
        return hit === undefined ? [] : [hit]
      })
    : []

  const normalizedQuery = query.trim().toLowerCase()
  const filtered = normalizedQuery === ''
    ? ordered
    : ordered.filter((entry) => (
        entry.title.toLowerCase().includes(normalizedQuery)
        || entry.path.toLowerCase().includes(normalizedQuery)
      ))

  const showUnavailable = readKind === 'unavailable'
    || (readKind === 'read' && (workspaces === undefined || workspaces.state === 'unavailable'))

  return (
    <section className="ws-overview" data-view="overview" aria-label={DESKTOP_COPY.workspace.title}>
      <PageHeader
        title={DESKTOP_COPY.workspace.title}
        count={readKind === 'read' && workspaces?.state === 'read' ? `${String(ordered.length)} 个` : null}
        subtitle={DESKTOP_COPY.workspace.subtitle}
        primaryAction={{
          label: DESKTOP_COPY.workspace.adoptButton,
          icon: 'plus',
          disabled: adoptBusy,
          onClick: onStartAdopt,
        }}
      />

      {notice === '' ? null : <p className="workspace-note workspace-adopt-note" role="status">{notice}</p>}

      {readKind === 'loading' ? (
        <p className="workspace-note" role="status">正在读取工作区…</p>
      ) : readKind === 'blocked' ? (
        <p className="workspace-note" role="status">这次读取没有被受理，工作区列表暂不能显示。可以稍后重试。</p>
      ) : showUnavailable ? (
        <StatePanel
          tone="unavailable"
          icon="refresh"
          reason={workspaces?.reason ?? 'workspaces-unavailable'}
          title="工作区列表暂时读不出来"
          detail={unavailableDetail ?? `这不代表没有工作区，只是这次没读到。重试一次；如果一直这样，可以在「${PRODUCT_CLAIMS.diagnosticsEntry}」${PRODUCT_CLAIMS.diagnosticsAction}。`}
          {...(onRetry === undefined ? {} : {
            primary: { label: DESKTOP_COPY.common.retry, ariaLabel: '重新读取工作区列表', onClick: onRetry },
          })}
        />
      ) : ordered.length === 0 ? (
        <StatePanel
          tone="empty"
          icon="folder"
          title={DESKTOP_COPY.workspace.emptyTitle}
          detail={DESKTOP_COPY.workspace.emptyDetail}
          primary={{ label: DESKTOP_COPY.workspace.adoptButton, onClick: onStartAdopt }}
        />
      ) : (
        <>
          {ordered.length < 2 ? null : (
            <div className="ws-toolbar">
              <input
                type="search"
                aria-label={DESKTOP_COPY.workspace.filterPlaceholder}
                placeholder={DESKTOP_COPY.workspace.filterPlaceholder}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </div>
          )}

          {filtered.length === 0 ? (
            <p className="workspace-note" role="status">没有匹配的工作区。</p>
          ) : (
            <div className="ws-grid">
              {filtered.map((entry, idx) => {
                const taskCount = taskCountsByWorkspace?.[entry.workspaceId]
                const ruleCount = ruleCountsByWorkspace?.[entry.workspaceId]
                const isUnfiltered = normalizedQuery === ''
                return (
                  <WorkspaceCard
                    key={entry.workspaceId}
                    entry={entry}
                    {...(taskCount === undefined ? {} : { taskCount })}
                    {...(ruleCount === undefined ? {} : { ruleCount })}
                    canMoveUp={isUnfiltered && onMoveWorkspace !== undefined && idx > 0}
                    canMoveDown={isUnfiltered && onMoveWorkspace !== undefined && idx < ordered.length - 1}
                    busy={mutatingWorkspaceId === entry.workspaceId}
                    onEnter={onEnterWorkspace}
                    onManageRules={onManageRules}
                    onEdit={onEditWorkspace}
                    onRemove={onRemoveWorkspace}
                    {...(onMoveWorkspace === undefined ? {} : {
                      onMoveUp: (id: string) => onMoveWorkspace(id, ordered[idx - 1]?.workspaceId ?? null),
                      onMoveDown: (id: string) => onMoveWorkspace(id, ordered[idx + 2]?.workspaceId ?? null),
                    })}
                  />
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
