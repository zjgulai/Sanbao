/** ADR-0392 D7: the ONE home for reading `sessions/bindings.json` (matterRef → sessionId).
 *
 * One writer (session-channel) and eight read-only consumers (plan-mode, session-edits,
 * session-anchors, model-queue, approvals, terminal, session-history, clarifications) used to
 * carry nine byte-identical copies of this read. Every copy folded "the table exists but cannot
 * be read" into "no bindings", so a corrupt table made eight stores answer "no session" — a
 * claim about the SESSION — when the truth was a claim about the FILE. These readers have no
 * write path: they must say `unreadable`, by name, and touch nothing.
 *
 * The read is deliberately three-state (`absent` / `read` / `unreadable`) and the archive
 * behavior is opt-in:
 *
 * - **Absent** is a fact the file system gives us (ENOENT), not a parse failure.
 * - **Archiving belongs to the writer.** The writer copies unreadable bytes aside exactly once
 *   (deduped by content) before it will overwrite the table. A read-only caller must not pass
 *   `archive`: with eight readers each keeping their own copy, one bad table would scatter eight
 *   copies of the same bytes and a read path would produce writes.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** `unreadable` covers both "bytes could not be read as the table" and — for the writer that
 *  opted into archiving — "the corrupt bytes could not be preserved first". */
export type SessionBindingsUnreadableCode = 'session-bindings-unreadable' | 'session-bindings-archive-failed'

export type SessionBindingsRead =
  | { readonly state: 'read', readonly bindings: Record<string, string> }
  | { readonly state: 'absent' }
  | { readonly state: 'unreadable', readonly code: SessionBindingsUnreadableCode }

export interface SessionBindingsReadOptions {
  readonly bindingsFile: string
  /** Only a caller WITH a write path passes this: the writer preserves unreadable bytes before it
   *  may replace them. Read-only callers omit it and nothing is ever written. */
  readonly archive?: {
    readonly now: () => string
    /** Injectable so tests stay deterministic; defaults to `randomUUID`. */
    readonly randomId?: () => string
  }
}

export function readSessionBindings(options: SessionBindingsReadOptions): SessionBindingsRead {
  let bytes: Buffer
  try {
    bytes = readFileSync(options.bindingsFile)
  } catch (error) {
    // ENOENT is "never written": an empty table, not a failure. Anything else is a read failure
    // and must not be reported as "no sessions".
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'absent' }
    return { state: 'unreadable', code: 'session-bindings-unreadable' }
  }
  try {
    // Round-trip check: bytes that do not survive a UTF-8 decode are corrupt even when they parse.
    const decoded = bytes.toString('utf8')
    if (!Buffer.from(decoded, 'utf8').equals(bytes)) throw new Error('session bindings are not valid UTF-8')
    const value: unknown = JSON.parse(decoded)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('session bindings have an invalid shape')
    }
    if (Object.entries(value).some(([key, entry]) => key === '' || typeof entry !== 'string' || entry === '')) {
      throw new Error('session bindings have an invalid shape')
    }
    return { state: 'read', bindings: value as Record<string, string> }
  } catch {
    const archive = options.archive
    if (archive !== undefined) {
      try {
        const directory = dirname(options.bindingsFile)
        const prefix = `${basename(options.bindingsFile)}.corrupt-`
        const alreadyPreserved = readdirSync(directory)
          .filter((name) => name.startsWith(prefix))
          .some((name) => readFileSync(join(directory, name)).equals(bytes))
        if (!alreadyPreserved) {
          const id = (archive.randomId ?? randomUUID)()
          const target = `${options.bindingsFile}.corrupt-${archive.now().replaceAll(':', '-')}-${id}`
          writeFileSync(target, bytes, { mode: 0o600, flag: 'wx' })
        }
      } catch {
        return { state: 'unreadable', code: 'session-bindings-archive-failed' }
      }
    }
    return { state: 'unreadable', code: 'session-bindings-unreadable' }
  }
}
