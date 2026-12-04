/**
 * Sage 应用菜单（ADR-0451）。
 *
 * 桌面审计 F-006：主进程此前从未设置应用菜单，macOS 显示 Electron 默认英文菜单，没有「帮助」，
 * 也没有可发现的全屏入口。这里给出中文菜单；需要进入渲染层页面的项（设置、新任务、帮助与诊断）
 * 不新增 IPC 面，而是向焦点窗口回放渲染层已经处理的全局快捷键（page.tsx onGlobalKey）。
 */
import { Menu, type BrowserWindow, type ContextMenuParams, type MenuItemConstructorOptions } from 'electron'

export interface SageMenuActions {
  readonly openSettings: () => void
  readonly newTask: () => void
  readonly openHelp: () => void
}

/** 纯数据模板，供单测与 Menu.buildFromTemplate 共用。 */
export function sageMenuTemplate(actions: SageMenuActions): MenuItemConstructorOptions[] {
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
        { label: '新任务', accelerator: 'CmdOrCtrl+N', click: actions.newTask },
        { type: 'separator' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '显示',
      submenu: [
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '进入全屏' },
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

/** 向焦点窗口回放一次渲染层全局快捷键；渲染层 page.tsx 已经为这些键定义了行为。 */
function replayShortcut(window: BrowserWindow | null, keyCode: string, modifiers: Array<'meta' | 'shift'>): void {
  if (window === null || window.isDestroyed()) return
  window.webContents.focus()
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
}

export function installSageApplicationMenu(getWindow: () => BrowserWindow | null): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(sageMenuTemplate({
    openSettings: () => replayShortcut(getWindow(), ',', ['meta']),
    newTask: () => replayShortcut(getWindow(), 'n', ['meta']),
    openHelp: () => replayShortcut(getWindow(), '?', ['meta', 'shift']),
  })))
}

/** F-005 (2026-11-10 audit): right-click produced nothing anywhere. macOS convention is at least the edit menu on
 *  text fields and 拷贝 on a selection; content-specific menus (messages, matters) are a separate plan item. */
export function editContextMenuTemplate(params: Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'editFlags'>): MenuItemConstructorOptions[] {
  const hasSelection = params.selectionText.trim() !== ''
  if (params.isEditable) {
    return [
      { role: 'undo', label: '撤销', enabled: params.editFlags.canUndo },
      { role: 'redo', label: '重做', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', label: '剪切', enabled: params.editFlags.canCut },
      { role: 'copy', label: '拷贝', enabled: params.editFlags.canCopy },
      { role: 'paste', label: '粘贴', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', label: '全选', enabled: params.editFlags.canSelectAll },
    ]
  }
  return hasSelection ? [{ role: 'copy', label: '拷贝' }] : []
}

export function installEditContextMenu(window: BrowserWindow): void {
  window.webContents.on('context-menu', (_event, params) => {
    const template = editContextMenuTemplate(params)
    if (template.length === 0) return
    Menu.buildFromTemplate(template).popup({ window })
  })
}
