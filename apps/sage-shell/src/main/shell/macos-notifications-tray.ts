/**
 * Wave D9.7 (ADR-0734): macOS native high-value deep-link notifications, Dock badge sync,
 * and optional monochrome template menu-bar Tray.
 *
 * Electron is loaded lazily via `createRequire` so pure Node tests can inject fake
 * `Notification`, `Tray`, and `app.dock` without initializing Electron.
 */
import { createRequire } from 'node:module'

const runtimeRequire = createRequire(import.meta.url)

export const D97_LONG_TASK_NOTIFY_THRESHOLD_MS = 20_000

// 16x16 monochrome template PNG for macOS menu-bar Tray.
const TRAY_TEMPLATE_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAJ0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const HIGH_VALUE_EVENT_KINDS = new Set<string>([
  'approval-or-clarification-needed',
  'long-task-completed',
  'automation-threshold-triggered',
])

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/u

export type D97TrayNotificationEventKind =
  | 'approval-or-clarification-needed'
  | 'long-task-completed'
  | 'automation-threshold-triggered'

export interface D97TrayNotificationEvent {
  readonly kind: string
  readonly title: string
  readonly body: string
  readonly matterId?: string | null | undefined
  readonly durationMs?: number | undefined
  readonly nowHHmm?: string | undefined
  readonly quietHoursEnabled?: boolean | undefined
  readonly quietStart?: string | undefined
  readonly quietEnd?: string | undefined
}

export interface D97TrayNotificationInstance {
  on(event: 'click', listener: () => void): unknown
  show(): void
}

export interface D97TrayNotificationConstructor {
  new (options: { readonly title: string; readonly body: string }): D97TrayNotificationInstance
  readonly isSupported?: () => boolean
}

export interface D97TrayWindowLike {
  isDestroyed(): boolean
  isMinimized?: () => boolean
  restore?: () => void
  show?: () => void
  focus(): void
  readonly webContents?: {
    executeJavaScript(code: string): Promise<unknown>
  }
}

export interface D97TrayDispatchDeps {
  readonly notificationCtor?: D97TrayNotificationConstructor | undefined
  readonly getMainWindow?: (() => D97TrayWindowLike | null) | undefined
  readonly onDeepLink?: ((matterId: string) => void) | undefined
  readonly nowHHmm?: string | undefined
}

export interface D97TrayDispatchResult {
  readonly sent: boolean
  readonly suppressedReason?: 'quiet-hours' | 'unsupported-event-kind' | 'short-task-suppressed' | 'electron-unavailable'
}

export interface D97TrayDockApi {
  setBadge(text: string): void
}

export interface D97TrayMenuState {
  readonly runningTaskCount: number
  readonly pendingApprovalCount: number
}

export interface D97TrayMenuActions {
  readonly onNewTask: () => void
  readonly onOpenSage: () => void
  readonly onPauseAllAutomations: () => void
}

export interface D97TrayMenuItem {
  readonly label?: string
  readonly type?: 'separator'
  readonly enabled?: boolean
  readonly accelerator?: string
  readonly click?: () => void
}

export interface D97TrayInstanceLike {
  setToolTip?: (toolTip: string) => void
  setContextMenu(menu: unknown): void
  destroy(): void
}

export interface D97TrayHostApi {
  readonly createTray: (icon: unknown) => D97TrayInstanceLike
  readonly buildContextMenu: (template: readonly D97TrayMenuItem[]) => unknown
  readonly createTemplateIcon?: () => unknown
}

function parseHHmmMinutes(value: string): number | null {
  const m = HHMM_RE.exec(value.trim())
  if (m === null) return null
  return Number.parseInt(m[1]!, 10) * 60 + Number.parseInt(m[2]!, 10)
}

function currentLocalHHmm(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/** Check whether `nowHHmm` falls inside `[quietStart, quietEnd)`, supporting cross-midnight windows. */
export function isWithinQuietHours(nowHHmm: string, quietStart: string, quietEnd: string): boolean {
  const nowMin = parseHHmmMinutes(nowHHmm)
  const startMin = parseHHmmMinutes(quietStart)
  const endMin = parseHHmmMinutes(quietEnd)
  if (nowMin === null || startMin === null || endMin === null || startMin === endMin) return false
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin
  }
  return nowMin >= startMin || nowMin < endMin
}

function resolveNotificationCtor(override?: D97TrayNotificationConstructor): D97TrayNotificationConstructor | null {
  if (override !== undefined) return override
  try {
    const mod = runtimeRequire('electron') as { readonly Notification?: D97TrayNotificationConstructor }
    return mod?.Notification ?? null
  } catch {
    return null
  }
}

