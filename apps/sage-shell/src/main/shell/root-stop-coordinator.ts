/** BR-75 (RG13): one stop coordinator for all four exit branches.
 *
 *  Normal quit, logout, identity loss and boot failure converge here. The coordinator drains the
 *  background owners and releases the root lock only after `drained`; a failed or unknown stop
 *  keeps the lock. Calling it twice returns the first result — a second branch cannot report a
 *  clean shutdown over a first failure (P-29).
 */

import type { DrainOutcome } from './root-drain.js'
import { decideLockRelease, type ManagedStop } from './host-stop.js'

export type StopBranch = 'quit' | 'logout' | 'identity-lost' | 'boot-failure'

export interface StopCoordinatorDeps {
  /** Stops every owner and the Host; already ordered dispatch-first by the caller. */
  readonly drain: () => Promise<{ readonly drain: DrainOutcome, readonly host: ManagedStop }>
  readonly releaseLock: () => void
}

export type StopResult =
  | { readonly state: 'released', readonly branch: StopBranch }
  | { readonly state: 'lock-kept', readonly branch: StopBranch, readonly failures: readonly string[] }

export interface StopCoordinator {
  readonly stop: (branch: StopBranch) => Promise<StopResult>
  readonly lastResult: () => StopResult | null
}

export function createStopCoordinator(deps: StopCoordinatorDeps): StopCoordinator {
  let pending: Promise<StopResult> | null = null
  let last: StopResult | null = null
  return {
    stop(branch) {
      if (pending !== null) return pending
      pending = (async () => {
        const { drain, host } = await deps.drain()
        const failures = [
          ...(drain.state === 'locked' ? drain.failures.map((failure) => `${failure.name}: ${failure.reason}`) : []),
          ...(host.state === 'stopped' ? [] : [`host: ${host.reason}`]),
        ]
        if (drain.state === 'drained' && decideLockRelease([host]) === 'release') {
          deps.releaseLock()
          last = { state: 'released', branch }
        } else {
          last = { state: 'lock-kept', branch, failures }
        }
        return last
      })()
      return pending
    },
    lastResult: () => last,
  }
}
