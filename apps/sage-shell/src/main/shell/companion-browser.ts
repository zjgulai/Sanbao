/**
 * BC-11: Electron `WebContentsView` companion browser controller.
 *
 * Security invariants:
 * - Main renderer window retains strict `frame-src 'none'` CSP; external web pages never mount in iframes.
 * - Companion `WebContentsView` runs in an isolated persistent session (`persist:sage-companion`) with
 *   `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webviewTag: false`.
 * - Popups (`window.open`) are unconditionally denied; navigation and redirects are gated by the strict
 *   URL allowlist (`https://` public hosts + loopback `http://localhost|127.0.0.1`, blocking SSRF targets).
 * - Extracted webpage content is sanitized and wrapped inside `<untrusted_reference>` before crossing back.
 */
import type { Rectangle } from 'electron'
import { BrowserWindow, WebContentsView, clipboard } from 'electron'

import type { CompanionBrowserBounds, CompanionBrowserOutcome, CompanionBrowserRequest } from '../../appservice/contracts.js'
import { previewBoundsFromSlot } from './preview-window.js'

export const COMPANION_PARTITION = 'persist:sage-companion'
const MAX_COMPANION_URL_LENGTH = 2048
const MAX_EXTRACT_CHARS = 16_000

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
  '[::]',
  '[::1]',
])

function isPrivateOrMetadataHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase()
  if (BLOCKED_HOSTS.has(host)) return true
  if (host.startsWith('[')) {
    // Block IPv6 link-local (fe80::) and unique-local (fc00::/7 -> fc../fd..) plus loopback/unspecified.
    const inner = host.slice(1, -1)
    return inner === '::' || inner === '::1' || inner.startsWith('fe80:') || inner.startsWith('fc') || inner.startsWith('fd')
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host)
  if (ipv4 === null) return false
  const octets = ipv4.slice(1).map((n) => Number.parseInt(n, 10))
  if (octets.some((o) => o < 0 || o > 255)) return true
  const [a = 0, b = 0] = octets
  if (a === 127) return host !== '127.0.0.1'
  if (a === 10 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

export function validateCompanionUrl(raw: string):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly code: string } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, code: 'companion-url-invalid' }
  if (trimmed.length > MAX_COMPANION_URL_LENGTH) return { ok: false, code: 'companion-url-too-long' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'companion-url-invalid' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, code: 'companion-credentials-refused' }
  }
  const proto = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()
  if (isPrivateOrMetadataHost(host)) {
    return { ok: false, code: 'companion-host-refused' }
  }
  if (proto === 'https:') {
    return { ok: true, url: parsed.toString() }
  }
  if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
    return { ok: true, url: parsed.toString() }
  }
  return { ok: false, code: 'companion-scheme-refused' }
}

