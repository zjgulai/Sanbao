/**
 * BC-20 + TKT-F6-01a (ADR-0703): macOS notarized Squirrel.Mac auto-updater coordinator with
 * fail-closed SHA-256 package integrity verification and immediate tamper quarantine.
 *
 * Security & release invariants:
 * - Fail closed on non-darwin platforms (`unsupported`), unpackaged or unnotarized builds
 *   (`disabled-unnotarized`, matching ADR-0539), and missing/non-HTTPS/private feed URLs
 *   (`unconfigured`). Zero network calls happen unless packaged, notarized, darwin, and valid URL.
 * - `latest-mac.json` MUST carry a valid 64-character hexadecimal `sha256` digest; missing or
 *   malformed `sha256` fails closed before any archive download starts.
 * - Downloaded `.zip` archives are hashed via streaming `node:crypto` `createHash('sha256')` and
 *   compared in constant time (`timingSafeEqual`) against `latest-mac.json` `sha256` BEFORE state
 *   transitions to `downloaded` or any handoff to native installer (`quitAndInstall`).
 * - Any digest mismatch or truncated byte stream immediately physically deletes (`unlinkSync`)
 *   the unverified temporary `.zip`, records a local audit entry, and projects a zero-jargon
 *   seller recovery prompt (`UPDATER_INTEGRITY_FAILED_MESSAGE`) supporting `[重试]`.
 */
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
} from 'node:fs'
import { get as httpGet, type IncomingMessage } from 'node:http'
import { get as httpsGet } from 'node:https'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { autoUpdater as electronBuiltinAutoUpdater } from 'electron'

import type {
  AppUpdaterActionOutcome,
  AppUpdaterActionRequest,
  AppUpdaterState,
  AppUpdaterStatus,
  ReadoutBuildStamp,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { readArtifactBuildStamp } from './build-stamp.js'

export const UPDATER_INTEGRITY_FAILED_MESSAGE = '更新包完整性校验未通过，已拦截安装，可点击重试' as const
export const UPDATER_INTEGRITY_FAILED_CODE = 'update-integrity-failed' as const
export const UPDATER_MANIFEST_SHA256_INVALID_CODE = 'update-manifest-sha256-invalid' as const
export const D97_DEFERRED_UPDATE_MESSAGE = '当前有运行中任务，完成后自动重启更新' as const

export interface D97StorageUpdateLockStatus {
  readonly activeRunningTasks: number
  readonly deferredInstallOnIdle: boolean
  readonly message: string | null
}

let d97UpdateLockState: { activeRunningTasks: number; deferredInstallOnIdle: boolean; message: string | null } = {
  activeRunningTasks: 0,
  deferredInstallOnIdle: false,
  message: null,
}

export function readD97UpdateLockStatus(): D97StorageUpdateLockStatus {
  return Object.freeze({ ...d97UpdateLockState })
}

export function requestInstallWhenIdle(
  activeRunningTasks: number,
  onInstallReady?: () => void,
): D97StorageUpdateLockStatus {
  const count = Number.isFinite(activeRunningTasks) ? Math.max(0, Math.floor(activeRunningTasks)) : 0
  if (count > 0) {
    d97UpdateLockState = {
      activeRunningTasks: count,
      deferredInstallOnIdle: true,
      message: D97_DEFERRED_UPDATE_MESSAGE,
    }
    return readD97UpdateLockStatus()
  }
  d97UpdateLockState = {
    activeRunningTasks: 0,
    deferredInstallOnIdle: false,
    message: null,
  }
  onInstallReady?.()
  return readD97UpdateLockStatus()
}

export function syncD97ActiveRunningTasks(
  activeRunningTasks: number,
  onInstallReady?: () => void,
): D97StorageUpdateLockStatus {
  const count = Number.isFinite(activeRunningTasks) ? Math.max(0, Math.floor(activeRunningTasks)) : 0
  const shouldTrigger = d97UpdateLockState.deferredInstallOnIdle && count === 0
  d97UpdateLockState = {
    activeRunningTasks: count,
    deferredInstallOnIdle: count > 0 ? d97UpdateLockState.deferredInstallOnIdle : false,
    message: count > 0 && d97UpdateLockState.deferredInstallOnIdle ? D97_DEFERRED_UPDATE_MESSAGE : null,
  }
  if (shouldTrigger) onInstallReady?.()
  return readD97UpdateLockStatus()
}

const MAX_FEED_URL_LENGTH = 1024
const MAX_MANIFEST_BYTES = 256 * 1024
const MAX_AUDIT_ENTRIES = 64
const REQUEST_TIMEOUT_MS = 30_000
const MAX_REDIRECT_HOPS = 3
const UPDATE_REDIRECT_STATUSES = new Set([301, 302, 307, 308])
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/u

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

export interface ValidateUpdateUrlOptions {
  readonly allowLoopbackHttpForTest?: boolean | undefined
}

export function validateUpdateFeedUrl(
  raw: string | undefined | null,
  options?: ValidateUpdateUrlOptions,
):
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
  if (parsed.username !== '' || parsed.password !== '') return { ok: false, code: 'feed-credentials-refused' }
  const protocol = parsed.protocol.toLowerCase()
  const isLoopbackTestHttp = options?.allowLoopbackHttpForTest === true
    && protocol === 'http:'
    && parsed.hostname === '127.0.0.1'
  if (!isLoopbackTestHttp) {
    if (protocol !== 'https:') return { ok: false, code: 'feed-url-insecure' }
    if (isPrivateOrLocalFeedHost(parsed.hostname)) return { ok: false, code: 'feed-host-refused' }
  }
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
  readonly sha256: string
  readonly name?: string
  readonly version?: string
  readonly notes?: string
  readonly pub_date?: string
}

