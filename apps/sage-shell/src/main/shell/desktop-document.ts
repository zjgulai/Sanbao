import { isExactSageAppUrl, SAGE_DOCUMENT_CSP } from '../../product/contracts.js'
import { SAGE_MARK_PATHS, SAGE_MARK_TRANSFORM } from '../../product/brand-mark.js'
import { SAGE_FONT_FACE_CSS, SAGE_FONT_FAMILY, SAGE_STYLE_FONT_CSS } from '../../product/fonts.js'
import { renderSageDensityTokenCss, renderSageStyleTokenCss, renderSageTextScaleTokenCss, renderSageThemeTokenCss, type SageTextScaleName } from '../../product/theme-tokens.js'
import { renderSageMotionTokenCss } from '../../product/motion-tokens.js'
import { SAGE_DESKTOP_BUNDLE, SAGE_EXPERT_AVATARS, SAGE_FONT_FILES } from '../desktop-bundle.js'

/** The boot placeholder: what the window shows between first paint and the bundle's first
 *  render (React replaces the root's children). It is main-owned static markup, so it draws the
 *  brand mark from the shared path data instead of a component, and it is a drag region so the
 *  window can be moved while it loads. */
const BOOT_PART_TOKEN = { body: 'brand-action', upper: 'brand', fold: 'brand-border', lower: 'brand', star: 'brand-border' } as const
const SAGE_BOOT_CSS = [
  `.sage-boot{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:var(--sage-canvas);color:var(--sage-muted);font:13px/20px ${SAGE_FONT_FAMILY};-webkit-app-region:drag;-webkit-user-select:none;user-select:none}`,
  '.sage-boot p{margin:0}',
  '.sage-boot svg{animation:sage-boot-breathe 1.6s ease-in-out infinite}',
  ...Object.entries(BOOT_PART_TOKEN).map(([part, token]) => `.sage-boot .m-${part}{fill:var(--sage-${token})}`),
  '@keyframes sage-boot-breathe{0%,100%{opacity:.55}50%{opacity:1}}',
  '@media (prefers-reduced-motion:reduce){.sage-boot svg{animation:none}}',
].join('\n')
const SAGE_BOOT_MARKUP = `<div class="sage-boot" role="status" aria-live="polite"><svg viewBox="0 6 130 168" width="44" height="57" fill="none" aria-hidden="true" focusable="false"><g transform="${SAGE_MARK_TRANSFORM}">${
  SAGE_MARK_PATHS.map((path) => `<path class="m-${path.part}" d="${path.d}"/>`).join('')
}</g></svg><p>正在启动 Sage…</p></div>`
const SAGE_DOCUMENT_HEAD_PREFIX = `<!doctype html>
<html lang="zh-CN" data-theme="sage" data-sage-theme-effective="unknown" data-sage-density="unknown" data-sage-style="sage" data-sage-text-scale="standard">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sage</title>
<style>${SAGE_FONT_FACE_CSS}\n${SAGE_STYLE_FONT_CSS}\n${renderSageThemeTokenCss()}\n${renderSageMotionTokenCss()}\n${renderSageDensityTokenCss()}\n${renderSageTextScaleTokenCss()}\n${renderSageStyleTokenCss()}\nhtml,body{height:100%;overflow:hidden;overscroll-behavior:none}body{margin:0;background:var(--sage-canvas);color:var(--sage-ink)}\n${SAGE_BOOT_CSS}</style></head>
<body><div id="sage-desktop-root">${SAGE_BOOT_MARKUP}</div><script>`

export function assertDesktopBundleAvailable(): void {
  if (SAGE_DESKTOP_BUNDLE.length === 0) throw new Error('Sage desktop build is missing. Run the shell build before launch.')
}

let documentAppVersion: string | null = null

export function setDesktopDocumentAppVersion(version: string | null | undefined): void {
  const trimmed = typeof version === 'string' ? version.trim() : ''
  documentAppVersion = trimmed !== '' ? trimmed : null
}