export function formatCompanionUntrustedExcerpt(url: string, title: string, markdown: string): string {
  const safeUrl = url.replace(/"/gu, '')
  const sanitize = (text: string): string =>
    text.replace(/<\/?untrusted_reference[^>]*>/giu, '[tag-stripped]').trim()
  const safeTitle = sanitize(title)
  const safeBody = sanitize(markdown)
  const combined = (safeTitle === '' ? safeBody : `# ${safeTitle}\n\n${safeBody}`).trim().slice(0, MAX_EXTRACT_CHARS)
  return `<untrusted_reference source="companion-browser" url="${safeUrl}">\n${combined}\n</untrusted_reference>`
}

export interface CompanionViewHandle {
  readonly loadURL: (url: string) => Promise<void>
  readonly getURL: () => string
  readonly getTitle: () => string
  readonly setBounds: (bounds: Rectangle) => void
  readonly executeJavaScript: <T>(script: string) => Promise<T>
  readonly capturePage?: () => Promise<{ readonly width: number; readonly height: number; readonly byteLength: number }>
  readonly destroy: () => void
}

export interface CompanionBrowserDeps {
  readonly isEnabled: () => boolean
  readonly getParentWindow: () => BrowserWindow | null
  /** Test seam: supplies an isolated headless view handle without Electron BrowserWindow/WebContentsView. */
  readonly createView?: (bounds: Rectangle) => CompanionViewHandle | null
}

const EXTRACT_PAGE_SCRIPT = `(() => {
  const title = (document.title || '').trim();
  const root = document.body;
  if (!root) return { title, markdown: '' };
  const lines = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, null);
  let node = walker.nextNode();
  let total = 0;
  while (node && total < ${String(MAX_EXTRACT_CHARS)}) {
    const tag = (node.tagName || '').toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'NAV') {
      node = walker.nextNode();
      continue;
    }
    if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4') {
      const txt = (node.innerText || '').trim();
      if (txt) {
        const prefix = '#'.repeat(Number(tag[1]) || 1);
        const line = prefix + ' ' + txt;
        lines.push(line);
        total += line.length + 2;
      }
    } else if (tag === 'LI') {
      const txt = (node.innerText || '').trim();
      if (txt) {
        const line = '- ' + txt;
        lines.push(line);
        total += line.length + 2;
      }
    } else if (tag === 'PRE') {
      const txt = (node.innerText || '').trim();
      if (txt) {
        const line = '\`\`\`\\n' + txt + '\\n\`\`\`';
        lines.push(line);
        total += line.length + 2;
      }
    } else if (tag === 'P' || tag === 'BLOCKQUOTE') {
      const txt = (node.innerText || '').trim();
      if (txt) {
        lines.push(txt);
        total += txt.length + 2;
      }
    }
    node = walker.nextNode();
  }
  const fallback = lines.length > 0 ? lines.join('\\n\\n') : (root.innerText || '').trim();
  return { title, markdown: fallback.slice(0, ${String(MAX_EXTRACT_CHARS)}) };
})()`

function computeScaledBounds(parent: BrowserWindow | null, slot: CompanionBrowserBounds | undefined): Rectangle {
  if (slot === undefined) return { x: 0, y: 0, width: 0, height: 0 }
  if (parent === null || parent.isDestroyed()) {
    return {
      x: Math.max(0, Math.round(slot.x)),
      y: Math.max(0, Math.round(slot.y)),
      width: Math.max(0, Math.round(slot.width)),
      height: Math.max(0, Math.round(slot.height)),
    }
  }
  const zoom = parent.webContents && !parent.webContents.isDestroyed() ? parent.webContents.getZoomFactor() : 1
  return previewBoundsFromSlot(slot, zoom, parent.getContentBounds())
}

function createElectronView(parent: BrowserWindow, initialBounds: Rectangle): CompanionViewHandle {
  const view = new WebContentsView({
    webPreferences: {
      partition: COMPANION_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const guardNav = (event: { preventDefault: () => void }, navUrl: string): void => {
    if (!validateCompanionUrl(navUrl).ok) event.preventDefault()
  }
  view.webContents.on('will-navigate', guardNav)
  view.webContents.on('will-redirect', guardNav)
  view.setBounds(initialBounds)
  parent.contentView.addChildView(view)
  let destroyed = false
  return {
    loadURL: (url) => view.webContents.loadURL(url),
    getURL: () => view.webContents.isDestroyed() ? '' : view.webContents.getURL(),
    getTitle: () => view.webContents.isDestroyed() ? '' : view.webContents.getTitle(),
    setBounds: (bounds) => {
      if (!destroyed && !parent.isDestroyed()) view.setBounds(bounds)
    },
    executeJavaScript: <T>(script: string) => view.webContents.executeJavaScript(script) as Promise<T>,
    capturePage: async () => {
      const image = await view.webContents.capturePage()
      const png = image.toPNG()
      const size = image.getSize()
      try {
        clipboard.writeImage(image)
      } catch {
        /* Clipboard writes stay best-effort in headless or restricted sessions. */
      }
      return { width: size.width, height: size.height, byteLength: png.byteLength }
    },
    destroy: () => {
      if (destroyed) return
      destroyed = true
      if (!parent.isDestroyed()) {
        try { parent.contentView.removeChildView(view) } catch { /* ignore if already removed */ }
      }
      if (!view.webContents.isDestroyed()) view.webContents.close()
    },
  }
}

export function createCompanionBrowserController(deps: CompanionBrowserDeps) {
  let activeView: CompanionViewHandle | null = null
  let lastSlotBounds: CompanionBrowserBounds | undefined

  const closeView = (): void => {
    if (activeView !== null) {
      activeView.destroy()
      activeView = null
    }
    lastSlotBounds = undefined
  }

  const ensureView = (slot: CompanionBrowserBounds | undefined): CompanionViewHandle | null => {
    const parent = deps.getParentWindow()
    const scaled = computeScaledBounds(parent, slot ?? lastSlotBounds)
    if (activeView !== null) {
      if (slot !== undefined) {
        lastSlotBounds = slot
        activeView.setBounds(scaled)
      }
      return activeView
    }
    if (deps.createView !== undefined) {
      const created = deps.createView(scaled)
      if (created === null) return null
      activeView = created
      if (slot !== undefined) lastSlotBounds = slot
      return created
    }
    if (parent === null || parent.isDestroyed()) return null
    const created = createElectronView(parent, scaled)
    activeView = created
    if (slot !== undefined) lastSlotBounds = slot
    return created
  }

  const handle = async (request: CompanionBrowserRequest): Promise<CompanionBrowserOutcome> => {
    if (request.action === 'companion-close') {
      closeView()
      return { state: 'closed' }
    }
    if (!deps.isEnabled()) {
      closeView()
      return { state: 'refused', code: 'companion-disabled' }
    }
    if (request.action === 'companion-bounds') {
      if (activeView === null) return { state: 'refused', code: 'companion-not-open' }
      lastSlotBounds = request.bounds
      activeView.setBounds(computeScaledBounds(deps.getParentWindow(), request.bounds))
      return { state: 'updated' }
    }
    if (request.action === 'companion-capture') {
      if (activeView === null) return { state: 'refused', code: 'companion-not-open' }
      if (activeView.capturePage === undefined) return { state: 'refused', code: 'companion-capture-unsupported' }
      try {
        const snapshot = await activeView.capturePage()
        const currentUrl = activeView.getURL() || 'about:blank'
        const title = activeView.getTitle().trim()
        const capturedAt = new Date().toISOString()
        const summary = `已截取当前画面（${String(snapshot.width)}×${String(snapshot.height)}，${String(snapshot.byteLength)} 字节，时间 ${capturedAt}）`
        return {
          state: 'captured',
          url: currentUrl,
          title,
          width: snapshot.width,
          height: snapshot.height,
          byteLength: snapshot.byteLength,
          capturedAt,
          excerpt: formatCompanionUntrustedExcerpt(currentUrl, title === '' ? '网页画面快照' : title, summary),
        }
      } catch {
        return { state: 'refused', code: 'companion-capture-failed' }
      }
    }
    if (request.action === 'companion-extract') {
      if (activeView === null) return { state: 'refused', code: 'companion-not-open' }
      try {
        const extracted = await activeView.executeJavaScript<{ readonly title?: unknown; readonly markdown?: unknown }>(EXTRACT_PAGE_SCRIPT)
        const currentUrl = activeView.getURL() || 'about:blank'
        const rawTitle = typeof extracted?.title === 'string' ? extracted.title : activeView.getTitle()
        const rawMarkdown = typeof extracted?.markdown === 'string' ? extracted.markdown : ''
        const title = rawTitle.trim()
        const markdown = rawMarkdown.trim().slice(0, MAX_EXTRACT_CHARS)
        return {
          state: 'extracted',
          url: currentUrl,
          title,
          markdown,
          excerpt: formatCompanionUntrustedExcerpt(currentUrl, title, markdown),
        }
      } catch {
        return { state: 'refused', code: 'companion-extract-failed' }
      }
    }
    const check = validateCompanionUrl(request.url)
    if (!check.ok) return { state: 'refused', code: check.code }
    const view = ensureView(request.bounds)
    if (view === null) return { state: 'refused', code: 'companion-unavailable' }
    try {
      await view.loadURL(check.url)
      return {
        state: 'ready',
        url: view.getURL() || check.url,
        title: view.getTitle(),
      }
    } catch {
      return { state: 'refused', code: 'companion-navigation-failed' }
    }
  }

  return {
    handle,
    dispose: closeView,
    isOpen: (): boolean => activeView !== null,
  }
}
