import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { Icon, type DesktopIconName } from './icons.js'

/** BR-04 / Wave D1 (ADR-0721): the shared 4-tier button family + danger action and 28/32/36px size tiers. */
export type ButtonVariant = 'primary' | 'secondary' | 'outlined' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'sg-button',
  secondary: 'sg-button sg-button-secondary',
  outlined: 'sg-button sg-button-outlined',
  ghost: 'text-button',
  danger: 'danger-button',
}

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: ' sg-btn-sm',
  md: '',
  lg: ' sg-btn-lg',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant
  readonly size?: ButtonSize
  readonly icon?: DesktopIconName
  /** Disables the control and marks the pending action for assistive tech. */
  readonly busy?: boolean
  /** Optional busy copy; falls back to children if omitted so callers keep custom labels. */
  readonly busyLabel?: string
}

export function Button({ variant = 'primary', size = 'md', icon, busy = false, busyLabel, className, type = 'button', disabled, children, ...rest }: ButtonProps): ReactNode {
  const locked = disabled === true || busy
  const lockedCls = locked ? ' ds1-solid-disabled' : ''
  return <button type={type} className={`${VARIANT_CLASS[variant]}${SIZE_CLASS[size]}${lockedCls}${className === undefined ? '' : ` ${className}`}`}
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
