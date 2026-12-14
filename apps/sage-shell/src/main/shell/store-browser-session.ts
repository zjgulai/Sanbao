/** Controlled seller store browser atop companion controller.
 *  Partition is bound per-store (`persist:sage_store_<id>`), proxy must apply and verify before
 *  loadURL, and writeFreeze DOM/HTTP guards attach to this view's webContents. No credentials
 *  return to renderer. */
import type { BrowserWindow, Rectangle } from 'electron'
import { WebContentsView } from 'electron'
import type { CompanionBrowserOutcome, CompanionBrowserRequest } from '../../appservice/contracts.js'
import type { CompanionViewHandle } from './companion-browser.js'
import { createCompanionBrowserController } from './companion-browser.js'
import { validateCompanionUrl } from './companion-url-guard.js'
import type { StoreProfileRecord } from '../commerce/store-partition-vault.js'
import { createStoreProxyKillSwitch } from './store-proxy-killswitch.js'
import { createCommerceWriteFreezeGuard } from './commerce-write-freeze.js'
import { createElectronPartitionDriver } from '../commerce/store-electron-partition.js'

export interface StoreBrowserSessionDeps {
  readonly isEnabled: () => boolean
  readonly getParentWindow: () => BrowserWindow | null
  readonly resolveStore: (storeId: string) => StoreProfileRecord | null
  readonly resolveWorkspaceRoot: (matterRef: string) => string | undefined
  readonly currentMatterRef: () => string | undefined
}

export function createStoreBrowserSessionController(deps: StoreBrowserSessionDeps) {
  let boundStoreId: string | null = null
  let killSwitch: ReturnType<typeof createStoreProxyKillSwitch> | null = null
  let writeGuard: ReturnType<typeof createCommerceWriteFreezeGuard> | null = null

  const partitionDriver = createElectronPartitionDriver()

  const controller = createCompanionBrowserController({
    isEnabled: deps.isEnabled,
    getParentWindow: deps.getParentWindow,
    createView: (bounds: Rectangle): CompanionViewHandle | null => {
      const parent = deps.getParentWindow()
      if (parent === null || parent.isDestroyed() || boundStoreId === null) return null
      const store = deps.resolveStore(boundStoreId)
      if (store === null) return null
      const partition = partitionDriver(store.partitionName)

      const view = new WebContentsView({
        webPreferences: {
          partition: store.partitionName,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webviewTag: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
        },
      })
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      partition.bindWebContents(view.webContents)

      // Proxy fail-closed kill-switch: applies proxy rule, traps ECONNREFUSED/timeout, and cancels onBeforeRequest.
      const ks = createStoreProxyKillSwitch({
        storeId: store.storeId,
        partitionSession: partition,
        dedicatedProxyRule: store.dedicatedProxyRule,
        onTrip: () => {
          try { view.webContents.stop() } catch { /* best effort */ }
        },
      })
      killSwitch = ks
      ks.attachWebRequestInterception(partition.electronSession.webRequest)

      // Write-freeze guard: strictly blocks non-user-trusted events & mutation buttons in STRICT_READONLY mode.
      const targetOrigin = store.dedicatedProxyRule ? store.dedicatedProxyRule : 'https://sellercentral.amazon.com'
      const matterRef = deps.currentMatterRef()
      const freeze = createCommerceWriteFreezeGuard({
        storeId: store.storeId,
        storeOrigin: targetOrigin,
        writeFreezeMode: 'STRICT_READONLY',
        sessionState: 'SESSION_ACTIVE',
        matterId: matterRef,
      })
      writeGuard = freeze

      const guardNav = (event: { preventDefault: () => void }, navUrl: string): void => {
        const checked = validateCompanionUrl(navUrl)
        if (!checked.ok) { event.preventDefault(); return }
        const verdict = freeze.evaluateNavigation({
          url: checked.url,
          isMainFrame: true,
          disposition: 'default',
          isTrustedGesture: true,
        })
        if (!verdict.allowed) event.preventDefault()
      }
      view.webContents.on('will-navigate', guardNav)
      view.webContents.on('will-redirect', guardNav)

      view.setBounds(bounds)
      parent.contentView.addChildView(view)
      let destroyed = false
      return {
        loadURL: async (url: string) => {
          // Invariant: setProxy must succeed and prove reachable before any URL loads.
          const applied = await ks.applyStrictPartitionProxy()
          if (!applied.ok) {
            throw Object.assign(new Error(applied.code), { code: applied.code })
          }
          await view.webContents.loadURL(url)
        },
        getURL: () => (view.webContents.isDestroyed() ? '' : view.webContents.getURL()),
        getTitle: () => (view.webContents.isDestroyed() ? '' : view.webContents.getTitle()),
        setBounds: (b) => { if (!destroyed && !parent.isDestroyed()) view.setBounds(b) },
        executeJavaScript: <T>(script: string) => view.webContents.executeJavaScript(script) as Promise<T>,
        destroy: () => {
          if (destroyed) return
          destroyed = true
          if (!parent.isDestroyed()) {
            try { parent.contentView.removeChildView(view) } catch { /* ignore */ }
          }
          if (!view.webContents.isDestroyed()) view.webContents.close()
          boundStoreId = null
          killSwitch = null
          writeGuard = null
        },
      }
    },
  })

  return {
    selectStore: (storeId: string): { readonly ok: boolean; readonly code?: string } => {
      const store = deps.resolveStore(storeId)
      if (store === null) return { ok: false, code: 'ERR_STORE_NOT_FOUND' }
      const activeMatter = deps.currentMatterRef()
      const workspace = activeMatter === undefined ? undefined : deps.resolveWorkspaceRoot(activeMatter)
      if (workspace === undefined) return { ok: false, code: 'ERR_STORE_WORKSPACE_MISMATCH' }
      boundStoreId = storeId
      return { ok: true }
    },
    currentStoreId: (): string | null => boundStoreId,
    handle: (request: CompanionBrowserRequest): Promise<CompanionBrowserOutcome> => controller.handle(request),
    dispose: controller.dispose,
    isOpen: controller.isOpen,
    writeGuard: () => writeGuard,
    killSwitch: () => killSwitch,
  }
}