function normalizeSha256Hex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!SHA256_HEX_RE.test(trimmed)) return null
  return trimmed.toLowerCase()
}

export function parseSquirrelManifest(
  raw: unknown,
  options?: ValidateUpdateUrlOptions,
): SquirrelJsonManifest | null {
  if (!isRecord(raw)) return null
  if (typeof raw.url !== 'string') return null
  const validUrl = validateUpdateFeedUrl(raw.url, options)
  if (!validUrl.ok) return null

  const normalizedSha256 = normalizeSha256Hex(raw.sha256)
  if (normalizedSha256 === null) return null

  const optionalString = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
  const topVersion = optionalString(raw.version)
  const topCurrentRelease = optionalString(raw.currentRelease)
  if (topVersion !== undefined && topCurrentRelease !== undefined && topVersion !== topCurrentRelease) return null
  const version = topVersion ?? topCurrentRelease
  const matchesTopVersion = (value: unknown): boolean => {
    if (value === undefined) return true
    const nestedVersion = optionalString(value)
    return nestedVersion !== undefined && version !== undefined && nestedVersion === version
  }
  const matchesTopUrl = (value: unknown): boolean => {
    if (value === undefined) return true
    if (typeof value !== 'string') return false
    const nestedUrl = validateUpdateFeedUrl(value, options)
    return nestedUrl.ok && nestedUrl.url === validUrl.url
  }

  if (raw.releases !== undefined) {
    if (!Array.isArray(raw.releases)) return null
    for (const entry of raw.releases) {
      if (!isRecord(entry)) return null
      if (entry.version !== undefined && !matchesTopVersion(entry.version)) return null
      if (entry.updateTo === undefined) continue
      if (!isRecord(entry.updateTo)) return null
      const updateTo = entry.updateTo
      if (updateTo.sha256 !== undefined) {
        const nestedSha = normalizeSha256Hex(updateTo.sha256)
        if (nestedSha === null || nestedSha !== normalizedSha256) return null
      }
      if (!matchesTopUrl(updateTo.url)) return null
      if (!matchesTopVersion(updateTo.version)) return null
    }
  }

  const name = optionalString(raw.name)
  const notes = typeof raw.notes === 'string' ? raw.notes : undefined
  const pubDate = optionalString(raw.pub_date)
  return {
    url: validUrl.url,
    sha256: normalizedSha256,
    ...(name === undefined ? {} : { name }),
    ...(version === undefined ? {} : { version }),
    ...(notes === undefined ? {} : { notes }),
    ...(pubDate === undefined ? {} : { pub_date: pubDate }),
  }
}

export function computeFileSha256Stream(
  filePath: string,
): Promise<{ readonly sha256: string; readonly bytes: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256')
    let bytes = 0
    const stream = createReadStream(filePath)
    stream.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      bytes += buf.byteLength
      hash.update(buf)
    })
    stream.on('error', (err) => rejectPromise(err))
    stream.on('end', () => {
      resolvePromise({ sha256: hash.digest('hex').toLowerCase(), bytes })
    })
  })
}

export type UpdateArchiveIntegrityResult =
  | {
      readonly ok: true
      readonly sha256: string
      readonly bytes: number
    }
  | {
      readonly ok: false
      readonly reason: 'invalid-expected-sha256' | 'archive-missing' | 'archive-symlink-refused' | 'download-truncated' | 'sha256-mismatch' | 'archive-read-failed'
      readonly expectedSha256: string | null
      readonly actualSha256: string | null
      readonly quarantined: boolean
    }

