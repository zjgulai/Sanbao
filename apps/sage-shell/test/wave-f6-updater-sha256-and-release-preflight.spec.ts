import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  autoUpdater: {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn(),
  },
}))

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import {
  UPDATER_INTEGRITY_FAILED_CODE,
  UPDATER_INTEGRITY_FAILED_MESSAGE,
  UPDATER_MANIFEST_SHA256_INVALID_CODE,
  createAppAutoUpdater,
  parseSquirrelManifest,
  type VerifiedDownloadedArchive,
} from '../src/main/shell/auto-updater.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { SettingsUpdaterSection } from '../src/product/app/desktop/settings/settings-updater-section.js'
import { ToplineUpdaterPill } from '../src/product/app/desktop/ui/topline-updater-pill.js'

const tempDirs: string[] = []
const servers: Server[] = []
const domCleanups: Array<() => void> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeFakeZipPayload(label: string): Buffer {
  // Minimal PK\x03\x04 local-file-header prefix + deterministic body bytes
  return Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
    Buffer.from(`Sage-mac-update-payload:${label}:${'X'.repeat(4096)}`, 'utf8'),
  ])
}

function digestHex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

async function startLocalUpdateServer(handler: Parameters<typeof createServer>[0]): Promise<{
  readonly server: Server
  readonly baseUrl: string
}> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const { port } = server.address() as AddressInfo
  return { server, baseUrl: `http://127.0.0.1:${String(port)}` }
}

async function mountWithBridge(
  element: ReactElement,
  routeFetch: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<{ readonly container: HTMLElement; readonly flushRoutes: () => Promise<void> }> {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
  })
  const g = globalThis as Record<string, unknown>
  const prevWindow = g.window
  const prevDocument = g.document
  const prevHTMLElement = g.HTMLElement
  const prevActEnv = g.IS_REACT_ACT_ENVIRONMENT
  const prevFetch = g.fetch

  const inFlight = new Set<Promise<Response>>()
  const trackedFetch = (url: string, init?: RequestInit): Promise<Response> => {
    const p = routeFetch(url, init).finally(() => { inFlight.delete(p) })
    inFlight.add(p)
    return p
  }
  const flushRoutes = async (): Promise<void> => {
    while (inFlight.size > 0) {
      await Promise.all([...inFlight])
    }
    await new Promise<void>((r) => setTimeout(r, 15))
  }

  g.window = dom.window
  g.document = dom.window.document
  g.HTMLElement = dom.window.HTMLElement
  g.IS_REACT_ACT_ENVIRONMENT = true
  g.fetch = trackedFetch

  const container = dom.window.document.getElementById('root')!
  let root: Root | null = null
  await act(async () => {
    root = createRoot(container)
    root.render(element)
  })
  domCleanups.push(() => {
    if (root !== null) {
      act(() => {
        root!.unmount()
      })
    }
    g.window = prevWindow
    g.document = prevDocument
    g.HTMLElement = prevHTMLElement
    g.IS_REACT_ACT_ENVIRONMENT = prevActEnv
    g.fetch = prevFetch
    dom.window.close()
  })
  return { container, flushRoutes }
}

