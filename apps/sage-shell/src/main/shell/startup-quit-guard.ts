/** Early startup quit guard.
 *
 *  `bindMainQuitLifecycle` is installed inside `main()` after the root gate and host wiring.
 *  Every exit between `acquireStartupLock` and that handoff must still stop the active Host (if
 *  any) and release the startup lock, otherwise Cmd+Q / Dock Quit / SIGTERM during boot leaves a
 *  stale `root-lock.json` that bricks the next launch.
 */
import type { ManagedStop } from './host-stop.js'

export interface StartupQuitGuardHost {
  readonly stopWithFacts: (budgetMs?: number) => Promise<ManagedStop>
}

export interface StartupQuitGuardDeps {
  readonly onBeforeQuit: (listener: (event: { preventDefault: () => void }) => void) => void
  readonly offBeforeQuit: (listener: (event: { preventDefault: () => void }) => void) => void
  readonly onProcessExit: (listener: () => void) => void
  readonly offProcessExit: (listener: () => void) => void
  readonly getActiveHost: () => StartupQuitGuardHost | null
  readonly shutdown: (input: { readonly host: StartupQuitGuardHost | null; readonly releaseLock: () => void }) => Promise<unknown>
  readonly releaseLock: () => void
  readonly exit: (code: number) => void
}

export function installStartupQuitGuard(deps: StartupQuitGuardDeps): () => void {
  let disposed = false
  let draining = false
  const onBeforeQuit = (event: { preventDefault: () => void }): void => {
    if (disposed) return
    event.preventDefault()
    if (draining) return
    draining = true
    void deps.shutdown({ host: deps.getActiveHost(), releaseLock: deps.releaseLock })
      .catch(() => undefined)
      .finally(() => { deps.exit(0) })
  }
  const onProcessExit = (): void => {
    if (!disposed && deps.getActiveHost() === null) deps.releaseLock()
  }
  deps.onBeforeQuit(onBeforeQuit)
  deps.onProcessExit(onProcessExit)
  return () => {
    if (disposed) return
    disposed = true
    deps.offBeforeQuit(onBeforeQuit)
    deps.offProcessExit(onProcessExit)
  }
}