function quarantineUnverifiedArchive(filePath: string): boolean {
  try {
    if (!existsSync(filePath)) return false
    unlinkSync(filePath)
    return true
  } catch {
    return false
  }
}

export async function verifyDownloadedUpdateArchive(input: {
  readonly filePath: string
  readonly expectedSha256: string
  readonly expectedBytes?: number | null | undefined
}): Promise<UpdateArchiveIntegrityResult> {
  const expectedHex = normalizeSha256Hex(input.expectedSha256)
  if (expectedHex === null) {
    const quarantined = quarantineUnverifiedArchive(input.filePath)
    return {
      ok: false,
      reason: 'invalid-expected-sha256',
      expectedSha256: null,
      actualSha256: null,
      quarantined,
    }
  }
  let st
  try {
    st = lstatSync(input.filePath)
  } catch {
    return {
      ok: false,
      reason: 'archive-missing',
      expectedSha256: expectedHex,
      actualSha256: null,
      quarantined: false,
    }
  }
  if (!st.isFile() || st.isSymbolicLink()) {
    const quarantined = quarantineUnverifiedArchive(input.filePath)
    return {
      ok: false,
      reason: 'archive-symlink-refused',
      expectedSha256: expectedHex,
      actualSha256: null,
      quarantined,
    }
  }
  let hashed: { readonly sha256: string; readonly bytes: number }
  try {
    hashed = await computeFileSha256Stream(input.filePath)
  } catch {
    const quarantined = quarantineUnverifiedArchive(input.filePath)
    return {
      ok: false,
      reason: 'archive-read-failed',
      expectedSha256: expectedHex,
      actualSha256: null,
      quarantined,
    }
  }
  if (
    typeof input.expectedBytes === 'number'
    && Number.isFinite(input.expectedBytes)
    && input.expectedBytes >= 0
    && hashed.bytes !== input.expectedBytes
  ) {
    const quarantined = quarantineUnverifiedArchive(input.filePath)
    return {
      ok: false,
      reason: 'download-truncated',
      expectedSha256: expectedHex,
      actualSha256: hashed.sha256,
      quarantined,
    }
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex')
  const actualBuf = Buffer.from(hashed.sha256, 'hex')
  const matched = expectedBuf.byteLength === 32
    && actualBuf.byteLength === 32
    && timingSafeEqual(expectedBuf, actualBuf)
  if (!matched) {
    const quarantined = quarantineUnverifiedArchive(input.filePath)
    return {
      ok: false,
      reason: 'sha256-mismatch',
      expectedSha256: expectedHex,
      actualSha256: hashed.sha256,
      quarantined,
    }
  }
  return { ok: true, sha256: hashed.sha256, bytes: hashed.bytes }
}

export interface UpdaterIntegrityAuditRecord {
  readonly at: string
  readonly event:
    | 'manifest-fetch-failed'
    | 'manifest-sha256-rejected'
    | 'archive-download-failed'
    | 'archive-integrity-quarantined'
    | 'archive-integrity-verified'
    | 'install-toctou-quarantined'
  readonly feedUrl: string
  readonly version: string | null
  readonly expectedSha256: string | null
  readonly actualSha256: string | null
  readonly quarantined: boolean
  readonly detail: string
}

interface UpdaterIntegrityAuditEnvelope {
  readonly schemaVersion: 'sage.updater-integrity-audit.v1'
  readonly entries: readonly UpdaterIntegrityAuditRecord[]
}

function appendUpdaterIntegrityAudit(sageRoot: string | undefined, record: UpdaterIntegrityAuditRecord): void {
  if (typeof sageRoot !== 'string' || sageRoot.trim() === '') return
  try {
    const auditPath = join(sageRoot, DATA_FILES.logsUpdaterIntegrity)
    let existing: readonly UpdaterIntegrityAuditRecord[] = []
    if (existsSync(auditPath)) {
      try {
        const parsed = JSON.parse(readFileSync(auditPath, 'utf8')) as unknown
        if (isRecord(parsed) && Array.isArray(parsed.entries)) {
          existing = parsed.entries.filter((row): row is UpdaterIntegrityAuditRecord => isRecord(row) && typeof row.event === 'string')
        }
      } catch {
        existing = []
      }
    }
    const next: UpdaterIntegrityAuditEnvelope = {
      schemaVersion: 'sage.updater-integrity-audit.v1',
      entries: [...existing, record].slice(-MAX_AUDIT_ENTRIES),
    }
    writeAtomicJson0600(auditPath, next)
  } catch {
    // Diagnostic audit persistence must never crash the main process.
  }
}

function openSingleValidatedRequest(targetUrl: string): Promise<IncomingMessage> {
  const parsed = new URL(targetUrl)
  const getter = parsed.protocol === 'http:' ? httpGet : httpsGet
  return new Promise((resolvePromise, rejectPromise) => {
    const req = getter(targetUrl, { timeout: REQUEST_TIMEOUT_MS }, (res) => {
      resolvePromise(res)
    })
    req.on('timeout', () => {
      req.destroy(new Error('update-request-timeout'))
    })
    req.on('error', (err) => rejectPromise(err))
  })
}

async function openValidatedRequest(
  targetUrl: string,
  options?: ValidateUpdateUrlOptions,
): Promise<IncomingMessage> {
  let currentUrl = targetUrl
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    // Every hop re-validates protocol, credentials, and private-host rules before any request.
    const checked = validateUpdateFeedUrl(currentUrl, options)
    if (!checked.ok) throw new Error(checked.code)
    const res = await openSingleValidatedRequest(checked.url)
    const status = res.statusCode ?? 0
    if (!UPDATE_REDIRECT_STATUSES.has(status)) return res
    const locationHeader = res.headers.location
    res.on('error', () => { /* redirect body is drained and discarded */ })
    res.resume()
    const rawLocation = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader
    if (typeof rawLocation !== 'string' || rawLocation.trim() === '') {
      throw new Error('redirect-location-missing')
    }
    if (hop >= MAX_REDIRECT_HOPS) throw new Error('redirect-limit-exceeded')
    let nextUrl: string
    try {
      nextUrl = new URL(rawLocation, checked.url).toString()
    } catch {
      throw new Error('redirect-location-invalid')
    }
    currentUrl = nextUrl
  }
  throw new Error('redirect-limit-exceeded')
}

