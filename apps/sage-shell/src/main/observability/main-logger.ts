/**
 * NA-06: Main-process local rotating logger (0600), outbound secret/prompt redaction, and
 * bounded crash-dump / log inventory helpers.
 *
 * Strictly separate from:
 * - `base/probe-log.ts` (G-12B probe stderr logging);
 * - `main/commerce-mcp-server.ts` JSON-RPC stdout protocol frames;
 * - `main/runtime/runtime.ts` env scrub boundaries.
 */
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs'
import { join } from 'node:path'

import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'

export const MAIN_LOG_FILE_NAME = 'main.log'
export const DEFAULT_MAIN_LOG_MAX_BYTES = 2 * 1024 * 1024
export const DEFAULT_MAIN_LOG_MAX_FILES = 5
export const MAX_CRASH_DUMPS = 10
const MAX_LOG_LINE_CHARS = 1_024

export interface MainLogger {
  readonly write: (line: string) => void
  readonly logFilePath: string
}

export interface DiagnosticsFileEntry {
  readonly name: string
  readonly mtimeIso: string
  readonly bytes: number
}

export function sanitizeMainLogLine(raw: string): string {
  const withoutContext = raw
    .replace(/<sage_output_guideline>[\s\S]*?<\/sage_output_guideline>/giu, '[REDACTED_OUTPUT_GUIDELINE]')
    .replace(/<sage_context_bar>[\s\S]*?<\/sage_context_bar>/giu, '[REDACTED_CONTEXT_BAR]')
    .replace(/<untrusted_reference[^>]*>[\s\S]*?<\/untrusted_reference>/giu, '[REDACTED_REFERENCE]')
  const secretRedacted = redactOutboundSecrets(withoutContext).redactedText
  const cleaned = secretRedacted
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu, 'Bearer [REDACTED]')
    .replace(/\b(authorization|cookie|set-cookie)\s*[:=]\s*[^\s,;]+/giu, '$1=[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu, '[REDACTED_EMAIL]')
    .replace(/\/(?:Users|home)\/[^/\s]+/gu, '~')
    .replace(/[\r\n]+/gu, ' ')
    .trim()
  if (cleaned.length <= MAX_LOG_LINE_CHARS) return cleaned
  return `${cleaned.slice(0, MAX_LOG_LINE_CHARS)}…[truncated]`
}

function rotateLogFiles(logsDir: string, maxFiles: number): void {
  const safeMaxFiles = Math.max(1, maxFiles)
  const oldest = join(logsDir, `main.${String(safeMaxFiles - 1)}.log`)
  if (safeMaxFiles === 1) {
    rmSync(join(logsDir, MAIN_LOG_FILE_NAME), { force: true })
    return
  }
  rmSync(oldest, { force: true })
  for (let i = safeMaxFiles - 2; i >= 1; i -= 1) {
    const src = join(logsDir, `main.${String(i)}.log`)
    const dst = join(logsDir, `main.${String(i + 1)}.log`)
    if (existsSync(src)) renameSync(src, dst)
  }
  const active = join(logsDir, MAIN_LOG_FILE_NAME)
  if (existsSync(active)) renameSync(active, join(logsDir, 'main.1.log'))
}

export function createMainLogger(options: {
  readonly logsDir: string
  readonly maxBytes?: number
  readonly maxFiles?: number
  readonly now?: () => string
  readonly mirrorStderr?: boolean
}): MainLogger {
  const maxBytes = options.maxBytes ?? DEFAULT_MAIN_LOG_MAX_BYTES
  const maxFiles = options.maxFiles ?? DEFAULT_MAIN_LOG_MAX_FILES
  const now = options.now ?? (() => new Date().toISOString())
  const logFilePath = join(options.logsDir, MAIN_LOG_FILE_NAME)
  let dirEnsured = false

  return {
    logFilePath,
    write: (line: string): void => {
      const sanitized = sanitizeMainLogLine(line)
      const entry = `${now()} ${sanitized === '' ? '(empty)' : sanitized}\n`
      try {
        if (!dirEnsured) {
          mkdirSync(options.logsDir, { recursive: true, mode: 0o700 })
          dirEnsured = true
        }
        let needsChmod = true
        try {
          const st = lstatSync(logFilePath)
          if (st.isSymbolicLink()) {
            rmSync(logFilePath, { force: true })
          } else if (st.isFile() && st.size + Buffer.byteLength(entry, 'utf8') > maxBytes) {
            rotateLogFiles(options.logsDir, maxFiles)
          } else if (st.isFile() && (st.mode & 0o777) === 0o600) {
            needsChmod = false
          }
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
        let fd: number
        try {
          fd = openSync(logFilePath, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600)
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            mkdirSync(options.logsDir, { recursive: true, mode: 0o700 })
            dirEnsured = true
            fd = openSync(logFilePath, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600)
          } else {
            throw err
          }
        }
        try {
          writeSync(fd, entry, undefined, 'utf8')
        } finally {
          closeSync(fd)
        }
        if (needsChmod) chmodSync(logFilePath, 0o600)
      } catch {
        dirEnsured = false
        // Observability logging is best-effort and must never throw on the caller path.
      }
      if (options.mirrorStderr === true) {
        try { process.stderr.write(entry) } catch { /* best-effort */ }
      }
    },
  }
}

