import {
  purgeSessionResidue,
  type PurgeReason,
  type PurgeSessionResidueResult,
} from '../security/session-purge.js'
import { SESSION_RESIDUE_CACHE_DIRS } from './owner-envelope.js'

export interface CommerceSessionPurgeInput {
  readonly reason: PurgeReason
  readonly sageRoot?: string
  readonly clearMemory?: () => boolean
  readonly remove?: (path: string) => void
  readonly onPurged?: (result: PurgeSessionResidueResult) => void
}

/**
 * Real production wiring for `purgeSessionResidue` on logout, account switch and token revocation.
 * Path-jail refusals and delete failures remain visible via `complete`/`failedPaths`, callback and
 * stderr logging; durable owner-scoped commerce caches are deliberately not in `cacheDirs`.
 */
export function purgeCommerceSessionResidue(input: CommerceSessionPurgeInput): PurgeSessionResidueResult | null {
  const root = input.sageRoot?.trim()
  if (root === undefined || root === '') return null
  const result = purgeSessionResidue({
    reason: input.reason,
    sageRoot: root,
    cacheDirs: [...SESSION_RESIDUE_CACHE_DIRS],
    ...(input.clearMemory === undefined ? {} : { clearMemory: input.clearMemory }),
    ...(input.remove === undefined ? {} : { remove: input.remove }),
  })
  if (!result.complete) {
    console.error(
      'sage: session residue purge incomplete',
      result.reason,
      JSON.stringify(result.failedPaths),
    )
  }
  input.onPurged?.(result)
  return result
}
