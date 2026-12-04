/** BR-73/74/75/78: one quit path for every exit reason.
 *
 *  Dispatch owners stop first (inbox polling, domain automation, mobile bridge), then the
 *  Host stops under a budget. Only a clean Host exit counts as `stopped`; a rejected stop is
 *  `failed` and an over-budget stop is `unknown`, so the coordinator answers `lock-kept`.
 *  Boot-time lock acquisition and the logout/identity-lost branches stay with later slices.
 */
import { drainRoot } from './root-drain.js'
import type { ManagedStop } from './host-stop.js'
import { createStopCoordinator, type StopCoordinator } from './root-stop-coordinator.js'

const HOST_STOP_BUDGET_MS = 5000

export interface QuitDrainInput {
  readonly stopInbox: () => void
  readonly stopAutomation: () => void
  readonly revokeMobileBridge: () => Promise<unknown>
  readonly stopHost: () => Promise<unknown>
  readonly releaseLock?: () => void
}

export function createQuitDrain(input: QuitDrainInput): StopCoordinator {
  const stopHostWithBudget = async (): Promise<ManagedStop> => {
    let timer: NodeJS.Timeout | undefined
    const stopped = input.stopHost().then(
      () => ({ state: 'stopped' as const }),
      (error: unknown) => ({ state: 'failed' as const, reason: error instanceof Error ? error.message : 'host stop rejected' }),
    )
    const timeout = new Promise<ManagedStop>((resolve) => {
      timer = setTimeout(() => { resolve({ state: 'unknown', reason: `host stop exceeded ${String(HOST_STOP_BUDGET_MS)}ms` }) }, HOST_STOP_BUDGET_MS)
    })
    try { return await Promise.race([stopped, timeout]) } finally { if (timer !== undefined) clearTimeout(timer) }
  }
  return createStopCoordinator({
    drain: async () => ({
      drain: await drainRoot({
        owners: [
          { name: 'inbox', stop: async () => { input.stopInbox(); return { state: 'stopped' as const } } },
          { name: 'automation', stop: async () => { input.stopAutomation(); return { state: 'stopped' as const } } },
          { name: 'mobile-bridge', stop: async () => { await input.revokeMobileBridge(); return { state: 'stopped' as const } } },
        ],
        timeoutMs: HOST_STOP_BUDGET_MS,
      }),
      host: await stopHostWithBudget(),
    }),
    releaseLock: input.releaseLock ?? (() => undefined),
  })
}
