import type { ReactNode } from 'react'
import { Button } from './button.js'
import { Icon, type DesktopIconName } from './icons.js'

export interface StatePanelAction {
  readonly label: string
  readonly onClick: () => void
  /** Only when the accessible name must differ from the visible label. */
  readonly ariaLabel?: string
}

/** The one shape for empty / unavailable / signed-out surfaces: what happened, what it means,
 *  at most two actions. A machine reason code never reaches the visible text — it rides
 *  `data-reason` (see reason-copy.ts). `empty` and `unavailable` stay visibly different so a
 *  failed read can never pass for "nothing here". */
export function StatePanel({ tone, icon, title, detail, reason, variant = 'inline', primary, secondary }: {
  readonly tone: 'empty' | 'loading' | 'unavailable' | 'denied'
  readonly icon: DesktopIconName
  readonly title: string
  readonly detail?: string
  readonly reason?: string
  readonly variant?: 'inline' | 'card'
  readonly primary?: StatePanelAction
  readonly secondary?: StatePanelAction
}): ReactNode {
  const action = (item: StatePanelAction, btnVariant: 'primary' | 'secondary'): ReactNode => <Button variant={btnVariant}
    {...(item.ariaLabel === undefined ? {} : { 'aria-label': item.ariaLabel })} onClick={item.onClick}>{item.label}</Button>
  return <div className="state-panel" role="status" data-tone={tone}
    {...(variant === 'card' ? { 'data-variant': 'card' } : {})}
    {...(reason === undefined ? {} : { 'data-reason': reason })}>
    {tone === 'loading'
      ? <div className="state-panel-skeleton" aria-hidden="true">
          <div className="state-panel-skeleton-bar" />
          <div className="state-panel-skeleton-bar" />
        </div>
      : <span className="state-panel-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>}
    <h3>{title}</h3>
    {detail === undefined ? null : <p>{detail}</p>}
    {primary === undefined && secondary === undefined ? null
      : <div className="state-panel-actions">
        {primary === undefined ? null : action(primary, 'primary')}
        {secondary === undefined ? null : action(secondary, 'secondary')}
      </div>}
  </div>
}
