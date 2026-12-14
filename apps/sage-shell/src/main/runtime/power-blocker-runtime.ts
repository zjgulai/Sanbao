/**
 * Production power-blocker lease runtime (`SAGE-W1-02`, `ADR-0666`).
 *
 * Wraps the pure ref-counted lease primitive with per-key idempotent leases and optional
 * TTL watchdogs so long turns / async streams acquire once and release deterministically
 * on turn end, cancellation, abort, or process teardown. The `PowerBlockerPort` is owned
 * here: callers never invoke the system power interface without a held lease.
 */
import {
  createRefCountedPowerLock,
  type PowerBlockerPort,
  type PowerLockLease,
} from './power-blocker-lease.js'

export interface PowerBlockerLeaseHandle {
  readonly key: string
  readonly reason?: string
  release(): void
  isReleased(): boolean
}

export interface PowerBlockerRuntime {
  acquire(key: string, options?: { readonly reason?: string; readonly ttlMs?: number }): PowerBlockerLeaseHandle
  release(key: string): boolean
  releaseAll(): void
  isHeld(key: string): boolean
  activeKeys(): readonly string[]
  activeCount(): number
  currentBlockerId(): number | null
}

interface ActiveKeyLease {
  readonly lease: PowerLockLease
  refCount: number
  timer: ReturnType<typeof setTimeout> | null
}

export function createPowerBlockerRuntime(port: PowerBlockerPort): PowerBlockerRuntime {
  const lock = createRefCountedPowerLock(port)
  const active = new Map<string, ActiveKeyLease>()

  const releaseKey = (key: string): boolean => {
    const entry = active.get(key)
    if (entry === undefined) return false
    active.delete(key)
    if (entry.timer !== null) clearTimeout(entry.timer)
    entry.lease.release()
    return true
  }

  return {
    acquire(key, options) {
      const normalizedKey = key.trim()
      if (normalizedKey === '') throw new Error('power-blocker-lease-key-invalid')
      let entry = active.get(normalizedKey)
      if (entry === undefined) {
        const lease = lock.acquire(options?.reason)
        const ttlMs = options?.ttlMs
        const timer = ttlMs !== undefined && Number.isFinite(ttlMs) && ttlMs > 0
          ? (() => {
              const handle = setTimeout(() => { releaseKey(normalizedKey) }, Math.trunc(ttlMs))
              handle.unref?.()
              return handle
            })()
          : null
        entry = { lease, refCount: 0, timer }
        active.set(normalizedKey, entry)
      }
      entry.refCount += 1
      const owner = entry
      let released = false
      return {
        key: normalizedKey,
        ...(options?.reason === undefined ? {} : { reason: options.reason }),
        release() {
          if (released) return
          released = true
          const current = active.get(normalizedKey)
          if (current !== owner) return
          owner.refCount -= 1
          if (owner.refCount <= 0) releaseKey(normalizedKey)
        },
        isReleased() {
          return released || active.get(normalizedKey) !== owner
        },
      }
    },

    release(key) {
      return releaseKey(key)
    },

    releaseAll() {
      for (const key of [...active.keys()]) releaseKey(key)
      lock.releaseAll()
    },

    isHeld(key) {
      return active.has(key)
    },

    activeKeys() {
      return [...active.keys()].sort()
    },

    activeCount() {
      return lock.activeCount()
    },

    currentBlockerId() {
      return lock.currentBlockerId()
    },
  }
}
