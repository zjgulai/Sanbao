/** BR-78: activation assembly (RG16).
 *
 *  Composes only already-implemented decisions; it does not re-implement classification,
 *  locking, ownership or drain. Order is fixed: classify → lock → owner → eligibility.
 *  Anything the pieces cannot prove is refused by name; there is no temporary allow switch
 *  and no fallback to the unguarded path. Real wiring into the boot sequence is a later slice.
 */
import type { DataRootShape } from '../../profile/root-identity.js'
import type { RootOwnerRead } from '../authority/root-owner.js'

export type ActivationPlan =
  | { readonly state: 'activate', readonly steps: readonly ['acquire-lock', 'require-owner-or-bind', 'activate-eligibility'] }
  | {
    readonly state: 'refuse'
    readonly code: 'root-migration-required' | 'root-mixed-state' | 'root-owner-invalid'
  }

export function planRootActivation(input: {
  readonly shape: DataRootShape
  readonly owner: RootOwnerRead['state']
}): ActivationPlan {
  if (input.shape === 'migration-required') return { state: 'refuse', code: 'root-migration-required' }
  if (input.owner === 'mixed') return { state: 'refuse', code: 'root-mixed-state' }
  if (input.owner === 'invalid') return { state: 'refuse', code: 'root-owner-invalid' }
  // A non-empty directory with no identity cannot become a business root on a guess.
  if (input.shape === 'legacy-unbound' && input.owner !== 'valid') {
    return { state: 'refuse', code: 'root-migration-required' }
  }
  return { state: 'activate', steps: ['acquire-lock', 'require-owner-or-bind', 'activate-eligibility'] }
}
