/**
 * Epoch-tagged 4MB Credit-Window Backpressure Turn Multiplexer & Single-Flight
 * Handshake Coalescer (`SAGE-W1-04`, `ADR-0666`).
 *
 * Pure main-session coordination primitive (zero static `electron` imports):
 * - Enforces `4MB` (`4 * 1024 * 1024` bytes) in-flight credit window backpressure so
 *   buffered streaming memory stays strictly `<= windowBytes + 1 frame`.
 * - `SYSTEM_CONTEXT_INJECTION` frames bypass user-turn mutex claiming so context
 *   injections never deadlock the session into `reconciling` / `active-attempt`.
 * - Two-phase `0ms` instant `abortTurn()`: synchronously increments `turnEpoch`,
 *   tombstones the previous epoch (`'ABORTED_TOMBSTONE'`), immediately unlocks turn
 *   admission & history deletion (`isTurnLocked() === false` in `0ms`), drains/rejects
 *   parked backpressure waiters, and dispatches async `onBackgroundCleanup(abortedEpoch)`.
 * - `createSingleFlight<T>`: coalesces concurrent initializations and clears the slot
 *   unconditionally inside `finally` so failed handshakes never poison subsequent retries.
 */

export const DEFAULT_TURN_CREDIT_WINDOW_BYTES = 4 * 1024 * 1024

export type OriginClass =
  | 'USER_DESKTOP'
  | 'USER_REMOTE_IM'
  | 'SYSTEM_CONTEXT_INJECTION'
  | 'SUBAGENT_CALLBACK'

export type TurnEpochState = 'IDLE' | 'ACTIVE' | 'ABORTED_TOMBSTONE' | 'COMPLETED'

export interface TurnFrameEnvelope<T = Uint8Array | string> {
  readonly originClass: OriginClass
  readonly turnEpoch: number
  readonly byteLength: number
  readonly payload: T
}

export class TurnEpochAbortedError extends Error {
  readonly code = 'ERR_TURN_EPOCH_ABORTED' as const
  readonly turnEpoch: number

  constructor(turnEpoch: number) {
    super(`ERR_TURN_EPOCH_ABORTED: turn epoch ${String(turnEpoch)} was aborted`)
    this.name = 'TurnEpochAbortedError'
    this.turnEpoch = turnEpoch
  }
}

export type TurnClaimOutcome =
  | {
    readonly admitted: true
    readonly bypassedMutex: boolean
    readonly turnEpoch: number
  }
  | {
    readonly admitted: false
    readonly bypassedMutex: false
    readonly turnEpoch: number
    readonly code: 'ERR_TURN_ALREADY_ACTIVE'
  }

export interface TurnAbortOutcome {
  readonly abortedEpoch: number
  readonly nextEpoch: number
}

export interface TurnMuxControllerOptions<T = Uint8Array | string> {
  readonly windowBytes?: number
  readonly onFrameAdmitted?: (frame: TurnFrameEnvelope<T>) => void
  readonly onBackgroundCleanup?: (abortedEpoch: number) => void | Promise<void>
}

export interface TurnMuxController<T = Uint8Array | string> {
  readonly windowBytes: number
  claimTurn(originClass: OriginClass): TurnClaimOutcome
  completeTurn(epoch?: number): boolean
  abortTurn(): TurnAbortOutcome
  pushFrame(frame: TurnFrameEnvelope<T>): Promise<{ readonly accepted: true; readonly inFlightBytes: number }>
  ackBytes(bytes: number, epoch?: number): number
  isTurnLocked(): boolean
  canDeleteHistory(): boolean
  getCurrentEpoch(): number
  getEpochState(epoch: number): TurnEpochState
  getInFlightBytes(): number
  getPeakInFlightBytes(): number
}

interface ParkedBackpressureWaiter {
  readonly epoch: number
  readonly kind: 'post-admit' | 'pre-admit'
  readonly resolve: () => void
  readonly reject: (err: Error) => void
}

