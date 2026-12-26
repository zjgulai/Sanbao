import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

function isRegularFile(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return false
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function isExecutableFile(filePath) {
  if (!isRegularFile(filePath)) return false
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function readDirEntries(dirPath) {
  try {
    return readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
}

function parsePlaywrightRevision(name) {
  const match = /-(\d+)$/u.exec(name)
  return match !== null ? Number(match[1]) : -1
}

function comparePlaywrightBrowserDirs(a, b) {
  const aIsFull = a.startsWith('chromium-') ? 1 : 0
  const bIsFull = b.startsWith('chromium-') ? 1 : 0
  if (aIsFull !== bIsFull) return bIsFull - aIsFull
  const revDiff = parsePlaywrightRevision(b) - parsePlaywrightRevision(a)
  if (revDiff !== 0) return revDiff
  return b.localeCompare(a)
}

function findPlaywrightExecutableInCacheDir(cacheDir) {
  const browserDirs = readDirEntries(cacheDir)
    .filter((entry) => entry.isDirectory() && (entry.name.startsWith('chromium-') || entry.name.startsWith('chromium_headless_shell-')))
    .map((entry) => entry.name)
    .sort(comparePlaywrightBrowserDirs)

  for (const dirName of browserDirs) {
    const browserRoot = join(cacheDir, dirName)
    const subDirs = readDirEntries(browserRoot).filter((entry) => entry.isDirectory())

    if (process.platform === 'darwin') {
      for (const sub of subDirs) {
        if (!sub.name.startsWith('chrome-mac')) continue
        const subPath = join(browserRoot, sub.name)
        for (const appEntry of readDirEntries(subPath)) {
          if (!appEntry.isDirectory() || !appEntry.name.endsWith('.app')) continue
          const macOsDir = join(subPath, appEntry.name, 'Contents', 'MacOS')
          for (const binEntry of readDirEntries(macOsDir)) {
            const candidate = join(macOsDir, binEntry.name)
            if (isExecutableFile(candidate)) return candidate
          }
        }
      }
      for (const sub of subDirs) {
        if (!sub.name.startsWith('chrome-headless-shell-mac')) continue
        const candidate = join(browserRoot, sub.name, 'chrome-headless-shell')
        if (isExecutableFile(candidate)) return candidate
      }
    } else if (process.platform === 'linux') {
      for (const sub of subDirs) {
        if (!sub.name.startsWith('chrome-linux')) continue
        const candidate = join(browserRoot, sub.name, 'chrome')
        if (isExecutableFile(candidate)) return candidate
      }
      for (const sub of subDirs) {
        if (!sub.name.startsWith('chrome-headless-shell-linux')) continue
        const candidate = join(browserRoot, sub.name, 'chrome-headless-shell')
        if (isExecutableFile(candidate)) return candidate
      }
    }
  }

  return null
}

function findPlaywrightPackageExecutable() {
  const require = createRequire(import.meta.url)
  for (const pkgName of ['playwright', 'playwright-core']) {
    try {
      const mod = require(pkgName)
      const candidate = mod?.chromium?.executablePath?.()
      if (isRegularFile(candidate)) return candidate
    } catch {
      // Package not installed in this environment; continue fallback scan.
    }
  }
  return null
}

/**
 * Resolve the headless Chromium-family browser executable for Sage verification scripts.
 *
 * Resolution order:
 * 1. `SAGE_BROWSER_BIN` (strict: throws if set but not a regular file)
 * 2. `CHROME_BIN` (if set and points to a regular file)
 * 3. macOS Ego Lite application bundle locations
 * 4. Playwright bundled Chromium (package API, then cache directories)
 * 5. System Chromium locations
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null}
 */
export function resolveSageBrowserExecutable(env = process.env) {
  const explicitBin = env?.SAGE_BROWSER_BIN?.trim()
  if (explicitBin) {
    if (isRegularFile(explicitBin)) return explicitBin
    throw new Error(`SAGE_BROWSER_BIN is set but does not point to a regular file: ${explicitBin}`)
  }

  const envChromeBin = env?.CHROME_BIN?.trim()
  if (envChromeBin && isRegularFile(envChromeBin)) return envChromeBin

  const home = homedir()

  if (process.platform === 'darwin') {
    const egoLiteCandidates = [
      '/Applications/ego lite.app/Contents/MacOS/ego lite',
      '/Applications/Ego Lite.app/Contents/MacOS/Ego Lite',
      join(home, 'Applications', 'ego lite.app', 'Contents', 'MacOS', 'ego lite'),
      join(home, 'Applications', 'Ego Lite.app', 'Contents', 'MacOS', 'Ego Lite'),
    ]
    for (const candidate of egoLiteCandidates) {
      if (isRegularFile(candidate)) return candidate
    }
  }

  const playwrightPkgBin = findPlaywrightPackageExecutable()
  if (playwrightPkgBin !== null) return playwrightPkgBin

  const playwrightCacheDirs = [
    env?.PLAYWRIGHT_BROWSERS_PATH?.trim(),
    join(home, 'Library', 'Caches', 'ms-playwright'),
    join(home, '.cache', 'ms-playwright'),
  ].filter((dir) => typeof dir === 'string' && dir.length > 0)

  for (const cacheDir of playwrightCacheDirs) {
    const found = findPlaywrightExecutableInCacheDir(cacheDir)
    if (found !== null) return found
  }

  const systemChromiumCandidates = [
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Chromium.app/Contents/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]
  for (const candidate of systemChromiumCandidates) {
    if (isRegularFile(candidate)) return candidate
  }

  return null
}

/**
 * Poll a headless Chromium-family DevTools HTTP endpoint until a `page` target
 * with a `webSocketDebuggerUrl` is available.
 *
 * Some Chromium builds (including Ego Lite) emit `DevTools listening on ...`
 * ~300ms before registering the initial `about:blank` page target.
 *
 * @param {number} port
 * @param {number} [timeoutMs]
 * @returns {Promise<string>}
 */
export async function waitForBrowserPageTargetWsUrl(port, timeoutMs = 5000) {
  const start = Date.now()
  const deadline = start + timeoutMs
  const listUrl = `http://127.0.0.1:${String(port)}/json/list`
  const newTargetUrl = `http://127.0.0.1:${String(port)}/json/new?about:blank`
  let triedCreatePage = false

  while (true) {
    try {
      const resp = await fetch(listUrl)
      if (resp.ok) {
        const targets = await resp.json()
        if (Array.isArray(targets)) {
          const page = targets.find(
            (target) => target?.type === 'page' && typeof target.webSocketDebuggerUrl === 'string' && target.webSocketDebuggerUrl.length > 0,
          )
          if (page !== undefined) return page.webSocketDebuggerUrl
        }
      }
    } catch {
      // DevTools HTTP server may still be initializing; retry until deadline.
    }

    const now = Date.now()
    if (!triedCreatePage && now - start >= 1000) {
      triedCreatePage = true
      try {
        const createResp = await fetch(newTargetUrl, { method: 'PUT' })
        if (createResp.ok) {
          const created = await createResp.json()
          if (
            created?.type === 'page'
            && typeof created.webSocketDebuggerUrl === 'string'
            && created.webSocketDebuggerUrl.length > 0
          ) {
            return created.webSocketDebuggerUrl
          }
        }
      } catch {
        // Continue polling /json/list until deadline.
      }
    }

    if (Date.now() >= deadline) {
      throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for headless browser page target on port ${String(port)}`)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
  }
}
