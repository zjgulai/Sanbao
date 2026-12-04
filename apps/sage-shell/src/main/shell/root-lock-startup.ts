/** BR-78: acquire the canonical-root lock once, before business activation.
 *
 *  Fail closed: a busy or unreadable lock record refuses startup with a named problem and the
 *  lock-file path. Nothing removes a stale record — recovery is a manual, approved act.
 *  Owner-record gating stays with the migration UX slice; existing data roots carry no owner
 *  record yet, so enforcing it here would refuse every current install.
 */
import { acquireRootLock, rootLockPath } from './root-lock.js'

export type StartupLock =
  | { readonly state: 'held', readonly release: () => boolean }
  | { readonly state: 'refused', readonly problem: string, readonly lockPath: string }

let currentRelease: (() => boolean) | null = null

/** Release the startup lock exactly once; later exits are no-ops. */
export function releaseStartupLock(): void {
  currentRelease?.()
  currentRelease = null
}

export function acquireStartupLock(canonicalRoot: string): StartupLock {
  const acquired = acquireRootLock({ canonicalRoot })
  if (acquired.state === 'held') {
    currentRelease = acquired.release
    return { state: 'held', release: acquired.release }
  }
  const holder = acquired.state === 'busy' && acquired.holder !== null ? `pid ${String(acquired.holder.pid)}` : '记录不可读'
  return { state: 'refused', problem: `${acquired.state}（${holder}）`, lockPath: rootLockPath(canonicalRoot) }
}
