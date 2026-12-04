/** BR-72 (RG10) core primitive: root eligibility and access-generation.
 *
 *  Every business entry asks the same question before touching a projection: is a root active,
 *  and is the caller's observed generation still current? A generation bump (logout, identity
 *  loss, root switch) makes earlier snapshots stale; the gate answers a named refusal instead of
 *  letting an old projection or cached read answer as if it were fresh. Zero dependencies: pure
 *  state, no I/O — the caller owns activation and invalidation.
 */

export interface RootEligibilitySnapshot {
  readonly rootRef: string
  readonly generation: number
}

export type RootAdmission =
  | { readonly state: 'admitted', readonly snapshot: RootEligibilitySnapshot }
  | { readonly state: 'refused', readonly code: 'root-not-eligible' | 'root-generation-stale' }

export interface RootEligibility {
  /** Activate a canonical root; a new activation always bumps the generation. */
  readonly activate: (rootRef: string) => RootEligibilitySnapshot
  /** Retire the active root (logout, identity loss, switch); later reads are not eligible. */
  readonly invalidate: () => void
  readonly current: () => RootEligibilitySnapshot | null
  /** `observed` is the generation the caller's data was produced under, when known. */
  readonly admit: (observed?: number) => RootAdmission
}

export function createRootEligibility(): RootEligibility {
  let snapshot: RootEligibilitySnapshot | null = null
  let generation = 0
  return {
    activate(rootRef) {
      generation += 1
      snapshot = { rootRef, generation }
      return snapshot
    },
    invalidate() { snapshot = null },
    current: () => snapshot,
    admit(observed) {
      if (snapshot === null) return { state: 'refused', code: 'root-not-eligible' }
      if (observed !== undefined && observed !== snapshot.generation) return { state: 'refused', code: 'root-generation-stale' }
      return { state: 'admitted', snapshot }
    },
  }
}
