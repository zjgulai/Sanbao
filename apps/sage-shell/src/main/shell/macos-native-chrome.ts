/**
 * Loop 18 (ADR-0733): macOS native chrome helpers — application menu, context menu,
 * production DevTools blocking, and multi-display bounds clamping.
 *
 * Kept free of top-level Electron side effects so pure template/bounds helpers stay
 * directly unit-testable in Node while `app-menu.ts`, `window-state.ts`, and `window.ts`
 * delegate to this single home without touching `main/index.ts`.
 */
import { createRequire } from 'node:module'
import type { BrowserWindow, ContextMenuParams, Menu as ElectronMenu, MenuItemConstructorOptions } from 'electron'

const runtimeRequire = createRequire(import.meta.url)

type MenuApi = Pick<typeof ElectronMenu, 'buildFromTemplate' | 'setApplicationMenu'>
type PopupMenuApi = Pick<typeof ElectronMenu, 'buildFromTemplate'>

function resolveMenuApi(override?: PopupMenuApi): MenuApi | null {
  if (override !== undefined) return override as MenuApi
  try {
    const mod = runtimeRequire('electron') as { readonly Menu?: MenuApi }
    return mod?.Menu ?? null
  } catch {
    return null
  }
}

/** Read `electron.app.isPackaged` safely, failing closed (`true`) if `app` is absent in a mock. */
export function readElectronAppIsPackaged(electronModule?: unknown): boolean {
  try {
    const mod = (electronModule ?? runtimeRequire('electron')) as { readonly app?: { readonly isPackaged?: boolean } }
    return mod?.app === undefined ? true : mod.app.isPackaged === true
  } catch {
    return true
  }
}

export const MIN_WINDOW_WIDTH = 800
export const MIN_WINDOW_HEIGHT = 600
const MIN_VISIBLE_OVERLAP_W = 120
const MIN_VISIBLE_OVERLAP_H = 80

export interface WindowGeometryRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface WindowSizeLike {
  readonly width: number
  readonly height: number
}

export interface WindowDisplayLike {
  readonly workArea: WindowGeometryRect
  readonly workAreaSize?: WindowSizeLike
}

export interface MacosApplicationMenuActions {
  readonly openSettings: () => void
  readonly newTask: () => void
  readonly openHelp: () => void
  readonly toggleSidebar?: () => void
  readonly globalSearch?: () => void
  readonly navigateBack?: () => void
  readonly navigateForward?: () => void
  readonly stopGeneration?: () => void
}

export interface MacosContextMenuOptions {
  readonly allowDevTools?: boolean
  readonly onSideChatSelection?: (text: string) => void
  readonly onSaveLongTermMemory?: (text: string) => void
  readonly onInspectElement?: (x: number, y: number) => void
}

export type MacosContextMenuParams = Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'editFlags'> & {
  readonly x?: number
  readonly y?: number
}

const noop = (): void => {}

/** Complete 7-menu Chinese macOS application menu (`Sage / 文件 / 编辑 / 视图 / 会话 / 窗口 / 帮助`). */
export function buildMacosApplicationMenuTemplate(actions: MacosApplicationMenuActions): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Sage',
      submenu: [
        { role: 'about', label: '关于 Sage' },
        { type: 'separator' },
        { label: '设置…', accelerator: 'CmdOrCtrl+,', click: actions.openSettings },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 Sage' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出 Sage' },
      ],
    },
    {
      label: '文件',
      submenu: [
        { label: '新建任务', accelerator: 'CmdOrCtrl+N', click: actions.newTask },
        { type: 'separator' },
        { role: 'close', label: '关闭窗口', accelerator: 'CmdOrCtrl+W' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '切换侧边栏', accelerator: 'CmdOrCtrl+\\', click: actions.toggleSidebar ?? noop },
        { label: '全局搜索', accelerator: 'CmdOrCtrl+K', click: actions.globalSearch ?? noop },
        { type: 'separator' },
        { role: 'zoomIn', label: '放大', accelerator: 'CmdOrCtrl+Plus' },
        { role: 'zoomOut', label: '缩小', accelerator: 'CmdOrCtrl+-' },
        { role: 'resetZoom', label: '实际大小', accelerator: 'CmdOrCtrl+0' },
        { role: 'togglefullscreen', label: '进入全屏' },
      ],
    },
    {
      label: '会话',
      submenu: [
        { label: '上一页', accelerator: 'CmdOrCtrl+[', click: actions.navigateBack ?? noop },
        { label: '下一页', accelerator: 'CmdOrCtrl+]', click: actions.navigateForward ?? noop },
        { type: 'separator' },
        { label: '停止生成', accelerator: 'CmdOrCtrl+.', click: actions.stopGeneration ?? noop },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { type: 'separator' },
        { role: 'front', label: '前置全部窗口' },
      ],
    },
    {
      label: '帮助',
      role: 'help',
      submenu: [
        { label: 'Sage 帮助与诊断', accelerator: 'CmdOrCtrl+Shift+/', click: actions.openHelp },
      ],
    },
  ]
}

