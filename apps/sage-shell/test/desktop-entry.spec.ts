import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { SAGE_DOCUMENT_CSP } from '../src/product/contracts.js'

const bundle = vi.hoisted(() => ({
  script: 'window.desktopTest = true;',
  avatars: {} as Record<string, string>,
  fonts: {} as Record<string, string>,
}))
vi.mock('../src/main/desktop-bundle.js', () => ({
  get SAGE_DESKTOP_BUNDLE() { return bundle.script },
  get SAGE_EXPERT_AVATARS() { return bundle.avatars },
  get SAGE_FONT_FILES() { return bundle.fonts },
}))
import { assertDesktopBundleAvailable, serveDesktopDocument } from '../src/main/shell/desktop-document.js'

const request = (path: string, method = 'GET') => new Request(`dsh-app://app${path}`, { method })

describe('default desktop document', () => {
  it('serves the new desktop mount at both default paths with the existing security headers', async () => {
    for (const path of ['/', '/index.html']) {
      const response = serveDesktopDocument(request(path))
      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-security-policy')).toBe(SAGE_DOCUMENT_CSP)
      expect(response?.headers.get('cache-control')).toBe('no-store')
      const html = await response!.text()
      expect(html).toContain('id="sage-desktop-root"')
      expect(html).toContain('data-theme="sage"')
      expect(html).toContain('data-sage-style="sage"')
      expect(html).toContain('<title>Sage</title>')
      // 2026-11-15: the boot placeholder is branded and draggable, not a bare text line.
      expect(html).toContain('<div class="sage-boot" role="status"')
      expect(html).toContain('正在启动 Sage…')
      expect(html).toContain('-webkit-app-region:drag')
      expect(html).toContain('window.desktopTest = true;')
      expect(html).not.toMatch(/state-directory|review-bar|sage-matter-region|sage-sanbao:\/\//)
    }
  })

  it('serves the isolated Excel review document only with a UUID review hash', () => {
    const reviewId = 'abcdef12-3456-4abc-9def-0123456789ab'
    const response = serveDesktopDocument(request(`/index.html#excel-diff=${reviewId}`))
    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-security-policy')).toBe(SAGE_DOCUMENT_CSP)
    for (const bad of [
      '#excel-diff=abc',
      '#other',
      `#excel-diff=${reviewId}-extra`,
      `#excel-diff=${reviewId.toUpperCase()}`,
    ]) {
      expect(serveDesktopDocument(request(`/index.html${bad}`))?.status, bad).toBe(403)
    }
  })

  it('serves the exact matter-clipper document fragment and rejects every variant', () => {
    const response = serveDesktopDocument(request('/index.html#matter-clipper'))
    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-security-policy')).toBe(SAGE_DOCUMENT_CSP)
    for (const bad of ['#matter-clipper=1', '#Matter-Clipper', '#matter-clipper&x=1', '#matter-clipper/extra']) {
      expect(serveDesktopDocument(request(`/index.html${bad}`))?.status, bad).toBe(403)
    }
  })

  it('serves exactly the 53 bundled expert avatars under the unchanged CSP', async () => {
    const { loadExpertRendererAssets } = await import('../../../scripts/experts/renderer-assets.mjs')
    const { avatarAssets } = loadExpertRendererAssets()
    bundle.avatars = avatarAssets
    try {
      expect(Object.keys(avatarAssets)).toHaveLength(53)
      for (const [path, base64] of Object.entries(avatarAssets) as Array<[string, string]>) {
        const response = serveDesktopDocument(request(path))!
        expect(response.status, path).toBe(200)
        expect(response.headers.get('content-type')).toBe('image/webp')
        expect(response.headers.get('content-security-policy')).toBe(SAGE_DOCUMENT_CSP)
        expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from(base64, 'base64'))
        const head = serveDesktopDocument(request(path, 'HEAD'))!
        expect(head.status).toBe(200)
        expect(head.body).toBeNull()
        expect(Number(head.headers.get('content-length'))).toBe(Buffer.from(base64, 'base64').length)
        expect(serveDesktopDocument(request(path, 'POST'))?.status).toBe(405)
      }
      for (const path of [
        '/assets/experts/avatars/agt-999/light/list-64.webp',
        '/assets/experts/avatars/agt-001/dark/list-64.webp',
        '/assets/experts/avatars/agt-001/light/detail-256.webp',
        '/assets/experts/avatars/%61gt-001/light/list-64.webp',
        '/assets/experts/avatars/agt-001%2flight/list-64.webp',
        '/assets/experts/avatars/..%2fexpert-registry.json',
        '/assets/experts/avatars/AGT-001/light/list-64.webp',
        '/assets/experts/avatars/agt-001/light/list-64.webp/',
        '/assets/experts/toString',
      ]) expect(serveDesktopDocument(request(path))?.status, path).toBe(404)
      expect(serveDesktopDocument(request('/assets/experts/avatars/agt-001/light/list-64.webp?raw=1'))?.status).toBe(403)
      expect(serveDesktopDocument(request('/.sage/experts'))).toBeNull()
    } finally {
      bundle.avatars = {}
    }
  })

  it('serves all 7 bundled OFL WOFF2 fonts cleanly and rejects unknown font paths', async () => {
    const { loadFontRendererAssets } = await import('../../../scripts/fonts/font-assets.mjs')
    const { loadThemedExpertAvatarAssets } = await import('../../../scripts/experts/renderer-assets.mjs')
    const { fontAssets } = loadFontRendererAssets()
    const themedAvatars = loadThemedExpertAvatarAssets()
    bundle.fonts = fontAssets
    bundle.avatars = { ...bundle.avatars, ...themedAvatars }
    try {
      expect(Object.keys(fontAssets).sort()).toEqual([
        '/assets/fonts/atkinson-hyperlegible-400.woff2',
        '/assets/fonts/atkinson-hyperlegible-700.woff2',
        '/assets/fonts/cousine-400.woff2',
        '/assets/fonts/geist-var.woff2',
        '/assets/fonts/manrope-var.woff2',
        '/assets/fonts/noto-sans-sc-600.woff2',
        '/assets/fonts/space-grotesk-var.woff2',
      ])
      expect(Object.keys(themedAvatars)).toHaveLength(265)
      const themedRes = serveDesktopDocument(request('/assets/experts/themed/collage/mgt-001.webp'))!
      expect(themedRes.status).toBe(200)
      expect(themedRes.headers.get('content-type')).toBe('image/webp')
      for (const [path, base64] of Object.entries(fontAssets) as Array<[string, string]>) {
        const response = serveDesktopDocument(request(path))!
        expect(response.status, path).toBe(200)
        expect(response.headers.get('content-type')).toBe('font/woff2')
        expect(response.headers.get('content-security-policy')).toBe(SAGE_DOCUMENT_CSP)
        const bytes = Buffer.from(await response.arrayBuffer())
        expect(bytes.subarray(0, 4).toString('ascii')).toBe('wOF2')
        expect(bytes).toEqual(Buffer.from(base64, 'base64'))
        const head = serveDesktopDocument(request(path, 'HEAD'))!
        expect(head.status).toBe(200)
        expect(head.body).toBeNull()
        expect(serveDesktopDocument(request(path, 'POST'))?.status).toBe(405)
      }
      expect(serveDesktopDocument(request('/assets/fonts/noto-sans-sc-var.woff2'))?.status).toBe(404)
      expect(serveDesktopDocument(request('/assets/fonts/unknown.woff2'))?.status).toBe(404)
    } finally {
      bundle.fonts = {}
      bundle.avatars = {}
    }
  })

  it('never intercepts service paths or accepts alternate document origins', () => {
    expect(serveDesktopDocument(request('/.sage/state'))).toBeNull()
    expect(serveDesktopDocument(request('/unknown'))?.status).toBe(404)
    for (const url of ['https://app/index.html', 'dsh-app://app:99/index.html', 'dsh-app://app/index.html?mode=research']) {
      expect(serveDesktopDocument(new Request(url))?.status).toBe(403)
    }
  })

  it('terminates encoded document aliases before the legacy Host asset handler', async () => {
    const legacy = vi.fn(async () => new Response('old matter UI'))
    for (const path of ['/%69ndex.html', '/index%2ehtml', '/%2e%2e%2frenderer.js']) {
      const response = serveDesktopDocument(request(path)) ?? await legacy()
      expect(response.status).toBe(404)
      expect(await response.text()).not.toContain('old matter UI')
    }
    expect(legacy).not.toHaveBeenCalled()
  })

  it('refuses startup when the desktop bundle is empty and keeps the HTTP failure uncacheable', async () => {
    const previous = bundle.script
    bundle.script = ''
    try {
      expect(() => assertDesktopBundleAvailable()).toThrow('Sage desktop build is missing')
      const response = serveDesktopDocument(request('/index.html'))
      expect(response?.status).toBe(503)
      expect(response?.headers.get('cache-control')).toBe('no-store')
      expect(await response!.text()).toContain('Run the shell build')
      expect(serveDesktopDocument(request('/index.html', 'HEAD'))?.body).toBeNull()
    } finally {
      bundle.script = previous
    }
    expect(() => assertDesktopBundleAvailable()).not.toThrow()
  })

  it('handles HEAD without a body and rejects document writes', () => {
    expect(serveDesktopDocument(request('/index.html', 'HEAD'))?.body).toBeNull()
    expect(serveDesktopDocument(request('/index.html', 'POST'))?.status).toBe(405)
  })

  it('connects the document to the real main entry rather than an auxiliary window', () => {
    const entry = readFileSync(new URL('../src/main/index.ts', import.meta.url), 'utf8')
    expect(entry).toContain('serveDesktopDocument(request)')
    expect(entry).not.toContain('await launchSanbaoSurfaceFromEnv()')
    expect(entry).toContain('createSageWindow(framePolicy)')
    const bootstrap = entry.slice(entry.indexOf('async function bootstrap()'))
    const guard = bootstrap.indexOf('assertDesktopBundleAvailable()')
    const preLockConfigure = bootstrap.indexOf('configurePreLockElectronPaths(paths)')
    const rootGate = bootstrap.indexOf('await enforceElectronStartupRootGate(')
    const configure = bootstrap.indexOf('configureElectronPaths(paths)')
    // ADR-0518: the bundled-profile install moved inside reconcileGenerationPairingAtBoot
    // (main/runtime/generation-remint.ts); the call site is the ordering marker now.
    const generationReconcile = bootstrap.indexOf('await reconcileGenerationPairingAtBoot({')
    const ready = bootstrap.indexOf('await app.whenReady()')
    expect(guard).toBeGreaterThan(-1)
    // TRT-3: the bundle guard runs after Electron storage is isolated from the target root.
    // ADR-0675/0677 keep pre-lock Chromium storage in an OS temp directory through the root gate;
    // the real root binding happens only after the root gate admits the root.
    expect(guard).toBeGreaterThan(preLockConfigure)
    expect(guard).toBeLessThan(ready)
    expect(preLockConfigure).toBeLessThan(rootGate)
    expect(rootGate).toBeLessThan(configure)
    // `configurePreLockElectronPaths` already sits before bootstrap's first await (pinned by the
    // sage-data-isolation gate), so the guard inherits that ordering. Asserting it again here by
    // searching for the literal `await ` would match the prose in this file's own comments.
    expect(bootstrap).toContain('if (app.isPackaged)')
    expect(generationReconcile).toBeGreaterThan(configure)
    expect(generationReconcile).toBeLessThan(ready)
    // The callee must still own both facts the old inline block guaranteed: the install is
    // packaged-gated and actually calls installBundledProfileTemplate.
    const remintEntry = readFileSync(new URL('../src/main/runtime/generation-remint.ts', import.meta.url), 'utf8')
    const reconcileFn = remintEntry.slice(remintEntry.indexOf('export async function reconcileGenerationPairingAtBoot'))
    expect(reconcileFn).toContain('if (input.packaged)')
    expect(reconcileFn.indexOf('await installBundledProfileTemplate({')).toBeGreaterThan(-1)
    // Packaged first-launch pairing seals the staged template in-transaction.
    expect(reconcileFn).toContain('finalizeStage:')
    expect(reconcileFn).toContain('finalizeBundledTemplateStage')
    // Match the call, not its argument list: `await main(paths)` became
    // `await main(paths, trialScope)` in ADR-0371 and would break a literal again.
    expect(guard).toBeLessThan(bootstrap.indexOf('await main('))
    // ADR-0335 ordering: the reconciler runs after Electron is configured (its awaits must not
    // reopen the pre-configure window where Chromium's default userData IS the Sage root) and
    // before both the pristine admission and the install.
    const reconcile = bootstrap.indexOf('await reconcileProfileState({')
    const admission = bootstrap.indexOf('assertBundledProfileAdmissibleSync(paths)')
    expect(reconcile).toBeGreaterThan(configure)
    expect(admission).toBeGreaterThan(reconcile)
    expect(reconcile).toBeLessThan(generationReconcile)
  })
})
