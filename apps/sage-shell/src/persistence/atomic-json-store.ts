import { randomUUID } from 'node:crypto'
import { closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isRecord } from '../base/record.js'

const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })
const ENVELOPE_CACHE_LIMIT = 64
const envelopeReadCache = new Map<string, {
  readonly statSig: string
  readonly schema: string
  readonly parse: (value: unknown) => unknown
  readonly entries: readonly unknown[]
}>()

export type WriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'persistence-unavailable' }

export function quarantineCorruptFile(filePath: string): void {
  try {
    renameSync(filePath, `${filePath}.corrupt-${randomUUID()}`)
  } catch {}
}

export function readJsonArrayWithCorruptBackup<T>(filePath: string): readonly T[] {
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed)) {
      quarantineCorruptFile(filePath)
      return []
    }
    return parsed as T[]
  } catch {
    quarantineCorruptFile(filePath)
    return []
  }
}

/** Read a UTF-8 JSON object file, quarantining corrupt bytes to `.corrupt-<uuid>` on parse/UTF-8/validation error. */
export function readJsonObjectWithCorruptBackup(
  filePath: string | undefined,
  validate?: (parsed: Record<string, unknown>) => boolean,
): Record<string, unknown> | null {
  if (filePath === undefined || !existsSync(filePath)) return null
  try {
    const parsed: unknown = JSON.parse(UTF8_FATAL.decode(readFileSync(filePath)))
    if (!isRecord(parsed) || (validate !== undefined && !validate(parsed))) {
      if (validate !== undefined) quarantineCorruptFile(filePath)
      return null
    }
    return parsed
  } catch {
    quarantineCorruptFile(filePath)
    return null
  }
}

