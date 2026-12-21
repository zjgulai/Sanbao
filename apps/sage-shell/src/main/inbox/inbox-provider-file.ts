/**
 * S047–S053 / ADR-0464 / Wave F5 (48b): local file-drop inbox provider & live `fs.watch` watcher.
 *
 * Supports two ingestion shapes in one coherent local-first adapter:
 *   1. Structured `.json` inbound message envelopes (`{ externalId, senderName, text, receivedAt? }`)
 *      — backward-compatible with A13 per-channel drop folders (`$SAGE_ROOT/inbox/drop/<channelId>/`).
 *   2. Real business drop files (`.xlsx`, `.csv`, `.pdf`, `.docx`, `.md`, `.png`, `.jpg`, `.jpeg`, `.zip`)
 *      dropped into `~/Documents/Sage-Inbox` (or per-channel drop directory), captured as pending
 *      `文件投递` triage items (`readAt: null`, `matterRef: null`) in `48 收件`.
 *
 * Live watcher contract (`createInboxFileDropWatcher`):
 *   - Purely event-driven (`fs.watch` + debounce + two-sample write-stability check + SHA-256/stat dedup).
 *   - Creates the target directory with `mode 0o700` on first explicit enable (`createOnEnable: true`).
 *   - Ignores `.DS_Store`, `.tmp`, `.crdownload`, `.part`, `.download`, Office `~$` locks, and dotfiles.
 *   - Releases `FSWatcher` and all pending timers cleanly on `close()` / `stop()`.
 */
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  watch,
  type FSWatcher,
} from 'node:fs'
import { extname, join, resolve } from 'node:path'

import { isRecord } from '../../base/record.js'
import { sanitizeDisplayDataRoot } from '../../domain/security-display.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import { expandAdoptablePath } from '../domain/declaration-fields.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

import {
  mutateInboxChannels,
  readInboxChannels,
  type InboxChannelRecord,
  type InboxChannelType,
} from './inbox-channel-store.js'
import { mutateInboxMessages } from './inbox-message-store.js'
import type { InboxInboundMessage, InboxPollFetch, InboxPollProvider } from './inbox-poller.js'

export const INBOX_DROP_DIRNAME = 'drop'
export const DEFAULT_SAGE_INBOX_DROP_DIR = '~/Documents/Sage-Inbox'
export const FILE_DROP_SENDER_LABEL = '文件投递'

export const BUSINESS_DROP_EXTENSIONS: ReadonlySet<string> = new Set([
  '.xlsx',
  '.csv',
  '.pdf',
  '.docx',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.zip',
])

const IGNORED_TEMP_SUFFIXES: readonly string[] = [
  '.tmp',
  '.crdownload',
  '.part',
  '.download',
  '.partial',
  '.swp',
]

const SAFE_EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,255}$/u
/** BR-68: one path segment only — a channel id is never allowed to walk out of the drop root. */
const SAFE_CHANNEL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const MAX_NAME = 120
const MAX_TEXT = 2000
/** Hash full file bytes up to 16 MiB; larger archives fall back to size+mtime fingerprint. */
const MAX_CONTENT_HASH_BYTES = 16 * 1024 * 1024
const DEFAULT_DEBOUNCE_MS = 120
const DEFAULT_STABILITY_MS = 60

export function isIgnoredInboxDropFile(name: string): boolean {
  if (name === '' || name === '.DS_Store') return true
  if (name.startsWith('.') || name.startsWith('~$') || name.endsWith('~')) return true
  const lower = name.toLowerCase()
  return IGNORED_TEMP_SUFFIXES.some((suffix) => lower.endsWith(suffix))
}

export function isSupportedInboxBusinessFile(name: string): boolean {
  if (isIgnoredInboxDropFile(name)) return false
  return BUSINESS_DROP_EXTENSIONS.has(extname(name).toLowerCase())
}

