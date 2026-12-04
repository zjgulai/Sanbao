/** E2E-13: editable-target and IME composition guards for single-key shortcuts (`E`, `#`). */

export function isEditableKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function shouldIgnoreRowShortcut(event: {
  readonly target: EventTarget | null
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly keyCode?: number
  readonly nativeEvent?: { readonly isComposing?: boolean }
}): boolean {
  if (isEditableKeyTarget(event.target)) return true
  if (event.metaKey || event.ctrlKey || event.altKey) return true
  if (event.nativeEvent?.isComposing === true || event.keyCode === 229) return true
  return false
}
