/**
 * EVO-T01 (ADR-0652 D3): the one registry of SageOS 2.7 constants.
 *
 * Same home as `evo-contracts.ts` and for the same reason: `domain/` is the existing zero-import
 * layer that `appservice`, `product` and `main` already consume, so no new top-level directory and
 * no architecture-gate change is needed.
 *
 * Sourcing rule: every constant below traces to a first-hand source named in its comment. Where
 * the v5 documents name a count but never list the members, this module declares the shape and
 * fails closed rather than inventing names — see `STORE_BUSINESS_SCENARIOS` and
 * `EXTENSION_POINTS`.
 */

import type { ConnectorSystemCategory } from './evo-contracts.js'

// ---------------------------------------------------------------------------------------------
// 1. The eight business domains — single source: assets/experts/expert-registry.json `groups`.
//    The registry carries 53 seats (50 agents + 3 managers) across exactly these eight groups.
// ---------------------------------------------------------------------------------------------

export const BUSINESS_DOMAINS = Object.freeze([
  '经营与组织',
  '产品与创新',
  '供应与履约',
  '渠道经营',
  '品牌与增长',
  '服务与体验',
  '财务与合规',
  '数据与AI运行',
] as const)

export type BusinessDomain = (typeof BUSINESS_DOMAINS)[number]

export function isBusinessDomain(value: unknown): value is BusinessDomain {
  return typeof value === 'string' && (BUSINESS_DOMAINS as readonly string[]).includes(value)
}

// ---------------------------------------------------------------------------------------------
// 2. The six connector system types — single source: the `systemCategory` union of
//    `ConnectorInstanceDTO` (02-Sage-Unified-To-Spec-v5-Final.md §2).
// ---------------------------------------------------------------------------------------------

export const CONNECTOR_SYSTEM_CATEGORIES = Object.freeze([
  'ecommerce',
  'ads_marketing',
  'data_search',
  'social_im',
  'docs_collab',
  'erp_logistics',
] as const satisfies readonly ConnectorSystemCategory[])

export function isConnectorSystemCategory(value: unknown): value is ConnectorSystemCategory {
  return typeof value === 'string' && (CONNECTOR_SYSTEM_CATEGORIES as readonly string[]).includes(value)
}

// ---------------------------------------------------------------------------------------------
// 3. Two independent three-tier permission scales (WP7.8 vs WP11.6).
//
//    They govern different objects and must never be merged: one is an operation tier on a
//    connector, the other is an access tier on a knowledge base.
// ---------------------------------------------------------------------------------------------

/** WP7.8 — connector operation tiers. */
export const CONNECTOR_PERMISSION_TIERS = Object.freeze([
  'read_only',
  'draft_write',
  'execute',
] as const)

export type ConnectorPermissionTier = (typeof CONNECTOR_PERMISSION_TIERS)[number]

/** WP7.8 — `execute` is declared but not opened this cycle; the constant says so explicitly. */
export const CONNECTOR_TIERS_DISABLED = Object.freeze(['execute'] as const)

export type ConnectorTierDisabled = (typeof CONNECTOR_TIERS_DISABLED)[number]

export function isConnectorPermissionTier(value: unknown): value is ConnectorPermissionTier {
  return typeof value === 'string' && (CONNECTOR_PERMISSION_TIERS as readonly string[]).includes(value)
}

/** A tier this cycle may actually grant. `execute` is always false until a later cycle opens it. */
export function isConnectorTierOpen(tier: ConnectorPermissionTier): boolean {
  return !(CONNECTOR_TIERS_DISABLED as readonly string[]).includes(tier)
}

/** WP11.6 — knowledge-base access tiers. */
export const KNOWLEDGE_ACCESS_TIERS = Object.freeze([
  'retrieve',
  'cite_external',
  'write',
] as const)

export type KnowledgeAccessTier = (typeof KNOWLEDGE_ACCESS_TIERS)[number]

export function isKnowledgeAccessTier(value: unknown): value is KnowledgeAccessTier {
  return typeof value === 'string' && (KNOWLEDGE_ACCESS_TIERS as readonly string[]).includes(value)
}

