/** Pure window-chrome facts for the main Sage window, kept free of the `electron` import so
 *  specs can pin them without a BrowserWindow. `window.ts` is the only production caller. */
import { SAGE_THEME_TOKENS } from '../../product/theme-tokens.js'

/** The main window's platform chrome. On macOS the native title bar is hidden and the traffic
 *  lights sit inside the sidebar's reserved top strip (`.sidebar-top` / `.window-dots`); the
 *  renderer marks its own drag regions (styles-shell.ts). Other platforms keep the stock frame.
 *  Pure and exported for the spec. */
export function sageWindowChromeOptions(platform: NodeJS.Platform = process.platform): {
  readonly titleBarStyle?: 'hiddenInset'
  readonly trafficLightPosition?: { readonly x: number, readonly y: number }
} {
  return platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 22 } } : {}
}

/** The window paints this before the document does. It is the canvas token of the theme the OS
 *  is in, so a dark-mode launch never flashes a white frame. */
export function sageWindowBackgroundColor(dark: boolean): string {
  return SAGE_THEME_TOKENS[dark ? 'dark' : 'light'].canvas
}
