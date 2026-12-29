/** Early startup quit guard and startup-owned writer drain.
 *
 *  `bindMainQuitLifecycle` is installed inside `main()` after the root gate and host wiring.
 *  Every exit between `acquireStartupLock` and that handoff must first drain the startup writers
 *  (in quit-drain order), then stop the active Host (if any), and release the startup lock only
 *  after both report clean; otherwise Cmd+Q / Dock Quit / SIGTERM during boot releases the lock
 *  while SQLite stores, automation timers or inbox pollers are still running.
 */
import { drainRoot, type DrainOutcome, type DrainOwner } from './root-drain.js'
import type { ManagedStop } from './host-stop.js'

export const STARTUP_OWNER_ORDER = [
  'inbox',
  'automation',
  'mobile-bridge',
  'oidc-loopback',
  'session-streams',
  'companion-browser',
  'w4-main',
] as const

export type StartupOwnerName = (typeof STARTUP_OWNER_ORDER)[number]
export type StartupOwnerStop = () => void | Promise<unknown>

export interface StartupOwnerRegistry {
  readonly register: (name: StartupOwnerName, stop: StartupOwnerStop) => void
  readonly drain: () => Promise<DrainOutcome>
}

export function createStartupOwnerRegistry(): StartupOwnerRegistry {
  const stops = new Map<StartupOwnerName, StartupOwnerStop>()
  return {
    register: (name, stop) => { stops.set(name, stop) },
    drain: async () => {
      const owners: DrainOwner[] = []
      for (const name of STARTUP_OWNER_ORDER) {
        const stop = stops.get(name)
        if (stop === undefined) continue
        owners.push({
          name,
          stop: async () => {
            await stop()
            return { state: 'stopped' }
          },
        })
      }
      return drainRoot({ owners })
    },
  }
}

export interface StartupQuitGuardHost {
  readonly stopWithFacts: (budgetMs?: number) => Promise<ManagedStop>
}

export interface StartupQuitGuardDeps {
  readonly onBeforeQuit: (listener: (event: { preventDefault: () => void }) => void) => void
  readonly offBeforeQuit: (listener: (event: { preventDefault: () => void }) => void) => void
  readonly onProcessExit: (listener: () => void) => void
  readonly offProcessExit: (listener: () => void) => void
  readonly onSigterm?: (listener: () => void) => void
  readonly offSigterm?: (listener: () => void) => void
  readonly getActiveHost: () => StartupQuitGuardHost | null
  readonly shutdown: (input: { readonly host: StartupQuitGuardHost | null; readonly releaseLock: () => void }) => Promise<unknown>
  readonly releaseLock: () => void
  readonly exit: (code: number) => void
}

export interface StartupQuitGuardHandle {
  readonly dispose: () => void
  readonly isQuitRequested: () => boolean
}

export function installStartupQuitGuard(deps: StartupQuitGuardDeps): StartupQuitGuardHandle {
  let disposed = false
  let shutdownPromise: Promise<unknown> | null = null
  const startShutdown = (): void => {
    if (shutdownPromise !== null) return
    let pending: Promise<unknown>
    try {
      pending = Promise.resolve(deps.shutdown({ host: deps.getActiveHost(), releaseLock: deps.releaseLock }))
    } catch (error) {
      pending = Promise.reject(error)
    }
    shutdownPromise = pending
    void pending
      .catch(() => undefined)
      .finally(() => { if (!disposed) deps.exit(0) })
  }
  const onBeforeQuit = (event: { preventDefault: () => void }): void => {
    if (disposed) return
    event.preventDefault()
    startShutdown()
  }
  const onSigterm = (): void => {
    if (disposed) return
    startShutdown()
  }
  const onProcessExit = (): void => {
    if (!disposed && shutdownPromise === null && deps.getActiveHost() === null) deps.releaseLock()
  }
  deps.onBeforeQuit(onBeforeQuit)
  deps.onProcessExit(onProcessExit)
  deps.onSigterm?.(onSigterm)
  return {
    dispose: () => {
      if (disposed) return
      disposed = true
      deps.offBeforeQuit(onBeforeQuit)
      deps.offProcessExit(onProcessExit)
      deps.offSigterm?.(onSigterm)
    },
    isQuitRequested: () => shutdownPromise !== null,
  }
}
