import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  autoUpdater: {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn(),
  },
}))

import {
  compareSemver,
  createAppAutoUpdater,
  createMainAutoUpdater,
  parseSquirrelManifest,
  stageLocalFeedWithNativeUpdater,
  validateUpdateFeedUrl,
  type ElectronAutoUpdaterLike,
} from '../src/main/shell/auto-updater.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { DESKTOP_COPY } from '../src/product/app/desktop/ui/copy-catalog.js'
import { DESKTOP_COPY_EN } from '../src/product/app/desktop/ui/copy-catalog-en.js'
import { getDesktopCopy, loadDesktopCopyPack, resolveDesktopLocale } from '../src/product/app/desktop/ui/i18n.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function makeMockNativeUpdater() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const native: ElectronAutoUpdaterLike = {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? []
      list.push(cb)
      listeners.set(event, list)
      return native
    }),
  }
  const emit = (event: string, ...args: unknown[]) => {
    for (const cb of listeners.get(event) ?? []) cb(...args)
  }
  return { native, emit }
}

function makeOnceNativeUpdater() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const onceEvents: string[] = []
  const removedEvents: string[] = []
  const native: ElectronAutoUpdaterLike = {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn(),
    once: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      onceEvents.push(event)
      const set = listeners.get(event) ?? new Set()
      set.add(cb)
      listeners.set(event, set)
      return native
    }),
    removeListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      removedEvents.push(event)
      listeners.get(event)?.delete(cb)
      return native
    }),
  }
  const emit = (event: string, ...args: unknown[]) => {
    const set = listeners.get(event)
    if (set === undefined) return
    for (const cb of [...set]) {
      set.delete(cb)
      cb(...args)
    }
  }
  const listenerCount = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  return { native, emit, onceEvents, removedEvents, listenerCount }
}