async function fetchManifestJson(
  feedUrl: string,
  options?: ValidateUpdateUrlOptions,
): Promise<{ readonly ok: true; readonly parsedJson: unknown } | { readonly ok: false; readonly detail: string }> {
  let res: IncomingMessage
  try {
    res = await openValidatedRequest(feedUrl, options)
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'manifest-network-error' }
  }
  if (res.statusCode !== 200) {
    res.resume()
    return { ok: false, detail: `manifest-http-${String(res.statusCode ?? 0)}` }
  }
  return new Promise((resolvePromise) => {
    const chunks: Buffer[] = []
    let total = 0
    let overflow = false
    res.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buf.byteLength
      if (total > MAX_MANIFEST_BYTES) {
        overflow = true
        res.destroy()
        return
      }
      chunks.push(buf)
    })
    res.on('error', () => {
      resolvePromise({ ok: false, detail: overflow ? 'manifest-too-large' : 'manifest-stream-error' })
    })
    res.on('close', () => {
      if (overflow) {
        resolvePromise({ ok: false, detail: 'manifest-too-large' })
      }
    })
    res.on('end', () => {
      if (overflow) return
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolvePromise({ ok: true, parsedJson: JSON.parse(text) as unknown })
      } catch {
        resolvePromise({ ok: false, detail: 'manifest-invalid-json' })
      }
    })
  })
}

async function streamDownloadArchiveToDisk(input: {
  readonly archiveUrl: string
  readonly destinationPath: string
  readonly options?: ValidateUpdateUrlOptions | undefined
  readonly onProgress?: ((percent: number) => void) | undefined
}): Promise<
  | { readonly ok: true; readonly expectedBytes: number | null; readonly receivedBytes: number }
  | { readonly ok: false; readonly detail: string }
> {
  let res: IncomingMessage
  try {
    res = await openValidatedRequest(input.archiveUrl, input.options)
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'archive-network-error' }
  }
  if (res.statusCode !== 200) {
    res.resume()
    return { ok: false, detail: `archive-http-${String(res.statusCode ?? 0)}` }
  }
  const rawLen = res.headers['content-length']
  const parsedLen = typeof rawLen === 'string' && /^\d+$/u.test(rawLen.trim())
    ? Number.parseInt(rawLen.trim(), 10)
    : null
  return new Promise((resolvePromise) => {
    const out = createWriteStream(input.destinationPath, { flags: 'wx', mode: 0o600 })
    let receivedBytes = 0
    let settled = false
    const fail = (detail: string) => {
      if (settled) return
      settled = true
      res.destroy()
      out.destroy()
      quarantineUnverifiedArchive(input.destinationPath)
      resolvePromise({ ok: false, detail })
    }
    res.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      receivedBytes += buf.byteLength
      if (parsedLen !== null && parsedLen > 0) {
        input.onProgress?.(Math.max(0, Math.min(99, Math.floor((receivedBytes * 100) / parsedLen))))
      }
    })
    res.on('aborted', () => fail('archive-stream-aborted'))
    res.on('error', () => fail('archive-stream-error'))
    out.on('error', () => fail('archive-disk-write-error'))
    res.pipe(out)
    out.on('finish', () => {
      if (settled) return
      if (!res.complete) {
        fail('archive-response-incomplete')
        return
      }
      settled = true
      resolvePromise({ ok: true, expectedBytes: parsedLen, receivedBytes })
    })
  })
}

