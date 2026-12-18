/**
 * W2-2a clean-room M2 SKILL.md descriptors for BUNDLE-COLD-02 (新品上市商业验证包 5 席新增净室技能).
 * Every listed skill ships an audited SKILL.md under assets/experts/pilot-skills/<id>/SKILL.md
 * with evidence_ceiling = 'M2_SYNTHETIC_VERIFIED' and permission_ceiling = 'read_only'.
 */
import type { DeterministicCalculatorKind } from '../../domain/deterministic-calculators.js'

export interface ColdStartCleanRoomSkillDescriptor {
  readonly seats: readonly string[]
  readonly requiredCalculators: readonly DeterministicCalculatorKind[]
}

export const COLD_START_LAUNCH_SKILL_BODIES: Readonly<Record<string, ColdStartCleanRoomSkillDescriptor>> = {
  "ai-product-designer": { seats: ["AGT-009"], requiredCalculators: ["first_leg_dimensional_freight","tiered_1688_procurement_quote"] },
  "competitor-deep-analysis": { seats: ["AGT-007"], requiredCalculators: ["gross_margin_breakeven_roas","listing_compliance_threshold"] },
  "creating-financial-models": { seats: ["AGT-009"], requiredCalculators: ["gross_margin_breakeven_roas","tiered_1688_procurement_quote","first_leg_dimensional_freight"] },
  "customer-rfm-analyzer": { seats: ["AGT-006"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "customer-voice-analyzer": { seats: ["AGT-006"], requiredCalculators: ["listing_compliance_threshold"] },
  "joint-solution-blueprint": { seats: ["AGT-009"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "jtbd-analyzer": { seats: ["AGT-006"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "market-insight-product-selection": { seats: ["AGT-007","AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight","tiered_1688_procurement_quote"] },
  "p2s-category-trend-forecasting": { seats: ["AGT-007"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-causal-sentiment-attribution": { seats: ["AGT-006"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-competitor-new-product-detection": { seats: ["AGT-007"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-conjoint-analysis-product-design": { seats: ["AGT-009"], requiredCalculators: ["gross_margin_breakeven_roas","tiered_1688_procurement_quote"] },
  "p2s-latent-class-demand-segmentation": { seats: ["AGT-006"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-personabot-rag-profiling": { seats: ["AGT-006"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-product-category-opportunity-scoring": { seats: ["AGT-007"], requiredCalculators: ["gross_margin_breakeven_roas","tiered_1688_procurement_quote","first_leg_dimensional_freight"] },
  "to-tickets": { seats: ["AGT-009"], requiredCalculators: ["listing_compliance_threshold"] },
  "trend-stage-timing-analyzer": { seats: ["AGT-007"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "write-spec": { seats: ["AGT-009"], requiredCalculators: ["listing_compliance_threshold","gross_margin_breakeven_roas"] },
}
