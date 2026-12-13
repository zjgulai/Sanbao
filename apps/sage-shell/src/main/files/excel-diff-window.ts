/** T-W3-04: the isolated spreadsheet review window.
 *
 * It is a real second OS window over the same privileged `dsh-app` document, not an in-page modal:
 * the review reads and writes only through main's `/.sage/excel-diff*` routes, and the window
 * cannot navigate anywhere else. Creation goes through `createIsolatedSageWindow` so the
 * webPreferences / window-open / navigation invariants stay in one home.
 */
import type { BrowserWindow } from 'electron'

import { SAGE_APP_ORIGIN, excelDiffPanelHash, excelDiffReviewIdFromHash } from '../../product/contracts.js'
import { createIsolatedSageWindow } from '../shell/window.js'
import { MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH } from '../shell/window-state.js'

export interface ExcelDiffWindowController {
  readonly open: (reviewId: string) => boolean
  readonly current: () => BrowserWindow | null
  readonly close: () => void
}

export function excelDiffDocumentUrl(reviewId: string): string {
  return `${SAGE_APP_ORIGIN}/index.html${excelDiffPanelHash(reviewId)}`
}

/** Only the exact review document is a legal navigation target for this window. */
export function isExcelDiffNavigation(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'dsh-app:'
      && parsed.hostname === 'app'
      && parsed.port === ''
      && parsed.search === ''
      && (parsed.pathname === '/' || parsed.pathname === '/index.html')
      && excelDiffReviewIdFromHash(parsed.hash) !== null
  } catch {
    return false
  }
}

export function createExcelDiffWindow(options: {
  readonly parent: () => BrowserWindow | null
}): ExcelDiffWindowController {
  let window: BrowserWindow | null = null
  let firstReveal = true

  const close = (): void => {
    if (window !== null && !window.isDestroyed()) window.destroy()
    window = null
    firstReveal = true
  }

  const open = (reviewId: string): boolean => {
    if (excelDiffReviewIdFromHash(excelDiffPanelHash(reviewId)) === null) return false
    const parent = options.parent()
    if (parent === null || parent.isDestroyed()) return false
    if (window === null || window.isDestroyed()) {
      window = createIsolatedSageWindow({
        parent,
        width: 1120,
        height: 760,
        minWidth: MIN_WINDOW_WIDTH,
        minHeight: MIN_WINDOW_HEIGHT,
        allowNavigation: isExcelDiffNavigation,
      })
      const created = window
      created.once('ready-to-show', () => {
        if (!created.isDestroyed() && firstReveal) {
          firstReveal = false
          created.show()
        }
      })
      created.on('closed', () => { window = null; firstReveal = true })
    }
    const target = excelDiffDocumentUrl(reviewId)
    void window.loadURL(target).catch(() => undefined)
    if (!firstReveal) {
      window.show()
      window.focus()
    }
    return true
  }

  return {
    open,
    current: () => window !== null && !window.isDestroyed() ? window : null,
    close,
  }
}
