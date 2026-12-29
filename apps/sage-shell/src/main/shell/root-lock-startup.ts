/** BR-78 + ADR-0732: acquire the canonical-root lock once, before business activation.
 *
 *  A live holder refuses startup with a named problem and the lock-file path. A proven dead-PID
 *  stale lock file (regular non-symlink matching the observed holder) is auto-healed once by
 *  default (`autoHealStale !== false`); callers needing read-only refusal can pass
 *  `autoHealStale: false`. Unreadable lock records still fail closed as `record-invalid`.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { parseRootLockHolder } from '../../profile/bundled-profile.js'
import { acquireRootLock, isRootLockHolderAlive, rootLockPath, type RootLockAcquisition, type RootLockHolder } from './root-lock.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export type StartupLockRefusalCode = 'holder-alive' | 'holder-stale' | 'record-invalid'

export type StartupLockRefusal = {
  readonly state: 'refused'
  readonly code: StartupLockRefusalCode
  readonly problem: string
  readonly lockPath: string
  readonly holder: RootLockHolder | null
  readonly holderAlive: boolean | null
}

export type StartupLock =
  | { readonly state: 'held', readonly release: () => boolean }
  | StartupLockRefusal

export interface AcquireStartupLockOptions {
  readonly probeHolderAlive?: (holder: RootLockHolder) => boolean
  readonly autoHealStale?: boolean
}

let currentRelease: (() => boolean) | null = null

/** Release the startup lock exactly once; later exits are no-ops. */
export function releaseStartupLock(): void {
  currentRelease?.()
  currentRelease = null
}

function tryUnlinkMatchingStaleLock(lockPath: string, expectedHolder: RootLockHolder): boolean {
  let st
  try {
    st = lstatSync(lockPath)
  } catch {
    return false
  }
  if (st.isSymbolicLink() || !st.isFile()) return false
  let raw: string
  try {
    const fd = openSync(lockPath, O_RDONLY | O_NOFOLLOW)
    try {
      raw = readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
  const current = parseRootLockHolder(raw)
  if (current === null || current.pid !== expectedHolder.pid || current.token !== expectedHolder.token) {
    return false
  }
  try {
    unlinkSync(lockPath)
    return true
  } catch {
    return false
  }
}

function toStartupLockRefusal(
  acquired: Exclude<RootLockAcquisition, { readonly state: 'held' }>,
  lockPath: string,
  probe: (holder: RootLockHolder) => boolean,
): { readonly refusal: StartupLockRefusal; readonly alive: boolean | null } {
  if (acquired.state === 'busy' && acquired.holder !== null) {
    const alive = probe(acquired.holder)
    const problem = alive
      ? `busy（pid ${String(acquired.holder.pid)}）`
      : `stale（pid ${String(acquired.holder.pid)}，进程已不存在）`
    return {
      alive,
      refusal: {
        state: 'refused',
        code: alive ? 'holder-alive' : 'holder-stale',
        problem,
        lockPath,
        holder: acquired.holder,
        holderAlive: alive,
      },
    }
  }
  return {
    alive: null,
    refusal: {
      state: 'refused',
      code: 'record-invalid',
      problem: `${acquired.state}（记录不可读）`,
      lockPath,
      holder: null,
      holderAlive: null,
    },
  }
}

export function acquireStartupLock(canonicalRoot: string, options: AcquireStartupLockOptions = {}): StartupLock {
  const probe = options.probeHolderAlive ?? isRootLockHolderAlive
  let acquired = acquireRootLock({ canonicalRoot })
  if (acquired.state === 'held') {
    currentRelease = acquired.release
    return { state: 'held', release: acquired.release }
  }
  const lockPath = rootLockPath(canonicalRoot)
  const first = toStartupLockRefusal(acquired, lockPath, probe)
  if (
    acquired.state === 'busy'
    && acquired.holder !== null
    && first.alive === false
    && options.autoHealStale !== false
    && tryUnlinkMatchingStaleLock(lockPath, acquired.holder)
  ) {
    acquired = acquireRootLock({ canonicalRoot })
    if (acquired.state === 'held') {
      currentRelease = acquired.release
      return { state: 'held', release: acquired.release }
    }
    return toStartupLockRefusal(acquired, lockPath, probe).refusal
  }
  return first.refusal
}