describe('BC-20: macOS notarized auto-updater coordinator & manifest CLI', () => {
  it('validates HTTPS public feed URLs and blocks private/local/insecure targets', () => {
    expect(validateUpdateFeedUrl(undefined)).toEqual({ ok: false, code: 'feed-url-missing' })
    expect(validateUpdateFeedUrl('not a url')).toEqual({ ok: false, code: 'feed-url-invalid' })
    expect(validateUpdateFeedUrl('http://updates.example.com/feed.json')).toEqual({ ok: false, code: 'feed-url-insecure' })
    expect(validateUpdateFeedUrl('https://user:pass@updates.example.com/feed.json')).toEqual({ ok: false, code: 'feed-credentials-refused' })
    for (const badHost of [
      'https://localhost/feed.json',
      'https://127.0.0.1/feed.json',
      'https://192.168.1.50/feed.json',
      'https://10.0.0.1/feed.json',
      'https://172.16.4.1/feed.json',
      'https://169.254.169.254/latest',
      'https://[::1]/feed.json',
      'https://macbook.local/feed.json',
    ]) {
      expect(validateUpdateFeedUrl(badHost), badHost).toEqual({ ok: false, code: 'feed-host-refused' })
    }
    expect(validateUpdateFeedUrl('https://updates.sage.example/darwin-arm64/feed.json')).toEqual({
      ok: true,
      url: 'https://updates.sage.example/darwin-arm64/feed.json',
    })
  })

  it('parses valid Squirrel JSON manifests and compares semver cleanly', () => {
    expect(parseSquirrelManifest(null)).toBeNull()
    expect(parseSquirrelManifest({ url: 'http://bad.example/app.zip' })).toBeNull()
    expect(parseSquirrelManifest({ url: 'https://cdn.example/app.zip', sha256: 'not-hex' })).toBeNull()
    const valid = parseSquirrelManifest({
      url: 'https://cdn.example/Sage-0.2.2.zip',
      name: 'Sage 0.2.2',
      version: '0.2.2',
      notes: 'Release notes',
      pub_date: '2026-12-07T08:00:00Z',
      sha256: 'a'.repeat(64),
    })
    expect(valid).toEqual({
      url: 'https://cdn.example/Sage-0.2.2.zip',
      name: 'Sage 0.2.2',
      version: '0.2.2',
      notes: 'Release notes',
      pub_date: '2026-12-07T08:00:00Z',
      sha256: 'a'.repeat(64),
    })
    expect(compareSemver('0.2.1', '0.2.2')).toBe(1)
    expect(compareSemver('0.2.2', '0.2.1')).toBe(-1)
    expect(compareSemver('0.2.2-beta.1', '0.2.2')).toBe(1)
    expect(compareSemver('v0.3.0', '0.3.0')).toBe(0)

    const sha = 'a'.repeat(64)
    const consistent = {
      url: 'https://cdn.example/Sage-0.2.2.zip',
      version: '0.2.2',
      currentRelease: '0.2.2',
      sha256: sha,
      releases: [{
        version: '0.2.2',
        updateTo: { version: '0.2.2', url: 'https://cdn.example/Sage-0.2.2.zip', sha256: sha },
      }],
    }
    expect(parseSquirrelManifest(consistent)).toMatchObject({ version: '0.2.2', url: 'https://cdn.example/Sage-0.2.2.zip' })
    expect(parseSquirrelManifest({
      ...consistent,
      releases: [{ version: '0.2.2', updateTo: { version: '0.2.2', url: 'https://evil.example/Sage-0.2.2.zip', sha256: sha } }],
    })).toBeNull()
    expect(parseSquirrelManifest({
      ...consistent,
      releases: [{ version: '0.2.2', updateTo: { version: '0.2.3', url: 'https://cdn.example/Sage-0.2.2.zip', sha256: sha } }],
    })).toBeNull()
    expect(parseSquirrelManifest({
      ...consistent,
      releases: [{ version: '0.2.3', updateTo: { version: '0.2.2', url: 'https://cdn.example/Sage-0.2.2.zip', sha256: sha } }],
    })).toBeNull()
    expect(parseSquirrelManifest({ ...consistent, currentRelease: '0.2.3' })).toBeNull()
    expect(parseSquirrelManifest({
      ...consistent,
      releases: [{ version: '0.2.2', updateTo: { version: '0.2.2', url: 'http://cdn.example/Sage-0.2.2.zip', sha256: sha } }],
    })).toBeNull()
  })

  it('uses once + finally cleanup for staged local feed updates and settles update-not-available', async () => {
    const localFeed = '/tmp/sage-verified-local-feed.json'
    const first = makeOnceNativeUpdater()
    const firstPromise = stageLocalFeedWithNativeUpdater(first.native, localFeed)
    expect([...first.onceEvents].sort()).toEqual(['error', 'update-downloaded', 'update-not-available'])
    expect(first.listenerCount()).toBe(3)
    first.emit('update-downloaded')
    await expect(firstPromise).resolves.toBeUndefined()
    expect(first.listenerCount()).toBe(0)
    expect(first.removedEvents).toHaveLength(3)
    expect(first.native.setFeedURL).toHaveBeenCalledWith({
      url: pathToFileURL(localFeed).toString(),
      serverType: 'json',
    })

    const noUpdate = makeOnceNativeUpdater()
    const noUpdatePromise = stageLocalFeedWithNativeUpdater(noUpdate.native, localFeed)
    noUpdate.emit('update-not-available')
    await expect(noUpdatePromise).rejects.toThrow('update-not-available')
    expect(noUpdate.listenerCount()).toBe(0)

    const failing = makeOnceNativeUpdater()
    const failingPromise = stageLocalFeedWithNativeUpdater(failing.native, localFeed)
    failing.emit('error', new Error('native-stage-failed'))
    await expect(failingPromise).rejects.toThrow('native-stage-failed')
    expect(failing.listenerCount()).toBe(0)

    const throwing = makeOnceNativeUpdater()
    ;(throwing.native.checkForUpdates as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('check-throw') })
    await expect(stageLocalFeedWithNativeUpdater(throwing.native, localFeed)).rejects.toThrow('check-throw')
    expect(throwing.listenerCount()).toBe(0)
  })

  it('does not accumulate listeners across repeated staging cycles', async () => {
    const emitter = makeOnceNativeUpdater()
    for (let i = 0; i < 5; i += 1) {
      const promise = stageLocalFeedWithNativeUpdater(emitter.native, '/tmp/feed.json')
      expect(emitter.listenerCount()).toBe(3)
      if (i % 2 === 0) {
        emitter.emit('update-downloaded')
        await expect(promise).resolves.toBeUndefined()
      } else {
        emitter.emit('update-not-available')
        await expect(promise).rejects.toThrow('update-not-available')
      }
      expect(emitter.listenerCount()).toBe(0)
    }
    expect(emitter.native.on).not.toHaveBeenCalled()
    expect(emitter.removedEvents).toHaveLength(15)
  })

  it('fails closed on non-darwin, unpackaged/unnotarized, and unconfigured builds without touching native updater', async () => {
    const mockLinux = makeMockNativeUpdater()
    const linuxUpdater = createAppAutoUpdater({
      platform: 'linux',
      isPackaged: true,
      currentVersion: '0.2.1',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: 'https://updates.sage.example/feed.json',
      electronAutoUpdater: mockLinux.native,
    })
    expect(linuxUpdater.status().state).toBe('unsupported')
    expect((await linuxUpdater.handle({ action: 'check' })).code).toBe('updater-unsupported-platform')
    expect(mockLinux.native.checkForUpdates).not.toHaveBeenCalled()

    const mockInternal = makeMockNativeUpdater()
    const unnotarized = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.1',
      buildStamp: { distribution: 'internal', trialBuild: true, notarized: false },
      feedUrl: 'https://updates.sage.example/feed.json',
      electronAutoUpdater: mockInternal.native,
    })
    expect(unnotarized.status().state).toBe('disabled-unnotarized')
    expect((await unnotarized.handle({ action: 'check' })).code).toBe('updater-disabled-unnotarized')
    expect((await unnotarized.handle({ action: 'install' })).code).toBe('updater-disabled-unnotarized')
    expect(mockInternal.native.setFeedURL).not.toHaveBeenCalled()

    const unconfigured = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.1',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: undefined,
      electronAutoUpdater: mockInternal.native,
    })
    expect(unconfigured.status().state).toBe('unconfigured')
    expect((await unconfigured.handle({ action: 'check' })).code).toBe('updater-unconfigured')
  })

  it('runs check -> update-downloaded -> drains before quitAndInstall on notarized darwin builds', async () => {
    const { native, emit } = makeMockNativeUpdater()
    const events: string[] = []
    const beforeQuitAndInstall = vi.fn(async () => { events.push('drain') })
    ;(native.quitAndInstall as ReturnType<typeof vi.fn>).mockImplementation(() => { events.push('quitAndInstall') })

    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.1',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: 'https://updates.sage.example/darwin/feed.json',
      electronAutoUpdater: native,
      beforeQuitAndInstall,
      now: () => '2026-12-07T16:00:00.000Z',
    })

    expect(updater.status().state).toBe('idle')
    const checkOutcome = await updater.handle({ action: 'check' })
    expect(checkOutcome.state).toBe('ok')
    expect(native.setFeedURL).toHaveBeenCalledWith({
      url: 'https://updates.sage.example/darwin/feed.json',
      serverType: 'json',
    })
    expect(native.checkForUpdates).toHaveBeenCalledTimes(1)

    // Refuses install before update-downloaded fires
    const prematureInstall = await updater.handle({ action: 'install' })
    expect(prematureInstall).toMatchObject({ state: 'refused', code: 'update-not-downloaded' })

    emit('update-not-available')
    expect(updater.status().state).toBe('up-to-date')

    emit('update-available')
    expect(updater.status().state).toBe('available')

    emit('update-downloaded', {}, 'Security and stability fixes', '0.2.2', new Date('2026-12-07T16:00:00Z'), 'https://updates.sage.example/Sage-0.2.2.zip')
    expect(updater.status()).toMatchObject({
      state: 'downloaded',
      availableVersion: '0.2.2',
      releaseNotes: 'Security and stability fixes',
    })

    const installOutcome = await updater.handle({ action: 'install' })
    expect(installOutcome.state).toBe('ok')
    expect(events).toEqual(['drain', 'quitAndInstall'])
  })

  it('routes /.sage/external-link updater actions end-to-end and rejects invalid actions with 400', async () => {
    const { native } = makeMockNativeUpdater()
    const updater = createAppAutoUpdater({
      platform: 'darwin',
      isPackaged: true,
      currentVersion: '0.2.1',
      buildStamp: { distribution: 'release', trialBuild: false, notarized: true },
      feedUrl: 'https://updates.sage.example/darwin/feed.json',
      electronAutoUpdater: native,
      now: () => '2026-12-07T16:00:00.000Z',
    })
    const providers = createUnavailableFirstService(null, {
      appUpdaterAction: updater.handle,
    })
    const post = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/external-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 'bc20' }, providers },
    )

    const statusRes = await (await post({ updater: { action: 'status' } })).json() as Record<string, unknown>
    expect(statusRes).toMatchObject({ state: 'ok', status: { state: 'idle', currentVersion: '0.2.1' } })

    const checkRes = await (await post({ updater: { action: 'check' } })).json() as Record<string, unknown>
    expect(checkRes).toMatchObject({ state: 'ok', status: { state: 'checking', currentVersion: '0.2.1' } })

    const prematureInstallRes = await (await post({ updater: { action: 'install' } })).json() as Record<string, unknown>
    expect(prematureInstallRes).toMatchObject({ state: 'refused', code: 'update-not-downloaded' })

    const badRes = await post({ updater: { action: 'bogus' } })
    expect(badRes.status).toBe(400)

    const releaseDir = makeTempDir('sage-main-updater-release-')
    writeFileSync(join(releaseDir, 'sage-build.json'), JSON.stringify({
      schemaVersion: 4,
      product: { distribution: 'release', trialBuild: false },
      signing: { mode: 'developer-id', notarized: true },
    }), 'utf8')
    const mainReleaseUpdater = createMainAutoUpdater({
      isPackaged: true,
      currentVersion: '0.2.7',
      resourcesPath: releaseDir,
    })
    expect(mainReleaseUpdater.status()).toMatchObject({
      state: 'idle',
      currentVersion: '0.2.7',
      feedUrl: 'https://sagegogo.com/releases/latest-mac.json',
    })
  })

  it('writes Squirrel feed manifest only for notarized Accepted release builds via write-update-manifest.mjs', async () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
    const scriptPath = join(repoRoot, 'packaging-sage', 'scripts', 'write-update-manifest.mjs')
    const { buildUpdateManifest } = await import(scriptPath) as {
      buildUpdateManifest: (input: Record<string, unknown>) => Record<string, string>
    }

    const dir = makeTempDir('sage-manifest-')
    const zipPath = join(dir, 'Sage-0.2.2-arm64-mac.zip')
    const dmgPath = join(dir, 'Sage-0.2.2-arm64.dmg')
    const receiptPath = join(dir, 'receipt.json')
    const badReceiptPath = join(dir, 'bad-receipt.json')
    const outPath = join(dir, 'feed.json')
    const dmgPayload = Buffer.from([0x01])
    writeFileSync(zipPath, 'fake-notarized-zip-payload')
    writeFileSync(dmgPath, dmgPayload)
    writeFileSync(receiptPath, JSON.stringify({ schemaVersion: 'sage.notarization-receipt.v1', status: 'Accepted', distribution: 'release' }))
    writeFileSync(badReceiptPath, JSON.stringify({ schemaVersion: 'sage.notarization-receipt.v1', status: 'Invalid', distribution: 'release' }))

    expect(() => buildUpdateManifest({ version: '0.2.2', zipPath, releaseUrl: 'https://cdn.example/Sage.zip', distribution: 'internal', notarized: true })).toThrow()
    expect(() => buildUpdateManifest({ version: '0.2.2', zipPath, releaseUrl: 'https://cdn.example/Sage.zip', distribution: 'release', notarized: false })).toThrow()
    expect(() => buildUpdateManifest({ version: '0.2.2', zipPath, releaseUrl: 'http://cdn.example/Sage.zip', distribution: 'release', notarized: true })).toThrow()

    execFileSync('node', [
      scriptPath,
      '--version', '0.2.2',
      '--zip', zipPath,
      '--dmg', dmgPath,
      '--url', 'https://updates.sage.example/Sage-0.2.2-arm64-mac.zip',
      '--receipt', receiptPath,
      '--out', outPath,
      '--notes', 'Signed release 0.2.2',
    ], { stdio: 'pipe' })

    const written = JSON.parse(readFileSync(outPath, 'utf8')) as Record<string, unknown>
    expect(written).toMatchObject({
      currentRelease: '0.2.2',
      releases: [
        {
          version: '0.2.2',
          updateTo: {
            version: '0.2.2',
            url: 'https://updates.sage.example/Sage-0.2.2-arm64-mac.zip',
            name: 'Sage 0.2.2',
            notes: 'Signed release 0.2.2',
          },
        },
      ],
      url: 'https://updates.sage.example/Sage-0.2.2-arm64-mac.zip',
      name: 'Sage 0.2.2',
      version: '0.2.2',
      notes: 'Signed release 0.2.2',
    })
    expect(written.sha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(written.dmg_sha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(written.dmg_url).toBe('https://updates.sage.example/Sage-0.2.2-arm64.dmg')
    expect(Number(written.dmg_size_mb)).toBeGreaterThan(0)

    expect(() => execFileSync('node', [
      scriptPath,
      '--version', '0.2.2',
      '--zip', zipPath,
      '--dmg', dmgPath,
      '--url', 'https://updates.sage.example/Sage-0.2.2-arm64-mac.zip',
      '--receipt', badReceiptPath,
      '--out', outPath,
    ], { stdio: 'pipe' })).toThrow()
  })
})

