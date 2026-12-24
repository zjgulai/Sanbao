import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button } from './button.js'
import { isImeComposing } from './keyboard-guards.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Nested dialogs share one Esc key; only the topmost one closes. */
const stack: object[] = []

export interface ModalProps {
  /** Esc and backdrop dismissal. Omit for a dialog that is left only through its own actions. */
  readonly onClose?: () => void
  readonly closeOnBackdrop?: boolean
  readonly closeOnEsc?: boolean
  readonly role?: 'dialog' | 'alertdialog'
  readonly label?: string
  readonly labelledBy?: string
  readonly className?: string
  readonly backdropClassName?: string
  /** Selector for the element focused on open; defaults to an autoFocus child, then the first focusable element. */
  readonly initialFocus?: string
  /** Restore focus to the opener on unmount; false when the closer owns the next focus target. */
  readonly restoreFocus?: boolean
  readonly children: ReactNode
}

/** BR-04: one modal shell over the existing `.sg-dialog-backdrop` / `.sg-dialog` rules.
 *  It owns focus entry, focus restore, Esc and a Tab loop; visuals stay in those classes. */
export function Modal({ onClose, closeOnBackdrop = true, closeOnEsc = true, role = 'dialog', label, labelledBy, className, backdropClassName, initialFocus, restoreFocus = true, children }: ModalProps): ReactNode {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const escRef = useRef(closeOnEsc)
  escRef.current = closeOnEsc

  useEffect(() => {
    const box = boxRef.current
    const token = {}
    stack.push(token)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusables = (): HTMLElement[] => box === null ? [] : Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
    const initial = (initialFocus === undefined ? undefined : box?.querySelector<HTMLElement>(initialFocus))
      ?? box?.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      ?? focusables()[0]
      ?? box
    initial?.focus()

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || isImeComposing(event)) return
        if (escRef.current && stack[stack.length - 1] === token) {
          event.preventDefault()
          event.stopPropagation()
          closeRef.current?.()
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
      const at = stack.indexOf(token)
      if (at !== -1) stack.splice(at, 1)
      if (opener?.isConnected === true && restoreFocus) opener.focus()
    }
  }, [initialFocus, restoreFocus])

  return <div className={`sg-dialog-backdrop${backdropClassName === undefined ? '' : ` ${backdropClassName}`}`} onClick={(event) => {
    if (closeOnBackdrop && event.target === event.currentTarget) onClose?.()
  }}>
    <div ref={boxRef} role={role} aria-modal="true" tabIndex={-1}
      {...(label === undefined ? {} : { 'aria-label': label })}
      {...(labelledBy === undefined ? {} : { 'aria-labelledby': labelledBy })}
      className={`sg-dialog${className === undefined ? '' : ` ${className}`}`}>{children}</div>
  </div>
}

export interface ConfirmDialogProps {
  readonly title: string
  readonly message?: string
  readonly confirmLabel: string
  readonly cancelLabel: string
  readonly onConfirm: () => void
  readonly onCancel: () => void
  /** `danger` starts focus on cancel and ignores backdrop clicks. */
  readonly variant?: 'standard' | 'danger'
  readonly busy?: boolean
  readonly className?: string
  readonly backdropClassName?: string
}

/** BR-04: the one confirmation shell. Callers supply the consequence copy; this component
 *  owns the danger focus rule and the shared action row. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, variant = 'standard', busy = false, className, backdropClassName }: ConfirmDialogProps): ReactNode {
  const titleId = useId()
  return <Modal role="alertdialog" labelledBy={titleId} className={`sg-confirm-dialog${className === undefined ? '' : ` ${className}`}`}
    {...(backdropClassName === undefined ? {} : { backdropClassName })}
    initialFocus={variant === 'danger' ? '[data-role="cancel"]' : '[data-role="confirm"]'}
    closeOnBackdrop={variant !== 'danger'} onClose={onCancel}>
    <h2 id={titleId}>{title}</h2>
    {message === undefined ? null : <p className="sg-dialog-message">{message}</p>}
    <div className="sg-dialog-actions">
      <Button data-role="cancel" variant="ghost" aria-label={cancelLabel} onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
      <Button data-role="confirm" variant={variant === 'danger' ? 'danger' : 'primary'} aria-label={confirmLabel} onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
    </div>
  </Modal>
}
