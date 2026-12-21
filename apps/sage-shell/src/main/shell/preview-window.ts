/** Ticket 015: the Electron side-preview container — ADR-0178 D3 / design ADR-0001 contract.
 *
 * Embedded content never enters the privileged renderer. This container is an independent,
 * non-privileged WebContentsView:
 *
 * - its own non-persistent session, no preload, no privileged IPC channel;
 * - the only readable scheme is `sage-preview://`, served from an in-memory map that `load` fills
 *   and `destroy` clears — no network request can leave, and no local file is reachable;
 * - navigation away from the served document is denied, and window.open is denied;
 * - close destroys the view and the map (the resource-reclamation half of the contract).
 *
 * The artifact's own HTML runs offline-interactive inside this surface (scripts allowed — that is
 * the point of the separate container); everything else about it stays unreachable.
 */
import type { Rectangle } from 'electron'

import { BrowserWindow, WebContentsView, session } from 'electron'
import { randomUUID } from 'node:crypto'

import type { ArtifactPreview, PreviewContainer, PreviewLoad } from '../matter/artifact-preview.js'
import type { ArtifactsStore } from '../matter/artifacts.js'
import type { createCompanionBrowserController } from './companion-browser.js'
import { createExternalLinks } from './external-links.js'
import { createMainAutoUpdater } from './auto-updater.js'
import { readRuntimeCapabilities } from '../runtime/runtime-capabilities-store.js'
import { requireUpdateDrainReleased } from '../main-boot-resilience.js'

const PREVIEW_PARTITION = 'sage-preview'
const PREVIEW_SCHEME = 'sage-preview://'
export function previewBoundsFromSlot(slot: Rectangle | null, zoom: number, content: Pick<Rectangle, 'width' | 'height'>): Rectangle {
  const empty = { x: 0, y: 0, width: 0, height: 0 }
  if (slot === null || ![slot.x, slot.y, slot.width, slot.height, zoom].every(Number.isFinite) || zoom <= 0 || slot.width <= 0 || slot.height <= 0) return empty
  const x = Math.max(0, Math.min(content.width, Math.round(slot.x * zoom)))
  const y = Math.max(0, Math.min(content.height, Math.round(slot.y * zoom)))
  const right = Math.max(x, Math.min(content.width, Math.round((slot.x + slot.width) * zoom)))
  const bottom = Math.max(y, Math.min(content.height, Math.round((slot.y + slot.height) * zoom)))
  return { x, y, width: right - x, height: bottom - y }
}

/** ADR-0314 (P12): the platform window chrome — the traffic lights sit inset over the document
 *  on macOS; other platforms keep the stock window frame. Pure and exported for the spec. */
export function previewWindowChromeOptions(platform: NodeJS.Platform = process.platform): {
  readonly titleBarStyle?: 'hiddenInset'
  readonly trafficLightPosition?: { readonly x: number, readonly y: number }
} {
  return platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 12 } } : {}
}

/** ADR-0314 (P12): the Sage-authored documents (text/image/csv) reserve the top strip and the
 *  inline start so the inset macOS traffic lights never cover the header row. The artifact's own
 *  HTML and the PDF viewer are untouched — only documents this window owns get the reserve. */
export function withWindowHeaderReserve(body: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'darwin' || !body.includes('</head>')) return body
  return body.replace('</head>', '<style>body { padding-top: 2.6rem !important; } header { padding-inline-start: 72px; }</style></head>')
}

let protocolRegistered = false

function ensurePreviewProtocol(): void {
  if (protocolRegistered) return
  protocolRegistered = true
  const partitionSession = session.fromPartition(PREVIEW_PARTITION)
  partitionSession.protocol.handle('sage-preview', (request) => {
    const token = new URL(request.url).pathname.replace(/^\//u, '')
    const entry = served.get(token)
    if (entry === undefined) return new Response(null, { status: 404 })
    return new Response(entry.bytes, { headers: { 'content-type': entry.mime } })
  })
  // The one-way gate: anything that is not this session's own in-memory scheme is cancelled —
  // there is no network and no filesystem reach from inside the preview.
  partitionSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(PREVIEW_SCHEME) })
  })
}

/** The in-memory documents the preview session may read; `destroy` empties it. */
const served = new Map<string, { readonly bytes: Buffer, readonly mime: string }>()

/** Ticket 044: the separate preview window — a real OS window over the SAME non-privileged
 *  contract as the side container (own partition, no preload, own window.open denial; the only
 *  readable scheme is the shared in-memory `sage-preview://` map). It opens only when the store's
 *  explicit action asks for it; destroying it releases the window and its token.
 */
