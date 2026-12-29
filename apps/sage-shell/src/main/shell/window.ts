/**
 * Production window factory for the privileged Sage renderer.
 *
 * Every privileged window is created here so the frame-prohibition invariant (ADR-0178)
 * cannot be bypassed by constructing a BrowserWindow elsewhere: explicit secure
 * webPreferences, a denied window-open surface, and the main-owned frame policy attached
 * before any navigation can happen.
 */

import * as electron from 'electron'
import type { BrowserWindow, WebContents } from 'electron'
const { BrowserWindow: ElectronBrowserWindow, Menu, nativeTheme } = electron
import { FramePolicy } from './frame-policy.js'
import { sageWindowBackgroundColor, sageWindowChromeOptions } from './window-chrome.js'
import {
  installMacosApplicationMenu,
  installMacosContextMenu,
  readElectronAppIsPackaged,
} from './macos-native-chrome.js'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
} from './window-state.js'

const SCHEME = 'dsh-app'

/** The only webPreferences shape a privileged Sage window may run with. */
export const SAGE_WINDOW_WEB_PREFERENCES = Object.freeze({
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
})

function safeRead<T>(read: () => T, fallback: T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}

function onlyCurrentMainFrame(contents: WebContents): boolean {
  if (contents.isDestroyed()) return false
  return safeRead(() => contents.mainFrame.framesInSubtree.length === 1, false)
}

/** Feed every frame- and navigation-relevant WebContents event into the policy. */
export function attachFramePolicy(contents: WebContents, policy: FramePolicy): void {
  contents.on('frame-created', (_event, details) => {
    const frame = details.frame ?? null
    const isMainFrame = frame !== null && safeRead(() => frame.parent === null && frame.top === frame, false)
    policy.onFrameCreated(isMainFrame)
  })
  contents.on('did-start-navigation', (details) => {
    policy.onNavigationStart({
      isMainFrame: details.isMainFrame,
      isSameDocument: details.isSameDocument,
      url: details.url,
    })
  })
  contents.on('will-frame-navigate', (details) => {
    const decision = policy.onNavigationWill({
      isMainFrame: details.isMainFrame,
      isSameDocument: details.isSameDocument,
      url: details.url,
    })
    if (decision.preventDefault) details.preventDefault()
  })
  contents.on('did-frame-navigate', (_event, url, _code, _text, isMainFrame) => {
    policy.onNavigationCommitted({ isMainFrame, url, singleFrameTree: onlyCurrentMainFrame(contents) })
  })
  contents.on('will-attach-webview', (event) => {
    if (policy.onWebviewAttach().preventDefault) event.preventDefault()
  })
  contents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
    if (isMainFrame) policy.onLoadFailed(true)
  })
  contents.on('render-process-gone', (_event, details) => {
    policy.onRenderProcessGone(details.reason)
  })
  contents.on('destroyed', () => {
    policy.onDestroyed()
  })
}

/** Fail closed on any URL the parser rejects or whose scheme is not the Sage app scheme. */
export function isTrustedSageNavigationUrl(url: string): boolean {
  try {
    return new URL(url).protocol === `${SCHEME}:`
  } catch {
    return false
  }
}

/** Create the one privileged Sage window with the frame policy already attached. */
export function createSageWindow(policy: FramePolicy): BrowserWindow {
  const window = new ElectronBrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    backgroundColor: sageWindowBackgroundColor(nativeTheme.shouldUseDarkColors === true),
    ...sageWindowChromeOptions(),
    webPreferences: { ...SAGE_WINDOW_WEB_PREFERENCES },
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (!isTrustedSageNavigationUrl(url)) event.preventDefault()
  })
  const isPackaged = readElectronAppIsPackaged(electron)
  if (isPackaged && process.env.SAGE_DEVTOOLS !== '1') {
    contents.on('devtools-opened', () => {
      if (!contents.isDestroyed()) contents.closeDevTools()
    })
  }
  attachFramePolicy(contents, policy)
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) window.show()
  })
  installMacosApplicationMenu(() => (window.isDestroyed() ? null : window), Menu)
  installMacosContextMenu(window, { isPackaged, menuApi: Menu })
  return window
}

/** Create a second privileged document window through the same security shape. Only
 *  main-owned intents call this; `allowNavigation` is required so a panel window cannot navigate
 *  away from the one document it was created for. It is deliberately NOT attached to the main
 *  window's frame policy: that policy describes the one primary renderer tree. */
export function createIsolatedSageWindow(options: {
  readonly parent: BrowserWindow
  readonly width: number
  readonly height: number
  readonly minWidth: number
  readonly minHeight: number
  readonly allowNavigation: (url: string) => boolean
}): BrowserWindow {
  const window = new ElectronBrowserWindow({
    parent: options.parent,
    width: options.width,
    height: options.height,
    minWidth: options.minWidth,
    minHeight: options.minHeight,
    show: false,
    backgroundColor: sageWindowBackgroundColor(nativeTheme.shouldUseDarkColors === true),
    ...sageWindowChromeOptions(),
    webPreferences: { ...SAGE_WINDOW_WEB_PREFERENCES },
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (!safeRead(() => options.allowNavigation(url), false)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => { event.preventDefault() })
  return window
}

/** Navigate the privileged window through the only trusted path: a main-owned intent. */
export async function loadTrustedUrl(window: BrowserWindow, policy: FramePolicy, url: string): Promise<void> {
  policy.ownedNavigationIntent(url)
  await window.loadURL(url)
}
