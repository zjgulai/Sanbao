import { useEffect, type RefObject } from 'react'

import type { Page } from '../desktop-home-content.js'
import { handleShortcutKey } from '../settings/settings-observed.js'
import type { SettingsController } from '../settings/settings-controller.js'
import type { SettingsPane } from '../settings/settings-view.js'
import type { DesktopShellGate } from '../page.js'

export interface DesktopGlobalShortcutsOptions {
  readonly settingsController: SettingsController
  readonly shellGateRef: RefObject<DesktopShellGate>
  readonly sessionRailShortcutRef: RefObject<boolean>
  readonly setPage: (page: Page) => void
  readonly setComposeNew: (value: boolean) => void
  readonly setSearchOpen: (value: boolean) => void
  readonly setSettingsInitialPane: (pane: SettingsPane) => void
  readonly setOpenRailOrchestrationTick: (updater: (prev: number) => number) => void
  readonly onNavigateBack?: () => void
  readonly onNavigateForward?: () => void
  readonly onStopGeneration?: () => void
}

export function useDesktopGlobalShortcuts({
  settingsController,
  shellGateRef,
  sessionRailShortcutRef,
  setPage,
  setComposeNew,
  setSearchOpen,
  setSettingsInitialPane,
  setOpenRailOrchestrationTick,
  onNavigateBack,
  onNavigateForward,
  onStopGeneration,
}: DesktopGlobalShortcutsOptions): void {
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => target instanceof HTMLElement
      && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
    let gPressedAt = 0
    const onGlobalKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.isComposing || ev.repeat) return
      const snap = settingsController.snapshot()
      const customBindings = snap.read.kind === 'read' ? snap.read.value.shortcuts.bindings : []
      if (customBindings.length > 0 && handleShortcutKey(ev, customBindings, {
        openSettings: () => { setSettingsInitialPane('appearance'); setPage('账号与设置') },
        openShortcuts: () => { setSettingsInitialPane('shortcuts'); setPage('账号与设置') },
        newTask: () => { setComposeNew(true); setPage('新任务') },
        search: () => setSearchOpen(true),
        toggleLeftRail: () => document.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"], [aria-label="收起侧栏"]')?.click(),
        toggleOrchestration: () => { if (sessionRailShortcutRef.current) setOpenRailOrchestrationTick((n) => n + 1); else setPage('编排视图') },
      })) return
      const meta = ev.metaKey || ev.ctrlKey
      if (!meta && !ev.altKey) {
        if (isEditable(ev.target)) { gPressedAt = 0; return }
        const key = ev.key.toLowerCase()
        if (key === 'i' && gPressedAt !== 0 && Date.now() - gPressedAt <= 500) {
          ev.preventDefault()
          gPressedAt = 0
          setPage('收件')
          return
        }
        gPressedAt = key === 'g' ? Date.now() : 0
        return
      }
      if (!meta) return
      if (ev.shiftKey && ev.key.toLowerCase() === 't') {
        ev.preventDefault()
        setPage('全部任务')
      } else if (ev.shiftKey && ev.key.toLowerCase() === 'g') {
        ev.preventDefault()
        if (sessionRailShortcutRef.current) setOpenRailOrchestrationTick((n) => n + 1); else setPage('编排视图')
      } else if (ev.shiftKey && (ev.key === '?' || ev.key === '/')) {
        ev.preventDefault()
        setSettingsInitialPane('diagnostics')
        setPage('账号与设置')
      } else if (ev.key === '2' && !ev.shiftKey && !ev.altKey) {
        if (shellGateRef.current !== 'shell') return
        ev.preventDefault()
        setPage('收件')
      } else if (ev.key === '/') {
        ev.preventDefault()
        setSettingsInitialPane('shortcuts')
        setPage('账号与设置')
      } else if (ev.key.toLowerCase() === 'k') {
        if (shellGateRef.current !== 'shell') return
        ev.preventDefault()
        setSearchOpen(true)
      } else if (ev.key === ',') {
        ev.preventDefault()
        setSettingsInitialPane('appearance')
        setPage('账号与设置')
      } else if (ev.key.toLowerCase() === 'n') {
        ev.preventDefault()
        setComposeNew(true); setPage('新任务')
      } else if (ev.key === '\\') {
        ev.preventDefault()
        if (window.innerWidth >= 860) {
          document.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"], [aria-label="收起侧栏"]')?.click()
        }
      } else if (ev.key === '[' && !ev.shiftKey && !ev.altKey && onNavigateBack !== undefined) {
        ev.preventDefault()
        onNavigateBack()
      } else if (ev.key === ']' && !ev.shiftKey && !ev.altKey && onNavigateForward !== undefined) {
        ev.preventDefault()
        onNavigateForward()
      } else if (ev.key === '.' && !ev.shiftKey && !ev.altKey && onStopGeneration !== undefined) {
        ev.preventDefault()
        onStopGeneration()
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [settingsController, shellGateRef, sessionRailShortcutRef, setPage, setComposeNew, setSearchOpen, setSettingsInitialPane, setOpenRailOrchestrationTick, onNavigateBack, onNavigateForward, onStopGeneration])
}
