import type { ReactNode } from 'react'
import type { DesktopSubRun } from '../lifecycle-actions.js'

export interface SidebarSubAgentEntry {
  readonly sessionId: string
  readonly title: string
  readonly state?: DesktopSubRun['state']
  readonly expertAlias?: string | null
}

export function resolveMatterSubAgents(
  matterRef: string | null,
  subRunsByMatter?: Readonly<Record<string, readonly DesktopSubRun[]>>,
  inlineSubAgents?: readonly SidebarSubAgentEntry[],
): readonly SidebarSubAgentEntry[] {
  const mapped = matterRef !== null ? subRunsByMatter?.[matterRef] : undefined
  if (mapped !== undefined && mapped.length > 0) {
    return mapped.map((sub) => ({
      sessionId: sub.sessionId,
      title: (sub.stageLabel?.trim() || sub.expertAlias?.trim() || sub.excerpt?.trim() || '子会话'),
      state: sub.state,
      expertAlias: sub.expertAlias ?? null,
    }))
  }
  return inlineSubAgents !== undefined && inlineSubAgents.length > 0 ? inlineSubAgents : []
}

function subAgentDotClass(state?: DesktopSubRun['state']): string {
  if (state === 'running' || state === 'queued') return 'sidebar-tree-dot live'
  if (state === 'failed' || state === 'unreadable') return 'sidebar-tree-dot failed'
  return 'sidebar-tree-dot'
}

export function SidebarSubAgentTree({
  parentRef,
  parentTitle,
  entries,
  onOpenSubRun,
  onOpenMatter,
}: {
  readonly parentRef: string | null
  readonly parentTitle: string
  readonly entries: readonly SidebarSubAgentEntry[]
  readonly onOpenSubRun?: (matterRef: string, subSessionId: string) => void
  readonly onOpenMatter?: (matterRef: string) => void
}): ReactNode {
  if (entries.length === 0) return null
  const canNavigate = parentRef !== null && (onOpenSubRun !== undefined || onOpenMatter !== undefined)
  return (
    <div className="sidebar-subagent-list" role="group" aria-label={`${parentTitle} 子会话`}>
      {entries.map((entry) => (
        <button
          type="button"
          key={entry.sessionId}
          className="sidebar-subagent-row"
          title={entry.title}
          aria-label={entry.title}
          disabled={!canNavigate}
          onClick={canNavigate ? () => {
            if (onOpenSubRun !== undefined) onOpenSubRun(parentRef, entry.sessionId)
            else onOpenMatter?.(parentRef)
          } : undefined}
        >
          <span className={subAgentDotClass(entry.state)} aria-hidden="true" />
          <span className="sidebar-subagent-title">{entry.title}</span>
        </button>
      ))}
    </div>
  )
}
