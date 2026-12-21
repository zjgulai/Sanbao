/**
 * BC-20: macOS notarized Squirrel.Mac auto-updater coordinator.
 *
 * Security & release invariants:
 * - Fail closed on non-darwin platforms (`unsupported`), unpackaged or unnotarized builds
 *   (`disabled-unnotarized`, matching ADR-0539), and missing/non-HTTPS/private feed URLs
 *   (`unconfigured`). Zero network calls happen unless packaged, notarized, darwin, and HTTPS.
 * - `install` refuses unless an update has reached `downloaded`, awaits graceful root drain
 *   (`beforeQuitAndInstall`), and then invokes Electron's `autoUpdater.quitAndInstall()`.
 */
import { autoUpdater as electronBuiltinAutoUpdater } from 'electron'

import type {
  AppUpdaterActionOutcome,
  AppUpdaterActionRequest,
  AppUpdaterState,
  AppUpdaterStatus,
  ReadoutBuildStamp,
} from '../../appservice/contracts.js'
import { readArtifactBuildStamp } from './build-stamp.js'

const MAX_FEED_URL_LENGTH = 1024
const BLOCKED_FEED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '[::]',
  '[::1]',
])

function isPrivateOrLocalFeedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase()
  if (BLOCKED_FEED_HOSTS.has(host) || host.endsWith('.local')) return true
  if (host.startsWith('[')) {
    const inner = host.slice(1, -1)
    return inner === '::' || inner === '::1' || inner.startsWith('fe80:') || inner.startsWith('fc') || inner.startsWith('fd')
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host)
  if (ipv4 === null) return false
  const octets = ipv4.slice(1).map((n) => Number.parseInt(n, 10))
  if (octets.some((o) => o < 0 || o > 255)) return true
  const [a = 0, b = 0] = octets
  return a === 127 || a === 10 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function validateUpdateFeedUrl(raw: string | undefined | null):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly code: 'feed-url-missing' | 'feed-url-too-long' | 'feed-url-invalid' | 'feed-url-insecure' | 'feed-credentials-refused' | 'feed-host-refused' } {
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, code: 'feed-url-missing' }
  const trimmed = raw.trim()
  if (trimmed.length > MAX_FEED_URL_LENGTH) return { ok: false, code: 'feed-url-too-long' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'feed-url-invalid' }
  }
  if (parsed.protocol.toLowerCase() !== 'https:') return { ok: false, code: 'feed-url-insecure' }
  if (parsed.username !== '' || parsed.password !== '') return { ok: false, code: 'feed-credentials-refused' }
  if (isPrivateOrLocalFeedHost(parsed.hostname)) return { ok: false, code: 'feed-host-refused' }
  return { ok: true, url: parsed.toString() }
}

interface ParsedSemver {
  readonly major: number
  readonly minor: number
  readonly patch: number
  readonly pre: readonly string[]
}

function parseSemverParts(raw: string): ParsedSemver | null {
  const clean = raw.trim().replace(/^v/iu, '')
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u.exec(clean)
  if (match === null) return null
  return {
    major: Number.parseInt(match[1]!, 10),
    minor: Number.parseInt(match[2]!, 10),
    patch: Number.parseInt(match[3]!, 10),
    pre: match[4] === undefined ? [] : match[4].split('.'),
  }
}

export function compareSemver(current: string, candidate: string): number {
  const a = parseSemverParts(current)
  const b = parseSemverParts(candidate)
  if (a === null || b === null) return candidate.localeCompare(current)
  for (const [left, right] of [[a.major, b.major], [a.minor, b.minor], [a.patch, b.patch]] as const) {
    if (left !== right) return right > left ? 1 : -1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return -1
  if (b.pre.length === 0) return 1
  const len = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < len; i++) {
    const la = a.pre[i]
    const lb = b.pre[i]
    if (la === undefined) return 1
    if (lb === undefined) return -1
    if (la === lb) continue
    const na = /^\d+$/u.test(la) ? Number.parseInt(la, 10) : null
    const nb = /^\d+$/u.test(lb) ? Number.parseInt(lb, 10) : null
    if (na !== null && nb !== null) return nb > na ? 1 : -1
    if (na !== null) return 1
    if (nb !== null) return -1
    return lb.localeCompare(la)
  }
  return 0
}