/** DevTools/Inspect is strictly forbidden in packaged builds unless SAGE_DEVTOOLS=1. */
export function isMacosDevToolsAllowed(
  isPackaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return !isPackaged && env.SAGE_DEVTOOLS === '1'
}

/** Native Chinese context menu with strict production Inspect suppression. */
export function buildMacosContextMenuTemplate(
  params: MacosContextMenuParams,
  options?: MacosContextMenuOptions,
): MenuItemConstructorOptions[] {
  const hasSelection = params.selectionText.trim() !== ''
  const items: MenuItemConstructorOptions[] = params.isEditable
    ? [
        { role: 'undo', label: '撤销', enabled: params.editFlags.canUndo },
        { role: 'redo', label: '重做', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: '剪切', enabled: params.editFlags.canCut },
        { role: 'copy', label: '复制', enabled: params.editFlags.canCopy },
        { role: 'paste', label: '粘贴', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: '全选', enabled: params.editFlags.canSelectAll },
      ]
    : hasSelection
      ? [
          { role: 'copy', label: '复制' },
          {
            label: '在侧边抽屉追问此段',
            click: () => options?.onSideChatSelection?.(params.selectionText),
          },
          {
            label: '存为长期记忆',
            click: () => options?.onSaveLongTermMemory?.(params.selectionText),
          },
        ]
      : []

  if (options?.allowDevTools === true) {
    if (items.length > 0) items.push({ type: 'separator' })
    items.push({
      label: '检查元素',
      click: () => options.onInspectElement?.(params.x ?? 0, params.y ?? 0),
    })
  }
  return items
}

function replayShortcut(
  window: BrowserWindow | null,
  keyCode: string,
  modifiers: Array<'meta' | 'shift'>,
): void {
  if (window === null || window.isDestroyed()) return
  window.webContents.focus()
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
}

export function dispatchNativeMenuCommand(
  window: BrowserWindow | null,
  command: 'navigate-back' | 'navigate-forward' | 'stop-generation',
): void {
  if (window === null || window.isDestroyed()) return
  const detail = JSON.stringify({ command })
  void window.webContents
    .executeJavaScript(`window.dispatchEvent(new CustomEvent('sage:native-menu-command', { detail: ${detail} }))`)
    .catch(() => {})
}

export function dispatchNativeContextAction(
  window: BrowserWindow | null,
  action: 'side-chat-selection' | 'save-long-term-memory',
  text: string,
): void {
  if (window === null || window.isDestroyed()) return
  const detail = JSON.stringify({ action, text })
  void window.webContents
    .executeJavaScript(`window.dispatchEvent(new CustomEvent('sage:native-context-action', { detail: ${detail} }))`)
    .catch(() => {})
}

export function installMacosApplicationMenu(
  getWindow: () => BrowserWindow | null,
  menuApi?: MenuApi,
): void {
  const menu = resolveMenuApi(menuApi)
  if (menu === null) return
  menu.setApplicationMenu(menu.buildFromTemplate(buildMacosApplicationMenuTemplate({
    openSettings: () => replayShortcut(getWindow(), ',', ['meta']),
    newTask: () => replayShortcut(getWindow(), 'n', ['meta']),
    openHelp: () => replayShortcut(getWindow(), '?', ['meta', 'shift']),
    toggleSidebar: () => replayShortcut(getWindow(), '\\', ['meta']),
    globalSearch: () => replayShortcut(getWindow(), 'k', ['meta']),
    navigateBack: () => dispatchNativeMenuCommand(getWindow(), 'navigate-back'),
    navigateForward: () => dispatchNativeMenuCommand(getWindow(), 'navigate-forward'),
    stopGeneration: () => dispatchNativeMenuCommand(getWindow(), 'stop-generation'),
  })))
}

