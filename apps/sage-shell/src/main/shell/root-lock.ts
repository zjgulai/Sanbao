/** BR-69 (RG07): canonical-root exclusivity.
 *
 *  Carrier: `<canonicalRoot>/root-lock.json`, created with `O_EXCL` at 0600. The record names
 *  the holder (token, pid, acquiredAt) so a second process can report WHO holds the root.
 *
 *  Takeover never uses a timeout. A stale record is replaced only when the caller supplies a
 *  positive "old process tree and writers stopped" proof (BR-59 §3②/④). Proof absent or
 *  unknown keeps the record and answers `recovery-required` — "could not prove" is never
 *  "free". A malformed or unreadable record is residue: kept, never silently deleted.
 */
import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { parseRootLockHolder, ROOT_LOCK_FILE, type RootLockHolder } from '../../profile/bundled-profile.js'

export { ROOT_LOCK_FILE, type RootLockHolder }

export type RootLockAcquisition =
  | { readonly state: 'held', readonly holder: RootLockHolder, readonly release: () => boolean }
  | { readonly state: 'busy', readonly holder: RootLockHolder }
  | { readonly state: 'recovery-required', readonly holder: RootLockHolder | null, readonly reason: string }

export interface AcquireRootLockInput {
  /** Must already be canonical (realpath) — this module never guesses a spelling. */
  readonly canonicalRoot: string
  readonly pid?: number
  readonly token?: string
  readonly now?: () => string
  /** Liveness of the recorded holder. Absent ⇒ treated as live (never takeover without proof). */
  readonly isProcessAlive?: (pid: number) => boolean
  /** True only when the caller can show the previous holder's tree and writers stopped. */
  readonly oldWritersStopped?: (holder: RootLockHolder) => boolean
}

export function rootLockPath(canonicalRoot: string): string {
  return join(canonicalRoot, ROOT_LOCK_FILE)
}

function readHolder(lockPath: string): RootLockHolder | null {
  let raw: string
  try {
    raw = readFileSync(lockPath, 'utf8')
  } catch {
    return null
  }
  return parseRootLockHolder(raw)
}

function createExclusive(lockPath: string, holder: RootLockHolder): boolean {
  let fd: number
  try {
    // wx == O_CREAT|O_EXCL: the filesystem, not a timeout, decides the single winner.
    fd = openSync(lockPath, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  try {
    writeSync(fd, `${JSON.stringify(holder)}\n`)
  } finally {
    closeSync(fd)
  }
  return true
}

function releaseIfOwned(lockPath: string, token: string): boolean {
  const holder = readHolder(lockPath)
  if (holder === null || holder.token !== token) return false
  try {
    unlinkSync(lockPath)
    return true
  } catch {
    return false
  }
}

/** Acquire the exclusive root lock, or answer who holds it / what must be proven first. */
export function acquireRootLock(input: AcquireRootLockInput): RootLockAcquisition {
  const lockPath = rootLockPath(input.canonicalRoot)
  const now = input.now ?? (() => new Date().toISOString())
  const holder: RootLockHolder = {
    token: input.token ?? randomUUID(),
    pid: input.pid ?? process.pid,
    acquiredAt: now(),
  }
  if (createExclusive(lockPath, holder)) {
    return { state: 'held', holder, release: () => releaseIfOwned(lockPath, holder.token) }
  }

/** The winner writes its record after O_EXCL succeeds; a contender that reads in that window
 *  must wait briefly, not misreport a valid lock as an unreadable residue. */
function readHolderSoon(lockPath: string): RootLockHolder | null {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const holder = readHolder(lockPath)
    if (holder !== null) return holder
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
  }
  return null
}

  const existing = readHolderSoon(lockPath)
  if (existing === null) {
    // Present but unreadable/malformed: residue stays where it is (BR-59 §3③).
    return { state: 'recovery-required', holder: null, reason: 'lock-record-invalid' }
  }
  const alive = input.isProcessAlive === undefined ? true : input.isProcessAlive(existing.pid)
  if (alive) return { state: 'busy', holder: existing }
  const stopped = input.oldWritersStopped?.(existing) === true
  if (!stopped) return { state: 'busy', holder: existing }

  // Serialize stale-lock takeover with an O_EXCL sentinel so two contenders that both observed
  // the dead token cannot suffer check-then-unlink ABA and unlink a live winner's new lock.
  const takeoverGuard = join(input.canonicalRoot, '.root-lock.takeover')
  let guardFd: number | null = null
  try {
    guardFd = openSync(takeoverGuard, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      const winner = readHolderSoon(lockPath)
      return winner === null
        ? { state: 'recovery-required', holder: null, reason: 'lock-record-changed' }
        : { state: 'busy', holder: winner }
    }
    throw error
  }
  try {
    const current = readHolderSoon(lockPath)
    if (current === null || current.token !== existing.token) {
      return current === null
        ? { state: 'recovery-required', holder: null, reason: 'lock-record-changed' }
        : { state: 'busy', holder: current }
    }
    if (!releaseIfOwned(lockPath, existing.token)) {
      const after = readHolderSoon(lockPath)
      return after === null
        ? { state: 'recovery-required', holder: null, reason: 'lock-record-changed' }
        : { state: 'busy', holder: after }
    }
    if (createExclusive(lockPath, holder)) {
      return { state: 'held', holder, release: () => releaseIfOwned(lockPath, holder.token) }
    }
    const winner = readHolderSoon(lockPath)
    return winner === null
      ? { state: 'recovery-required', holder: null, reason: 'lock-record-invalid' }
      : { state: 'busy', holder: winner }
  } finally {
    if (guardFd !== null) closeSync(guardFd)
    try { unlinkSync(takeoverGuard) } catch { /* best-effort guard cleanup */ }
  }
}