export interface SquirrelJsonManifest {
  readonly url: string
  readonly name?: string
  readonly version?: string
  readonly notes?: string
  readonly pub_date?: string
  readonly sha256?: string
}

export function parseSquirrelManifest(raw: unknown): SquirrelJsonManifest | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (typeof record.url !== 'string') return null
  const validUrl = validateUpdateFeedUrl(record.url)
  if (!validUrl.ok) return null
  if (record.sha256 !== undefined && (typeof record.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(record.sha256))) {
    return null
  }
  const optionalString = (v: unknown): string | undefined => typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
  const name = optionalString(record.name)
  const version = optionalString(record.version)
  const notes = typeof record.notes === 'string' ? record.notes : undefined
  const pubDate = optionalString(record.pub_date)
  return {
    url: validUrl.url,
    ...(name === undefined ? {} : { name }),
    ...(version === undefined ? {} : { version }),
    ...(notes === undefined ? {} : { notes }),
    ...(pubDate === undefined ? {} : { pub_date: pubDate }),
    ...(typeof record.sha256 === 'string' ? { sha256: record.sha256 } : {}),
  }
}

export interface ElectronAutoUpdaterLike {
  setFeedURL(options: { readonly url: string; readonly serverType?: 'json' | 'default' }): void
  checkForUpdates(): void
  quitAndInstall(): void
  on(event: 'checking-for-update' | 'update-available' | 'update-not-available', listener: () => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  on(
    event: 'update-downloaded',
    listener: (event: unknown, releaseNotes: string, releaseName: string, releaseDate: Date, updateURL: string) => void,
  ): unknown
}

export interface AppAutoUpdaterDeps {
  readonly platform: NodeJS.Platform
  readonly isPackaged: boolean
  readonly currentVersion: string
  readonly buildStamp: ReadoutBuildStamp | null
  readonly feedUrl: string | undefined
  readonly electronAutoUpdater?: ElectronAutoUpdaterLike
  readonly beforeQuitAndInstall?: () => Promise<unknown>
  readonly now?: () => string
}

export interface AppAutoUpdaterController {
  readonly status: () => AppUpdaterStatus
  readonly handle: (request: AppUpdaterActionRequest) => Promise<AppUpdaterActionOutcome>
}

export function createAppAutoUpdater(deps: AppAutoUpdaterDeps): AppAutoUpdaterController {
  const now = deps.now ?? (() => new Date().toISOString())
  const eligiblePlatform = deps.platform === 'darwin'
  const eligibleNotarized = deps.isPackaged && deps.buildStamp?.notarized === true
  const validFeed = validateUpdateFeedUrl(deps.feedUrl)

  let state: AppUpdaterState = !eligiblePlatform
    ? 'unsupported'
    : !eligibleNotarized
      ? 'disabled-unnotarized'
      : !validFeed.ok
        ? 'unconfigured'
        : 'idle'
  let availableVersion: string | null = null
  let releaseNotes: string | null = null
  let checkedAt: string | null = null
  let reason: string | null = !eligiblePlatform
    ? 'darwin-only'
    : !eligibleNotarized
      ? 'notarized-release-required'
      : !validFeed.ok
        ? validFeed.code
        : null
  let initialized = false
  let checking = false

  const snapshot = (): AppUpdaterStatus => ({
    state,
    currentVersion: deps.currentVersion,
    availableVersion,
    releaseNotes,
    feedUrl: validFeed.ok ? validFeed.url : null,
    checkedAt,
    reason,
  })

  const ensureConfigured = (): { readonly ok: true } | { readonly ok: false; readonly code: string } => {
    if (!eligiblePlatform) return { ok: false, code: 'updater-unsupported-platform' }
    if (!eligibleNotarized) return { ok: false, code: 'updater-disabled-unnotarized' }
    if (!validFeed.ok) return { ok: false, code: 'updater-unconfigured' }
    const native = deps.electronAutoUpdater
    if (native === undefined) return { ok: false, code: 'updater-unavailable' }
    if (!initialized) {
      native.on('checking-for-update', () => {
        state = 'checking'
        reason = null
        checkedAt = now()
      })
      native.on('update-available', () => {
        state = 'available'
        reason = null
        checkedAt = now()
      })
      native.on('update-not-available', () => {
        state = 'up-to-date'
        availableVersion = null
        releaseNotes = null
        reason = null
        checkedAt = now()
      })
      native.on('update-downloaded', (_event, notes, releaseName) => {
        state = 'downloaded'
        availableVersion = typeof releaseName === 'string' && releaseName.trim() !== '' ? releaseName.trim() : availableVersion
        releaseNotes = typeof notes === 'string' && notes.trim() !== '' ? notes.trim() : releaseNotes
        reason = null
        checkedAt = now()
      })
      native.on('error', (error) => {
        state = 'error'
        reason = error instanceof Error && error.message.trim() !== '' ? error.message.slice(0, 240) : 'update-check-failed'
        checkedAt = now()
      })
      native.setFeedURL({ url: validFeed.url, serverType: 'json' })
      initialized = true
    }
    return { ok: true }
  }

  return {
    status: snapshot,
    async handle(request) {
      if (request.action === 'status') {
        return { state: 'ok', status: snapshot() }
      }
      if (request.action === 'install') {
        const ready = ensureConfigured()
        if (!ready.ok) return { state: 'refused', code: ready.code, status: snapshot() }
        if (state !== 'downloaded') {
          return { state: 'refused', code: 'update-not-downloaded', status: snapshot() }
        }
        try {
          await deps.beforeQuitAndInstall?.()
          deps.electronAutoUpdater!.quitAndInstall()
          return { state: 'ok', status: snapshot() }
        } catch (error) {
          state = 'error'
          reason = error instanceof Error ? error.message.slice(0, 240) : 'update-install-failed'
          return { state: 'refused', code: 'update-install-failed', status: snapshot() }
        }
      }
      const ready = ensureConfigured()
      if (!ready.ok) return { state: 'refused', code: ready.code, status: snapshot() }
      if (checking) return { state: 'ok', status: snapshot() }
      checking = true
      state = 'checking'
      reason = null
      checkedAt = now()
      try {
        deps.electronAutoUpdater!.checkForUpdates()
        return { state: 'ok', status: snapshot() }
      } catch (error) {
        state = 'error'
        reason = error instanceof Error ? error.message.slice(0, 240) : 'update-check-failed'
        return { state: 'refused', code: 'update-check-failed', status: snapshot() }
      } finally {
        checking = false
      }
    },
  }
}

export const PRODUCTION_UPDATE_FEED_URL = 'https://sagegogo.com/releases/latest-mac.json' as const

export function resolveMainUpdateFeedUrl(input: {
  readonly envFeedUrl?: string | undefined
  readonly buildStamp: ReadoutBuildStamp | null
}): string | undefined {
  const envOverride = typeof input.envFeedUrl === 'string' && input.envFeedUrl.trim() !== ''
    ? input.envFeedUrl.trim()
    : undefined
  const stampOverride = typeof input.buildStamp?.updateFeedUrl === 'string' && input.buildStamp.updateFeedUrl.trim() !== ''
    ? input.buildStamp.updateFeedUrl.trim()
    : undefined
  return envOverride
    ?? stampOverride
    ?? (input.buildStamp?.notarized === true ? PRODUCTION_UPDATE_FEED_URL : undefined)
}

export function createMainAutoUpdater(input: {
  readonly isPackaged: boolean
  readonly currentVersion: string
  readonly resourcesPath: string
  readonly beforeQuitAndInstall?: () => Promise<unknown>
}): AppAutoUpdaterController {
  const buildStamp = input.isPackaged ? readArtifactBuildStamp(input.resourcesPath) : null
  const feedUrl = resolveMainUpdateFeedUrl({
    envFeedUrl: process.env.SAGE_UPDATE_FEED_URL,
    buildStamp,
  })
  return createAppAutoUpdater({
    platform: process.platform,
    isPackaged: input.isPackaged,
    currentVersion: input.currentVersion,
    buildStamp,
    feedUrl,
    electronAutoUpdater: electronBuiltinAutoUpdater as unknown as ElectronAutoUpdaterLike,
    ...(input.beforeQuitAndInstall === undefined ? {} : { beforeQuitAndInstall: input.beforeQuitAndInstall }),
  })
}
