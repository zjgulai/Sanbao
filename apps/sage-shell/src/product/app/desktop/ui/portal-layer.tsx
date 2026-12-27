import { useLayoutEffect, useRef, useState, type AriaRole, type CSSProperties, type MouseEventHandler, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const VIEWPORT_EDGE_MARGIN = 12

export interface PortalFloatingLayerProps {
  readonly anchorRef: RefObject<HTMLElement | null>
  readonly open: boolean
  readonly preferredVertical?: 'below' | 'above'
  readonly preferredHorizontal?: 'start' | 'end'
  readonly gap?: number
  readonly floatingRef?: RefObject<HTMLDivElement | null>
  readonly className?: string
  readonly id?: string
  readonly role?: AriaRole
  readonly ariaLabel?: string
  readonly style?: CSSProperties
  readonly onMouseEnter?: MouseEventHandler<HTMLDivElement>
  readonly onMouseLeave?: MouseEventHandler<HTMLDivElement>
  readonly children: ReactNode
}

interface FloatingPosition {
  readonly top: number
  readonly left: number
  readonly flippedY: boolean
  readonly flippedX: boolean
}

function measurePosition(
  anchor: HTMLElement,
  floating: HTMLElement,
  preferredVertical: 'below' | 'above',
  preferredHorizontal: 'start' | 'end',
  gap: number,
): FloatingPosition {
  const anchorRect = anchor.getBoundingClientRect()
  const popRect = floating.getBoundingClientRect()
  const popWidth = popRect.width
  const popHeight = popRect.height
  const viewportWidth = window.innerWidth || 0
  const viewportHeight = window.innerHeight || 0

  let top: number
  let flippedY = false
  if (preferredVertical === 'below') {
    const candidate = anchorRect.bottom + gap
    if (viewportHeight > 0 && candidate + popHeight > viewportHeight - VIEWPORT_EDGE_MARGIN) {
      top = Math.max(VIEWPORT_EDGE_MARGIN, anchorRect.top - gap - popHeight)
      flippedY = true
    } else {
      top = Math.max(VIEWPORT_EDGE_MARGIN, candidate)
    }
  } else {
    const candidate = anchorRect.top - gap - popHeight
    if (candidate < VIEWPORT_EDGE_MARGIN) {
      const belowCandidate = anchorRect.bottom + gap
      top = viewportHeight > 0
        ? Math.max(VIEWPORT_EDGE_MARGIN, Math.min(belowCandidate, viewportHeight - VIEWPORT_EDGE_MARGIN - popHeight))
        : Math.max(VIEWPORT_EDGE_MARGIN, belowCandidate)
      flippedY = true
    } else {
      top = candidate
    }
  }

  let left = preferredHorizontal === 'end' ? anchorRect.right - popWidth : anchorRect.left
  let flippedX = false
  if (viewportWidth > 0 && left + popWidth > viewportWidth - VIEWPORT_EDGE_MARGIN) {
    left = Math.max(VIEWPORT_EDGE_MARGIN, viewportWidth - VIEWPORT_EDGE_MARGIN - popWidth)
    flippedX = true
  }
  if (left < VIEWPORT_EDGE_MARGIN) {
    left = VIEWPORT_EDGE_MARGIN
  }

  return { top, left, flippedY, flippedX }
}

/** Wave D5 (ADR-0725): Root portal floating layer with <12px viewport-edge auto-flip.
 *  Mounts into `.sage-desktop` via `createPortal` in live shells, and falls back to inline rendering
 *  inside detached unit-test roots that lack a `.sage-desktop` ancestor. */
export function PortalFloatingLayer({
  anchorRef,
  open,
  preferredVertical = 'below',
  preferredHorizontal = 'start',
  gap = 6,
  floatingRef,
  className,
  id,
  role,
  ariaLabel,
  style,
  onMouseEnter,
  onMouseLeave,
  children,
}: PortalFloatingLayerProps): ReactNode {
  const internalRef = useRef<HTMLDivElement>(null)
  const resolvedRef = floatingRef ?? internalRef
  const [pos, setPos] = useState<FloatingPosition>({ top: VIEWPORT_EDGE_MARGIN, left: VIEWPORT_EDGE_MARGIN, flippedY: false, flippedX: false })

  useLayoutEffect(() => {
    if (!open) return undefined
    const update = (): void => {
      const anchor = anchorRef.current
      const floating = resolvedRef.current
      if (anchor === null || floating === null) return
      const next = measurePosition(anchor, floating, preferredVertical, preferredHorizontal, gap)
      setPos((prev) => (
        prev.top === next.top && prev.left === next.left && prev.flippedY === next.flippedY && prev.flippedX === next.flippedX
          ? prev
          : next
      ))
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchorRef, gap, open, preferredHorizontal, preferredVertical, resolvedRef])

  if (!open) return null

  const portalRoot = typeof document === 'undefined' ? null : (anchorRef.current?.closest('.sage-desktop') ?? null)
  const classes = className === undefined ? 'sg-portal-layer' : `sg-portal-layer ${className}`
  const mergedStyle: CSSProperties = {
    position: 'fixed',
    top: `${String(pos.top)}px`,
    left: `${String(pos.left)}px`,
    bottom: 'auto',
    right: 'auto',
    transform: 'none',
    zIndex: 'var(--z-portal, 60)',
    ...style,
  }
  const node = (
    <div
      ref={resolvedRef}
      id={id}
      role={role}
      aria-label={ariaLabel}
      className={classes}
      data-portal-mounted={portalRoot === null ? 'inline' : 'portal'}
      data-flipped-y={pos.flippedY ? 'true' : undefined}
      data-flipped-x={pos.flippedX ? 'true' : undefined}
      style={mergedStyle}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </div>
  )
  return portalRoot === null ? node : createPortal(node, portalRoot)
}
