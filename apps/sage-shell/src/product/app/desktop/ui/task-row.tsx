import type { ReactNode } from 'react'

import { formatRelativeTime } from './relative-time.js'

export interface TaskRowBadge {
  readonly label: string
  readonly tone?: 'default' | 'brand' | 'success' | 'warning' | 'danger'
  readonly title?: string
}

export interface TaskRowProps {
  readonly title: string
  readonly workspaceTitle?: string | null
  readonly badges?: readonly TaskRowBadge[]
  readonly updatedAt?: string | null
  readonly selected?: boolean
  readonly disabled?: boolean
  readonly ariaLabel?: string
  readonly onOpen?: () => void
  readonly trailing?: ReactNode
  readonly className?: string
}

const MAX_BADGES = 3

const BADGE_TONE_CLASS: Readonly<Record<NonNullable<TaskRowBadge['tone']>, string>> = {
  default: '',
  brand: 'sg-badge-brand',
  success: 'settings-models-status-ok',
  warning: 'settings-models-status-warn',
  danger: 'settings-models-status-bad',
}

/** SUI-01 (ADR-0589): unified workflow list row with bounded badges, relative stamp, and non-nested trailing actions. */
export function TaskRow({
  title,
  workspaceTitle,
  badges,
  updatedAt,
  selected = false,
  disabled = false,
  ariaLabel,
  onOpen,
  trailing,
  className,
}: TaskRowProps): ReactNode {
  const visibleBadges = (badges ?? []).slice(0, MAX_BADGES)
  const relative = updatedAt === undefined || updatedAt === null ? null : formatRelativeTime(updatedAt)
  const hasWorkspace = workspaceTitle !== undefined && workspaceTitle !== null && workspaceTitle !== ''

  const body = (
    <>
      <div className="sg-task-row-title-line">
        <strong className="sg-task-row-title">{title}</strong>
        {visibleBadges.length === 0 ? null : (
          <span className="sg-task-row-badges">
            {visibleBadges.map((badge, index) => {
              const toneClass = BADGE_TONE_CLASS[badge.tone ?? 'default']
              return (
                <span
                  key={`${badge.label}:${String(index)}`}
                  className={toneClass === '' ? 'control-item-badge' : `control-item-badge ${toneClass}`}
                  {...(badge.title === undefined ? {} : { title: badge.title })}
                >
                  {badge.label}
                </span>
              )
            })}
          </span>
        )}
      </div>
      {!hasWorkspace && relative === null ? null : (
        <div className="sg-task-row-meta">
          {!hasWorkspace ? null : <span className="page-note">{workspaceTitle}</span>}
          {relative === null || updatedAt === undefined || updatedAt === null ? null : (
            <time className="page-note" dateTime={updatedAt} title={updatedAt}>{relative}</time>
          )}
        </div>
      )}
    </>
  )

  return (
    <div
      className={className === undefined ? 'sg-task-row' : `sg-task-row ${className}`}
      data-selected={selected ? 'true' : undefined}
    >
      {onOpen === undefined ? (
        <div className="sg-task-row-main" aria-current={selected ? 'true' : undefined}>
          {body}
        </div>
      ) : (
        <button
          type="button"
          className="sg-task-row-main"
          disabled={disabled}
          aria-current={selected ? 'true' : undefined}
          aria-label={ariaLabel ?? title}
          onClick={onOpen}
        >
          {body}
        </button>
      )}
      {trailing === undefined ? null : <div className="sg-task-row-trailing">{trailing}</div>}
    </div>
  )
}
