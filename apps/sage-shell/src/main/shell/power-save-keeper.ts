/**
 * Wave D9.7 (ADR-0734, Loop 04): Active long-task power-save suspension keeper.
 * Lazily resolves Electron's `powerSaveBlocker` via `createRequire(import.meta.url)` so pure
 * Node tests can inject a mock blocker API with zero static `electron` import.
 */
import { createRequire } from 'node:module'

export interface D97PermPowerBlockerApi {
  start(type: 'prevent-app-suspension'): number
  stop(id: number): void
  isStarted?(id: number): boolean
}

export interface D97PermPowerSaveKeeper {
  onTaskStarted(): void
  onTaskFinished(): void
  syncRunningCount(count: number): void
  dispose(): void
  isBlocking(): boolean
  activeCount(): number
}

function loadElectronPowerSaveBlocker(): D97PermPowerBlockerApi | null {
  try {
    const req = createRequire(import.meta.url)
    const mod = req('electron') as { readonly powerSaveBlocker?: D97PermPowerBlockerApi } | undefined
    const blocker = mod?.powerSaveBlocker
    if (blocker !== undefined && typeof blocker.start === 'function' && typeof blocker.stop === 'function') {
      return blocker
    }
    return null
  } catch {
    return null
  }
}

export function createPowerSaveKeeper(blockerApi?: D97PermPowerBlockerApi): D97PermPowerSaveKeeper {
  let resolvedApi: D97PermPowerBlockerApi | null | undefined = blockerApi
  let activeRunningTasks = 0
  let blockerId: number | null = null
  let disposed = false

  const getApi = (): D97PermPowerBlockerApi | null => {
    if (resolvedApi === undefined) resolvedApi = loadElectronPowerSaveBlocker()
    return resolvedApi
  }

  const ensureStarted = (): void => {
    if (disposed || blockerId !== null) return
    const api = getApi()
    if (api === null) return
    blockerId = api.start('prevent-app-suspension')
  }

  const stopIfBlocking = (): void => {
    if (blockerId === null) return
    const idToStop = blockerId
    blockerId = null
    const api = getApi()
    if (api === null) return
    if (typeof api.isStarted === 'function' && !api.isStarted(idToStop)) return
    api.stop(idToStop)
  }

  return {
    onTaskStarted() {
      if (disposed) return
      const prev = activeRunningTasks
      activeRunningTasks += 1
      if (prev === 0) ensureStarted()
    },
    onTaskFinished() {
      if (activeRunningTasks > 0) activeRunningTasks -= 1
      if (activeRunningTasks === 0) stopIfBlocking()
    },
    syncRunningCount(count) {
      if (disposed) return
      const next = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
      activeRunningTasks = next
      if (next > 0) ensureStarted()
      else stopIfBlocking()
    },
    dispose() {
      if (disposed) {
        stopIfBlocking()
        return
      }
      disposed = true
      activeRunningTasks = 0
      stopIfBlocking()
    },
    isBlocking: () => blockerId !== null,
    activeCount: () => activeRunningTasks,
  }
}