interface RankedFile {
  readonly name: string
  readonly absPath: string
  readonly mtimeMs: number
  readonly bytes: number
}

function collectCrashDumpFiles(crashDumpsDir: string): RankedFile[] {
  const collected: RankedFile[] = []
  const scanDir = (dirPath: string, prefix: string): void => {
    if (!existsSync(dirPath)) return
    let entries: string[]
    try {
      entries = readdirSync(dirPath)
    } catch {
      return
    }
    for (const entryName of entries) {
      if (entryName.startsWith('.')) continue
      const absPath = join(dirPath, entryName)
      try {
        const st = lstatSync(absPath)
        if (st.isSymbolicLink() || !st.isFile()) continue
        collected.push({
          name: prefix === '' ? entryName : `${prefix}/${entryName}`,
          absPath,
          mtimeMs: st.mtimeMs,
          bytes: st.size,
        })
      } catch {
        // Ignore transient Crashpad files that disappear during scan.
      }
    }
  }
  scanDir(crashDumpsDir, '')
  scanDir(join(crashDumpsDir, 'completed'), 'completed')
  collected.sort((a, b) => (b.mtimeMs !== a.mtimeMs ? b.mtimeMs - a.mtimeMs : a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
  return collected
}

export function pruneCrashDumps(
  crashDumpsDir: string,
  maxKeep = MAX_CRASH_DUMPS,
): { readonly kept: number; readonly removed: number } {
  const limit = Math.max(0, maxKeep)
  const files = collectCrashDumpFiles(crashDumpsDir)
  let removed = 0
  for (let i = limit; i < files.length; i += 1) {
    try {
      rmSync(files[i]!.absPath, { force: true })
      removed += 1
    } catch {
      // Best-effort cleanup of old dumps.
    }
  }
  return { kept: Math.min(files.length, limit), removed }
}

export function listMainLogInventory(
  logsDir: string,
  maxEntries = 10,
): { readonly exists: boolean; readonly entries: readonly DiagnosticsFileEntry[] } {
  if (!existsSync(logsDir)) return { exists: false, entries: [] }
  let names: string[]
  try {
    names = readdirSync(logsDir)
  } catch {
    return { exists: false, entries: [] }
  }
  const ranked: RankedFile[] = []
  for (const name of names) {
    if (!/^main(?:\.\d+)?\.log$/u.test(name)) continue
    const absPath = join(logsDir, name)
    try {
      const st = lstatSync(absPath)
      if (st.isSymbolicLink() || !st.isFile()) continue
      ranked.push({ name, absPath, mtimeMs: st.mtimeMs, bytes: statSync(absPath).size })
    } catch {
      // Skip unreadable file entry.
    }
  }
  ranked.sort((a, b) => (b.mtimeMs !== a.mtimeMs ? b.mtimeMs - a.mtimeMs : a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
  return {
    exists: true,
    entries: ranked.slice(0, maxEntries).map((item) => ({
      name: item.name,
      mtimeIso: new Date(item.mtimeMs).toISOString(),
      bytes: item.bytes,
    })),
  }
}

export function listCrashDumpInventory(
  crashDumpsDir: string,
  maxEntries = MAX_CRASH_DUMPS,
): { readonly exists: boolean; readonly entries: readonly DiagnosticsFileEntry[] } {
  if (!existsSync(crashDumpsDir)) return { exists: false, entries: [] }
  const files = collectCrashDumpFiles(crashDumpsDir)
  return {
    exists: true,
    entries: files.slice(0, maxEntries).map((item) => ({
      name: item.name,
      mtimeIso: new Date(item.mtimeMs).toISOString(),
      bytes: item.bytes,
    })),
  }
}
