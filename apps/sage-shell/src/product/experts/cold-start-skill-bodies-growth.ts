/**
 * W2-2a clean-room M2 SKILL.md descriptors for BUNDLE-COLD-01 (存量 GMV 增长包 5 席新增净室技能).
 * Every listed skill ships an audited SKILL.md under assets/experts/pilot-skills/<id>/SKILL.md
 * with evidence_ceiling = 'M2_SYNTHETIC_VERIFIED' and permission_ceiling = 'read_only'.
 */
import type { DeterministicCalculatorKind } from '../../domain/deterministic-calculators.js'

export interface ColdStartCleanRoomSkillDescriptor {
  readonly seats: readonly string[]
  readonly requiredCalculators: readonly DeterministicCalculatorKind[]
}

export const COLD_START_GROWTH_SKILL_BODIES: Readonly<Record<string, ColdStartCleanRoomSkillDescriptor>> = {
  "amazon-fba-inventory-optimizer": { seats: ["AGT-016"], requiredCalculators: ["first_leg_dimensional_freight","gross_margin_breakeven_roas"] },
  "amazon-ppc-campaign-manager": { seats: ["AGT-021"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "checkout-flow-optimizer": { seats: ["AGT-023"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "discount-promotion-engine": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "dynamic-pricing-engine": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "ecommerce-analytics-controller": { seats: ["AGT-021"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "inventory-demand-forecaster": { seats: ["AGT-016"], requiredCalculators: ["tiered_1688_procurement_quote","first_leg_dimensional_freight"] },
  "optimize-ecommerce-page-conversion": { seats: ["AGT-023"], requiredCalculators: ["gross_margin_breakeven_roas","listing_compliance_threshold"] },
  "p2s-abandoned-cart-recovery-ml": { seats: ["AGT-023"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-agent-time-series-forecasting": { seats: ["AGT-016"], requiredCalculators: ["tiered_1688_procurement_quote"] },
  "p2s-automated-replenishment-decision-engine": { seats: ["AGT-016"], requiredCalculators: ["tiered_1688_procurement_quote","first_leg_dimensional_freight","gross_margin_breakeven_roas"] },
  "p2s-bullwhip-effect-mitigation": { seats: ["AGT-016"], requiredCalculators: ["tiered_1688_procurement_quote"] },
  "p2s-bundle-pricing-strategy": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight"] },
  "p2s-causal-rl-dynamic-pricing": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-causal-uplift-modeling": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-contribution-margin-by-channel": { seats: ["AGT-021"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight"] },
  "p2s-customer-journey-analytics": { seats: ["AGT-023"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-demand-supply-matching-gap-analysis": { seats: ["AGT-016"], requiredCalculators: ["gross_margin_breakeven_roas","tiered_1688_procurement_quote"] },
  "p2s-dynamic-bundle-pricing": { seats: ["AGT-026"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight"] },
  "p2s-live-commerce-stream-algorithm": { seats: ["AGT-023"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-multi-objective-constrained-action-planning": { seats: ["AGT-021"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight","tiered_1688_procurement_quote"] },
  "p2s-postpromo-retrospective-kpi": { seats: ["AGT-021"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "shopify-store-ops": { seats: ["AGT-023","AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas","listing_compliance_threshold"] },
}
