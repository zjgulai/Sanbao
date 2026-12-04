/**
 * S04: Bounded main-window crash & load-failure recovery state machine.
 *
 * Mirrors the upstream dsh-desktop v0.14.0 main-window recovery discipline while honoring Sage's
 * trusted custom-scheme navigation (`loadTrustedUrl`):
 * - Ignores benign `ERR_ABORTED` (-3) and intentional `'clean-exit'` / `'killed'` renderer exits.
 * - Waits up to 5 s (`DRAIN_TIMEOUT_MS`) for an in-flight navigation to settle before retrying.
 * - Retries up to 3 times (`MAX_RECOVERY_ATTEMPTS`) with a 5 s backoff (`BACKOFF_MS`) and a 30 s
 *   load ceiling (`LOAD_TIMEOUT_MS`).
 * - Resets the attempt counter after 20 s (`HEALTHY_RESET_MS`) of uninterrupted healthy running
 *   following `did-finish-load`.
 * - Once the budget is exhausted, emits a scrubbed timeline summary and invokes `onExhausted` once.
 */

export const MAX_RECOVERY_ATTEMPTS = 3
export const DRAIN_TIMEOUT_MS = 5_000
export const BACKOFF_MS = 5_000
export const LOAD_TIMEOUT_MS = 30_000
export const HEALTHY_RESET_MS = 20_000
export const CHROMIUM_ERR_ABORTED = -3

export type RecoveryEventName =
  | 'did-fail-load'
  | 'render-process-gone'
  | 'did-finish-load'
  | 'did-stop-loading'
  | 'destroyed'

export interface RecoveryWebContentsLike {
  readonly on: (event: any, listener: (...args: any[]) => void) => unknown
  readonly once: (event: any, listener: (...args: any[]) => void) => unknown
  readonly removeListener: (event: any, listener: (...args: any[]) => void) => unknown
  readonly isDestroyed: () => boolean
  readonly isLoading: () => boolean
}

export interface MainWindowRecoveryDeps {
  readonly contents: RecoveryWebContentsLike
  readonly reloadTrusted: () => Promise<void>
  readonly writeLog: (line: string) => void
  readonly onExhausted: (summary: { readonly lastReason: string; readonly timeline: readonly string[] }) => void
  readonly drainTimeoutMs?: number
  readonly backoffMs?: number
  readonly loadTimeoutMs?: number
  readonly healthyResetMs?: number
  readonly nowIso?: () => string
}

export interface MainWindowRecoveryHandle {
  readonly attemptsUsed: () => number
  readonly timeline: () => readonly string[]
  readonly dispose: () => void
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref()
  })
}

function waitDrain(contents: RecoveryWebContentsLike, timeoutMs: number): Promise<void> {
  if (contents.isDestroyed() || !contents.isLoading()) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      contents.removeListener('did-stop-loading', done)
      resolve()
    }
    const timer = setTimeout(done, timeoutMs)
    timer.unref()
    contents.once('did-stop-loading', done)
  })
}

export function attachMainWindowRecovery(deps: MainWindowRecoveryDeps): MainWindowRecoveryHandle {
  const drainMs = deps.drainTimeoutMs ?? DRAIN_TIMEOUT_MS
  const backoffMs = deps.backoffMs ?? BACKOFF_MS
  const loadMs = deps.loadTimeoutMs ?? LOAD_TIMEOUT_MS
  const healthyMs = deps.healthyResetMs ?? HEALTHY_RESET_MS
  const nowIso = deps.nowIso ?? (() => new Date().toISOString())

  let attempts = 0
  let recovering = false
  let exhausted = false
  let disposed = false
  let healthyTimer: ReturnType<typeof setTimeout> | undefined
  const events: string[] = []

  const record = (entry: string): void => {
    const line = `${nowIso()} ${entry}`
    if (events.length >= 32) events.shift()
    events.push(line)
    try { deps.writeLog(`sage shell [window-recovery]: ${entry}\n`) } catch { /* best-effort */ }
  }

  const clearHealthyTimer = (): void => {
    if (healthyTimer !== undefined) {
      clearTimeout(healthyTimer)
      healthyTimer = undefined
    }
  }

  const scheduleRecovery = (reason: string): void => {
    if (disposed || exhausted || deps.contents.isDestroyed()) return
    clearHealthyTimer()
    record(`fault observed (${reason})`)
    if (recovering) return
    if (attempts >= MAX_RECOVERY_ATTEMPTS) {
      exhausted = true
      record(`budget exhausted after ${String(attempts)} attempts (${reason})`)
      deps.onExhausted({ lastReason: reason, timeline: [...events] })
      return
    }
    recovering = true
    attempts += 1
    const attemptNo = attempts
    void (async () => {
      try {
        await waitDrain(deps.contents, drainMs)
        if (disposed || deps.contents.isDestroyed()) return
        await waitMs(backoffMs)
        if (disposed || deps.contents.isDestroyed()) return
        record(`attempt ${String(attemptNo)}/${String(MAX_RECOVERY_ATTEMPTS)} reloading trusted surface`)
        let loadTimer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([
            deps.reloadTrusted(),
            new Promise<never>((_resolve, reject) => {
              loadTimer = setTimeout(() => reject(new Error('load-timeout')), loadMs)
              loadTimer.unref()
            }),
          ])
        } finally {
          if (loadTimer !== undefined) clearTimeout(loadTimer)
        }
      } catch (error) {
        const code = error instanceof Error ? error.message : 'reload-failed'
        recovering = false
        scheduleRecovery(`retry-${String(attemptNo)}-${code}`)
        return
      }
      recovering = false
    })()
  }

  const onDidFailLoad = (_event: unknown, errorCode: number, _desc: string, _url: string, isMainFrame: boolean): void => {
    if (!isMainFrame || errorCode === CHROMIUM_ERR_ABORTED) return
    scheduleRecovery(`did-fail-load:${String(errorCode)}`)
  }

  const onRenderProcessGone = (_event: unknown, details: { readonly reason?: string } | undefined): void => {
    const reason = details?.reason ?? 'unknown'
    if (reason === 'clean-exit' || reason === 'killed') return
    scheduleRecovery(`render-process-gone:${reason}`)
  }

  const onDidFinishLoad = (): void => {
    if (disposed || exhausted || attempts === 0) return
    clearHealthyTimer()
    healthyTimer = setTimeout(() => {
      healthyTimer = undefined
      if (!disposed && !recovering && attempts > 0) {
        record(`healthy for ${String(healthyMs)}ms — resetting recovery counter from ${String(attempts)} to 0`)
        attempts = 0
      }
    }, healthyMs)
    healthyTimer.unref()
  }

  const onDestroyed = (): void => {
    dispose()
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    clearHealthyTimer()
    deps.contents.removeListener('did-fail-load', onDidFailLoad)
    deps.contents.removeListener('render-process-gone', onRenderProcessGone)
    deps.contents.removeListener('did-finish-load', onDidFinishLoad)
    deps.contents.removeListener('destroyed', onDestroyed)
  }

  deps.contents.on('did-fail-load', onDidFailLoad)
  deps.contents.on('render-process-gone', onRenderProcessGone)
  deps.contents.on('did-finish-load', onDidFinishLoad)
  deps.contents.on('destroyed', onDestroyed)

  return {
    attemptsUsed: () => attempts,
    timeline: () => [...events],
    dispose,
  }
}
