/** BR-77: rollback-target root-guard compatibility (RG15).
 *
 *  A rollback target must understand the root-owner record and hold the root exclusive.
 *  A version marker alone is not proof: old binaries never read it. Anything unproven is
 *  refused by name; the caller keeps the current build.
 */

export interface RollbackTargetFacts {
  readonly version: string
  readonly readsRootOwner: boolean
  readonly holdsRootLock: boolean
}

export type RollbackDecision =
  | { readonly state: 'compatible', readonly version: string }
  | { readonly state: 'refused', readonly code: 'target-lacks-root-guard', readonly missing: readonly ('root-owner' | 'root-lock')[] }

export function decideRollbackTarget(facts: RollbackTargetFacts): RollbackDecision {
  const missing: ('root-owner' | 'root-lock')[] = []
  if (!facts.readsRootOwner) missing.push('root-owner')
  if (!facts.holdsRootLock) missing.push('root-lock')
  if (missing.length > 0) return { state: 'refused', code: 'target-lacks-root-guard', missing }
  return { state: 'compatible', version: facts.version }
}
