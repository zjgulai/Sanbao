/**
 * Wave D9.7 (ADR-0734 / Loop 16): Bounded exponential-backoff Host watchdog (`500ms / 2s / 5s`,
 * max 3 attempts) with clean counter reset and honest recovery broadcast.
 */

export const D97_WATCHDOG_RECOVERED_MESSAGE = '本地执行引擎已自动恢复 · 历史记录完好' as const
export const D97_WATCHDOG_DEFAULT_DELAYS_MS = Object.freeze([500, 2_000, 5_000] as const)

export type D97WatchdogState = 'idle' | 'scheduled' | 'restarting' | 'recovered' | 'exhausted' | 'stopped'

export interface D97WatchdogStatus {
  readonly state: D97WatchdogState
  readonly attempts: number
  readonly maxAttempts: number
  readonly lastDelayMs: number | null
  readonly lastBroadcast: string | null
}

export interface D97WatchdogOptions {
  readonly restartHost: (attempt: number) => Promise<boolean | void>
  readonly onRecovered?: (message: string, status: D97WatchdogStatus) => void
  readonly onExhausted?: (status: D97WatchdogStatus) => void
  readonly onStateChange?: (status: D97WatchdogStatus) => void
  readonly delaysMs?: readonly number[]
  readonly maxAttempts?: number
  readonly setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

export interface D97WatchdogController {
  readonly onUnexpectedExit: () => boolean
  readonly markRecovered: () => void
  readonly stop: () => void
  readonly status: () => D97WatchdogStatus
}

export function createHostWatchdog(options: D97WatchdogOptions): D97WatchdogController {
  const delays = options.delaysMs !== undefined && options.delaysMs.length > 0
    ? [...options.delaysMs]
    : [...D97_WATCHDOG_DEFAULT_DELAYS_MS]
  const maxAttempts = options.maxAttempts ?? 3
  const setTimer = options.setTimer ?? ((fn, ms) => {
    const t = setTimeout(fn, ms)
    ;(t as { unref?: () => void }).unref?.()
    return t
  })
  const clearTimer = options.clearTimer ?? ((timer) => { clearTimeout(timer) })

  let state: D97WatchdogState = 'idle'
  let attempts = 0
  let lastDelayMs: number | null = null
  let lastBroadcast: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let inFlight = false
  let stopped = false

  const snapshot = (): D97WatchdogStatus => Object.freeze({
    state,
    attempts,
    maxAttempts,
    lastDelayMs,
    lastBroadcast,
  })

  const notify = (): void => {
    options.onStateChange?.(snapshot())
  }

  const markExhausted = (): void => {
    state = 'exhausted'
    const current = snapshot()
    notify()
    options.onExhausted?.(current)
  }

  const markRecovered = (): void => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
    inFlight = false
    attempts = 0
    state = 'recovered'
    lastBroadcast = D97_WATCHDOG_RECOVERED_MESSAGE
    const current = snapshot()
    notify()
    options.onRecovered?.(D97_WATCHDOG_RECOVERED_MESSAGE, current)
  }

  const scheduleNext = (): boolean => {
    if (stopped || timer !== null || inFlight) return false
    if (attempts >= maxAttempts) {
      markExhausted()
      return false
    }
    const nextAttempt = attempts + 1
    attempts = nextAttempt
    const delayMs = delays[Math.min(nextAttempt - 1, delays.length - 1)]!
    lastDelayMs = delayMs
    state = 'scheduled'
    notify()
    timer = setTimer(() => {
      timer = null
      if (stopped) return
      inFlight = true
      state = 'restarting'
      notify()
      void Promise.resolve()
        .then(() => options.restartHost(nextAttempt))
        .then((ok) => {
          inFlight = false
          if (stopped) return
          if (ok === false) {
            if (attempts >= maxAttempts) markExhausted()
            else scheduleNext()
            return
          }
          markRecovered()
        })
        .catch(() => {
          inFlight = false
          if (stopped) return
          if (attempts >= maxAttempts) markExhausted()
          else scheduleNext()
        })
    }, delayMs)
    return true
  }

  return {
    onUnexpectedExit: scheduleNext,
    markRecovered,
    stop() {
      stopped = true
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
      state = 'stopped'
      notify()
    },
    status: snapshot,
  }
}