function parseDropFile(raw: string): InboxInboundMessage | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const { externalId, senderName, text, receivedAt } = parsed
  if (typeof externalId !== 'string' || !SAFE_EXTERNAL_ID.test(externalId)) return null
  if (typeof senderName !== 'string' || senderName.trim() === '' || senderName.length > MAX_NAME) return null
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null
  if (receivedAt !== undefined && (typeof receivedAt !== 'string' || Number.isNaN(Date.parse(receivedAt)))) return null
  return {
    externalId,
    senderName: senderName.trim(),
    text,
    ...(receivedAt === undefined ? {} : { receivedAt }),
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function asciiFileSlug(name: string): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9._-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 80)
  return cleaned !== '' && /^[A-Za-z0-9]/u.test(cleaned) ? cleaned : 'file'
}

function computeFileFingerprint(fullPath: string, name: string, size: number, mtimeMs: number): string {
  const hash = createHash('sha256')
  hash.update(name, 'utf8')
  hash.update('\u0000', 'utf8')
  if (size <= MAX_CONTENT_HASH_BYTES) {
    hash.update(readFileSync(fullPath))
  } else {
    hash.update(`${String(size)}:${String(Math.trunc(mtimeMs))}`, 'utf8')
  }
  return hash.digest('hex').slice(0, 24)
}

function buildBusinessFileInboundMessage(fullPath: string, name: string): {
  readonly message: InboxInboundMessage
  readonly fingerprint: string
} | null {
  let st
  try {
    st = statSync(fullPath)
  } catch {
    return null
  }
  if (!st.isFile()) return null
  let fingerprint: string
  try {
    fingerprint = computeFileFingerprint(fullPath, name, st.size, st.mtimeMs)
  } catch {
    return null
  }
  const extLabel = extname(name).slice(1).toUpperCase() || 'FILE'
  const maskedPath = sanitizeDisplayDataRoot(fullPath)
  const summary = sanitizeSellerOutputText(`文件投递：${name}（${extLabel} · ${formatByteSize(st.size)} · ${maskedPath}）`).slice(0, MAX_TEXT)
  return {
    fingerprint,
    message: {
      externalId: `file-drop:${asciiFileSlug(name)}:${fingerprint}`,
      senderName: FILE_DROP_SENDER_LABEL,
      text: summary,
      receivedAt: new Date(st.mtimeMs).toISOString(),
    },
  }
}

export function inboxDropDir(root: string, channelId: string): string {
  return join(root, 'inbox', INBOX_DROP_DIRNAME, channelId)
}

function readDropDirectoryMessages(dir: string): InboxPollFetch {
  let names: string[]
  try {
    names = readdirSync(dir).sort()
  } catch {
    return { state: 'fetched', messages: [] }
  }
  const messages: InboxInboundMessage[] = []
  for (const name of names) {
    if (isIgnoredInboxDropFile(name)) continue
    const fullPath = join(dir, name)
    const lowerExt = extname(name).toLowerCase()
    if (lowerExt === '.json') {
      let raw: string
      try {
        if (!statSync(fullPath).isFile()) continue
        raw = readFileSync(fullPath, 'utf8')
      } catch {
        return { state: 'unavailable', code: 'inbox-drop-file-invalid' }
      }
      const parsed = parseDropFile(raw)
      if (parsed === null) return { state: 'unavailable', code: 'inbox-drop-file-invalid' }
      messages.push(parsed)
      continue
    }
    if (BUSINESS_DROP_EXTENSIONS.has(lowerExt)) {
      const built = buildBusinessFileInboundMessage(fullPath, name)
      if (built !== null) messages.push(built.message)
    }
  }
  return { state: 'fetched', messages }
}