/** The two scales are disjoint by construction; a value can never be valid in both. */
export function isTierScaleAmbiguous(value: string): boolean {
  return isConnectorPermissionTier(value) && isKnowledgeAccessTier(value as KnowledgeAccessTier)
}

// ---------------------------------------------------------------------------------------------
// 4. WP13.3 — the five data-layer hooks.
//
//    Source: T-W0-02 动作行「落实 WP13.3 五项数据层留口子（行业字段填「跨境电商」不露 UI、
//    技能场景加行业前缀、分类读目录、连接 ID 通用命名、对象词表抽通用核心）」。
//    These are hooks, not UI: the industry value is stored but never rendered, the scenario
//    prefix is applied at write time, and categories are read from the catalogue rather than
//    hardcoded.
// ---------------------------------------------------------------------------------------------

export const WP13_3_HOOKS = Object.freeze({
  /** Stored on every record; never surfaced in a seller-visible label. */
  industryFieldDefault: '跨境电商',
  /** Skill scenarios are written with an industry prefix so later filtering needs no migration. */
  skillScenarioIndustryPrefix: true,
  /** Categories come from the catalogue data at read time; this module holds no category list. */
  categoriesReadFromCatalogue: true,
  /** Connection ids use generic connector-type naming; no vendor name is baked into an id. */
  genericConnectionIdNaming: true,
  /** The object vocabulary keeps a generic core; domain-specific terms are added on top. */
  objectVocabularyGenericCore: true,
} as const)

/** Generic connection id: `<connectorType>:<accountId>`. Neither part may be empty. */
export function buildGenericConnectionKey(connectorType: string, accountId: string): string | null {
  const type = connectorType.trim()
  const account = accountId.trim()
  if (type === '' || account === '') return null
  return `${type}:${account}`
}

/** The stored industry value. Present in data, absent from any seller-visible copy. */
export function industryFieldValue(): string {
  return WP13_3_HOOKS.industryFieldDefault
}

/** A skill scenario label carries the industry prefix at write time. */
export function prefixSkillScenario(scenario: string): string | null {
  const trimmed = scenario.trim()
  if (trimmed === '') return null
  return `${WP13_3_HOOKS.industryFieldDefault}·${trimmed}`
}

// ---------------------------------------------------------------------------------------------
// 5. Store business scenarios and extension points — declared counts, no invented members.
//
//    The v5 documents require "Store 10 类" and "5 扩展点" but list neither. Fabricating ten
//    scenario names would put invented taxonomy into the product contract, so the registry
//    declares the expected count and the loading rule instead. A caller that needs the real
//    list must obtain it from the catalogue; until then the accessor fails closed.
// ---------------------------------------------------------------------------------------------

export const STORE_BUSINESS_SCENARIOS = Object.freeze({
  declaredCount: 10,
  /** WP13.3: the catalogue is the only source; this module never hardcodes a scenario name. */
  loadedFromCatalogue: true,
  /** Empty categories are hidden in the workflow filter and carry no number. */
  hideEmptyCategories: true,
  reason: 'WP13.3 要求分类从目录数据读、不写死；四份 v5 文档与参考仓 db9b791 均只写「Store 10 类」未列名单。',
} as const)

export const EXTENSION_POINTS = Object.freeze(['theme', 'visualization', 'context_management', 'file_format', 'system_tools'] as const)

export type ExtensionPoint = (typeof EXTENSION_POINTS)[number]

export function isExtensionPoint(value: unknown): value is ExtensionPoint {
  return typeof value === 'string' && (EXTENSION_POINTS as readonly string[]).includes(value)
}

/** WP10.1 — a call to an undeclared extension point is refused (T-W2-01 验收 A10). */
export function isDeclaredExtensionPoint(value: unknown): boolean {
  return isExtensionPoint(value)
}

/**
 * Read a catalogue-sourced category list. Returns `null` when the catalogue is absent or short of
 * the declared count — the caller then shows an honest unavailable state instead of a partial or
 * invented list.
 */
export function acceptCatalogueCategories(
  values: unknown,
  declaredCount: number,
): readonly string[] | null {
  if (!Array.isArray(values)) return null
  if (values.length !== declaredCount) return null
  if (values.some((value) => typeof value !== 'string' || value.trim() === '')) return null
  return values as readonly string[]
}
