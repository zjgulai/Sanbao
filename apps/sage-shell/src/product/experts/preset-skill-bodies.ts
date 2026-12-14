/**
 * T-W2-04 (EVO-R051): which preset skills actually ship a `SKILL.md` body.
 *
 * The expert bundles name 250+ skills, but only the 23 pilot skills under
 * `assets/experts/pilot-skills/<id>/SKILL.md` carry a body. Everything else is a declaration:
 * a title, a summary and an SOP brief may exist, but there is no body to load. The UI must never
 * label a declaration-only skill as available.
 *
 * This module is deliberately a static list (the renderer cannot read `node:fs`). The paired test
 * `test/preset-skill-body-parity.spec.ts` reads the asset directory and fails if the list drifts,
 * so the asset directory stays the single source of truth.
 */
export const PRESET_SKILL_BODY_IDS: ReadonlySet<string> = new Set([
  'ab-test-setup',
  'conflict-of-interest-check',
  'ecommerce-business-insights',
  'ecommerce-monthly-review',
  'ecommerce-quarterly-strategy',
  'market-scenario-modeler',
  'multichannel-inventory-sync',
  'p2s-agentic-pnl-analyst',
  'p2s-business-scale-kpi-growth-achievement',
  'p2s-compliance-ml-risk-scoring',
  'p2s-contextual-bandits-rec',
  'p2s-cross-platform-user-identity',
  'p2s-decision-audit-trail-ontology',
  'p2s-entity-resolution-kg-dedup',
  'p2s-explainable-review-adjudication',
  'p2s-llm-experiment-hypothesis',
  'p2s-pvm-attribution-window-harmonization',
  'p2s-real-options-product-launch-timing',
  'p2s-sc-whatif-scenario-analysis-engine',
  'p2s-tag-fairness-bias-audit',
  'product-attribute-analyzer',
  'product-launch-planner',
  'terminology-standardizer',
])

/** A preset skill is usable only when its body exists in the shipped pilot-skill corpus. */
export function presetSkillHasBody(skillId: string): boolean {
  return PRESET_SKILL_BODY_IDS.has(skillId)
}
