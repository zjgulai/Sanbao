/**
 * W2-2a clean-room M2 SKILL.md descriptors for BUNDLE-COLD-03 (新市场合规进入包 6 席新增净室技能).
 * Every listed skill ships an audited SKILL.md under assets/experts/pilot-skills/<id>/SKILL.md
 * with evidence_ceiling = 'M2_SYNTHETIC_VERIFIED' and permission_ceiling = 'read_only'.
 */
import type { DeterministicCalculatorKind } from '../../domain/deterministic-calculators.js'

export interface ColdStartCleanRoomSkillDescriptor {
  readonly seats: readonly string[]
  readonly requiredCalculators: readonly DeterministicCalculatorKind[]
}

export const COLD_START_EXPANSION_SKILL_BODIES: Readonly<Record<string, ColdStartCleanRoomSkillDescriptor>> = {
  "amazon-brand-protection": { seats: ["AGT-027"], requiredCalculators: ["listing_compliance_threshold"] },
  "brand-governance-os": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold"] },
  "brand-voice-glossary": { seats: ["AGT-028"], requiredCalculators: ["listing_compliance_threshold"] },
  "cross-border-category-feasibility": { seats: ["AGT-044"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight","tiered_1688_procurement_quote","listing_compliance_threshold"] },
  "doc-coauthoring": { seats: ["AGT-027"], requiredCalculators: ["listing_compliance_threshold"] },
  "ecommerce-gdpr-compliance": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold"] },
  "etsy-pod-automation": { seats: ["AGT-024"], requiredCalculators: ["listing_compliance_threshold","gross_margin_breakeven_roas"] },
  "gtm-strategy-planning": { seats: ["AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight"] },
  "international-shipping-customs": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight","gross_margin_breakeven_roas"] },
  "multilingual-seo": { seats: ["AGT-028"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-3d-bin-packing-optimization": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight"] },
  "p2s-account-health-early-warning-system": { seats: ["AGT-027"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-ai-cultural-sensitivity-localization": { seats: ["AGT-028"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-ai-product-safety-certification": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold","gross_margin_breakeven_roas"] },
  "p2s-amazon-account-appeal-strategy": { seats: ["AGT-027"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-amazon-tos-compliance-guardrail": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-atlas-hts-tariff-classification": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight","gross_margin_breakeven_roas"] },
  "p2s-cross-market-content-localization": { seats: ["AGT-028"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-cross-platform-transfer-rec": { seats: ["AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "p2s-in-transit-inventory-tracking-visibility": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight"] },
  "p2s-multimarket-expansion-readiness-scorer": { seats: ["AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas","first_leg_dimensional_freight","listing_compliance_threshold"] },
  "p2s-new-market-entry-readiness-gate": { seats: ["AGT-024"], requiredCalculators: ["gross_margin_breakeven_roas","listing_compliance_threshold"] },
  "p2s-privacy-compliant-data-collection-gdpr-ccpa": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-privacy-coppa-compliance": { seats: ["AGT-044"], requiredCalculators: ["listing_compliance_threshold"] },
  "p2s-regulatory-change-monitoring": { seats: ["AGT-027"], requiredCalculators: ["listing_compliance_threshold"] },
  "platform-price-monitor": { seats: ["AGT-027"], requiredCalculators: ["gross_margin_breakeven_roas"] },
  "product-marketing-context": { seats: ["AGT-028"], requiredCalculators: ["listing_compliance_threshold"] },
  "shipment-tracking": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight"] },
  "tariff-search": { seats: ["AGT-019"], requiredCalculators: ["first_leg_dimensional_freight","gross_margin_breakeven_roas"] },
  "tiktok-shop-setup": { seats: ["AGT-024"], requiredCalculators: ["listing_compliance_threshold","gross_margin_breakeven_roas"] },
}
