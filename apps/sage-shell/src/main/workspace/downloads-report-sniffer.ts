/**
 * Downloads Report Sniffer (`SAGE-W4-04`): offer a just-downloaded cross-border report once, and
 * import it only on an explicit click.
 *
 * The invariant this module exists to hold, and the reason detection and import are two exported
 * functions instead of one: **a detection pass reads no file content.** It asks the directory for
 * names and stat metadata only (`readdirSync` + `lstatSync`) — no `openSync`, no `createReadStream`,
 * no read of any kind. A seller's Downloads folder is the most private directory on the machine and
 * a background timer is not an excuse to read it. Buyer rows, addresses and phone numbers leave it
 * only inside `importDetectedReport()`, which runs on a click, is scrubbed by `scrubCsvBuyerPii`
 * before it is stored, and lands `0600` under the active matter's own artifact directory.
 *
 * Refusals are returned, never thrown and never logged, and the environment is never read.
 */
import { type Dirent, type Stats, chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { scrubCsvBuyerPii } from '../../base/csv-pii-scrubber.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import { assertSafePath } from '../security/path-jail.js'

export type CrossBorderReportKind = 'meta_ads_csv' | 'amazon_search_term' | 'shopify_orders_csv' | 'amazon_business_report'

/** Each kind is a list of filename fingerprints; a fingerprint hits when EVERY token it lists
 *  appears in the lowercased BASENAME. `sync_` alone is not evidence of an ad export — the `.csv`
 *  half of that fingerprint is why it is a pair and not a single token. */
const REPORT_FILENAME_PATTERNS: Readonly<Record<CrossBorderReportKind, readonly (readonly string[])[]>> = Object.freeze({
  meta_ads_csv: [['sync_', '.csv'], ['ads-insights'], ['ads_insights'], ['广告数据']],
  amazon_search_term: [['searchterm'], ['search_term'], ['批量下载']],
  shopify_orders_csv: [['shopify orders-'], ['orders_']],
  amazon_business_report: [['businessreport'], ['business_report']],
})

/** A report is offered for this long after it landed; after that it is ordinary old clutter. */
export const DOWNLOADS_FRESHNESS_WINDOW_MS = 60_000
const DEFAULT_SCAN_INTERVAL_MS = 30_000
const DEFAULT_MAX_SCAN_ENTRIES = 200
const MAX_SEEN_KEYS = 512
const MAX_REPORT_BYTES = 64 * 1024 * 1024
/** A clock up to five minutes ahead of the file is still "just downloaded"; a file from the future
 *  is a broken mtime, so it is refused instead of guessed at. */
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000
const SAFE_MATTER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

export interface FreshDownloadCandidate {
  readonly fileName: string
  readonly absolutePath: string
  readonly kind: CrossBorderReportKind
  readonly sizeBytes: number
  readonly modifiedAtMs: number
  readonly ageMs: number
}

export interface SkippedDownloadEntry {
  readonly fileName: string
  readonly reason: string
}

export type DownloadsReportCode =
  | 'ERR_DOWNLOADS_NO_ACTIVE_MATTER'
  | 'ERR_DOWNLOADS_FILE_UNSAFE'
  | 'ERR_DOWNLOADS_FILE_NOT_FOUND'
  | 'ERR_DOWNLOADS_TARGET_OUTSIDE_ROOT'
  | 'ERR_DOWNLOADS_PERSISTENCE_FAILED'

export type ImportReportResult =
  | {
    readonly ok: true
    readonly artifactPath: string
    readonly kind: CrossBorderReportKind
    readonly maskedColumnCount: number
    readonly maskedCellCount: number
    readonly bytesWritten: number
  }
  | { readonly ok: false; readonly code: DownloadsReportCode }

/** The kind this basename is a fingerprint of, or null. Basename only — no path is ever matched. */
export function classifyCrossBorderReportFilename(fileName: string): CrossBorderReportKind | null {
  if (typeof fileName !== 'string' || fileName === '') return null
  const base = basename(fileName).toLowerCase()
  if (base === '') return null
  for (const [kind, fingerprints] of Object.entries(REPORT_FILENAME_PATTERNS)) {
    if (fingerprints.some((tokens) => tokens.every((token) => base.includes(token)))) {
      return kind as CrossBorderReportKind
    }
  }
  return null
}

/**
 * Metadata-only sweep of the Downloads directory: names from one `readdirSync`, then one `lstat`
 * per plausible candidate. Nothing here opens a file. A directory that cannot be listed answers
 * empty instead of propagating, because a sniffer that throws would take its caller down with it.
 * `maxEntries` bounds the work before any stat happens, so a Downloads folder with ten thousand
 * rows cannot stall the main thread; the tail past the cap is simply not inspected.
 */
export function scanFreshCrossBorderDownloads(options: {
  readonly downloadsDir: string
  readonly nowMs?: number | undefined
  readonly windowMs?: number | undefined
  readonly maxEntries?: number | undefined
}): { readonly candidates: readonly FreshDownloadCandidate[]; readonly skipped: readonly SkippedDownloadEntry[] } {
  const nowMs = options.nowMs ?? Date.now()
  const windowMs = options.windowMs ?? DOWNLOADS_FRESHNESS_WINDOW_MS
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_SCAN_ENTRIES
  let entries: readonly Dirent[]
  try {
    entries = readdirSync(options.downloadsDir, { withFileTypes: true })
  } catch {
    return { candidates: [], skipped: [] }
  }
  const candidates: FreshDownloadCandidate[] = []
  const skipped: SkippedDownloadEntry[] = []
  for (const entry of entries.slice(0, Math.max(0, maxEntries))) {
    const fileName = entry.name
    // `readdirSync` with withFileTypes already carries the lstat kind, but the file can be swapped
    // for a link between that listing and this stat, so the stat re-answers the same questions.
    if (entry.isSymbolicLink()) { skipped.push({ fileName, reason: 'symlink' }); continue }
    if (!entry.isFile()) { skipped.push({ fileName, reason: 'not-a-regular-file' }); continue }
    const kind = classifyCrossBorderReportFilename(fileName)
    if (kind === null) { skipped.push({ fileName, reason: 'unmatched-filename' }); continue }
    const absolutePath = join(options.downloadsDir, fileName)
    let st: Stats
    try {
      st = lstatSync(absolutePath)
    } catch {
      skipped.push({ fileName, reason: 'stat-unavailable' })
      continue
    }
    if (st.isSymbolicLink()) { skipped.push({ fileName, reason: 'symlink' }); continue }
    if (!st.isFile()) { skipped.push({ fileName, reason: 'not-a-regular-file' }); continue }
    if (st.size <= 0) { skipped.push({ fileName, reason: 'empty-file' }); continue }
    if (st.size > MAX_REPORT_BYTES) { skipped.push({ fileName, reason: 'oversized' }); continue }
    const ageMs = nowMs - st.mtimeMs
    if (ageMs < -CLOCK_SKEW_TOLERANCE_MS) { skipped.push({ fileName, reason: 'modified-in-the-future' }); continue }
    if (ageMs > windowMs) { skipped.push({ fileName, reason: 'outside-freshness-window' }); continue }
    candidates.push({ fileName, absolutePath, kind, sizeBytes: st.size, modifiedAtMs: st.mtimeMs, ageMs })
  }
  candidates.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs || (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0))
  skipped.sort((a, b) => (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0))
  return { candidates, skipped }
}