export interface VerifiedDownloadedArchive {
  readonly filePath: string
  readonly sha256: string
  readonly bytes: number
  readonly version: string | null
  readonly sourceUrl: string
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
  once?(event: string, listener: (...args: unknown[]) => void): unknown
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown
  off?(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface AppAutoUpdaterDeps {
  readonly platform: NodeJS.Platform
  readonly isPackaged: boolean
  readonly currentVersion: string
  readonly buildStamp: ReadoutBuildStamp | null
  readonly feedUrl: string | undefined
  readonly electronAutoUpdater?: ElectronAutoUpdaterLike
  readonly beforeQuitAndInstall?: () => Promise<unknown>
  readonly stageVerifiedArchive?: (archive: VerifiedDownloadedArchive, manifest: SquirrelJsonManifest) => Promise<void>
  readonly installVerifiedArchive?: (archive: VerifiedDownloadedArchive) => Promise<void> | void
  readonly sageRoot?: string | undefined
  readonly downloadStagingDir?: string | undefined
  readonly allowLoopbackHttpFeedForTest?: boolean | undefined
  readonly now?: () => string
}

export interface AppAutoUpdaterController {
  readonly status: () => AppUpdaterStatus
  readonly handle: (request: AppUpdaterActionRequest) => Promise<AppUpdaterActionOutcome>
}

export function createAppAutoUpdater(deps: AppAutoUpdaterDeps): AppAutoUpdaterController {
  const now = deps.now ?? (() => new Date().toISOString())
  const urlOptions: ValidateUpdateUrlOptions = {
    allowLoopbackHttpForTest: deps.allowLoopbackHttpFeedForTest === true,
  }
  const eligiblePlatform = deps.platform === 'darwin'
  const eligibleNotarized = deps.isPackaged && deps.buildStamp?.notarized === true
  const validFeed = validateUpdateFeedUrl(deps.feedUrl, urlOptions)
  const resolvedStagingDir = deps.downloadStagingDir
    ?? (typeof deps.sageRoot === 'string' && deps.sageRoot.trim() !== ''
      ? join(deps.sageRoot, 'updates', 'staging')
      : undefined)
  const useVerifiedProtocolPipeline = resolvedStagingDir !== undefined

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
  let downloadPercent: number | undefined = undefined
  let verifiedArchive: VerifiedDownloadedArchive | null = null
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
    ...(typeof downloadPercent === 'number' ? { downloadPercent } : {}),
  })

  const clearPreviousVerifiedArchives = (keepPath?: string): void => {
    if (resolvedStagingDir === undefined || !existsSync(resolvedStagingDir)) return
    try {
      for (const entry of readdirSync(resolvedStagingDir)) {
        const candidate = join(resolvedStagingDir, entry)
        if (keepPath !== undefined && candidate === keepPath) continue
        if (entry.endsWith('.zip')) quarantineUnverifiedArchive(candidate)
      }
    } catch {
      // Best-effort staging hygiene.
    }
  }

