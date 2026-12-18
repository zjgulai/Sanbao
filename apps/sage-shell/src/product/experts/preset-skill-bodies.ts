/**
 * T-W2-04 (EVO-R051) & W2-2a: authoritative renderer-safe registry of preset skills
 * that ship a verified `SKILL.md` body under `assets/experts/pilot-skills/<id>/SKILL.md`.
 *
 * - 23 baseline pilot skills + 71 W2-2a M2 clean-room skills covering 100% (84/84) of the
 *   [5, 5, 6] cold-start core seats (BUNDLE-COLD-01 / BUNDLE-COLD-02 / BUNDLE-COLD-03) = 94 total.
 * - Everything outside `PRESET_SKILL_BODY_IDS` remains honestly marked declaration-only.
 * - `test/preset-skill-body-parity.spec.ts` asserts exact parity against the asset directory.
 */
import {
  COLD_START_EXPANSION_SKILL_BODIES,
} from './cold-start-skill-bodies-expansion.js'
import {
  COLD_START_GROWTH_SKILL_BODIES,
  type ColdStartCleanRoomSkillDescriptor,
} from './cold-start-skill-bodies-growth.js'
import {
  COLD_START_LAUNCH_SKILL_BODIES,
} from './cold-start-skill-bodies-launch.js'

export type { ColdStartCleanRoomSkillDescriptor }

export const BASELINE_PILOT_SKILL_BODY_IDS: readonly string[] = [
  "ab-test-setup",
  "conflict-of-interest-check",
  "ecommerce-business-insights",
  "ecommerce-monthly-review",
  "ecommerce-quarterly-strategy",
  "market-scenario-modeler",
  "multichannel-inventory-sync",
  "p2s-agentic-pnl-analyst",
  "p2s-business-scale-kpi-growth-achievement",
  "p2s-compliance-ml-risk-scoring",
  "p2s-contextual-bandits-rec",
  "p2s-cross-platform-user-identity",
  "p2s-decision-audit-trail-ontology",
  "p2s-entity-resolution-kg-dedup",
  "p2s-explainable-review-adjudication",
  "p2s-llm-experiment-hypothesis",
  "p2s-pvm-attribution-window-harmonization",
  "p2s-real-options-product-launch-timing",
  "p2s-sc-whatif-scenario-analysis-engine",
  "p2s-tag-fairness-bias-audit",
  "product-attribute-analyzer",
  "product-launch-planner",
  "terminology-standardizer",
]

export const COLD_START_CLEANROOM_SKILL_BODIES: Readonly<Record<string, ColdStartCleanRoomSkillDescriptor>> = {
  ...COLD_START_GROWTH_SKILL_BODIES,
  ...COLD_START_LAUNCH_SKILL_BODIES,
  ...COLD_START_EXPANSION_SKILL_BODIES,
}

export const PRESET_SKILL_BODY_IDS: ReadonlySet<string> = new Set([
  ...BASELINE_PILOT_SKILL_BODY_IDS,
  ...Object.keys(COLD_START_CLEANROOM_SKILL_BODIES),
])

/** A preset skill is usable only when its body exists in the shipped pilot-skill corpus. */
export function presetSkillHasBody(skillId: string): boolean {
  return PRESET_SKILL_BODY_IDS.has(skillId)
}
