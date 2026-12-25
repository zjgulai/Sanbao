import { describe, expect, it } from 'vitest'

import { sageWindowBackgroundColor, sageWindowChromeOptions } from '../src/main/shell/window-chrome.js'
import { SAGE_THEME_TOKENS } from '../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../src/product/app/desktop/styles.js'

/** 2026-11-15 shell overhaul: the main window hides the native title bar on macOS. That is only
 *  usable if the renderer supplies drag regions and reserves room for the traffic lights, so the
 *  window option and the stylesheet are pinned together — one without the other is a window that
 *  cannot be moved, or controls painted under the lights. */
describe('main window chrome', () => {
  it('insets the traffic lights on macOS and keeps the stock frame elsewhere', () => {
    expect(sageWindowChromeOptions('darwin')).toEqual({ titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 22 } })
    expect(sageWindowChromeOptions('win32')).toEqual({})
    expect(sageWindowChromeOptions('linux')).toEqual({})
  })

  it('paints the window with the canvas token of the theme the OS is in', () => {
    expect(sageWindowBackgroundColor(false)).toBe(SAGE_THEME_TOKENS.light.canvas)
    expect(sageWindowBackgroundColor(true)).toBe(SAGE_THEME_TOKENS.dark.canvas)
  })

  it('ships drag regions, with every control inside them opted out', () => {
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .sidebar-top { -webkit-app-region: drag; }')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .sidebar-top .icon-button { -webkit-app-region: no-drag; }')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0) .icon-button { width: 32px; height: 32px; min-height: 32px; border-radius: 6px; flex-shrink: 0; -webkit-app-region: no-drag; }')
    // The lights sit at x 18..70; the reserve must clear them before the collapse button.
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .window-dots { width: 60px; height: 12px; }')
  })
})
