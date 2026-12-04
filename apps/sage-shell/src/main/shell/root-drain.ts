/** BR-73 (RG11): awaitable drain of main-owned background sources.
 *
 *  Every background owner (inbox poller, automation sources, mobile bridge listener, OIDC
 *  loopback) must answer a Promise<DrainOutcome>, not just expose a `stop()` verb. The aggregate
 *  answers `drained` only when every owner reports `stopped`; a failed or timed-out owner leaves
 *  the aggregate `locked` (the root lock is NOT released) so a later owner cannot report a clean
 *  shutdown that never happened. Dispatch sources stop before in-flight work is cancelled — the
 *  caller orders the owners; this module runs them in the given order and never reorders.
 */

export type OwnerStop =
  | { readonly state: 'stopped' }
  | { readonly state: 'failed' | 'unknown', readonly reason: string }

export interface DrainOwner {
  readonly name: string
  readonly stop: () => Promise<OwnerStop>
}

export type DrainOutcome =
  | { readonly state: 'drained' }
  | { readonly state: 'locked', readonly failures: readonly { readonly name: string, readonly reason: string }[] }

export interface DrainOptions {
  readonly owners: readonly DrainOwner[]
  /** Per-owner budget; exceeding it answers `unknown`, never `stopped`. */
  readonly timeoutMs?: number
  readonly now?: () => number
}

export async function drainRoot(options: DrainOptions): Promise<DrainOutcome> {
  const timeoutMs = options.timeoutMs ?? 5000
  const failures: { name: string; reason: string }[] = []
  for (const owner of options.owners) {
    let result: OwnerStop
    try {
      result = await withTimeout(owner.stop(), timeoutMs)
    } catch (error) {
      result = { state: 'failed', reason: error instanceof Error ? error.message : String(error) }
    }
    if (result.state !== 'stopped') failures.push({ name: owner.name, reason: result.reason })
  }
  return failures.length === 0 ? { state: 'drained' } : { state: 'locked', failures }
}

function withTimeout(stop: Promise<OwnerStop>, timeoutMs: number): Promise<OwnerStop> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve({ state: 'unknown', reason: `drain timeout after ${String(timeoutMs)}ms` }) }, timeoutMs)
    stop.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error: unknown) => {
        clearTimeout(timer)
        resolve({ state: 'failed', reason: error instanceof Error ? error.message : String(error) })
      },
    )
  })
}
