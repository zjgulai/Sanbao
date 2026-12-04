/** WT-02D: the main-owned readiness of the single runtime-inventory composition read.
 *
 *  The inventory scan is expensive — measured 8.8 s on a warm root and still unfinished after
 *  24 s on a cold packaged root — while the renderer budgets 5 s per request
 *  (`SAGE_REQUEST_TIMEOUT_MS`). The first send of a cold launch therefore arrives while the scan
 *  is still running. Before this module the only surface was a mutable variable that stayed
 *  `undefined` until the promise settled, so every consumer saw "no observation" and could not
 *  tell a still-running scan from a finished-but-unusable one.
 *
 *  This port makes that distinction explicit and keeps the read single-flight: the scan starts
 *  once at construction and every consumer reads the same snapshot. Nothing awaits here — an
 *  awaited scan on the request path could not finish inside the renderer's budget.
 *
 *  A rejected read settles as `unavailable/assembly-invalid` rather than staying `pending`
 *  forever: a scan that threw will not produce an observation later, and a permanent `pending`
 *  would make every consumer report "still running" for the life of the process.
 */
import type { RuntimeInventoryResult } from './runtime-inventory-provider.js'

export type RuntimeInventoryReadiness =
  | { readonly state: 'pending' }
  | { readonly state: 'settled'; readonly result: RuntimeInventoryResult }

export interface RuntimeInventoryReadinessPort {
  /** Synchronous snapshot of the one read. Never awaits, never starts a second scan. */
  snapshot(): RuntimeInventoryReadiness
}

export interface RuntimeInventoryReadinessOptions {
  /** The single composition read. Called exactly once, at construction. */
  readonly read: () => Promise<RuntimeInventoryResult>
  /** Observation hook for the one settlement line; must not throw into the read chain. */
  readonly onSettled?: (result: RuntimeInventoryResult) => void
}

export function createRuntimeInventoryReadiness(
  options: RuntimeInventoryReadinessOptions,
): RuntimeInventoryReadinessPort {
  let current: RuntimeInventoryReadiness = { state: 'pending' }
  const settle = (result: RuntimeInventoryResult): void => {
    current = { state: 'settled', result }
    try {
      options.onSettled?.(result)
    } catch {
      // The observer is a log line, not a gate: a throwing observer must not turn a settled
      // read back into a pending one.
    }
  }
  // Started here and never awaited: construction stays synchronous so the composition can wire
  // the port before the first request. `.then/.catch` both settle, so no path leaves it pending.
  void options.read().then(settle).catch(() => {
    settle({ kind: 'unavailable', code: 'assembly-invalid', reason: 'runtime inventory read rejected' })
  })
  return {
    snapshot: () => current,
  }
}
