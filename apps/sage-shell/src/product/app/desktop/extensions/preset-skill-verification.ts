/**
 * T-W4-06 (WP15.10 / ADR-0652 C9): the skill verification level carried by the
 * workbench ledger. Only L3 — trigger coverage ≥97%, false trigger ≤5%, paired
 * blind evaluation improved without a key regression — may render a 「已验证」
 * badge. L0–L2 render no level text at all.
 *
 * The ledger lives in `skills-library`; the renderer cannot read `node:fs` or the
 * other repository, so the shipped map is static and empty until a reviewed L3
 * ledger is imported. An unknown skill is L0, never an implicit pass.
 */
export type SkillVerificationLevel = 'L0' | 'L1' | 'L2' | 'L3'

export const SKILL_VERIFICATION_LEVELS: Readonly<Record<string, SkillVerificationLevel>> = Object.freeze({})

export const VERIFIED_BADGE_LABEL = '已验证'

export function verificationLevelFor(
  skillId: string,
  levels: Readonly<Record<string, SkillVerificationLevel>> = SKILL_VERIFICATION_LEVELS,
): SkillVerificationLevel {
  const level = levels[skillId]
  return level === 'L1' || level === 'L2' || level === 'L3' ? level : 'L0'
}

/** The single badge decision. L0–L2 return null so no level word can leak into the UI. */
export function verificationBadge(
  level: SkillVerificationLevel,
): { readonly label: string; readonly badge: 'verified' } | null {
  return level === 'L3' ? { label: VERIFIED_BADGE_LABEL, badge: 'verified' } : null
}
