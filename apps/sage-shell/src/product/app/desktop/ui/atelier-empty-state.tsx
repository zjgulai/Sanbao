import type { ReactNode } from 'react'

import { Icon, type DesktopIconName } from './icons.js'

export interface AtelierEmptyStateProps {
  readonly icon: DesktopIconName
  readonly title: string
  readonly description?: string
  readonly actionLabel?: string
  readonly actionAriaLabel?: string
  readonly onAction?: () => void
  readonly secondaryAction?: {
    readonly label: string
    readonly ariaLabel?: string
    readonly onClick: () => void
  }
  readonly surfaceCode?: '15' | '48' | '54' | '57'
  readonly compact?: boolean
  readonly className?: string
}

/** Wave D6 (ADR-0726 · 83b): unified museum-grade first-day empty state primitive.
 *  Uses a 20px 1.5px-stroke linear icon inside a borderless S3 emblem, one calm sentence,
 *  one clear primary CTA, and generous whitespace (>= 55% breathing ratio). */
export function AtelierEmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionAriaLabel,
  onAction,
  secondaryAction,
  surfaceCode,
  compact = false,
  className,
}: AtelierEmptyStateProps): ReactNode {
  const classes = [
    'atelier-empty-state',
    'state-panel',
    compact ? 'is-compact' : '',
    className ?? '',
  ].filter(Boolean).join(' ')
  return (
    <section
      className={classes}
      data-tone="empty"
      data-atelier-empty="83b"
      {...(surfaceCode === undefined ? {} : { 'data-empty-surface': surfaceCode })}
      role="status"
    >
      <span className="atelier-empty-icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <h3 className="atelier-empty-title">{title}</h3>
      {description === undefined || description === '' ? null : (
        <p className="atelier-empty-desc">{description}</p>
      )}
      {actionLabel !== undefined && onAction !== undefined ? (
        <div className="atelier-empty-actions">
          <button
            type="button"
            className="primary-button atelier-empty-cta"
            aria-label={actionAriaLabel ?? actionLabel}
            onClick={onAction}
          >
            {actionLabel}
          </button>
          {secondaryAction === undefined ? null : (
            <button
              type="button"
              className="text-button atelier-empty-secondary"
              aria-label={secondaryAction.ariaLabel ?? secondaryAction.label}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.label}
            </button>
          )}
        </div>
      ) : secondaryAction !== undefined ? (
        <div className="atelier-empty-actions">
          <button
            type="button"
            className="text-button atelier-empty-secondary"
            aria-label={secondaryAction.ariaLabel ?? secondaryAction.label}
            onClick={secondaryAction.onClick}
          >
            {secondaryAction.label}
          </button>
        </div>
      ) : null}
    </section>
  )
}
