import type { ReactNode } from 'react'

import { Icon, type DesktopIconName } from '../ui/icons.js'

export interface CardProps {
  readonly children: ReactNode
  readonly className?: string
  /** Drops the shell padding so a CardHeader or table can meet the card edge. */
  readonly flush?: boolean
  readonly label?: string
}

/** BR-04: the shared card shell. It reuses the existing `.sg-card` rule; `flush` is the only
 *  layout variant and exists for cards that lead with a CardHeader. */
export function Card({ children, className, flush = false, label }: CardProps): ReactNode {
  return <section {...(label === undefined ? {} : { 'aria-label': label })}
    className={`sg-card${flush ? ' sg-card-flush' : ''}${className === undefined ? '' : ` ${className}`}`}>{children}</section>
}

export interface CardHeaderProps {
  readonly icon: DesktopIconName
  readonly title: string
  readonly subtitle?: string
  readonly actions?: ReactNode
}

/** BR-04: the one card header. The title/subtitle column shrinks; the actions column never
 *  squeezes the text. */
export function CardHeader({ icon, title, subtitle, actions }: CardHeaderProps): ReactNode {
  return <div className={`sg-card-header${actions === undefined ? '' : ' is-stacked'}`}>
    <Icon name={icon} size={16} />
    <div className="sg-card-header-text">
      <span className="sg-card-header-title">{title}</span>
      {subtitle === undefined ? null : <span className="sg-card-header-subtitle">{subtitle}</span>}
    </div>
    {actions === undefined ? null : <div className="sg-card-header-actions">{actions}</div>}
  </div>
}

export interface PageHeaderProps {
  readonly title: string
  readonly description?: string
  readonly actions?: ReactNode
}

/** BR-04: the page title block. The heading stays on the DESIGN.md 20px page-title step. */
export function PageHeader({ title, description, actions }: PageHeaderProps): ReactNode {
  return <header className="sg-page-header">
    <div className="sg-page-header-text">
      <h1>{title}</h1>
      {description === undefined ? null : <p>{description}</p>}
    </div>
    {actions === undefined ? null : <div className="sg-page-header-actions">{actions}</div>}
  </header>
}

export interface InlineNoticeProps {
  readonly icon: DesktopIconName
  readonly text: string
  readonly tone: 'info' | 'muted' | 'error'
  readonly action?: string
  readonly onAction?: () => void
}

/** BR-04: a one-line notice. Error is an alert; the other tones are status. The action is a
 *  text button, never a second primary action. */
export function InlineNotice({ icon, text, tone, action, onAction }: InlineNoticeProps): ReactNode {
  return <div className={`sg-inline-notice sg-inline-notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
    <Icon name={icon} size={16} />
    <span className="sg-inline-notice-text">{text}</span>
    {action === undefined ? null : <button type="button" className="sg-inline-notice-action" onClick={onAction}>{action}</button>}
  </div>
}

export interface CountBadgeProps {
  readonly count: number
  readonly tone?: 'brand' | 'accent'
  readonly label?: string
}

/** BR-04: the compact count badge. Values above 99 read as 99+ so the badge keeps one width. */
export function CountBadge({ count, tone = 'brand', label }: CountBadgeProps): ReactNode {
  return <span className={`sg-count-badge sg-count-badge-${tone}`} aria-label={label ?? String(count)}>{count > 99 ? '99+' : count}</span>
}

export interface KbdProps {
  /** One chord string, or one cap per key. */
  readonly keys: string | ReadonlyArray<string>
}

/** BR-04: the keyboard hint. A group renders one cap per key so chords stay readable. */
export function Kbd({ keys }: KbdProps): ReactNode {
  if (typeof keys === 'string') return <kbd className="sg-kbd">{keys}</kbd>
  return <span className="sg-kbd-group">{keys.map((key) => <kbd key={key} className="sg-kbd">{key}</kbd>)}</span>
}