export function createPreviewWindowContainer(options: { readonly window: () => BrowserWindow | null }): PreviewContainer | { readonly failed: string } {
  const parent = options.window()
  if (parent === null || parent.isDestroyed()) return { failed: 'artifact-preview-window-unavailable' }
  ensurePreviewProtocol()
  // ADR-0314 (P12): the platform window chrome — the traffic lights sit inset over the document
  // (macOS), and the Sage-authored documents reserve their header space for them below. The
  // document itself is still whatever the artifact preview prepared; nothing else changed.
  const window = new BrowserWindow({
    parent,
    width: 960,
    height: 720,
    show: true,
    ...previewWindowChromeOptions(),
    webPreferences: {
      partition: PREVIEW_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(PREVIEW_SCHEME)) event.preventDefault()
  })
  let token: string | null = null
  let destroyed = false
  window.on('closed', () => {
    destroyed = true
    if (token !== null) {
      served.delete(token)
      token = null
    }
  })
  return {
    async load(input: PreviewLoad): Promise<void> {
      if (destroyed) throw Object.assign(new Error('预览窗口已关闭'), { code: 'artifact-window-closed' })
      if (token !== null) served.delete(token)
      token = randomUUID()
      const entry = input.kind === 'pdf'
        ? { bytes: Buffer.from(input.data, 'base64'), mime: 'application/pdf' }
        : { bytes: Buffer.from(input.kind === 'document' ? withWindowHeaderReserve(input.body) : input.body, 'utf8'), mime: 'text/html' }
      served.set(token, entry)
      await window.loadURL(`${PREVIEW_SCHEME}artifact/${token}`)
    },
    destroy(): void {
      if (destroyed) return
      destroyed = true
      if (token !== null) served.delete(token)
      token = null
      if (!window.isDestroyed()) window.destroy()
    },
  }
}

export function createPreviewContainer(options: { readonly window: () => BrowserWindow | null }): PreviewContainer | { readonly failed: string } {
  const parent = options.window()
  if (parent === null || parent.isDestroyed()) return { failed: 'artifact-preview-window-unavailable' }
  ensurePreviewProtocol()
  const view = new WebContentsView({
    webPreferences: {
      partition: PREVIEW_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  })
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  view.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(PREVIEW_SCHEME)) event.preventDefault()
  })
  let panelToken: string | null = null
  let destroyed = false
  let measuring = false
  let generation = 0
  let reportedMeasureFailure = false
  let lastBounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  let stableTicks = 0
  let layoutTimer: ReturnType<typeof setTimeout> | null = null
  const setBounds = (next: Rectangle): boolean => {
    if (destroyed || Object.keys(next).every(key => next[key as keyof Rectangle] === lastBounds[key as keyof Rectangle])) return false
    view.setBounds(next)
    lastBounds = next
    return true
  }
  view.setBounds(lastBounds)
  const scheduleLayoutCheck = (): void => {
    if (destroyed || layoutTimer !== null) return
    const delayMs = stableTicks >= 4 ? 1_000 : 150
    layoutTimer = setTimeout(() => {
      layoutTimer = null
      void place()
    }, delayMs)
    layoutTimer.unref?.()
  }
  const place = async (): Promise<void> => {
    if (destroyed || measuring || parent.isDestroyed() || parent.webContents.isDestroyed()) return
    const hidden = (typeof parent.isVisible === 'function' && !parent.isVisible())
      || (typeof parent.isMinimized === 'function' && parent.isMinimized())
    if (hidden) {
      stableTicks = 4
      scheduleLayoutCheck()
      return
    }
    measuring = true
    const mine = generation
    const zoom = parent.webContents.getZoomFactor()
    try {
      // The self-owned slot already accounts for navigation, wrapped controls, composer and mode.
      // Query only the privileged shell; artifact scripts cannot supply placement or host access.
      const slot = await parent.webContents.executeJavaScript(`(() => {
        const slot = document.querySelector('[data-preview-slot="true"]');
        if (!slot || !slot.getClientRects().length) return null;
        const rect = slot.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      })()`) as Rectangle | null
      if (destroyed || mine !== generation || parent.isDestroyed()) return
      if (zoom !== parent.webContents.getZoomFactor()) { invalidate(); return }
      const changed = setBounds(previewBoundsFromSlot(slot, zoom, parent.getContentBounds()))
      stableTicks = changed ? 0 : Math.min(stableTicks + 1, 4)
      reportedMeasureFailure = false
    } catch {
      if (destroyed || mine !== generation || parent.isDestroyed()) return
      setBounds({ x: 0, y: 0, width: 0, height: 0 })
      stableTicks = 0
      if (!reportedMeasureFailure) console.error('artifact-preview-layout-unavailable')
      reportedMeasureFailure = true
    } finally {
      measuring = false
      scheduleLayoutCheck()
    }
  }
  const invalidate = (): void => {
    generation += 1
    stableTicks = 0
    if (layoutTimer !== null) { clearTimeout(layoutTimer); layoutTimer = null }
    setBounds({ x: 0, y: 0, width: 0, height: 0 })
    void place()
  }
  const wakePlace = (): void => {
    stableTicks = 0
    if (layoutTimer !== null) { clearTimeout(layoutTimer); layoutTimer = null }
    void place()
  }
  parent.on('resize', invalidate)
  parent.on('maximize', invalidate)
  parent.on('unmaximize', invalidate)
  parent.on('enter-full-screen', invalidate)
  parent.on('leave-full-screen', invalidate)
  parent.on('focus', wakePlace)
  parent.webContents.on('zoom-changed', invalidate)
  parent.webContents.on('did-navigate', invalidate)
  parent.contentView.addChildView(view)
  scheduleLayoutCheck()
  void place()
  const destroy = (): void => {
    if (destroyed) return
    destroyed = true
    generation += 1
    if (layoutTimer !== null) { clearTimeout(layoutTimer); layoutTimer = null }
    if (panelToken !== null) served.delete(panelToken)
    panelToken = null
    parent.off('resize', invalidate)
    parent.off('maximize', invalidate)
    parent.off('unmaximize', invalidate)
    parent.off('enter-full-screen', invalidate)
    parent.off('leave-full-screen', invalidate)
    parent.off('focus', wakePlace)
    parent.off('closed', destroy)
    if (!parent.webContents.isDestroyed()) {
      parent.webContents.off('zoom-changed', invalidate)
      parent.webContents.off('did-navigate', invalidate)
    }
    if (!parent.isDestroyed()) parent.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }
  parent.on('closed', destroy)
  return {
    async load(input: PreviewLoad) {
      if (destroyed) throw Object.assign(new Error('预览已关闭'), { code: 'artifact-preview-closed' })
      // One document at a time for THIS surface (ticket 044: the separate window keeps its own
      // token — both load the same prepared bytes, so the served entries never diverge).
      if (panelToken !== null) served.delete(panelToken)
      panelToken = randomUUID()
      const entry = input.kind === 'pdf'
        ? { bytes: Buffer.from(input.data, 'base64'), mime: 'application/pdf' }
        : { bytes: Buffer.from(input.body, 'utf8'), mime: 'text/html' }
      served.set(panelToken, entry)
      await view.webContents.loadURL(`${PREVIEW_SCHEME}artifact/${panelToken}`)
    },
    setExpanded() {
      invalidate()
    },
    destroy,

  }
}

