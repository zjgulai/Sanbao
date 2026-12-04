/** BR-74 (RG12): the Host and managed-subprocess stop result.
 *
 *  A stop is three-state. `stopped` requires a real clean exit; a signal kill, a non-zero exit or
 *  a budget overrun is never reported as stopped. The root lock may be released only when every
 *  managed stop is `stopped`; `failed`/`unknown` keep it locked (fail closed, BR-59 §5).
 */

export type ManagedStop =
  | { readonly state: 'stopped' }
  | { readonly state: 'failed' | 'unknown', readonly reason: string }

export interface HostStopFacts {
  readonly exited: boolean
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
}

export function classifyHostStop(facts: HostStopFacts): ManagedStop {
  if (facts.timedOut) return { state: 'unknown', reason: 'stop exceeded its budget' }
  if (!facts.exited) return { state: 'unknown', reason: 'process had not exited when observed' }
  if (facts.signal !== null) return { state: 'failed', reason: `terminated by signal ${facts.signal}` }
  if (facts.exitCode !== 0) return { state: 'failed', reason: `exit code ${String(facts.exitCode)}` }
  return { state: 'stopped' }
}

export type LockReleaseDecision = 'release' | 'keep-locked'

export function decideLockRelease(stops: readonly ManagedStop[]): LockReleaseDecision {
  return stops.every((stop) => stop.state === 'stopped') ? 'release' : 'keep-locked'
}
