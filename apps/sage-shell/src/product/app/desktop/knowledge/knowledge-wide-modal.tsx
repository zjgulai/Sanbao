/**
 * Wave M5 (Stitch 2.7 `39b`): Shared 640px wide, 14px radius accessible modal shell for external
 * knowledge-base creation and range editing. Reuses `.sg-dialog-backdrop` / `.sg-dialog` visual
 * tokens without modifying forbidden shared stylesheets, while keeping focus entry, focus trap,
 * IME-safe Escape handling, and focus restoration.
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

import { isImeComposing } from '../ui/keyboard-guards.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const MODAL_STACK: object[] = []

const WIDE_MODAL_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  width: 'min(640px, calc(100vw - 48px))',
  maxWidth: 640,
  borderRadius: 14,
  padding: 0,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
  maxHeight: 'calc(100dvh - 48px)',
}

const WIDE_MODAL_BODY_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 'var(--sage-density-card-padding)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
}

export function WideKnowledgeModal({
  label,
  initialFocus,
  closeOnEsc = true,
  closeOnBackdrop = false,
  onClose,
  children,
}: {
  readonly label: string
  readonly initialFocus?: string
  readonly closeOnEsc?: boolean
  readonly closeOnBackdrop?: boolean
  readonly onClose: () => void
  readonly children: ReactNode
}): ReactNode {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const escRef = useRef(closeOnEsc)
  escRef.current = closeOnEsc

  useEffect(() => {
    const box = boxRef.current
    const token = {}
    MODAL_STACK.push(token)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusables = (): HTMLElement[] => box === null ? [] : Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
    const initial = (initialFocus === undefined ? undefined : box?.querySelector<HTMLElement>(initialFocus))
      ?? focusables()[0]
      ?? box
    initial?.focus()

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (isImeComposing(event)) return
        if (escRef.current && MODAL_STACK[MODAL_STACK.length - 1] === token) {
          event.preventDefault()
          closeRef.current()
        }
        return
      }
      if (event.key !== 'Tab' || box === null) return
      const items = focusables()
      if (items.length === 0) { event.preventDefault(); box.focus(); return }
      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      if (!box.contains(active)) { event.preventDefault(); first.focus(); return }
      if (event.shiftKey && (active === first || active === box)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const at = MODAL_STACK.indexOf(token)
      if (at !== -1) MODAL_STACK.splice(at, 1)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [initialFocus])

  return <div className="sg-dialog-backdrop settings-modal-backdrop" onClick={(event) => {
    if (closeOnBackdrop && event.target === event.currentTarget) onClose()
  }}>
    <div ref={boxRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label={label}
      className="sg-dialog knowledge-dialog" data-modal-size="640" style={WIDE_MODAL_STYLE}>
      <div data-modal-body="true" style={WIDE_MODAL_BODY_STYLE}>
        {children}
      </div>
    </div>
  </div>
}