export function installMacosContextMenu(
  window: BrowserWindow,
  options?: {
    readonly isPackaged?: boolean
    readonly env?: Readonly<Record<string, string | undefined>>
    readonly menuApi?: PopupMenuApi
  },
): void {
  const menu = resolveMenuApi(options?.menuApi)
  if (menu === null) return
  const allowDevTools = isMacosDevToolsAllowed(
    options?.isPackaged ?? readElectronAppIsPackaged(),
    options?.env ?? process.env,
  )
  window.webContents.on('context-menu', (_event, params) => {
    const template = buildMacosContextMenuTemplate(params, {
      allowDevTools,
      onSideChatSelection: (text) => dispatchNativeContextAction(window, 'side-chat-selection', text),
      onSaveLongTermMemory: (text) => dispatchNativeContextAction(window, 'save-long-term-memory', text),
      onInspectElement: (x, y) => {
        if (!window.isDestroyed()) window.webContents.inspectElement(x, y)
      },
    })
    if (template.length === 0) return
    menu.buildFromTemplate(template).popup({ window })
  })
}

function overlapArea(
  a: WindowGeometryRect,
  b: WindowGeometryRect,
): { readonly w: number; readonly h: number; readonly area: number } {
  const left = Math.max(a.x, b.x)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const top = Math.max(a.y, b.y)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  const w = Math.max(0, right - left)
  const h = Math.max(0, bottom - top)
  return { w, h, area: w * h }
}

/** Clamp a window rectangle into a workArea, keeping minimum size and anchoring safely inside. */
export function clampBoundsToWorkArea(
  bounds: WindowGeometryRect,
  area: WindowGeometryRect,
): WindowGeometryRect {
  const safeWidth = Math.max(MIN_WINDOW_WIDTH, Math.round(bounds.width))
  const safeHeight = Math.max(MIN_WINDOW_HEIGHT, Math.round(bounds.height))
  const maxWidth = Math.max(MIN_WINDOW_WIDTH, area.width)
  const maxHeight = Math.max(MIN_WINDOW_HEIGHT, area.height)
  const width = Math.min(safeWidth, maxWidth)
  const height = Math.min(safeHeight, maxHeight)
  const maxX = area.x + Math.max(0, area.width - width)
  const maxY = area.y + Math.max(0, area.height - height)
  return {
    x: Math.min(Math.max(Math.round(bounds.x), area.x), maxX),
    y: Math.min(Math.max(Math.round(bounds.y), area.y), maxY),
    width,
    height,
  }
}

/**
 * Resolve saved window bounds against connected displays.
 * When saved bounds no longer overlap any connected display by at least 120×80 px,
 * clamp the size to the primary display workArea and safely center it on that display.
 */
export function resolveClampedDisplayBounds(
  saved: WindowGeometryRect,
  displays: readonly WindowDisplayLike[],
  matched?: WindowDisplayLike | null,
  primary?: WindowDisplayLike | (() => WindowDisplayLike) | null,
): WindowGeometryRect {
  const safeWidth = Math.max(MIN_WINDOW_WIDTH, Math.round(saved.width))
  const safeHeight = Math.max(MIN_WINDOW_HEIGHT, Math.round(saved.height))
  if (displays.length === 0 && (matched === undefined || matched === null)) {
    return { x: Math.round(saved.x), y: Math.round(saved.y), width: safeWidth, height: safeHeight }
  }

  let chosenWorkArea: WindowGeometryRect | null = null
  let visibleOnSavedDisplay = false

  if (matched !== undefined && matched !== null) {
    const ov = overlapArea(saved, matched.workArea)
    if (ov.w >= MIN_VISIBLE_OVERLAP_W && ov.h >= MIN_VISIBLE_OVERLAP_H) {
      chosenWorkArea = matched.workArea
      visibleOnSavedDisplay = true
    }
  }

  if (!visibleOnSavedDisplay) {
    let bestArea = 0
    for (const display of displays) {
      const ov = overlapArea(saved, display.workArea)
      if (ov.w >= MIN_VISIBLE_OVERLAP_W && ov.h >= MIN_VISIBLE_OVERLAP_H && ov.area > bestArea) {
        bestArea = ov.area
        chosenWorkArea = display.workArea
        visibleOnSavedDisplay = true
      }
    }
  }

  if (!visibleOnSavedDisplay) {
    const fallbackDisplay = typeof primary === 'function' ? primary() : primary
    const area = fallbackDisplay?.workArea ?? displays[0]?.workArea ?? matched!.workArea
    const maxWidth = Math.max(MIN_WINDOW_WIDTH, area.width)
    const maxHeight = Math.max(MIN_WINDOW_HEIGHT, area.height)
    const width = Math.min(safeWidth, maxWidth)
    const height = Math.min(safeHeight, maxHeight)
    return {
      x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
      y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
      width,
      height,
    }
  }

  return clampBoundsToWorkArea(saved, chosenWorkArea!)
}
