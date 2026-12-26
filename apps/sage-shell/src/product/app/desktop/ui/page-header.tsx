import { createContext, useContext, type ReactNode } from 'react'

import { InfoPopover } from './atelier-primitives.js'
import { Button } from './button.js'
import { Icon, type DesktopIconName } from './icons.js'

export const PageHeaderZone0Context = createContext<ReactNode>(null)

export interface DesktopPageHeaderAction {
  readonly label: string
  readonly icon?: DesktopIconName
  readonly onClick: () => void
  readonly disabled?: boolean
  readonly ariaLabel?: string
}

export interface DesktopPageHeaderBreadcrumb {
  readonly backLabel: string
  readonly onBack: () => void
}

export interface DesktopPageHeaderProps {
  readonly title: string
  readonly count?: string | number | null
  readonly subtitle: string
  readonly subtitleId?: string
  readonly infoTooltip?: ReactNode
  readonly infoTooltipLabel?: string
  readonly primaryAction?: DesktopPageHeaderAction
  readonly secondaryActions?: ReactNode
  readonly breadcrumb?: DesktopPageHeaderBreadcrumb
  readonly className?: string
  readonly showZone0?: boolean
}

/** SUI-01 (ADR-0589): unified 20px H1 page header with optional count, breadcrumb, and one solid primary action. */
export function PageHeader({
  title,
  count,
  subtitle,
  subtitleId,
  infoTooltip,
  infoTooltipLabel,
  primaryAction,
  secondaryActions,
  breadcrumb,
  className,
  showZone0,
}: DesktopPageHeaderProps): ReactNode {
  const zone0Node = useContext(PageHeaderZone0Context)
  const renderZone0 = zone0Node !== null && showZone0 !== false
  const countText = count === undefined || count === null ? '' : String(count)
  return <header className={className === undefined ? 'sg-page-header' : `sg-page-header ${className}`}>
    <div className="sg-page-header-text">
      {breadcrumb === undefined ? null : (
        <button
          type="button"
          className="text-button sg-page-header-back"
          aria-label={breadcrumb.backLabel}
          onClick={breadcrumb.onBack}
        >
          <Icon name="back" size={14} />
          <span>{breadcrumb.backLabel}</span>
        </button>
      )}
      <div className="sg-page-header-title-row">
        <h1>{title}</h1>
        {infoTooltip === undefined ? null : (
          <InfoPopover content={infoTooltip} label={infoTooltipLabel ?? `${title}规则说明`} />
        )}
        {countText === '' ? null : <span className="partition-count">{countText}</span>}
      </div>
      <p {...(subtitleId === undefined ? {} : { id: subtitleId })} className="sg-page-header-subtitle page-note">{subtitle}</p>
    </div>
    {secondaryActions === undefined && primaryAction === undefined && !renderZone0 ? null : (
      <div className="sg-page-header-actions">
        {secondaryActions}
        {primaryAction === undefined ? null : (
          <Button
            variant="primary"
            {...(primaryAction.icon === undefined ? {} : { icon: primaryAction.icon })}
            disabled={primaryAction.disabled}
            aria-label={primaryAction.ariaLabel ?? primaryAction.label}
            onClick={primaryAction.onClick}
          >
            {primaryAction.label}
          </Button>
        )}
        {renderZone0 ? <div className="sg-page-header-zone0" data-zone0-status="true">{zone0Node}</div> : null}
      </div>
    )}
  </header>
}