/** Wave F1 (ADR-0698): artifact preview actions, external links, companion browser, and auto-updater wiring extracted from `main/index.ts`. */
export function createMainArtifactAndExternalWiring(input: {
  readonly artifacts: Pick<ArtifactsStore, 'cardsFor' | 'observe' | 'recordFor'>
  readonly artifactPreview: ArtifactPreview
  readonly scopedMatterRef: () => string
  readonly sageRoot: string
  readonly getParentWindow: () => BrowserWindow | null
  readonly openExternal: (url: string) => Promise<void>
  readonly isPackaged: boolean
  readonly currentVersion: string
  readonly resourcesPath: string
  readonly createCompanionBrowser: typeof createCompanionBrowserController
  readonly getDrainForUpdate: () => (() => Promise<unknown>) | null
}) {
  const artifactWiring = {
    artifacts: () => ({ state: 'read' as const, cards: input.artifacts.cardsFor(input.scopedMatterRef()), preview: input.artifactPreview.state() }),
    artifactsObserve: (request: { readonly matterRef: string; readonly workspaceRoot: string }) => input.artifacts.observe(request),
    artifactOpen: async (request: { readonly artifactId: string }) => {
      const record = input.artifacts.recordFor(request.artifactId)
      if (record === undefined) return { state: 'refused' as const, code: 'artifact-unknown' }
      return input.artifactPreview.open(record)
    },
    artifactClose: async () => input.artifactPreview.close(),
    artifactRetry: () => input.artifactPreview.retry(),
    artifactWindowOpen: () => input.artifactPreview.openWindow(),
    artifactWindowClose: () => input.artifactPreview.closeWindow(),
    artifactFullscreen: (request: { readonly on: boolean }) => input.artifactPreview.setExpanded(request.on),
  }
  const externalLinks = createExternalLinks({
    openExternal: input.openExternal,
    now: () => new Date().toISOString(),
  })
  const companionBrowser = input.createCompanionBrowser({
    isEnabled: () => readRuntimeCapabilities(input.sageRoot).companionBrowserEnabled,
    getParentWindow: input.getParentWindow,
  })
  const appUpdater = createMainAutoUpdater({
    isPackaged: input.isPackaged,
    currentVersion: input.currentVersion,
    resourcesPath: input.resourcesPath,
    sageRoot: input.sageRoot,
    beforeQuitAndInstall: async () => { await requireUpdateDrainReleased(input.getDrainForUpdate()) },
  })
  const externalLinkWiring = {
    externalLinkOpen: (raw: string) => externalLinks.open(raw),
    companionBrowserAction: companionBrowser.handle,
    appUpdaterAction: appUpdater.handle,
  }
  return { artifactWiring, companionBrowser, appUpdater, externalLinkWiring }
}
