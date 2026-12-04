/**
 * NA-11 (ADR-0586 D2): Single source for MGT-001..MGT-003 advisory classification
 * and unattended-entry refusal code.
 */
import { EXPERT_REGISTRY } from '../expert-registry.generated.js'

export const MGT_ADVISORY_FORBIDDEN_CODE = 'mgt-advisory-only-unattended-forbidden'
export const MGT_ADVISORY_PRESET_IDS = ['mgt-001', 'mgt-002', 'mgt-003'] as const

const MGT_ADVISORY_SEATS = EXPERT_REGISTRY.experts.filter((expert) => expert.roleKind === 'MGT')

export function normalizeAdvisoryExpertRef(ref: string | null | undefined): string {
  if (typeof ref !== 'string') return ''
  const trimmed = ref.trim()
  return trimmed.startsWith('expert:') ? trimmed.slice('expert:'.length).trim() : trimmed
}

/** True whenever an expert ref or preset id names an MGT advisory seat (e.g. `mgt-001`, `MGT-001`, `天時`). */
export function isMgtAdvisoryRef(ref: string | null | undefined): boolean {
  const clean = normalizeAdvisoryExpertRef(ref)
  if (clean === '') return false
  if (/^mgt-/iu.test(clean)) return true
  const lower = clean.toLowerCase()
  return MGT_ADVISORY_SEATS.some((seat) => seat.id.toLowerCase() === lower || seat.alias === clean)
}