export function createInboxFileDropProvider(deps: { readonly root: string }): InboxPollProvider {
  return async ({ channel }: { readonly channel: InboxChannelRecord }): Promise<InboxPollFetch> => {
    // BR-68: the drop directory must stay inside its own root. A channel id that is not one
    // safe segment, or a drop path that resolves outside the inbox drop root, is refused by name.
    if (!SAFE_CHANNEL_ID.test(channel.channelId)) {
      return { state: 'unavailable', code: 'inbox-drop-path-invalid' }
    }
    const dropRoot = resolve(deps.root, 'inbox', INBOX_DROP_DIRNAME)
    const dir = resolve(inboxDropDir(deps.root, channel.channelId))
    if (!isUnderRoot(dir, dropRoot)) {
      return { state: 'unavailable', code: 'inbox-drop-path-invalid' }
    }
    return readDropDirectoryMessages(dir)
  }
}

export interface InboxFileDropWatcherDeps {
  /** Target directory (`~/Documents/Sage-Inbox` by default); validated via `expandAdoptablePath`. */
  readonly directory?: string
  /** Optional homeDir override so tests never touch the developer's real `~/Documents`. */
  readonly homeDir?: string
  /** Sage data root (`$SAGE_ROOT`) — blocked from self-watch and used to persist into `48 收件`. */
  readonly root?: string
  /** Target file-drop channel id; when omitted and `root` is provided, resolves or ensures a local `file` channel. */
  readonly channelId?: string
  /** Channel type used when auto-provisioning the local file-drop channel on first capture. */
  readonly defaultChannelType?: InboxChannelType
  /** When `false`, watcher stays disarmed. Defaults to `true`. */
  readonly enabled?: boolean
  /** On explicit enable, creates the drop directory with `mode 0o700` if missing. */
  readonly createOnEnable?: boolean
  /** Baseline pre-existing files on `start()` without ingesting (`false` ingests existing unread drops). Defaults to `false`. */
  readonly baselineExisting?: boolean
  readonly debounceMs?: number
  readonly stabilityMs?: number
  readonly onArrival?: (messages: readonly InboxInboundMessage[]) => void
  readonly onError?: (code: string) => void
}

export interface InboxFileDropWatcher {
  readonly start: () => boolean
  readonly stop: () => void
  readonly close: () => void
  readonly armed: () => boolean
  readonly watchedDirectory: () => string | null
  readonly scanNow: () => Promise<readonly InboxInboundMessage[]>
}

interface StatSample {
  readonly size: number
  readonly mtimeMs: number
}

function sampleCandidateFiles(dir: string): Map<string, StatSample> | null {
  let names: string[]
  try {
    names = readdirSync(dir).sort()
  } catch {
    return null
  }
  const out = new Map<string, StatSample>()
  for (const name of names) {
    if (isIgnoredInboxDropFile(name)) continue
    const ext = extname(name).toLowerCase()
    if (ext !== '.json' && !BUSINESS_DROP_EXTENSIONS.has(ext)) continue
    try {
      const st = statSync(join(dir, name))
      if (!st.isFile()) continue
      out.set(name, { size: st.size, mtimeMs: st.mtimeMs })
    } catch {
      continue
    }
  }
  return out
}

function ensureLocalFileChannel(root: string, preferredId?: string, defaultType: InboxChannelType = 'feishu'): InboxChannelRecord | null {
  const current = readInboxChannels(root)
  if (current.state !== 'read') return null
  if (preferredId !== undefined) {
    const exact = current.channels.find((c) => c.channelId === preferredId && c.source === 'file' && c.status !== 'paused')
    if (exact !== undefined) return exact
  }
  const activeFileChannel = current.channels.find((c) => c.source === 'file' && c.status !== 'paused')
  if (activeFileChannel !== undefined) return activeFileChannel
  const created = mutateInboxChannels(root, {
    kind: 'channel-create',
    type: defaultType,
    source: 'file',
    name: FILE_DROP_SENDER_LABEL,
    credentialsRef: null,
    wakePolicy: { mode: 'poll', intervalSec: 300 },
    deliveryMode: 'realtime',
  })
  if (created.state !== 'saved') return null
  const reread = readInboxChannels(root)
  return reread.state === 'read' ? (reread.channels.find((c) => c.channelId === created.id) ?? null) : null
}