afterEach(async () => {
  while (domCleanups.length > 0) {
    domCleanups.pop()!()
  }
  while (servers.length > 0) {
    const srv = servers.pop()!
    await new Promise<void>((resolveClose) => srv.close(() => resolveClose()))
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Wave F6-A (TKT-F6-01a / ADR-0703): auto-updater SHA-256 cryptographic verification & tamper quarantine', () => {
  it('Case 1: blocks 1-byte tampered .zip over real node:http, physically unlinks temp archive, calls install 0 times, and supports seller retry in 25 & 78', async () => {
    const sageRoot = makeTempDir('sage-f6a-root-case1-')
    const stagingDir = join(sageRoot, 'updates', 'staging')
    const authenticZip = makeFakeZipPayload('0.2.12-authentic')
    const authenticSha256 = digestHex(authenticZip)
    const tamperedZip = Buffer.from(authenticZip)
    tamperedZip[tamperedZip.length - 17] = tamperedZip[tamperedZip.length - 17]! ^ 0xff

    let serveTampered = true
    let zipDownloadHits = 0
    const { baseUrl } = await startLocalUpdateServer((req, res) => {
      if (req.url === '/releases/latest-mac.json') {
        const body = JSON.stringify({
          currentRelease: '0.2.12',
          version: '0.2.12',
          name: 'Sage 0.2.12',
          notes: 'Cryptographic updater hardening',
          pub_date: '2026-12-21T07:00:00.000Z',
          url: `${baseUrl}/releases/Sage-0.2.12-mac.zip`,
          sha256: authenticSha256,
        })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(body)
        return
      }
      if (req.url === '/releases/Sage-0.2.12-mac.zip') {
        zipDownloadHits += 1
        const payload = serveTampered ? tamperedZip : authenticZip
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-length': String(payload.byteLength),
        })
        res.end(payload)
        return
      }
      res.writeHead(404).end()
    })

    const installHook = vi.fn(async (_archive: VerifiedDownloadedArchive) => undefined)
    const beforeQuitAndInstall = vi.fn(async () => undefined)
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.11',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: `${baseUrl}/releases/latest-mac.json`,
      sageRoot,
      downloadStagingDir: stagingDir,
      allowLoopbackHttpFeedForTest: true,
      beforeQuitAndInstall,
      installVerifiedArchive: installHook,
      now: () => '2026-12-21T07:15:00.000Z',
    })

    const outcome = await updater.handle({ action: 'check' })
    expect(zipDownloadHits).toBe(1)
    expect(outcome).toMatchObject({
      state: 'refused',
      code: UPDATER_INTEGRITY_FAILED_CODE,
      status: {
        state: 'error',
        currentVersion: '0.2.11',
        availableVersion: null,
        reason: UPDATER_INTEGRITY_FAILED_MESSAGE,
      },
    })

    // Physical quarantine: zero .zip files remain in staging directory
    const remainingFiles = existsSync(stagingDir) ? readdirSync(stagingDir) : []
    expect(remainingFiles.filter((f) => f.endsWith('.zip'))).toEqual([])

    // Install attempt after tamper is strictly refused with 0 native installer calls
    const installAttempt = await updater.handle({ action: 'install' })
    expect(installAttempt).toMatchObject({ state: 'refused', code: 'update-not-downloaded' })
    expect(beforeQuitAndInstall).toHaveBeenCalledTimes(0)
    expect(installHook).toHaveBeenCalledTimes(0)

    // Local diagnostic audit file recorded quarantine truth
    const auditPath = join(sageRoot, DATA_FILES.logsUpdaterIntegrity)
    expect(existsSync(auditPath)).toBe(true)
    const auditDoc = JSON.parse(readFileSync(auditPath, 'utf8')) as {
      readonly schemaVersion: string
      readonly entries: ReadonlyArray<Record<string, unknown>>
    }
    expect(auditDoc.schemaVersion).toBe('sage.updater-integrity-audit.v1')
    expect(auditDoc.entries.at(-1)).toMatchObject({
      event: 'archive-integrity-quarantined',
      version: '0.2.12',
      expectedSha256: authenticSha256,
      actualSha256: digestHex(tamperedZip),
      quarantined: true,
      detail: 'sha256-mismatch',
    })

    // Wire real /.sage/external-link route and verify 25 (ToplineUpdaterPill) & 78 (SettingsUpdaterSection) UI projection + retry
    const providers = createUnavailableFirstService(null, { appUpdaterAction: updater.handle })
    const routeFetch = async (_url: string, init?: RequestInit): Promise<Response> =>
      handleSageServiceRequest(
        new Request('dsh-app://app/.sage/external-link', {
          method: init?.method ?? 'POST',
          headers: { 'content-type': 'application/json' },
          ...(init?.body === undefined ? {} : { body: String(init.body) }),
        }),
        { callerBinding: { correlation: 'f6a-case1' }, providers },
      )

    const pillView = await mountWithBridge(
      createElement(ToplineUpdaterPill, { updater: updater.status(), onOpenAbout: () => undefined }),
      routeFetch,
    )
    const pillBtn = pillView.container.querySelector<HTMLButtonElement>('button[data-updater-pill="error"]')!
    expect(pillBtn).not.toBeNull()
    expect(pillBtn.textContent).not.toContain('更新已就绪')
    expect(pillBtn.getAttribute('data-updater-reason')).toBe(UPDATER_INTEGRITY_FAILED_MESSAGE)
    expect(pillView.container.querySelector('[role="dialog"][aria-label="确认重启更新"]')).toBeNull()

    const settingsView = await mountWithBridge(
      createElement(SettingsUpdaterSection, { updater: updater.status() }),
      routeFetch,
    )
    expect(settingsView.container.textContent).toContain(UPDATER_INTEGRITY_FAILED_MESSAGE)
    expect(settingsView.container.textContent).not.toContain('更新已就绪（')
    expect(settingsView.container.querySelector('button[aria-label="重启并安装更新"]')).toBeNull()
    const retryBtn = settingsView.container.querySelector<HTMLButtonElement>('button[aria-label="检查应用更新"]')!
    expect(retryBtn.textContent).toBe('重试')

    // Fix server payload and click [重试] in 78 -> recovers cleanly to `更新已就绪`
    serveTampered = false
    await act(async () => {
      retryBtn.click()
      await settingsView.flushRoutes()
    })
    expect(zipDownloadHits).toBe(2)
    expect(updater.status().state).toBe('downloaded')
    expect(settingsView.container.textContent).toContain('更新已就绪（0.2.12）')
  })

  it('Case 2: fails closed without downloading or installing when latest-mac.json omits, blanks, or corrupts sha256', async () => {
    expect(parseSquirrelManifest({ url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip' })).toBeNull()
    expect(parseSquirrelManifest({ url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip', sha256: '' })).toBeNull()
    expect(parseSquirrelManifest({ url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip', sha256: '   ' })).toBeNull()
    expect(
      parseSquirrelManifest({
        url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip',
        sha256: 'a'.repeat(64),
        releases: [{ version: '0.2.12', updateTo: { url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip', sha256: 'b'.repeat(64) } }],
      }),
    ).toBeNull()

    const sageRoot = makeTempDir('sage-f6a-root-case2-')
    const stagingDir = join(sageRoot, 'updates', 'staging')
    let manifestMode: 'missing' | 'empty' = 'missing'
    let zipDownloadHits = 0

    const { baseUrl } = await startLocalUpdateServer((req, res) => {
      if (req.url === '/releases/latest-mac.json') {
        const doc = manifestMode === 'missing'
          ? { version: '0.2.12', url: `${baseUrl}/releases/Sage-0.2.12-mac.zip` }
          : { version: '0.2.12', url: `${baseUrl}/releases/Sage-0.2.12-mac.zip`, sha256: '' }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(doc))
        return
      }
      if (req.url === '/releases/Sage-0.2.12-mac.zip') {
        zipDownloadHits += 1
        res.writeHead(200, { 'content-type': 'application/zip' })
        res.end(makeFakeZipPayload('should-never-be-requested'))
        return
      }
      res.writeHead(404).end()
    })

    const installHook = vi.fn()
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.11',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: `${baseUrl}/releases/latest-mac.json`,
      sageRoot,
      downloadStagingDir: stagingDir,
      allowLoopbackHttpFeedForTest: true,
      installVerifiedArchive: installHook,
      now: () => '2026-12-21T07:16:00.000Z',
    })

    const missingOutcome = await updater.handle({ action: 'check' })
    expect(missingOutcome).toMatchObject({
      state: 'refused',
      code: UPDATER_MANIFEST_SHA256_INVALID_CODE,
      status: { state: 'error', reason: UPDATER_INTEGRITY_FAILED_MESSAGE },
    })
    expect(zipDownloadHits).toBe(0)

    manifestMode = 'empty'
    const emptyOutcome = await updater.handle({ action: 'check' })
    expect(emptyOutcome).toMatchObject({
      state: 'refused',
      code: UPDATER_MANIFEST_SHA256_INVALID_CODE,
      status: { state: 'error', reason: UPDATER_INTEGRITY_FAILED_MESSAGE },
    })
    expect(zipDownloadHits).toBe(0)
    expect(existsSync(stagingDir)).toBe(false)
    expect((await updater.handle({ action: 'install' })).state).toBe('refused')
    expect(installHook).toHaveBeenCalledTimes(0)
  })

  it('Case 3: admits authentic .zip whose streaming SHA-256 matches 64-hex digest (case-insensitive), transitions to 更新已就绪, and triggers restart install', async () => {
    const sageRoot = makeTempDir('sage-f6a-root-case3-')
    const stagingDir = join(sageRoot, 'updates', 'staging')
    const authenticZip = makeFakeZipPayload('0.2.12-ga-verified')
    const lowerSha256 = digestHex(authenticZip)
    const upperSha256 = lowerSha256.toUpperCase()

    const { baseUrl } = await startLocalUpdateServer((req, res) => {
      if (req.url === '/releases/latest-mac.json') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          currentRelease: '0.2.12',
          version: '0.2.12',
          name: 'Sage 0.2.12',
          notes: 'Verified SHA-256 release',
          pub_date: '2026-12-21T07:17:00.000Z',
          url: `${baseUrl}/releases/Sage-0.2.12-mac.zip`,
          sha256: upperSha256,
        }))
        return
      }
      if (req.url === '/releases/Sage-0.2.12-mac.zip') {
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-length': String(authenticZip.byteLength),
        })
        res.end(authenticZip)
        return
      }
      res.writeHead(404).end()
    })

    const lifecycleEvents: string[] = []
    let installedArchive: VerifiedDownloadedArchive | null = null
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.11',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: `${baseUrl}/releases/latest-mac.json`,
      sageRoot,
      downloadStagingDir: stagingDir,
      allowLoopbackHttpFeedForTest: true,
      beforeQuitAndInstall: async () => { lifecycleEvents.push('drain') },
      installVerifiedArchive: async (archive) => {
        installedArchive = archive
        lifecycleEvents.push('install')
      },
      now: () => '2026-12-21T07:18:00.000Z',
    })

    const checkOutcome = await updater.handle({ action: 'check' })
    expect(checkOutcome).toMatchObject({
      state: 'ok',
      status: {
        state: 'downloaded',
        currentVersion: '0.2.11',
        availableVersion: '0.2.12',
        releaseNotes: 'Verified SHA-256 release',
        downloadPercent: 100,
        reason: null,
      },
    })

    const providers = createUnavailableFirstService(null, { appUpdaterAction: updater.handle })
    const routeFetch = async (_url: string, init?: RequestInit): Promise<Response> =>
      handleSageServiceRequest(
        new Request('dsh-app://app/.sage/external-link', {
          method: init?.method ?? 'POST',
          headers: { 'content-type': 'application/json' },
          ...(init?.body === undefined ? {} : { body: String(init.body) }),
        }),
        { callerBinding: { correlation: 'f6a-case3' }, providers },
      )

    const pillView = await mountWithBridge(
      createElement(ToplineUpdaterPill, { updater: updater.status(), onOpenAbout: () => undefined }),
      routeFetch,
    )
    const readyPill = pillView.container.querySelector<HTMLButtonElement>('button[data-updater-pill="downloaded"]')!
    expect(readyPill.textContent).toBe('更新已就绪 v0.2.12')
    await act(async () => { readyPill.click() })
    const confirmRestartBtn = Array.from(pillView.container.querySelectorAll('button')).find(
      (btn) => btn.textContent === '立即重启更新',
    )!
    expect(confirmRestartBtn).toBeDefined()
    await act(async () => {
      confirmRestartBtn.click()
      await pillView.flushRoutes()
    })

    expect(lifecycleEvents).toEqual(['drain', 'install'])
    expect(installedArchive).toMatchObject({
      sha256: lowerSha256,
      bytes: authenticZip.byteLength,
      version: '0.2.12',
    })
    expect(existsSync(installedArchive!.filePath)).toBe(true)
  })

  it('follows up to 3 safe 301/302/307/308 redirects for feed and archive requests', async () => {
    const sageRoot = makeTempDir('sage-h1-redirect-ok-')
    const stagingDir = join(sageRoot, 'updates', 'staging')
    const authenticZip = makeFakeZipPayload('0.2.13-redirect')
    const sha256 = digestHex(authenticZip)
    const { baseUrl } = await startLocalUpdateServer((req, res) => {
      if (req.url === '/feed-hop-1') { res.writeHead(301, { location: '/feed-hop-2' }); res.end(); return }
      if (req.url === '/feed-hop-2') { res.writeHead(307, { location: `${baseUrl}/feed-hop-3` }); res.end(); return }
      if (req.url === '/feed-hop-3') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          currentRelease: '0.2.13',
          version: '0.2.13',
          name: 'Sage 0.2.13',
          notes: 'Redirected release',
          url: `${baseUrl}/zip-hop-1`,
          sha256,
          releases: [{
            version: '0.2.13',
            updateTo: { version: '0.2.13', url: `${baseUrl}/zip-hop-1`, sha256 },
          }],
        }))
        return
      }
      if (req.url === '/zip-hop-1') { res.writeHead(302, { location: '/zip-hop-2' }); res.end(); return }
      if (req.url === '/zip-hop-2') { res.writeHead(308, { location: '/zip-hop-3' }); res.end(); return }
      if (req.url === '/zip-hop-3') { res.writeHead(301, { location: '/zip-final' }); res.end(); return }
      if (req.url === '/zip-final') {
        res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(authenticZip.byteLength) })
        res.end(authenticZip)
        return
      }
      res.writeHead(404).end()
    })

    const installed = vi.fn(async () => undefined)
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.12',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: `${baseUrl}/feed-hop-1`,
      sageRoot,
      downloadStagingDir: stagingDir,
      allowLoopbackHttpFeedForTest: true,
      installVerifiedArchive: installed,
      now: () => '2026-12-21T07:20:00.000Z',
    })
    const outcome = await updater.handle({ action: 'check' })
    expect(outcome).toMatchObject({
      state: 'ok',
      status: { state: 'downloaded', availableVersion: '0.2.13', downloadPercent: 100 },
    })
  })

  it('revalidates every redirect hop and refuses private hosts, credentials, insecure URLs, and more than 3 hops', async () => {
    const credentialUrl = ['https:', '', 'user:pw@updates.sage.example', 'feed.json'].join('/')
    let hop4Hits = 0
    const { baseUrl } = await startLocalUpdateServer((req, res) => {
      if (req.url === '/feed-private') {
        res.writeHead(302, { location: 'https://169.254.169.254/latest-mac.json' })
        res.end()
        return
      }
      if (req.url === '/feed-credentials') {
        res.writeHead(302, { location: credentialUrl })
        res.end()
        return
      }
      if (req.url === '/feed-insecure') {
        res.writeHead(302, { location: 'http://updates.sage.example/feed.json' })
        res.end()
        return
      }
      if (req.url === '/hop0') { res.writeHead(302, { location: '/hop1' }); res.end(); return }
      if (req.url === '/hop1') { res.writeHead(302, { location: '/hop2' }); res.end(); return }
      if (req.url === '/hop2') { res.writeHead(307, { location: '/hop3' }); res.end(); return }
      if (req.url === '/hop3') { res.writeHead(308, { location: '/hop4' }); res.end(); return }
      if (req.url === '/hop4') {
        hop4Hits += 1
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          version: '0.2.13',
          url: `${baseUrl}/zip.zip`,
          sha256: 'a'.repeat(64),
        }))
        return
      }
      res.writeHead(404).end()
    })

    const checkFeed = async (feedPath: string) => {
      const sageRoot = makeTempDir('sage-h1-redirect-neg-')
      const updater = createAppAutoUpdater({
        platform: 'darwin',
        isPackaged: true,
        currentVersion: '0.2.12',
        buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
        feedUrl: `${baseUrl}${feedPath}`,
        sageRoot,
        downloadStagingDir: join(sageRoot, 'updates', 'staging'),
        allowLoopbackHttpFeedForTest: true,
        installVerifiedArchive: vi.fn(async () => undefined),
        now: () => '2026-12-21T07:21:00.000Z',
      })
      return updater.handle({ action: 'check' })
    }

    expect(await checkFeed('/feed-private')).toMatchObject({
      state: 'refused', code: 'update-check-failed', status: { state: 'error', reason: 'feed-host-refused' },
    })
    expect(await checkFeed('/feed-credentials')).toMatchObject({
      state: 'refused', code: 'update-check-failed', status: { state: 'error', reason: 'feed-credentials-refused' },
    })
    expect(await checkFeed('/feed-insecure')).toMatchObject({
      state: 'refused', code: 'update-check-failed', status: { state: 'error', reason: 'feed-url-insecure' },
    })
    expect(await checkFeed('/hop0')).toMatchObject({
      state: 'refused', code: 'update-check-failed', status: { state: 'error', reason: 'redirect-limit-exceeded' },
    })
    expect(hop4Hits).toBe(0)

    // Archive redirect to a private host is refused after the archive stream begins.
    const sageRoot = makeTempDir('sage-h1-redirect-archive-neg-')
    const stagingDir = join(sageRoot, 'updates', 'staging')
    const authenticZip = makeFakeZipPayload('0.2.13-archive-redirect-neg')
    const sha256 = digestHex(authenticZip)
    const archiveServer = await startLocalUpdateServer((req, res) => {
      if (req.url === '/feed.json') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ version: '0.2.13', url: `${archiveServer.baseUrl}/zip-redirect`, sha256 }))
        return
      }
      if (req.url === '/zip-redirect') {
        res.writeHead(302, { location: 'https://192.168.1.50/Sage.zip' })
        res.end()
        return
      }
      res.writeHead(404).end()
    })
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.12',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: `${archiveServer.baseUrl}/feed.json`,
      sageRoot,
      downloadStagingDir: stagingDir,
      allowLoopbackHttpFeedForTest: true,
      installVerifiedArchive: vi.fn(async () => undefined),
      now: () => '2026-12-21T07:22:00.000Z',
    })
    const archiveOutcome = await updater.handle({ action: 'check' })
    expect(archiveOutcome).toMatchObject({
      state: 'refused',
      code: UPDATER_INTEGRITY_FAILED_CODE,
      status: { state: 'error', reason: UPDATER_INTEGRITY_FAILED_MESSAGE },
    })
    const auditDoc = JSON.parse(readFileSync(join(sageRoot, DATA_FILES.logsUpdaterIntegrity), 'utf8')) as {
      readonly entries: ReadonlyArray<Record<string, unknown>>
    }
    expect(auditDoc.entries.at(-1)).toMatchObject({
      event: 'archive-download-failed',
      detail: 'feed-host-refused',
      quarantined: true,
    })
    expect(existsSync(stagingDir) ? readdirSync(stagingDir).filter((f) => f.endsWith('.zip')) : []).toEqual([])
  })
})