export function createTurnMuxController<T = Uint8Array | string>(
  options?: TurnMuxControllerOptions<T>,
): TurnMuxController<T> {
  const windowBytes = Math.max(1, Math.trunc(options?.windowBytes ?? DEFAULT_TURN_CREDIT_WINDOW_BYTES))
  const epochStates = new Map<number, TurnEpochState>()
  const waitQueue: ParkedBackpressureWaiter[] = []

  let currentEpoch = 0
  let userMutexLocked = false
  let inFlightBytes = 0
  let peakInFlightBytes = 0

  const isEpochStaleOrTombstoned = (frame: TurnFrameEnvelope<T>): boolean => {
    const status = epochStates.get(frame.turnEpoch)
    if (status === 'ABORTED_TOMBSTONE' || status === 'COMPLETED') return true
    if (frame.originClass === 'SYSTEM_CONTEXT_INJECTION') {
      return false
    }
    return frame.turnEpoch !== currentEpoch
  }

  const wakeAvailableWaiters = (): void => {
    while (waitQueue.length > 0 && inFlightBytes < windowBytes) {
      const next = waitQueue.shift()!
      if (epochStates.get(next.epoch) === 'ABORTED_TOMBSTONE' || next.epoch !== currentEpoch) {
        next.reject(new TurnEpochAbortedError(next.epoch))
        continue
      }
      next.resolve()
      if (next.kind === 'pre-admit') {
        // Yield after waking a pre-admit producer so its byteLength updates inFlightBytes before waking another.
        break
      }
    }
  }

  const admitFrameBytes = (frame: TurnFrameEnvelope<T>): void => {
    const delta = Math.max(0, Math.trunc(frame.byteLength))
    inFlightBytes += delta
    if (inFlightBytes > peakInFlightBytes) {
      peakInFlightBytes = inFlightBytes
    }
    options?.onFrameAdmitted?.(frame)
  }

  return {
    windowBytes,

    claimTurn(originClass) {
      if (originClass === 'SYSTEM_CONTEXT_INJECTION') {
        // SYSTEM_CONTEXT_INJECTION never claims or locks the user-turn mutex.
        return {
          admitted: true,
          bypassedMutex: true,
          turnEpoch: currentEpoch,
        }
      }
      if (userMutexLocked) {
        return {
          admitted: false,
          bypassedMutex: false,
          turnEpoch: currentEpoch,
          code: 'ERR_TURN_ALREADY_ACTIVE',
        }
      }
      currentEpoch += 1
      userMutexLocked = true
      inFlightBytes = 0
      epochStates.set(currentEpoch, 'ACTIVE')
      return {
        admitted: true,
        bypassedMutex: false,
        turnEpoch: currentEpoch,
      }
    },

    completeTurn(epoch) {
      const targetEpoch = epoch ?? currentEpoch
      if (targetEpoch !== currentEpoch || !userMutexLocked) return false
      userMutexLocked = false
      inFlightBytes = 0
      epochStates.set(targetEpoch, 'COMPLETED')
      wakeAvailableWaiters()
      return true
    },

    abortTurn() {
      const abortedEpoch = currentEpoch
      if (abortedEpoch > 0) {
        epochStates.set(abortedEpoch, 'ABORTED_TOMBSTONE')
      }
      currentEpoch += 1
      userMutexLocked = false
      inFlightBytes = 0

      // Drain and reject every parked waiter synchronously in 0ms.
      while (waitQueue.length > 0) {
        const parked = waitQueue.shift()!
        parked.reject(new TurnEpochAbortedError(parked.epoch))
      }

      if (abortedEpoch > 0 && options?.onBackgroundCleanup !== undefined) {
        const cleanupFn = options.onBackgroundCleanup
        queueMicrotask(() => {
          void Promise.resolve(cleanupFn(abortedEpoch)).catch(() => undefined)
        })
      }

      return {
        abortedEpoch,
        nextEpoch: currentEpoch,
      }
    },

    async pushFrame(frame) {
      if (isEpochStaleOrTombstoned(frame)) {
        throw new TurnEpochAbortedError(frame.turnEpoch)
      }

      // If window is already full from another concurrent producer, wait BEFORE admitting bytes
      // so total buffered memory strictly obeys `<= windowBytes + 1 frame`.
      while (inFlightBytes >= windowBytes) {
        await new Promise<void>((resolve, reject) => {
          waitQueue.push({
            epoch: frame.turnEpoch,
            kind: 'pre-admit',
            resolve,
            reject,
          })
        })
        if (isEpochStaleOrTombstoned(frame)) {
          throw new TurnEpochAbortedError(frame.turnEpoch)
        }
      }

      admitFrameBytes(frame)

      if (inFlightBytes >= windowBytes) {
        await new Promise<void>((resolve, reject) => {
          waitQueue.push({
            epoch: frame.turnEpoch,
            kind: 'post-admit',
            resolve,
            reject,
          })
        })
        if (epochStates.get(frame.turnEpoch) === 'ABORTED_TOMBSTONE') {
          throw new TurnEpochAbortedError(frame.turnEpoch)
        }
      }

      return { accepted: true, inFlightBytes }
    },

    ackBytes(bytes, epoch) {
      if (epoch !== undefined && (epochStates.get(epoch) === 'ABORTED_TOMBSTONE' || epoch !== currentEpoch)) {
        return inFlightBytes
      }
      const delta = Math.max(0, Math.trunc(bytes))
      inFlightBytes = Math.max(0, inFlightBytes - delta)
      wakeAvailableWaiters()
      return inFlightBytes
    },

    isTurnLocked() {
      return userMutexLocked
    },

    canDeleteHistory() {
      return !userMutexLocked
    },

    getCurrentEpoch() {
      return currentEpoch
    },

    getEpochState(epoch) {
      return epochStates.get(epoch) ?? 'IDLE'
    },

    getInFlightBytes() {
      return inFlightBytes
    },

    getPeakInFlightBytes() {
      return peakInFlightBytes
    },
  }
}

export interface SingleFlightRunner<T> {
  run(): Promise<T>
  isInFlight(): boolean
}

export function createSingleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null
  return () => {
    if (inFlight !== null) {
      return inFlight
    }
    const current = Promise.resolve()
      .then(() => fn())
      .finally(() => {
        if (inFlight === current) {
          inFlight = null
        }
      })
    inFlight = current
    return current
  }
}
