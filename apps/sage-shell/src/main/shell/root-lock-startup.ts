/** BR-78: acquire the canonical-root lock once, before business activation.
 *
 *  Fail closed: a busy or unreadable lock record refuses startup with a named problem and the
 *  lock-file path. Nothing removes a stale record — recovery is a manual, approved act.
 *  Owner-record gating stays with the migration UX slice; existing data roots carry no owner
 *  record yet, so enforcing it here would refuse every current install.
 */
import { acquireRootLock, isRootLockHolderAlive, rootLockPath, type RootLockHolder } from './root-lock.js'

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
}

let currentRelease: (() => boolean) | null = null

/** Release the startup lock exactly once; later exits are no-ops. */
export function releaseStartupLock(): void {
  currentRelease?.()
  currentRelease = null
}

export function acquireStartupLock(canonicalRoot: string, options: AcquireStartupLockOptions = {}): StartupLock {
  const acquired = acquireRootLock({ canonicalRoot })
  if (acquired.state === 'held') {
    currentRelease = acquired.release
    return { state: 'held', release: acquired.release }
  }
  const lockPath = rootLockPath(canonicalRoot)
  if (acquired.state === 'busy' && acquired.holder !== null) {
    const probe = options.probeHolderAlive ?? isRootLockHolderAlive
    const alive = probe(acquired.holder)
    const problem = alive
      ? `busy（pid ${String(acquired.holder.pid)}）`
      : `stale（pid ${String(acquired.holder.pid)}，进程已不存在）`
    return {
      state: 'refused',
      code: alive ? 'holder-alive' : 'holder-stale',
      problem,
      lockPath,
      holder: acquired.holder,
      holderAlive: alive,
    }
  }
  return {
    state: 'refused',
    code: 'record-invalid',
    problem: `${acquired.state}（记录不可读）`,
    lockPath,
    holder: null,
    holderAlive: null,
  }
}
