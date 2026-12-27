import { useRef, useState, type ReactNode } from 'react'

import { useAtelierFocusTrap } from '../ui/atelier-a11y-hooks.js'

/**
 * T-W1-02 (ADR-0653 D2 / Stitch 68): the settings directory as a slide-out drawer below 1024px.
 *
 * Above 1024px the 210px column is always visible (`settings-shell` grid), so this wrapper
 * renders its children inline and adds nothing. At or below 1024px the same content becomes a
 * right-docked drawer behind one `设置目录` trigger, matching the 68 board's narrow-window
 * behaviour without duplicating the nav markup.
 *
 * The breakpoint lives in CSS, not in JS: a `matchMedia` listener would add a resize subscription
 * per settings visit and could disagree with the stylesheet during the first paint.
 */
export interface SettingsNavDrawerProps {
  /** The pane label the drawer is currently showing, echoed on the trigger so it reads as state. */
  readonly currentLabel: string
  readonly children: ReactNode
}

export function SettingsNavDrawer({ currentLabel, children }: SettingsNavDrawerProps): ReactNode {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  useAtelierFocusTrap({
    open,
    containerRef: panelRef,
    returnFocusRef: triggerRef,
    allowEscape: true,
    onClose: () => setOpen(false),
  })

  return (
    <div className="settings-nav-slot" data-drawer-open={open ? 'true' : undefined}>
      <button
        ref={triggerRef}
        type="button"
        className="settings-nav-trigger"
        aria-label={`设置目录：当前 ${currentLabel}`}
        title={`切换设置分类（当前：${currentLabel}）`}
        aria-expanded={open}
        aria-controls="settings-nav-panel"
        onClick={() => setOpen(true)}
      >
        <span className="sg-sr-only">设置目录 · </span>
        <span className="settings-nav-trigger-current">{`${currentLabel} ▾`}</span>
      </button>
      {open
        ? <div className="settings-nav-scrim" aria-hidden="true" onClick={() => setOpen(false)} />
        : null}
      <div
        id="settings-nav-panel"
        ref={panelRef}
        className="settings-nav-panel"
        data-drawer={open ? 'open' : 'closed'}
        tabIndex={open ? -1 : undefined}
        onClick={(event) => {
          if (!open || !(event.target instanceof Element)) return
          if (event.target.closest('.settings-nav button') !== null) {
            setOpen(false)
          }
        }}
        {...(open ? { role: 'dialog', 'aria-modal': true, 'aria-label': '设置目录' } : {})}
      >
        {open
          ? <button type="button" className="settings-nav-close text-button" aria-label="关闭设置目录" title="关闭设置目录"
              onClick={() => { setOpen(false) }}>关闭</button>
          : null}
        {children}
      </div>
    </div>
  )
}