function isBareFileName(fileName: string): boolean {
  return fileName !== '' && fileName.length <= 255
    && !/[\\/]|\.\.|\u0000/u.test(fileName)
    && basename(fileName) === fileName
}

/**
 * The one place in this module that reads content, and it runs only behind a click.
 *
 * Order is the security order, not the convenient order: the matter is settled first (nothing is
 * read without a store to put it in), then the name is refused if it is path-shaped, then the
 * resolved path is jailed to the Downloads directory, then the file is re-stated and read once,
 * then the scrubbed bytes are jailed to the data root and written `0600`. A jail refusal is
 * reported as an unsafe path rather than as a missing file, because "I will not touch that" is a
 * different fact from "it is not there".
 */
export function createDownloadsReportSniffer(options: {
  readonly downloadsDir: string
  readonly sageRoot: string
  readonly resolveActiveMatter: () => { readonly matterId: string } | null
  readonly onFound?: (candidates: readonly FreshDownloadCandidate[]) => void
  readonly now?: () => number
}) {
  const now = options.now ?? ((): number => Date.now())
  const seen = new Set<string>()
  let timer: ReturnType<typeof setInterval> | null = null

  const scan = (): readonly FreshDownloadCandidate[] => {
    const { candidates } = scanFreshCrossBorderDownloads({ downloadsDir: options.downloadsDir, nowMs: now() })
    const fresh = candidates.filter((candidate) => !seen.has(`${candidate.fileName}:${String(candidate.modifiedAtMs)}`))
    if (fresh.length === 0) return candidates
    for (const candidate of fresh) seen.add(`${candidate.fileName}:${String(candidate.modifiedAtMs)}`)
    while (seen.size > MAX_SEEN_KEYS) {
      const oldest = seen.values().next().value
      if (typeof oldest !== 'string') break
      seen.delete(oldest)
    }
    options.onFound?.(candidates)
    return candidates
  }

  const importDetectedReport = (input: { readonly fileName: string; readonly kind: CrossBorderReportKind; readonly expectedFingerprint?: { readonly dev: number; readonly ino: number; readonly size: number; readonly mtimeMs: number; readonly ctimeMs: number } }): ImportReportResult => {
    const matter = options.resolveActiveMatter()
    if (matter === null || !SAFE_MATTER_ID_RE.test(matter.matterId)) return { ok: false, code: 'ERR_DOWNLOADS_NO_ACTIVE_MATTER' }
    if (!isBareFileName(input.fileName)) return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }
    const kind = classifyCrossBorderReportFilename(input.fileName)
    if (kind === null || kind !== input.kind) return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }

    // Two containment questions, two checks: the resolved candidate must stay inside the configured
    // Downloads spelling (a `..` past the name guard), and the file's own REAL path must stay inside
    // the canonical root (a link planted in Downloads pointing elsewhere). A Downloads folder that is
    // itself a symlink to another volume canonicalises as a root and stays usable.
    if (!isUnderRoot(resolve(options.downloadsDir, input.fileName), resolve(options.downloadsDir))) {
      return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }
    }
    let downloadsRoot: string
    try {
      downloadsRoot = realpathSync.native(resolve(options.downloadsDir))
    } catch {
      return { ok: false, code: 'ERR_DOWNLOADS_FILE_NOT_FOUND' }
    }
    const jail = { allowedRoots: [downloadsRoot], realpath: realpathSync.native }
    let sourcePath: string
    try {
      sourcePath = assertSafePath(join(downloadsRoot, input.fileName), jail)
      const st = lstatSync(sourcePath)
      if (st.isSymbolicLink() || !st.isFile()) return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }
      if (st.size <= 0 || st.size > MAX_REPORT_BYTES) return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }
      const expected = input.expectedFingerprint
      if (expected !== undefined && (
        st.dev !== expected.dev || st.ino !== expected.ino || st.size !== expected.size
        || st.mtimeMs !== expected.mtimeMs || st.ctimeMs !== expected.ctimeMs
      )) return { ok: false, code: 'ERR_DOWNLOADS_FILE_UNSAFE' }
    } catch (error) {
      return { ok: false, code: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'ERR_DOWNLOADS_FILE_NOT_FOUND' : 'ERR_DOWNLOADS_FILE_UNSAFE' }
    }

    let text: string
    try {
      text = readFileSync(sourcePath, 'utf8')
    } catch (error) {
      return { ok: false, code: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'ERR_DOWNLOADS_FILE_NOT_FOUND' : 'ERR_DOWNLOADS_FILE_UNSAFE' }
    }
    const scrubbed = scrubCsvBuyerPii(text)

    let root: string
    let targetDir: string
    let artifactPath: string
    let absoluteTarget: string
    try {
      root = realpathSync.native(resolve(options.sageRoot))
      const rootJail = { allowedRoots: [root], realpath: realpathSync.native }
      targetDir = assertSafePath(join(root, 'matters', matter.matterId, 'artifacts'), rootJail)
      artifactPath = join('matters', matter.matterId, 'artifacts', `${new Date(now()).toISOString().slice(0, 19).replace(/[-:]/gu, '')}-${kind}.csv`)
      absoluteTarget = assertSafePath(join(root, artifactPath), rootJail)
    } catch {
      return { ok: false, code: 'ERR_DOWNLOADS_TARGET_OUTSIDE_ROOT' }
    }
    try {
      mkdirSync(targetDir, { recursive: true, mode: 0o700 })
      chmodSync(targetDir, 0o700)
      if (!writeAtomicBytes0600(absoluteTarget, scrubbed.scrubbedCsv).ok) return { ok: false, code: 'ERR_DOWNLOADS_PERSISTENCE_FAILED' }
      chmodSync(absoluteTarget, 0o600)
    } catch {
      return { ok: false, code: 'ERR_DOWNLOADS_PERSISTENCE_FAILED' }
    }
    return {
      ok: true,
      artifactPath,
      kind,
      maskedColumnCount: scrubbed.maskedColumns.length,
      maskedCellCount: scrubbed.maskedCellCount,
      bytesWritten: Buffer.byteLength(scrubbed.scrubbedCsv, 'utf8'),
    }
  }

  return {
    scan,
    start: (intervalMs?: number): void => {
      if (timer !== null) return
      timer = setInterval(scan, Math.max(1_000, Math.trunc(intervalMs ?? DEFAULT_SCAN_INTERVAL_MS)))
      scan()
    },
    stop: (): void => {
      if (timer === null) return
      clearInterval(timer)
      timer = null
    },
    importDetectedReport,
  }
}
