import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { Icon, type DesktopIconName } from './icons.js'

/** BR-04: the shared button family. Variants map onto the existing `.sg-button` /
 *  `.text-button` / `.danger-button` rules; no component-local colours or sizes. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'sg-button',
  secondary: 'sg-button sg-button-secondary',
  ghost: 'text-button',
  danger: 'danger-button',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant
  readonly icon?: DesktopIconName
  /** Disables the control and marks the pending action for assistive tech. */
  readonly busy?: boolean
  /** Optional busy copy; falls back to children if omitted so callers keep custom labels. */
  readonly busyLabel?: string
}

export function Button({ variant = 'primary', icon, busy = false, busyLabel, className, type = 'button', disabled, children, ...rest }: ButtonProps): ReactNode {
  const locked = disabled === true || busy
  const lockedCls = locked ? ' ds1-solid-disabled' : ''
  return <button type={type} className={`${VARIANT_CLASS[variant]}${lockedCls}${className === undefined ? '' : ` ${className}`}`}
    disabled={locked} aria-disabled={locked || undefined} aria-busy={busy || undefined} {...rest}>
    {icon === undefined ? null : <Icon name={icon} size={16} />}
    {busy && busyLabel !== undefined ? busyLabel : children}
  </button>
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly icon: DesktopIconName
  /** Accessible name; icon-only controls have no visible text. */
  readonly label: string
  readonly tone?: 'default' | 'danger'
}

export function IconButton({ icon, label, tone = 'default', className, type = 'button', ...rest }: IconButtonProps): ReactNode {
  return <button type={type} aria-label={label} title={label}
    className={`icon-button${tone === 'danger' ? ' icon-button-danger' : ''}${className === undefined ? '' : ` ${className}`}`} {...rest}>
    <Icon name={icon} size={18} />
  </button>
}
