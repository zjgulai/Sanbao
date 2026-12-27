import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { isImeComposing } from './keyboard-guards.js'
import { PortalFloatingLayer } from './portal-layer.js'

/** Shared keyboard shell for the two sidebar command menus (ADR-0623 D3). It owns focus entry,
 *  roving arrows, Home/End and the Escape/Tab close path; each caller owns its outside-click
 *  predicate and its own restore target. */
export function MenuSurface({ label, className, style, anchorRef, preferredVertical = 'below', preferredHorizontal = 'start', onClose, children }: {
  readonly label: string
  readonly className: string
  readonly style?: CSSProperties
  readonly anchorRef?: RefObject<HTMLElement | null>
  readonly preferredVertical?: 'below' | 'above'
  readonly preferredHorizontal?: 'start' | 'end'
  readonly onClose: () => void
  readonly children: ReactNode
}): ReactNode {
  const root = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const items = (): HTMLElement[] => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])
    items()[0]?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const list = items()
      if (list.length === 0) return
      event.preventDefault()
      const index = list.findIndex(item => item === document.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length
      list[next]?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  if (anchorRef !== undefined) {
    return (
      <PortalFloatingLayer
        anchorRef={anchorRef}
        floatingRef={root}
        open
        role="menu"
        ariaLabel={label}
        className={`sg-menu-surface ${className}`}
        preferredVertical={preferredVertical}
        preferredHorizontal={preferredHorizontal}
        {...(style === undefined ? {} : { style })}
      >
        {children}
      </PortalFloatingLayer>
    )
  }
  return <div ref={root} role="menu" aria-label={label} className={`sg-menu-surface ${className}`}
    style={{ zIndex: 'var(--z-portal, 60)', ...style }}>{children}</div>
}