export function createInboxFileDropWatcher(deps: InboxFileDropWatcherDeps = {}): InboxFileDropWatcher {
  const debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const stabilityMs = deps.stabilityMs ?? DEFAULT_STABILITY_MS
  let watcher: FSWatcher | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let stabilityTimer: ReturnType<typeof setTimeout> | null = null
  let activeDir: string | null = null
  let running = false
  /** fileName → last ingested content/envelope fingerprint */
  const ingestedFingerprints = new Map<string, string>()

  const clearTimers = (): void => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    if (stabilityTimer !== null) {
      clearTimeout(stabilityTimer)
      stabilityTimer = null
    }
  }

  const persistToInboxStore = (messages: readonly InboxInboundMessage[]): readonly InboxInboundMessage[] => {
    if (deps.root === undefined || messages.length === 0) return messages
    const channel = ensureLocalFileChannel(deps.root, deps.channelId, deps.defaultChannelType ?? 'feishu')
    if (channel === null) return []
    const newlyRecorded: InboxInboundMessage[] = []
    for (const msg of messages) {
      const outcome = mutateInboxMessages(
        deps.root,
        {
          kind: 'message-record',
          channelId: channel.channelId,
          channelType: channel.type,
          externalId: msg.externalId,
          senderName: msg.senderName,
          text: msg.text,
          ...(msg.receivedAt === undefined ? {} : { receivedAt: msg.receivedAt }),
        },
        {
          knownChannel: (id) => {
            const snap = readInboxChannels(deps.root!)
            return snap.state === 'read' ? (snap.channels.find((c) => c.channelId === id)?.type ?? null) : null
          },
          knownMatter: () => false,
        },
      )
      if (outcome.state === 'saved' && outcome.deduplicated !== true) {
        newlyRecorded.push(msg)
      }
    }
    if (newlyRecorded.length > 0) {
      mutateInboxChannels(deps.root, { kind: 'channel-poll-record', channelId: channel.channelId, ok: true })
    }
    return newlyRecorded
  }

  const ingestStableFiles = (dir: string, stableNames: readonly string[]): readonly InboxInboundMessage[] => {
    const captured: InboxInboundMessage[] = []
    const currentSet = new Set(stableNames)
    for (const tracked of [...ingestedFingerprints.keys()]) {
      if (!currentSet.has(tracked)) {
        try {
          if (!existsSync(join(dir, tracked))) ingestedFingerprints.delete(tracked)
        } catch {
          ingestedFingerprints.delete(tracked)
        }
      }
    }

    for (const name of stableNames) {
      const fullPath = join(dir, name)
      const ext = extname(name).toLowerCase()
      if (ext === '.json') {
        let bytes: Buffer
        try {
          bytes = readFileSync(fullPath)
        } catch {
          continue
        }
        const fp = createHash('sha256').update(bytes).digest('hex').slice(0, 24)
        if (ingestedFingerprints.get(name) === fp) continue
        const parsed = parseDropFile(bytes.toString('utf8'))
        if (parsed === null) {
          deps.onError?.('inbox-drop-file-invalid')
          continue
        }
        ingestedFingerprints.set(name, fp)
        captured.push(parsed)
        continue
      }
      if (BUSINESS_DROP_EXTENSIONS.has(ext)) {
        const built = buildBusinessFileInboundMessage(fullPath, name)
        if (built === null) continue
        if (ingestedFingerprints.get(name) === built.fingerprint) continue
        ingestedFingerprints.set(name, built.fingerprint)
        captured.push(built.message)
      }
    }

    const delivered = persistToInboxStore(captured)
    if (delivered.length > 0) deps.onArrival?.(delivered)
    return delivered
  }

  const runStabilityPass = (dir: string): Promise<readonly InboxInboundMessage[]> =>
    new Promise((resolvePass) => {
      const first = sampleCandidateFiles(dir)
      if (first === null || first.size === 0) {
        resolvePass([])
        return
      }
      if (stabilityTimer !== null) clearTimeout(stabilityTimer)
      stabilityTimer = setTimeout(() => {
        stabilityTimer = null
        if (!running && watcher === null && activeDir === null) {
          resolvePass([])
          return
        }
        const second = sampleCandidateFiles(dir)
        if (second === null) {
          resolvePass([])
          return
        }
        const stable: string[] = []
        let unstable = false
        for (const [name, s2] of second.entries()) {
          const s1 = first.get(name)
          if (s1 !== undefined && s1.size === s2.size && s1.mtimeMs === s2.mtimeMs) {
            stable.push(name)
          } else {
            unstable = true
          }
        }
        const delivered = stable.length > 0 ? ingestStableFiles(dir, stable) : []
        if (unstable && running) scheduleScan()
        resolvePass(delivered)
      }, stabilityMs)
      stabilityTimer.unref?.()
    })

  const scheduleScan = (): void => {
    if (!running || activeDir === null) return
    const dir = activeDir
    if (debounceTimer !== null) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!running || activeDir !== dir) return
      void runStabilityPass(dir)
    }, debounceMs)
    debounceTimer.unref?.()
  }

  const stop = (): void => {
    running = false
    clearTimers()
    if (watcher !== null) {
      try {
        watcher.close()
      } catch {
        // Ignore OS handle close errors on teardown.
      }
      watcher = null
    }
    activeDir = null
  }

  const resolveTargetDir = (): string | null =>
    expandAdoptablePath(deps.directory ?? DEFAULT_SAGE_INBOX_DROP_DIR, {
      ...(deps.homeDir === undefined ? {} : { homeDir: deps.homeDir }),
      ...(deps.root === undefined ? {} : { sageRoot: deps.root }),
    })

  return {
    start(): boolean {
      if (running && watcher !== null) return true
      stop()
      if (deps.enabled === false) return false
      const targetDir = resolveTargetDir()
      if (targetDir === null) {
        deps.onError?.('inbox-drop-path-invalid')
        return false
      }
      if (!existsSync(targetDir)) {
        if (deps.createOnEnable !== true) return false
        try {
          mkdirSync(targetDir, { recursive: true, mode: 0o700 })
          if (process.platform !== 'win32') chmodSync(targetDir, 0o700)
        } catch {
          deps.onError?.('inbox-drop-mkdir-failed')
          return false
        }
      }
      try {
        if (!statSync(targetDir).isDirectory()) {
          deps.onError?.('inbox-drop-not-directory')
          return false
        }
      } catch {
        return false
      }

      activeDir = targetDir
      running = true

      if (deps.baselineExisting === true) {
        const initial = sampleCandidateFiles(targetDir)
        if (initial !== null) {
          for (const name of initial.keys()) {
            const fullPath = join(targetDir, name)
            const ext = extname(name).toLowerCase()
            try {
              if (ext === '.json') {
                const fp = createHash('sha256').update(readFileSync(fullPath)).digest('hex').slice(0, 24)
                ingestedFingerprints.set(name, fp)
              } else if (BUSINESS_DROP_EXTENSIONS.has(ext)) {
                const built = buildBusinessFileInboundMessage(fullPath, name)
                if (built !== null) ingestedFingerprints.set(name, built.fingerprint)
              }
            } catch {
              continue
            }
          }
        }
      } else {
        scheduleScan()
      }

      try {
        const fsWatcher = watch(targetDir, { persistent: false }, () => {
          scheduleScan()
        })
        fsWatcher.on('error', () => {
          deps.onError?.('inbox-drop-watch-error')
        })
        watcher = fsWatcher
        return true
      } catch {
        stop()
        deps.onError?.('inbox-drop-watch-unsupported')
        return false
      }
    },
    stop,
    close: stop,
    armed: () => running && watcher !== null,
    watchedDirectory: () => activeDir,
    async scanNow(): Promise<readonly InboxInboundMessage[]> {
      const dir = activeDir ?? resolveTargetDir()
      if (dir === null || !existsSync(dir)) return []
      return runStabilityPass(dir)
    },
  }
}
