/**
 * Sage 应用菜单（ADR-0451 / Loop 18 ADR-0733）。
 *
 * 实际模板与安装逻辑统一委托给 `macos-native-chrome.ts`，保留原有导出名以兼容既有调用与单测。
 */
import type { BrowserWindow, ContextMenuParams, MenuItemConstructorOptions } from 'electron'
import {
  buildMacosApplicationMenuTemplate,
  buildMacosContextMenuTemplate,
  installMacosApplicationMenu,
  installMacosContextMenu,
  type MacosApplicationMenuActions,
} from './macos-native-chrome.js'

export interface SageMenuActions extends MacosApplicationMenuActions {
  readonly openSettings: () => void
  readonly newTask: () => void
  readonly openHelp: () => void
}

/** 纯数据模板，供单测与 Menu.buildFromTemplate 共用。 */
export function sageMenuTemplate(actions: SageMenuActions): MenuItemConstructorOptions[] {
  return buildMacosApplicationMenuTemplate(actions)
}

export function installSageApplicationMenu(getWindow: () => BrowserWindow | null): void {
  installMacosApplicationMenu(getWindow)
}

/** Native Chinese right-click context menu delegating to `macos-native-chrome.ts`. */
export function editContextMenuTemplate(
  params: Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'editFlags'>,
): MenuItemConstructorOptions[] {
  return buildMacosContextMenuTemplate(params, { allowDevTools: false })
}

export function installEditContextMenu(window: BrowserWindow): void {
  installMacosContextMenu(window)
}
