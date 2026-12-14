/**
 * Reference-counted `powerSaveBlocker` lease manager (`SAGE-W1-02`, `ADR-0666`).
 *
 * Pure main-runtime coordination primitive with zero static `electron` import:
 * acquires `'prevent-app-suspension'` through an injected `PowerBlockerPort` when
 * active turn / async-MCP-job count transitions `0 -> 1` and releases immediately
 * on `1 -> 0` (idempotent per lease token so duplicate releases cannot underflow).
 */

export type PowerBlockerType = 'prevent-app-suspension'

export interface PowerBlockerPort {
  start(type: PowerBlockerType): number
  stop(id: number): void
  isStarted(id: number): boolean
}

export interface PowerLockLease {
  readonly token: string
  readonly reason?: string
  release(): void
  isReleased(): boolean
}

export interface RefCountedPowerLock {
  acquire(reason?: string): PowerLockLease
  activeCount(): number
  currentBlockerId(): number | null
  releaseAll(): void
}

export function createRefCountedPowerLock(port: PowerBlockerPort): RefCountedPowerLock {
  const activeTokens = new Set<string>()
  let blockerId: number | null = null
  let nextSeq = 1

  const stopBlockerIfNeeded = (): void => {
    if (blockerId === null) return
    const idToStop = blockerId
    blockerId = null
    if (port.isStarted(idToStop)) {
      port.stop(idToStop)
    }
  }

  return {
    acquire(reason) {
      const token = `power-lease-${String(nextSeq++)}`
      const wasEmpty = activeTokens.size === 0
      activeTokens.add(token)
      if (wasEmpty || blockerId === null || !port.isStarted(blockerId)) {
        blockerId = port.start('prevent-app-suspension')
      }

      let released = false
      return {
        token,
        ...(reason === undefined ? {} : { reason }),
        release() {
          if (released) return
          released = true
          if (!activeTokens.delete(token)) return
          if (activeTokens.size === 0) {
            stopBlockerIfNeeded()
          }
        },
        isReleased() {
          return released
        },
      }
    },

    activeCount() {
      return activeTokens.size
    },

    currentBlockerId() {
      return blockerId
    },

    releaseAll() {
      activeTokens.clear()
      stopBlockerIfNeeded()
    },
  }
}