/** Dispatch only the 3 high-value macOS native notifications with quiet-hours & >20s guards. */
export function dispatchHighValueMacosNotification(
  event: D97TrayNotificationEvent,
  deps: D97TrayDispatchDeps = {},
): D97TrayDispatchResult {
  if (
    event.quietHoursEnabled !== false
    && typeof event.quietStart === 'string'
    && typeof event.quietEnd === 'string'
    && isWithinQuietHours(event.nowHHmm ?? deps.nowHHmm ?? currentLocalHHmm(), event.quietStart, event.quietEnd)
  ) {
    return { sent: false, suppressedReason: 'quiet-hours' }
  }
  if (!HIGH_VALUE_EVENT_KINDS.has(event.kind)) {
    return { sent: false, suppressedReason: 'unsupported-event-kind' }
  }
  if (event.kind === 'long-task-completed') {
    const duration = typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) ? event.durationMs : 0
    if (duration <= D97_LONG_TASK_NOTIFY_THRESHOLD_MS) {
      return { sent: false, suppressedReason: 'short-task-suppressed' }
    }
  }
  const Ctor = resolveNotificationCtor(deps.notificationCtor)
  if (Ctor === null || (typeof Ctor.isSupported === 'function' && !Ctor.isSupported())) {
    return { sent: false, suppressedReason: 'electron-unavailable' }
  }
  const notification = new Ctor({ title: event.title, body: event.body })
  notification.on('click', () => {
    const win = deps.getMainWindow?.() ?? null
    if (win !== null && !win.isDestroyed()) {
      if (win.isMinimized?.() === true) win.restore?.()
      win.show?.()
      win.focus()
    }
    const matterId = typeof event.matterId === 'string' ? event.matterId.trim() : ''
    if (matterId !== '') {
      deps.onDeepLink?.(matterId)
      if (win !== null && !win.isDestroyed() && win.webContents !== undefined) {
        const detail = JSON.stringify({ matterId })
        void win.webContents
          .executeJavaScript(`window.dispatchEvent(new CustomEvent('sage:navigate-matter', { detail: ${detail} }))`)
          .catch(() => {})
      }
    }
  })
  notification.show()
  return { sent: true }
}

function resolveDockApi(override?: D97TrayDockApi | null): D97TrayDockApi | null {
  if (override !== undefined) return override
  try {
    const mod = runtimeRequire('electron') as { readonly app?: { readonly dock?: D97TrayDockApi } }
    return mod?.app?.dock ?? null
  } catch {
    return null
  }
}

/** Sync macOS Dock badge text to the pending inbox count (cleared when 0). */
export function syncMacosDockBadge(
  pendingInboxCount: number,
  dockApi?: D97TrayDockApi | null,
): { readonly applied: boolean; readonly text: string } {
  const count = Number.isFinite(pendingInboxCount) && pendingInboxCount > 0 ? Math.floor(pendingInboxCount) : 0
  const text = count > 0 ? String(count) : ''
  const dock = resolveDockApi(dockApi)
  if (dock === null || typeof dock.setBadge !== 'function') {
    return { applied: false, text }
  }
  dock.setBadge(text)
  return { applied: true, text }
}

/** Build the compact Chinese macOS menu-bar Tray menu template. */
export function buildMacosTrayMenuTemplate(
  state: D97TrayMenuState,
  actions: D97TrayMenuActions,
): readonly D97TrayMenuItem[] {
  const running = Number.isFinite(state.runningTaskCount) && state.runningTaskCount > 0 ? Math.floor(state.runningTaskCount) : 0
  const pending = Number.isFinite(state.pendingApprovalCount) && state.pendingApprovalCount > 0 ? Math.floor(state.pendingApprovalCount) : 0
  return [
    { label: `进行中任务（${String(running)}）`, enabled: false },
    { label: `待审批事项（${String(pending)}）`, enabled: false },
    { type: 'separator' },
    { label: '新建任务', accelerator: 'CmdOrCtrl+N', click: actions.onNewTask },
    { label: '打开 Sage', click: actions.onOpenSage },
    { label: '暂停全部自动化', click: actions.onPauseAllAutomations },
  ]
}

let activeTray: D97TrayInstanceLike | null = null
let trayEnabledState = false

export function isMacosTrayEnabled(): boolean {
  return trayEnabledState
}

function resolveTrayHostApi(override?: D97TrayHostApi | null): D97TrayHostApi | null {
  if (override !== undefined) return override
  try {
    const mod = runtimeRequire('electron') as {
      readonly Tray?: new (icon: unknown) => D97TrayInstanceLike
      readonly Menu?: { buildFromTemplate(template: readonly D97TrayMenuItem[]): unknown }
      readonly nativeImage?: { createFromDataURL(url: string): { setTemplateImage?: (flag: boolean) => void } }
    }
    if (mod?.Tray === undefined || mod?.Menu === undefined || mod?.nativeImage === undefined) return null
    const { Tray, Menu, nativeImage } = mod
    return {
      createTemplateIcon: () => {
        const icon = nativeImage.createFromDataURL(TRAY_TEMPLATE_ICON_DATA_URL)
        icon.setTemplateImage?.(true)
        return icon
      },
      createTray: (icon) => new Tray(icon),
      buildContextMenu: (template) => Menu.buildFromTemplate(template),
    }
  } catch {
    return null
  }
}

/** Toggle the optional macOS 16x16 template-image menu-bar Tray idempotently. */
export function setMacosTrayEnabled(
  enabled: boolean,
  state: D97TrayMenuState,
  actions: D97TrayMenuActions,
  trayApi?: D97TrayHostApi | null,
): { readonly enabled: boolean; readonly mounted: boolean; readonly menuTemplate: readonly D97TrayMenuItem[] } {
  const menuTemplate = buildMacosTrayMenuTemplate(state, actions)
  if (!enabled) {
    if (activeTray !== null) {
      activeTray.destroy()
      activeTray = null
    }
    trayEnabledState = false
    return { enabled: false, mounted: false, menuTemplate }
  }
  const host = resolveTrayHostApi(trayApi)
  if (host === null) {
    trayEnabledState = true
    return { enabled: true, mounted: false, menuTemplate }
  }
  if (activeTray === null) {
    const icon = host.createTemplateIcon !== undefined ? host.createTemplateIcon() : undefined
    activeTray = host.createTray(icon)
    activeTray.setToolTip?.('Sage')
  }
  activeTray.setContextMenu(host.buildContextMenu(menuTemplate))
  trayEnabledState = true
  return { enabled: true, mounted: true, menuTemplate }
}
