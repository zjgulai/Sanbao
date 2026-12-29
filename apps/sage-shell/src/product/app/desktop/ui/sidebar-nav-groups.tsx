import type { ReactNode, RefObject } from 'react'

import { DESKTOP_COPY } from './copy-catalog.js'
import { useDesktopCopy } from './i18n.js'
import { Icon, type DesktopIconName } from './icons.js'

export type SidebarGroupId = 'work' | 'resources'

export const SIDEBAR_GROUP_TITLES: Readonly<Record<SidebarGroupId, string>> = {
  work: DESKTOP_COPY.shell.sidebarGroupWork,
  resources: DESKTOP_COPY.shell.sidebarGroupResources,
}

export interface SidebarNavItemSpec {
  readonly label: string
  readonly icon: DesktopIconName
  readonly group: SidebarGroupId | null
  readonly badge?: number
  readonly shortcut?: string
  readonly title?: string
  readonly ariaLabel?: string
  readonly buttonRef?: RefObject<HTMLButtonElement | null>
}

export interface SidebarNavGroupsProps {
  readonly items: readonly SidebarNavItemSpec[]
  readonly activeLabel: string
  readonly onSelect: (label: string) => void
}

const GROUP_ORDER: readonly SidebarGroupId[] = ['work', 'resources']

/** SUI-01 (ADR-0589 / ADR-0491 D4): renders ungrouped search then semantic 工作 / 资源 sidebar sections. */
export function SidebarNavGroups({ items, activeLabel, onSelect }: SidebarNavGroupsProps): ReactNode {
  const copy = useDesktopCopy()
  const renderRow = (item: SidebarNavItemSpec): ReactNode => {
    const active = activeLabel === item.label
    return (
      <button
        key={item.label}
        {...(item.buttonRef === undefined ? {} : { ref: item.buttonRef })}
        type="button"
        className={`sidebar-row${active ? ' active' : ''}`}
        title={item.title ?? item.label}
        aria-current={active ? 'page' : undefined}
        aria-label={item.ariaLabel ?? item.label}
        onClick={() => onSelect(item.label)}
      >
        <Icon name={item.icon} size={16} />
        <span>{item.label}</span>
        {item.badge !== undefined && item.badge > 0
          ? <span className="sidebar-badge" aria-label={`${String(item.badge)} 项`}>{String(item.badge)}</span>
          : item.shortcut !== undefined
            ? <kbd className="sidebar-kbd">{item.shortcut}</kbd>
            : null}
      </button>
    )
  }

  const ungrouped = items.filter((item) => item.group === null)

  return (
    <>
      {ungrouped.map(renderRow)}
      {GROUP_ORDER.map((groupId) => {
        const groupItems = items.filter((item) => item.group === groupId)
        if (groupItems.length === 0) return null
        const title = groupId === 'work' ? copy.shell.sidebarGroupWork : copy.shell.sidebarGroupResources
        return (
          <div key={groupId} className="sidebar-nav-section" role="group" aria-label={title}>
            <p className="sidebar-group-label" aria-hidden="true">{title}</p>
            {groupItems.map(renderRow)}
          </div>
        )
      })}
    </>
  )
}