  const ensureConfigured = (): { readonly ok: true } | { readonly ok: false; readonly code: string } => {
    if (!eligiblePlatform) return { ok: false, code: 'updater-unsupported-platform' }
    if (!eligibleNotarized) return { ok: false, code: 'updater-disabled-unnotarized' }
    if (!validFeed.ok) return { ok: false, code: 'updater-unconfigured' }
    if (useVerifiedProtocolPipeline) {
      if (deps.electronAutoUpdater === undefined && deps.installVerifiedArchive === undefined) {
        return { ok: false, code: 'updater-unavailable' }
      }
      return { ok: true }
    }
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

  const runVerifiedProtocolCheck = async (): Promise<AppUpdaterActionOutcome> => {
    const feedUrl = validFeed.ok ? validFeed.url : ''
    const fetched = await fetchManifestJson(feedUrl, urlOptions)
    if (!fetched.ok) {
      state = 'error'
      availableVersion = null
      downloadPercent = undefined
      verifiedArchive = null
      reason = fetched.detail.slice(0, 240)
      checkedAt = now()
      appendUpdaterIntegrityAudit(deps.sageRoot, {
        at: checkedAt,
        event: 'manifest-fetch-failed',
        feedUrl,
        version: null,
        expectedSha256: null,
        actualSha256: null,
        quarantined: false,
        detail: fetched.detail,
      })
      return { state: 'refused', code: 'update-check-failed', status: snapshot() }
    }

    const manifest = parseSquirrelManifest(fetched.parsedJson, urlOptions)
    if (manifest === null) {
      state = 'error'
      availableVersion = null
      releaseNotes = null
      downloadPercent = undefined
      verifiedArchive = null
      reason = UPDATER_INTEGRITY_FAILED_MESSAGE
      checkedAt = now()
      appendUpdaterIntegrityAudit(deps.sageRoot, {
        at: checkedAt,
        event: 'manifest-sha256-rejected',
        feedUrl,
        version: isRecord(fetched.parsedJson) && typeof fetched.parsedJson.version === 'string'
          ? fetched.parsedJson.version
          : null,
        expectedSha256: null,
        actualSha256: null,
        quarantined: false,
        detail: 'manifest missing valid 64-hex sha256 or HTTPS url',
      })
      return { state: 'refused', code: UPDATER_MANIFEST_SHA256_INVALID_CODE, status: snapshot() }
    }

    if (manifest.version !== undefined && compareSemver(deps.currentVersion, manifest.version) <= 0) {
      state = 'up-to-date'
      availableVersion = null
      releaseNotes = null
      downloadPercent = undefined
      verifiedArchive = null
      reason = null
      checkedAt = now()
      return { state: 'ok', status: snapshot() }
    }

    mkdirSync(resolvedStagingDir!, { recursive: true, mode: 0o700 })
    const safeVersionTag = (manifest.version ?? 'next').replace(/[^0-9A-Za-z._-]/gu, '_')
    const candidatePath = join(resolvedStagingDir!, `Sage-${safeVersionTag}-${randomUUID()}.zip`)

    state = 'downloading'
    availableVersion = manifest.version ?? null
    releaseNotes = manifest.notes && manifest.notes.trim() !== '' ? manifest.notes.trim() : null
    downloadPercent = 0
    reason = null
    checkedAt = now()

    const downloaded = await streamDownloadArchiveToDisk({
      archiveUrl: manifest.url,
      destinationPath: candidatePath,
      options: urlOptions,
      onProgress: (pct) => { downloadPercent = pct },
    })
    if (!downloaded.ok) {
      quarantineUnverifiedArchive(candidatePath)
      state = 'error'
      availableVersion = null
      downloadPercent = undefined
      verifiedArchive = null
      reason = UPDATER_INTEGRITY_FAILED_MESSAGE
      checkedAt = now()
      appendUpdaterIntegrityAudit(deps.sageRoot, {
        at: checkedAt,
        event: 'archive-download-failed',
        feedUrl,
        version: manifest.version ?? null,
        expectedSha256: manifest.sha256,
        actualSha256: null,
        quarantined: true,
        detail: downloaded.detail,
      })
      return { state: 'refused', code: UPDATER_INTEGRITY_FAILED_CODE, status: snapshot() }
    }

    const integrity = await verifyDownloadedUpdateArchive({
      filePath: candidatePath,
      expectedSha256: manifest.sha256,
      expectedBytes: downloaded.expectedBytes,
    })
    if (!integrity.ok) {
      quarantineUnverifiedArchive(candidatePath)
      state = 'error'
      availableVersion = null
      downloadPercent = undefined
      verifiedArchive = null
      reason = UPDATER_INTEGRITY_FAILED_MESSAGE
      checkedAt = now()
      appendUpdaterIntegrityAudit(deps.sageRoot, {
        at: checkedAt,
        event: 'archive-integrity-quarantined',
        feedUrl,
        version: manifest.version ?? null,
        expectedSha256: integrity.expectedSha256,
        actualSha256: integrity.actualSha256,
        quarantined: true,
        detail: integrity.reason,
      })
      return { state: 'refused', code: UPDATER_INTEGRITY_FAILED_CODE, status: snapshot() }
    }

    clearPreviousVerifiedArchives(candidatePath)
    const candidateRecord: VerifiedDownloadedArchive = {
      filePath: candidatePath,
      sha256: integrity.sha256,
      bytes: integrity.bytes,
      version: manifest.version ?? null,
      sourceUrl: manifest.url,
    }
    if (deps.stageVerifiedArchive !== undefined) {
      try {
        await deps.stageVerifiedArchive(candidateRecord, manifest)
      } catch (error) {
        quarantineUnverifiedArchive(candidatePath)
        state = 'error'
        availableVersion = null
        downloadPercent = undefined
        verifiedArchive = null
        reason = error instanceof Error && error.message.trim() !== ''
          ? error.message.slice(0, 240)
          : 'update-stage-failed'
        checkedAt = now()
        return { state: 'refused', code: 'update-check-failed', status: snapshot() }
      }
    }
    verifiedArchive = candidateRecord
    state = 'downloaded'
    downloadPercent = 100
    reason = null
    checkedAt = now()
    appendUpdaterIntegrityAudit(deps.sageRoot, {
      at: checkedAt,
      event: 'archive-integrity-verified',
      feedUrl,
      version: manifest.version ?? null,
      expectedSha256: integrity.sha256,
      actualSha256: integrity.sha256,
      quarantined: false,
      detail: `verified ${String(integrity.bytes)} bytes`,
    })
    return { state: 'ok', status: snapshot() }
  }

  return {
    status: snapshot,
    async handle(request) {
      if (request.action === 'status') {
        return { state: 'ok', status: snapshot() }
      }
      if (request.action === 'install') {
        if (d97UpdateLockState.activeRunningTasks > 0 || d97UpdateLockState.deferredInstallOnIdle) {
          d97UpdateLockState = {
            ...d97UpdateLockState,
            deferredInstallOnIdle: true,
            message: D97_DEFERRED_UPDATE_MESSAGE,
          }
          return { state: 'refused', code: 'update-deferred-running-tasks', status: snapshot() }
        }
        const ready = ensureConfigured()
        if (!ready.ok) return { state: 'refused', code: ready.code, status: snapshot() }
        if (state !== 'downloaded') {
          return { state: 'refused', code: 'update-not-downloaded', status: snapshot() }
        }
        if (useVerifiedProtocolPipeline) {
          if (verifiedArchive === null) {
            state = 'error'
            reason = UPDATER_INTEGRITY_FAILED_MESSAGE
            return { state: 'refused', code: UPDATER_INTEGRITY_FAILED_CODE, status: snapshot() }
          }
          const recheck = await verifyDownloadedUpdateArchive({
            filePath: verifiedArchive.filePath,
            expectedSha256: verifiedArchive.sha256,
            expectedBytes: verifiedArchive.bytes,
          })
          if (!recheck.ok) {
            quarantineUnverifiedArchive(verifiedArchive.filePath)
            const failedVersion = verifiedArchive.version
            verifiedArchive = null
            state = 'error'
            availableVersion = null
            downloadPercent = undefined
            reason = UPDATER_INTEGRITY_FAILED_MESSAGE
            checkedAt = now()
            appendUpdaterIntegrityAudit(deps.sageRoot, {
              at: checkedAt,
              event: 'install-toctou-quarantined',
              feedUrl: validFeed.ok ? validFeed.url : '',
              version: failedVersion,
              expectedSha256: recheck.expectedSha256,
              actualSha256: recheck.actualSha256,
              quarantined: true,
              detail: recheck.reason,
            })
            return { state: 'refused', code: UPDATER_INTEGRITY_FAILED_CODE, status: snapshot() }
          }
        }
        try {
          await deps.beforeQuitAndInstall?.()
          if (useVerifiedProtocolPipeline && deps.installVerifiedArchive !== undefined && verifiedArchive !== null) {
            await deps.installVerifiedArchive(verifiedArchive)
          } else {
            deps.electronAutoUpdater!.quitAndInstall()
          }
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
      downloadPercent = undefined
      checkedAt = now()
      try {
        if (useVerifiedProtocolPipeline) {
          return await runVerifiedProtocolCheck()
        }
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

type NativeStageEvent = 'update-downloaded' | 'error' | 'update-not-available'

function subscribeNativeStageOnce(
  updater: ElectronAutoUpdaterLike,
  event: NativeStageEvent,
  listener: (...args: unknown[]) => void,
): void {
  const emitter = updater as unknown as {
    once?: (event: string, listener: (...args: unknown[]) => void) => unknown
    on?: (event: string, listener: (...args: unknown[]) => void) => unknown
  }
  if (typeof emitter.once === 'function') emitter.once(event, listener)
  else if (typeof emitter.on === 'function') emitter.on(event, listener)
}

function unsubscribeNativeStage(
  updater: ElectronAutoUpdaterLike,
  event: NativeStageEvent,
  listener: (...args: unknown[]) => void,
): void {
  const emitter = updater as unknown as {
    removeListener?: (event: string, listener: (...args: unknown[]) => void) => unknown
    off?: (event: string, listener: (...args: unknown[]) => void) => unknown
  }
  if (typeof emitter.removeListener === 'function') emitter.removeListener(event, listener)
  else if (typeof emitter.off === 'function') emitter.off(event, listener)
}

/** Stage a verified local feed through the native Squirrel updater. Listener cleanup runs in
 *  `finally` so repeated staging never leaks handlers or hangs when no update is available. */
export async function stageLocalFeedWithNativeUpdater(
  nativeUpdater: ElectronAutoUpdaterLike,
  localFeedPath: string,
): Promise<void> {
  let settle: ((outcome: { readonly ok: true } | { readonly ok: false; readonly error: Error }) => void) | undefined
  const onDownloaded = (): void => { settle?.({ ok: true }) }
  const onError = (error: unknown): void => {
    settle?.({ ok: false, error: error instanceof Error ? error : new Error('update-stage-error') })
  }
  const onNotAvailable = (): void => {
    settle?.({ ok: false, error: new Error('update-not-available') })
  }
  try {
    await new Promise<void>((resolveStage, rejectStage) => {
      let settled = false
      settle = (outcome) => {
        if (settled) return
        settled = true
        if (outcome.ok) resolveStage()
        else rejectStage(outcome.error)
      }
      subscribeNativeStageOnce(nativeUpdater, 'update-downloaded', onDownloaded)
      subscribeNativeStageOnce(nativeUpdater, 'error', onError)
      subscribeNativeStageOnce(nativeUpdater, 'update-not-available', onNotAvailable)
      try {
        nativeUpdater.setFeedURL({ url: pathToFileURL(localFeedPath).toString(), serverType: 'json' })
        nativeUpdater.checkForUpdates()
      } catch (error) {
        settle({ ok: false, error: error instanceof Error ? error : new Error('update-stage-failed') })
      }
    })
  } finally {
    unsubscribeNativeStage(nativeUpdater, 'update-downloaded', onDownloaded)
    unsubscribeNativeStage(nativeUpdater, 'error', onError)
    unsubscribeNativeStage(nativeUpdater, 'update-not-available', onNotAvailable)
  }
}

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
  readonly sageRoot?: string | undefined
  readonly beforeQuitAndInstall?: () => Promise<unknown>
}): AppAutoUpdaterController {
  const buildStamp = input.isPackaged ? readArtifactBuildStamp(input.resourcesPath) : null
  const feedUrl = resolveMainUpdateFeedUrl({
    envFeedUrl: process.env.SAGE_UPDATE_FEED_URL,
    buildStamp,
  })
  const nativeUpdater = electronBuiltinAutoUpdater as unknown as ElectronAutoUpdaterLike
  return createAppAutoUpdater({
    platform: process.platform,
    isPackaged: input.isPackaged,
    currentVersion: input.currentVersion,
    buildStamp,
    feedUrl,
    ...(input.sageRoot === undefined
      ? {}
      : {
          sageRoot: input.sageRoot,
          stageVerifiedArchive: async (archive, manifest) => {
            const localFeedPath = join(input.sageRoot!, 'updates', 'staging', 'verified-local-feed.json')
            const fileUrl = pathToFileURL(archive.filePath).toString()
            const ver = manifest.version ?? archive.version ?? input.currentVersion
            const localManifest = {
              currentRelease: ver,
              releases: [
                {
                  version: ver,
                  updateTo: {
                    version: ver,
                    url: fileUrl,
                    name: manifest.name ?? `Sage ${ver}`,
                    notes: manifest.notes ?? '',
                    ...(manifest.pub_date === undefined ? {} : { pub_date: manifest.pub_date }),
                    sha256: archive.sha256,
                  },
                },
              ],
              url: fileUrl,
              name: manifest.name ?? `Sage ${ver}`,
              version: ver,
              notes: manifest.notes ?? '',
              ...(manifest.pub_date === undefined ? {} : { pub_date: manifest.pub_date }),
              sha256: archive.sha256,
            }
            writeFileSync(localFeedPath, `${JSON.stringify(localManifest, null, 2)}\n`, { mode: 0o600 })
            await stageLocalFeedWithNativeUpdater(nativeUpdater, localFeedPath)
          },
        }),
    electronAutoUpdater: nativeUpdater,
    ...(input.beforeQuitAndInstall === undefined ? {} : { beforeQuitAndInstall: input.beforeQuitAndInstall }),
  })
}