function writeAtomic0600WithSemantics(filePath: string, payload: string | Buffer, fsyncBeforeRename: boolean): WriteResult {
  const tmp = `${filePath}.${randomUUID()}.tmp`
  try {
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
    // ADR-0578: both durability paths open the tmp through the same hardened fd — O_EXCL
    // guarantees a fresh creation and O_NOFOLLOW refuses a planted link. Before this
    // unification only the fsync path carried O_NOFOLLOW; the hardening is now uniform.
    const handle = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    try {
      writeFileSync(handle, payload, { encoding: 'utf8' })
      if (fsyncBeforeRename) fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(tmp, filePath)
    return { ok: true }
  } catch {
    try { rmSync(tmp, { force: true }) } catch {}
    return { ok: false, code: 'persistence-unavailable' }
  }
}

export function writeAtomicJson0600(filePath: string, value: unknown): WriteResult {
  return writeAtomic0600WithSemantics(filePath, `${JSON.stringify(value, null, 2)}\n`, false)
}

/** ADR-0577: verbatim bytes with the same atomic shape — for already-serialized payloads
 *  (device-sealer envelopes, pre-serialized policy text). Never re-serializes, never appends
 *  a newline: the caller's bytes are the file's bytes. */
export function writeAtomicBytes0600(filePath: string, bytes: string | Buffer): WriteResult {
  return writeAtomic0600WithSemantics(filePath, bytes, false)
}

/** Same atomic write, plus one fsync of the temporary file before rename. The parent directory is not fsynced. */
export function writeAtomicJson0600Fsync(filePath: string, value: unknown): WriteResult {
  return writeAtomic0600WithSemantics(filePath, `${JSON.stringify(value, null, 2)}\n`, true)
}

export type ExclusiveLockOutcome =
  | { readonly ok: true; readonly release: () => void }
  | { readonly ok: false; readonly reason: 'exists' | 'unavailable' }

/** Create an exclusive 0600 lock file with O_CREAT|O_EXCL|O_NOFOLLOW. An existing path is
 *  reported as `exists` and never clobbered; callers release via `release()` in `finally`. */
export function openExclusiveLock0600(filePath: string, contents?: string): ExclusiveLockOutcome {
  try {
    mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
    const handle = openSync(
      filePath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    )
    try {
      if (contents !== undefined) writeFileSync(handle, contents, { encoding: 'utf8' })
    } finally {
      closeSync(handle)
    }
    return {
      ok: true,
      release: () => {
        try { rmSync(filePath, { force: true }) } catch { /* best-effort */ }
      },
    }
  } catch (error) {
    return {
      ok: false,
      reason: (error as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'unavailable',
    }
  }
}

export function appendBoundedJsonArray0600<T>(
  filePath: string,
  item: T,
  maxItems = 200,
): { readonly ok: true; readonly rows: readonly T[] } | { readonly ok: false; readonly code: 'persistence-unavailable' } {
  const next = [...readJsonArrayWithCorruptBackup<T>(filePath), item].slice(-maxItems)
  const written = writeAtomicJson0600(filePath, next)
  if (!written.ok) return written
  return { ok: true, rows: next }
}

export function loadPersistedArray<T>(filePath: string | undefined, key: string): T[] {
  if (filePath === undefined || !existsSync(filePath)) return []
  try {
    const raw = readFileSync(filePath)
    const text = UTF8_FATAL.decode(raw)
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray((parsed as Record<string, unknown>)[key])) {
      return (parsed as Record<string, T[]>)[key] ?? []
    }
    quarantineCorruptFile(filePath)
  } catch {
    quarantineCorruptFile(filePath)
  }
  return []
}

export function savePersistedArray(filePath: string | undefined, key: string, rows: readonly unknown[]): WriteResult {
  if (filePath === undefined) return { ok: true }
  return writeAtomicJson0600(filePath, { schemaVersion: 1, [key]: rows })
}

/**
 * Sealed-ledger envelope `{ schemaVersion, entries }`. A read is all-or-nothing: a wrong schema
 * or one entry the parser refuses makes the whole file `invalid`, so no caller ever works from
 * a partial ledger. `absent` (no file yet) is a distinct answer, never folded into empty.
 */
export function readEnvelope<T>(filePath: string, schema: string, parse: (value: unknown) => T | null): readonly T[] | 'absent' | 'invalid' {
  let statSig: string
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile()) return 'invalid'
    statSig = `${String(st.ino)}:${String(st.size)}:${String(Math.trunc(st.mtimeMs))}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      envelopeReadCache.delete(filePath)
      return 'absent'
    }
    return 'invalid'
  }
  const cached = envelopeReadCache.get(filePath)
  if (cached !== undefined && cached.statSig === statSig && cached.schema === schema && cached.parse === parse) {
    envelopeReadCache.delete(filePath)
    envelopeReadCache.set(filePath, cached)
    return cached.entries as readonly T[]
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== schema || !Array.isArray(parsed.entries)) return 'invalid'
    const entries: T[] = []
    for (const item of parsed.entries) {
      const record = parse(item)
      if (record === null) return 'invalid'
      entries.push(record)
    }
    if (envelopeReadCache.size >= ENVELOPE_CACHE_LIMIT) {
      const oldest = envelopeReadCache.keys().next().value
      if (oldest !== undefined) envelopeReadCache.delete(oldest)
    }
    envelopeReadCache.set(filePath, { statSig, schema, parse, entries })
    return entries
  } catch {
    return 'invalid'
  }
}

/** Atomic 0600 write of one sealed-ledger envelope; false when the root is not writable. */
export function writeEnvelope(filePath: string, schema: string, entries: readonly unknown[]): boolean {
  envelopeReadCache.delete(filePath)
  return writeAtomicJson0600(filePath, { schemaVersion: schema, entries }).ok
}

/**
 * Mint one ledger record id `<PREFIX>-<8 uppercase hex>` that is not in `taken`. Eight draws
 * from a 32-bit space collide only if the ledger is corrupt, so exhaustion throws.
 */
export function mintId(prefix: string, taken: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = `${prefix}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`
    if (!taken.has(id)) return id
  }
  throw new Error('id-mint-exhausted')
}
