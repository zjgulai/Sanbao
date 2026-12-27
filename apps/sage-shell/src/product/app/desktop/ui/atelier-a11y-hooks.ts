import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'

import { isImeComposing } from './keyboard-guards.js'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/** Shared overlay stack so nested traps only let the topmost surface handle Tab/Escape. */
const activeTrapStack: object[] = []

function isVisibleFocusable(el: HTMLElement, containerHasLayout: boolean): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[hidden], [inert]') !== null) return false
  if (el.style.display === 'none' || el.style.visibility === 'hidden') return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  if (containerHasLayout && el.getClientRects().length === 0) return false
  return true
}

function listFocusable(container: HTMLElement): HTMLElement[] {
  const containerHasLayout = container.getClientRects().length > 0
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => isVisibleFocusable(el, containerHasLayout))
}

function focusElementIfConnected(target: HTMLElement | null): void {
  if (target !== null && target.isConnected && target !== document.body && target !== document.documentElement) {
    target.focus()
  }
}

export interface UseAtelierFocusTrapOptions {
  readonly open: boolean
  readonly containerRef: RefObject<HTMLElement | null>
  readonly onClose?: (() => void) | undefined
  readonly returnFocusRef?: RefObject<HTMLElement | null> | undefined
  readonly allowEscape?: boolean | undefined
  readonly initialFocusRef?: RefObject<HTMLElement | null> | undefined
  readonly initialFocusSelector?: string | undefined
  readonly restoreFocus?: boolean | undefined
  readonly shouldRestoreFocus?: (() => boolean) | undefined
  readonly interceptTab?: ((event: KeyboardEvent) => boolean) | undefined
}

/**
 * Wave D8 (ADR-0728): shared focus trap for z-40 edge drawers, z-50 modals, and z-80 lockscreen.
 * - Traps Tab/Shift+Tab inside `containerRef.current` (pulls drifted focus back inside).
 * - When `allowEscape` is true, Escape closes and restores focus to `returnFocusRef ?? opener`.
 * - When `allowEscape` is false (e.g. 69b WorkspaceLockModal), Escape is blocked in capture phase.
 */
export function useAtelierFocusTrap({
  open,
  containerRef,
  onClose,
  returnFocusRef,
  allowEscape = true,
  initialFocusRef,
  initialFocusSelector,
  restoreFocus = true,
  shouldRestoreFocus,
  interceptTab,
}: UseAtelierFocusTrapOptions): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const returnRef = useRef(returnFocusRef)
  returnRef.current = returnFocusRef
  const allowEscapeRef = useRef(allowEscape)
  allowEscapeRef.current = allowEscape
  const restoreRef = useRef(restoreFocus)
  restoreRef.current = restoreFocus
  const shouldRestoreRef = useRef(shouldRestoreFocus)
  shouldRestoreRef.current = shouldRestoreFocus
  const interceptTabRef = useRef(interceptTab)
  interceptTabRef.current = interceptTab
  const initialRef = useRef(initialFocusRef)
  initialRef.current = initialFocusRef
  const initialSelectorRef = useRef(initialFocusSelector)
  initialSelectorRef.current = initialFocusSelector

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const box = containerRef.current
    const token = {}
    activeTrapStack.push(token)

    const activeAtOpen = document.activeElement
    const opener = activeAtOpen instanceof HTMLElement
      && activeAtOpen !== document.body
      && activeAtOpen !== document.documentElement
      && !(box?.contains(activeAtOpen) ?? false)
      ? activeAtOpen
      : null

    const entryTarget = initialRef.current?.current
      ?? (initialSelectorRef.current !== undefined ? box?.querySelector<HTMLElement>(initialSelectorRef.current) ?? null : null)
      ?? (box === null ? null : listFocusable(box)[0] ?? box)
    entryTarget?.focus()

    const restoreFocusTarget = (): void => {
      if (!restoreRef.current) return
      if (shouldRestoreRef.current !== undefined && !shouldRestoreRef.current()) return
      const preferred = returnRef.current?.current ?? null
      const fallback = preferred !== null && preferred.isConnected ? preferred : opener
      focusElementIfConnected(fallback)
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          const cur = document.activeElement
          if (cur === null || cur === document.body || cur === document.documentElement) {
            focusElementIfConnected(fallback)
          }
        })
      }
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (activeTrapStack[activeTrapStack.length - 1] !== token) return
      const currentBox = containerRef.current
      if (currentBox === null) return

      if (event.key === 'Escape') {
        if (!allowEscapeRef.current) {
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          return
        }
        if (event.defaultPrevented || isImeComposing(event)) return
        if (onCloseRef.current === undefined) return
        // Do not intercept Escape when a nested external Modal (e.g. ConfirmDialog) holds focus.
        const targetEl = event.target instanceof Node ? event.target : document.activeElement
        if (targetEl instanceof Element) {
          const modalAncestor = targetEl.closest('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')
          if (modalAncestor !== null && modalAncestor !== currentBox && currentBox.contains(modalAncestor)) return
          if (modalAncestor !== null && modalAncestor !== currentBox && !modalAncestor.contains(currentBox)) return
        }
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        restoreFocusTarget()
        return
      }

      if (event.key !== 'Tab') return
      const active = document.activeElement
      if (active instanceof Element) {
        const externalModal = active.closest('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')
        if (externalModal !== null && externalModal !== currentBox && !externalModal.contains(currentBox)) return
      }
      if (interceptTabRef.current?.(event) === true) return

      const items = listFocusable(currentBox)
      if (items.length === 0) {
        event.preventDefault()
        currentBox.focus()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      if (!currentBox.contains(active)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && (active === first || active === currentBox)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      const at = activeTrapStack.indexOf(token)
      if (at !== -1) activeTrapStack.splice(at, 1)
      restoreFocusTarget()
    }
  }, [open, containerRef])
}

export type RovingOrientation = 'horizontal' | 'vertical' | 'both'

/**
 * Shared roving-tabindex keyboard handler for SegmentedControl and ChoiceChips.
 * Supports ArrowRight/ArrowDown (+1), ArrowLeft/ArrowUp (-1), Home (0), and End (length - 1).
 */
export function handleRovingKeyDown(
  event: Pick<KeyboardEvent | ReactKeyboardEvent, 'key' | 'preventDefault'>,
  index: number,
  itemsLength: number,
  onSelectIndex: (nextIndex: number) => void,
  orientation: RovingOrientation = 'both',
): boolean {
  if (itemsLength <= 0) return false
  const allowH = orientation === 'horizontal' || orientation === 'both'
  const allowV = orientation === 'vertical' || orientation === 'both'
  let nextIndex: number | null = null
  if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = itemsLength - 1
  } else if ((allowH && event.key === 'ArrowRight') || (allowV && event.key === 'ArrowDown')) {
    nextIndex = (index + 1 + itemsLength) % itemsLength
  } else if ((allowH && event.key === 'ArrowLeft') || (allowV && event.key === 'ArrowUp')) {
    nextIndex = (index - 1 + itemsLength) % itemsLength
  }
  if (nextIndex === null) return false
  event.preventDefault()
  onSelectIndex(nextIndex)
  return true
}