export function serveDesktopDocument(request: Request, appVersion?: string | null): Response | null {
  const url = new URL(request.url)
  const headers = { 'cache-control': 'no-store', 'content-security-policy': SAGE_DOCUMENT_CSP }
  if (!isExactSageAppUrl(url)) return new Response(null, { status: 403, headers })
  if (url.pathname.startsWith('/.sage/')) return null
  if (url.pathname.startsWith('/assets/experts/') && Object.hasOwn(SAGE_EXPERT_AVATARS, url.pathname)) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } })
    }
    // Only build-sealed bytes are reachable; request paths never become filesystem paths.
    const bytes = Buffer.from(SAGE_EXPERT_AVATARS[url.pathname]!, 'base64')
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: {
        ...headers,
        'content-type': 'image/webp',
        'content-length': String(bytes.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  }
  if (url.pathname.startsWith('/assets/fonts/') && Object.hasOwn(SAGE_FONT_FILES, url.pathname)) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } })
    }
    // Only build-sealed bytes are reachable; request paths never become filesystem paths.
    const bytes = Buffer.from(SAGE_FONT_FILES[url.pathname]!, 'base64')
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: {
        ...headers,
        'content-type': 'font/woff2',
        'content-length': String(bytes.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  }
  if (url.pathname !== '/' && url.pathname !== '/index.html') return new Response(null, { status: 404, headers })
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } })
  }
  if (SAGE_DESKTOP_BUNDLE.length === 0) {
    return new Response(request.method === 'HEAD' ? null : 'Sage desktop build is missing. Run the shell build before launch.', {
      status: 503,
      headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' },
    })
  }
  const effectiveAppVersion = typeof appVersion === 'string' ? appVersion : documentAppVersion
  const versionMeta = typeof effectiveAppVersion === 'string' && effectiveAppVersion.trim() !== ''
    ? `<meta name="sage-app-version" content="${escapeHtmlAttr(effectiveAppVersion.trim())}">`
    : ''
  const headPrefix = versionMeta === ''
    ? SAGE_DOCUMENT_HEAD_PREFIX
    : SAGE_DOCUMENT_HEAD_PREFIX.replace('<head>', `<head>${versionMeta}`)
  const document = `${headPrefix}${SAGE_DESKTOP_BUNDLE}</script></body></html>`
  return new Response(request.method === 'HEAD' ? null : document, {
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  })
}

export interface BootUiSessionPayload {
  readonly draftsByMatter: Readonly<Record<string, string>>
  readonly commandRecents: readonly string[]
  readonly sidebarCollapsed: boolean
  readonly expandedSidebarGroups: readonly string[]
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function hasBootUiSessionContent(uiSession: BootUiSessionPayload | undefined): uiSession is BootUiSessionPayload {
  if (uiSession === undefined) return false
  return uiSession.sidebarCollapsed
    || uiSession.commandRecents.length > 0
    || uiSession.expandedSidebarGroups.length > 0
    || Object.keys(uiSession.draftsByMatter).length > 0
}

export async function applyDesktopDocumentTextScale(
  response: Response | null,
  request: Request,
  textScale: SageTextScaleName,
  uiSession?: BootUiSessionPayload,
): Promise<Response | null> {
  const injectUi = hasBootUiSessionContent(uiSession)
  if (response === null || (textScale === 'standard' && !injectUi) || request.method !== 'GET' || response.status !== 200) {
    return response
  }
  const pathname = new URL(request.url).pathname
  if (pathname !== '/' && pathname !== '/index.html') return response
  let html = await response.text()
  if (textScale !== 'standard') {
    html = html.replace('data-sage-text-scale="standard"', `data-sage-text-scale="${textScale}"`)
  }
  if (injectUi) {
    const encoded = escapeHtmlAttr(JSON.stringify(uiSession))
    html = html.replace('<html lang="zh-CN"', `<html lang="zh-CN" data-sage-ui-session="${encoded}"`)
  }
  return new Response(html, { status: response.status, headers: response.headers })
}