describe('BC-21: bilingual dictionary parity and copy hygiene', () => {
  it('maintains 1:1 section and key parity with DESKTOP_COPY and contains no forbidden internal terms', async () => {
    const zhGroups = Object.keys(DESKTOP_COPY).sort()
    const enGroups = Object.keys(DESKTOP_COPY_EN).sort()
    expect(enGroups).toEqual(zhGroups)

    const forbidden = /\b(?:Host|Matter|Issue|Token|Qoder)\b/u
    for (const group of zhGroups) {
      const zhRecord = DESKTOP_COPY[group as keyof typeof DESKTOP_COPY] as Record<string, string>
      const enRecord = DESKTOP_COPY_EN[group as keyof typeof DESKTOP_COPY_EN] as Record<string, string>
      expect(Object.keys(enRecord).sort(), `group=${group}`).toEqual(Object.keys(zhRecord).sort())
      for (const [key, value] of Object.entries(enRecord)) {
        expect(typeof value, `${group}.${key}`).toBe('string')
        expect(value.trim().length, `${group}.${key} non-empty`).toBeGreaterThan(0)
        expect(value, `${group}.${key} forbidden term`).not.toMatch(forbidden)
      }
    }

    expect(resolveDesktopLocale('en')).toBe('en')
    expect(resolveDesktopLocale('zh')).toBe('zh')
    expect(resolveDesktopLocale('fr')).toBe('zh')
    expect(getDesktopCopy('en')).toBe(DESKTOP_COPY_EN)
    expect(getDesktopCopy('zh')).toBe(DESKTOP_COPY)
    await expect(loadDesktopCopyPack('en')).resolves.toBe(DESKTOP_COPY_EN)
    await expect(loadDesktopCopyPack('zh')).resolves.toBe(DESKTOP_COPY)
  })
})
