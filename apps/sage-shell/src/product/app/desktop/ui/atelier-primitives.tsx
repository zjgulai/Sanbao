import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { Icon } from './icons.js'
import { PortalFloatingLayer } from './portal-layer.js'

export type StatusDotTone = 'success' | 'warning' | 'danger' | 'neutral'

export interface StatusDotProps {
  readonly tone?: StatusDotTone
  readonly label?: ReactNode
  readonly className?: string
}

/** Wave D1 (ADR-0721): quiet 6px status dot + optional inline copy, zero pill noise. */
export function StatusDot({ tone = 'neutral', label, className }: StatusDotProps): ReactNode {
  return (
    <span className={className === undefined ? 'sg-status-dot' : `sg-status-dot ${className}`} data-tone={tone}>
      <span className="sg-status-dot-mark" aria-hidden="true" />
      {label === undefined ? null : <span className="sg-status-dot-label">{label}</span>}
    </span>
  )
}

export interface InfoPopoverProps {
  readonly content: ReactNode
  readonly label?: string
  readonly className?: string
}

/** Wave D1 (ADR-0721): 16px warm-gray (i) trigger opening an S4 popover on hover or click, closing on Esc or outside pointer. */
export function InfoPopover({ content, label = '查看规则说明', className }: InfoPopoverProps): ReactNode {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const open = hovered || pinned
  const tooltipId = useId()
  const wrapRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const floatingRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      setPinned(false)
      setHovered(false)
      triggerRef.current?.focus()
    }
    const onOutside = (event: Event): void => {
      if (!(event.target instanceof Node)) return
      if (!wrapRef.current?.contains(event.target) && !floatingRef.current?.contains(event.target)) {
        setPinned(false)
        setHovered(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('click', onOutside)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('click', onOutside)
    }
  }, [open])

  return (
    <span
      ref={wrapRef}
      className={className === undefined ? 'sg-info-popover-wrap' : `sg-info-popover-wrap ${className}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        ref={triggerRef}
        type="button"
        className="sg-info-popover-trigger"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          if (pinned) {
            setPinned(false)
            setHovered(false)
          } else {
            setPinned(true)
          }
        }}
      >
        <Icon name="info" size={14} />
      </button>
      <PortalFloatingLayer
        anchorRef={triggerRef}
        floatingRef={floatingRef}
        open={open}
        id={tooltipId}
        role="tooltip"
        className="sg-info-popover"
        preferredVertical="below"
        preferredHorizontal="start"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {content}
      </PortalFloatingLayer>
    </span>
  )
}

export interface AtelierSkeletonProps {
  readonly className?: string
}

/** Wave D1 (ADR-0721): pure warm-stone breathing placeholder (zero gradient). */
export function AtelierSkeleton({ className }: AtelierSkeletonProps): ReactNode {
  return <span className={className === undefined ? 'sg-atelier-skeleton' : `sg-atelier-skeleton ${className}`} aria-hidden="true" />
}

export interface ThinkingDotProps {
  readonly className?: string
}

/** Wave D1 (ADR-0721): 6px terracotta breathing micro-dot for active AI thinking states. */
export function ThinkingDot({ className }: ThinkingDotProps): ReactNode {
  return <span className={className === undefined ? 'sg-thinking-dot' : `sg-thinking-dot ${className}`} aria-hidden="true" />
}
