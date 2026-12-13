/**
 * WP29 / X15 / ADR-0659 D3: The single canonical registry of Sage's 10 Business Scenarios and
 * 52 Focus Areas (`37 general + 15 platform-specific`, 117 tasks).
 *
 * Pure domain module (`src/domain/`): zero `node:*`, `electron`, `react`, or `product/` imports.
 * Seller UI visibility rule (`WP13.5 / C4`): `subId` and `displayOrder` are internal primary keys
 * and sort keys only — never render `'1.1'`, `'SH1'`, `'SCN-*'` in seller-visible JSX text nodes.
 */

export type PlatformTag = 'general' | 'shopify' | 'amazon' | 'tiktok_shop' | 'multi_platform'

export interface PlatformTagMeta {
  readonly id: PlatformTag
  readonly labelZh: string
  readonly labelEn: string
}

export const PLATFORM_TAGS: readonly PlatformTagMeta[] = Object.freeze([
  Object.freeze({ id: 'general', labelZh: '平台通用', labelEn: 'All platforms' }),
  Object.freeze({ id: 'shopify', labelZh: 'Shopify', labelEn: 'Shopify' }),
  Object.freeze({ id: 'amazon', labelZh: 'Amazon', labelEn: 'Amazon' }),
  Object.freeze({ id: 'tiktok_shop', labelZh: 'TikTok Shop', labelEn: 'TikTok Shop' }),
  Object.freeze({ id: 'multi_platform', labelZh: '多平台', labelEn: 'Multi-platform' }),
])

export type BusinessScenarioId =
  | 'market_entry_listing'
  | 'product_opportunity_improvement'
  | 'store_growth_promotions'
  | 'customer_service_quality'
  | 'replenishment_sourcing_fulfillment'
  | 'business_review_finance'
  | 'brand_building'
  | 'content_social_media'
  | 'repeat_customers_membership'
  | 'going_global_readiness_policy'

export interface BusinessScenarioCategory {
  readonly id: BusinessScenarioId
  readonly displayOrder: number
  readonly nameZh: string
  readonly nameEn: string
  readonly shortNameEn: string
  readonly leadExpertIds: readonly string[]
  readonly collabExpertIds: readonly string[]
}

export interface BusinessFocusArea {
  readonly subId: string
  readonly scenarioId: BusinessScenarioId
  readonly nameZh: string
  readonly nameEn: string
  readonly platform: PlatformTag
  readonly taskCount: number
  readonly leadExpertId: string
  readonly storeWorkflowSlugs: readonly string[]
}

export const BUSINESS_SCENARIO_CATEGORIES: readonly BusinessScenarioCategory[] = Object.freeze([
  Object.freeze({
    id: 'market_entry_listing',
    displayOrder: 1,
    nameZh: '新市场进入与上架',
    nameEn: 'Market entry & listing',
    shortNameEn: 'Market entry & listing',
    leadExpertIds: Object.freeze(['AGT-024', 'AGT-022', 'AGT-023']),
    collabExpertIds: Object.freeze(['AGT-028', 'AGT-043', 'AGT-010']),
  }),
  Object.freeze({
    id: 'product_opportunity_improvement',
    displayOrder: 2,
    nameZh: '新品机会与老品改良',
    nameEn: 'Product opportunities & improvement',
    shortNameEn: 'Product opportunities',
    leadExpertIds: Object.freeze(['AGT-006', 'AGT-008']),
    collabExpertIds: Object.freeze(['AGT-007', 'AGT-009', 'AGT-013']),
  }),
  Object.freeze({
    id: 'store_growth_promotions',
    displayOrder: 3,
    nameZh: '店铺增长与促销',
    nameEn: 'Store growth & promotions',
    shortNameEn: 'Growth & promotions',
    leadExpertIds: Object.freeze(['AGT-021', 'AGT-023']),
    collabExpertIds: Object.freeze(['AGT-026', 'AGT-032', 'AGT-035']),
  }),
  Object.freeze({
    id: 'customer_service_quality',
    displayOrder: 4,
    nameZh: '客服、售后与质量事件',
    nameEn: 'Customer service, returns & quality issues',
    shortNameEn: 'Service & quality',
    leadExpertIds: Object.freeze(['AGT-037', 'AGT-036']),
    collabExpertIds: Object.freeze(['AGT-038', 'AGT-027', 'AGT-018']),
  }),
  Object.freeze({
    id: 'replenishment_sourcing_fulfillment',
    displayOrder: 5,
    nameZh: '补货、采购与履约',
    nameEn: 'Replenishment, sourcing & fulfillment',
    shortNameEn: 'Replenishment & fulfillment',
    leadExpertIds: Object.freeze(['AGT-016']),
    collabExpertIds: Object.freeze(['AGT-014', 'AGT-015', 'AGT-017', 'AGT-019', 'AGT-020']),
  }),
  Object.freeze({
    id: 'business_review_finance',
    displayOrder: 6,
    nameZh: '经营复盘与财务',
    nameEn: 'Business review & finance',
    shortNameEn: 'Review & finance',
    leadExpertIds: Object.freeze(['AGT-003']),
    collabExpertIds: Object.freeze(['AGT-001', 'AGT-040', 'AGT-041', 'AGT-042']),
  }),
  Object.freeze({
    id: 'brand_building',
    displayOrder: 7,
    nameZh: '品牌建设',
    nameEn: 'Brand building',
    shortNameEn: 'Brand building',
    leadExpertIds: Object.freeze(['AGT-029']),
    collabExpertIds: Object.freeze(['AGT-030', 'AGT-031', 'AGT-043']),
  }),
  Object.freeze({
    id: 'content_social_media',
    displayOrder: 8,
    nameZh: '内容与社媒',
    nameEn: 'Content & social media',
    shortNameEn: 'Content & social',
    leadExpertIds: Object.freeze(['AGT-030', 'AGT-031']),
    collabExpertIds: Object.freeze(['AGT-032', 'AGT-033']),
  }),
  Object.freeze({
    id: 'repeat_customers_membership',
    displayOrder: 9,
    nameZh: '老客复购与会员',
    nameEn: 'Repeat customers & membership',
    shortNameEn: 'Retention & membership',
    leadExpertIds: Object.freeze(['AGT-034']),
    collabExpertIds: Object.freeze(['AGT-023', 'AGT-039']),
  }),
  Object.freeze({
    id: 'going_global_readiness_policy',
    displayOrder: 10,
    nameZh: '出海准备与政策',
    nameEn: 'Going global: readiness & policy',
    shortNameEn: 'Readiness & policy',
    leadExpertIds: Object.freeze(['AGT-024']),
    collabExpertIds: Object.freeze(['AGT-001', 'AGT-043', 'AGT-044']),
  }),
])

export const BUSINESS_FOCUS_AREAS: readonly BusinessFocusArea[] = Object.freeze([
  // 1. 新市场进入与上架 (9 sub-areas, 26 tasks)
  Object.freeze({ subId: '1.1', scenarioId: 'market_entry_listing', nameZh: '进入判断', nameEn: 'Market entry assessment', platform: 'general', taskCount: 3, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '1.2', scenarioId: 'market_entry_listing', nameZh: '开店建站', nameEn: 'Store setup', platform: 'general', taskCount: 3, leadExpertId: 'AGT-022', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '1.3', scenarioId: 'market_entry_listing', nameZh: '商品上新', nameEn: 'New launches', platform: 'general', taskCount: 4, leadExpertId: 'AGT-022', storeWorkflowSlugs: Object.freeze(['industrial-content-audit']) }),
  Object.freeze({ subId: '1.4', scenarioId: 'market_entry_listing', nameZh: '上架后看护与变更', nameEn: 'Post-listing care & changes', platform: 'general', taskCount: 4, leadExpertId: 'AGT-022', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'SH2', scenarioId: 'market_entry_listing', nameZh: '多市场本地化', nameEn: 'Multi-market localization', platform: 'shopify', taskCount: 2, leadExpertId: 'AGT-028', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'SH3', scenarioId: 'market_entry_listing', nameZh: '渠道与 AI 购物同步', nameEn: 'Channel & AI shopping sync', platform: 'shopify', taskCount: 2, leadExpertId: 'AGT-023', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'AM1', scenarioId: 'market_entry_listing', nameZh: 'Listing 与品牌内容', nameEn: 'Listings & brand content', platform: 'amazon', taskCount: 3, leadExpertId: 'AGT-022', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'TT1', scenarioId: 'market_entry_listing', nameZh: '开店与冷启动', nameEn: 'Shop setup & cold start', platform: 'tiktok_shop', taskCount: 3, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'MP1', scenarioId: 'market_entry_listing', nameZh: '商品资料与价格一致', nameEn: 'Consistent product data & prices', platform: 'multi_platform', taskCount: 2, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),

  // 2. 新品机会与老品改良 (4 sub-areas, 8 tasks)
  Object.freeze({ subId: '2.1', scenarioId: 'product_opportunity_improvement', nameZh: '证据收集与监测', nameEn: 'Evidence and monitoring', platform: 'general', taskCount: 2, leadExpertId: 'AGT-006', storeWorkflowSlugs: Object.freeze(['user-sentiment-analysis', 'external-data-collection', 'voc-opportunity-insight', 'voc-nps-estimation']) }),
  Object.freeze({ subId: '2.2', scenarioId: 'product_opportunity_improvement', nameZh: '竞品与机会判断', nameEn: 'Competitor & opportunity assessment', platform: 'general', taskCount: 2, leadExpertId: 'AGT-007', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '2.3', scenarioId: 'product_opportunity_improvement', nameZh: '老品改良', nameEn: 'Existing product improvement', platform: 'general', taskCount: 2, leadExpertId: 'AGT-008', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '2.4', scenarioId: 'product_opportunity_improvement', nameZh: '新品立项', nameEn: 'New product approval', platform: 'general', taskCount: 2, leadExpertId: 'AGT-009', storeWorkflowSlugs: Object.freeze([]) }),

  // 3. 店铺增长与促销 (7 sub-areas, 17 tasks)
  Object.freeze({ subId: '3.1', scenarioId: 'store_growth_promotions', nameZh: '冷启动起量', nameEn: 'Cold-start ramp-up', platform: 'general', taskCount: 2, leadExpertId: 'AGT-021', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '3.2', scenarioId: 'store_growth_promotions', nameZh: '店铺问题与机会发现', nameEn: 'Store issues & opportunities', platform: 'general', taskCount: 3, leadExpertId: 'AGT-021', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '3.3', scenarioId: 'store_growth_promotions', nameZh: '价格与竞品应对', nameEn: 'Pricing & competitive response', platform: 'general', taskCount: 2, leadExpertId: 'AGT-026', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '3.4', scenarioId: 'store_growth_promotions', nameZh: '广告投放监控与复盘', nameEn: 'Ad monitoring and review', platform: 'general', taskCount: 3, leadExpertId: 'AGT-032', storeWorkflowSlugs: Object.freeze(['ad-diagnosis']) }),
  Object.freeze({ subId: '3.5', scenarioId: 'store_growth_promotions', nameZh: '促销日历与大促', nameEn: 'Promotion calendar & major sales', platform: 'general', taskCount: 3, leadExpertId: 'AGT-026', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'SH1', scenarioId: 'store_growth_promotions', nameZh: '站点转化与陈列', nameEn: 'Site conversion & merchandising', platform: 'shopify', taskCount: 2, leadExpertId: 'AGT-023', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'TT4', scenarioId: 'store_growth_promotions', nameZh: '投放与平台活动', nameEn: 'Ads & platform campaigns', platform: 'tiktok_shop', taskCount: 2, leadExpertId: 'AGT-032', storeWorkflowSlugs: Object.freeze([]) }),

  // 4. 客服、售后与质量事件 (7 sub-areas, 17 tasks)
  Object.freeze({ subId: '4.1', scenarioId: 'customer_service_quality', nameZh: '评论与差评处理', nameEn: 'Reviews & negative feedback', platform: 'general', taskCount: 3, leadExpertId: 'AGT-037', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '4.2', scenarioId: 'customer_service_quality', nameZh: '售前咨询', nameEn: 'Pre-sales inquiries', platform: 'general', taskCount: 2, leadExpertId: 'AGT-036', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '4.3', scenarioId: 'customer_service_quality', nameZh: '售后原因与质量事件', nameEn: 'After-sales causes & quality incidents', platform: 'general', taskCount: 3, leadExpertId: 'AGT-038', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '4.4', scenarioId: 'customer_service_quality', nameZh: '账号健康', nameEn: 'Account health', platform: 'general', taskCount: 2, leadExpertId: 'AGT-027', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '4.5', scenarioId: 'customer_service_quality', nameZh: '售后工单与退换货', nameEn: 'Tickets, returns & exchanges', platform: 'general', taskCount: 3, leadExpertId: 'AGT-037', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'SH4', scenarioId: 'customer_service_quality', nameZh: '订单风控与拒付', nameEn: 'Order risk & chargebacks', platform: 'shopify', taskCount: 2, leadExpertId: 'AGT-023', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'TT5', scenarioId: 'customer_service_quality', nameZh: '店铺健康与合规', nameEn: 'Shop health & compliance', platform: 'tiktok_shop', taskCount: 2, leadExpertId: 'AGT-027', storeWorkflowSlugs: Object.freeze([]) }),

  // 5. 补货、采购与履约 (5 sub-areas, 9 tasks)
  Object.freeze({ subId: '5.1', scenarioId: 'replenishment_sourcing_fulfillment', nameZh: '补货与库存', nameEn: 'Replenishment & inventory', platform: 'general', taskCount: 2, leadExpertId: 'AGT-016', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '5.2', scenarioId: 'replenishment_sourcing_fulfillment', nameZh: '采购成本', nameEn: 'Sourcing costs', platform: 'general', taskCount: 2, leadExpertId: 'AGT-015', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '5.3', scenarioId: 'replenishment_sourcing_fulfillment', nameZh: '物流与履约', nameEn: 'Logistics & fulfillment', platform: 'general', taskCount: 2, leadExpertId: 'AGT-019', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'AM2', scenarioId: 'replenishment_sourcing_fulfillment', nameZh: 'FBA 库存与费用', nameEn: 'FBA inventory & fees', platform: 'amazon', taskCount: 2, leadExpertId: 'AGT-021', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'MP2', scenarioId: 'replenishment_sourcing_fulfillment', nameZh: '库存分配', nameEn: 'Inventory allocation', platform: 'multi_platform', taskCount: 1, leadExpertId: 'AGT-016', storeWorkflowSlugs: Object.freeze([]) }),

  // 6. 经营复盘与财务 (4 sub-areas, 8 tasks)
  Object.freeze({ subId: '6.1', scenarioId: 'business_review_finance', nameZh: '口径与目标', nameEn: 'Metrics & targets', platform: 'general', taskCount: 2, leadExpertId: 'AGT-003', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '6.2', scenarioId: 'business_review_finance', nameZh: '周期复盘', nameEn: 'Periodic reviews', platform: 'general', taskCount: 2, leadExpertId: 'AGT-003', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '6.3', scenarioId: 'business_review_finance', nameZh: '结算、税务与利润', nameEn: 'Settlement, tax & profit', platform: 'general', taskCount: 2, leadExpertId: 'AGT-040', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'MP3', scenarioId: 'business_review_finance', nameZh: '跨平台复盘', nameEn: 'Cross-platform review', platform: 'multi_platform', taskCount: 2, leadExpertId: 'AGT-003', storeWorkflowSlugs: Object.freeze([]) }),

  // 7. 品牌建设 (4 sub-areas, 9 tasks)
  Object.freeze({ subId: '7.1', scenarioId: 'brand_building', nameZh: '品牌定位与品牌资料', nameEn: 'Brand positioning & assets', platform: 'general', taskCount: 3, leadExpertId: 'AGT-029', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '7.2', scenarioId: 'brand_building', nameZh: '品牌声量与认知', nameEn: 'Brand awareness', platform: 'general', taskCount: 2, leadExpertId: 'AGT-029', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '7.3', scenarioId: 'brand_building', nameZh: '公关与合作复盘', nameEn: 'PR & partnership reviews', platform: 'general', taskCount: 2, leadExpertId: 'AGT-029', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '7.4', scenarioId: 'brand_building', nameZh: '品牌保护', nameEn: 'Brand protection', platform: 'general', taskCount: 2, leadExpertId: 'AGT-043', storeWorkflowSlugs: Object.freeze([]) }),

  // 8. 内容与社媒 (5 sub-areas, 11 tasks)
  Object.freeze({ subId: '8.1', scenarioId: 'content_social_media', nameZh: '社媒与广告素材', nameEn: 'Social and ad creatives', platform: 'general', taskCount: 3, leadExpertId: 'AGT-030', storeWorkflowSlugs: Object.freeze(['product-storyboard', 'viral-video-replication']) }),
  Object.freeze({ subId: '8.2', scenarioId: 'content_social_media', nameZh: '站内内容与邮件', nameEn: 'On-site content & email', platform: 'general', taskCount: 2, leadExpertId: 'AGT-030', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '8.3', scenarioId: 'content_social_media', nameZh: '达人合作', nameEn: 'Creator partnerships', platform: 'general', taskCount: 2, leadExpertId: 'AGT-033', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'TT2', scenarioId: 'content_social_media', nameZh: '达人分销', nameEn: 'Affiliate creators', platform: 'tiktok_shop', taskCount: 2, leadExpertId: 'AGT-033', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'TT3', scenarioId: 'content_social_media', nameZh: '短视频与直播', nameEn: 'Short video & live', platform: 'tiktok_shop', taskCount: 2, leadExpertId: 'AGT-031', storeWorkflowSlugs: Object.freeze([]) }),

  // 9. 老客复购与会员 (4 sub-areas, 8 tasks)
  Object.freeze({ subId: '9.1', scenarioId: 'repeat_customers_membership', nameZh: '客户分层与资产盘点', nameEn: 'Customer segments & base review', platform: 'general', taskCount: 2, leadExpertId: 'AGT-034', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '9.2', scenarioId: 'repeat_customers_membership', nameZh: '复购与流失预警', nameEn: 'Repeat purchase & churn alerts', platform: 'general', taskCount: 2, leadExpertId: 'AGT-034', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '9.3', scenarioId: 'repeat_customers_membership', nameZh: '会员、订阅与权益', nameEn: 'Membership, subscriptions & perks', platform: 'general', taskCount: 2, leadExpertId: 'AGT-034', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '9.4', scenarioId: 'repeat_customers_membership', nameZh: '触达旅程与复购项目', nameEn: 'Journeys & repeat-purchase programs', platform: 'general', taskCount: 2, leadExpertId: 'AGT-034', storeWorkflowSlugs: Object.freeze([]) }),

  // 10. 出海准备与政策 (3 sub-areas, 4 tasks)
  Object.freeze({ subId: '10.1', scenarioId: 'going_global_readiness_policy', nameZh: '出海启动', nameEn: 'Going-global kickoff', platform: 'general', taskCount: 2, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: '10.2', scenarioId: 'going_global_readiness_policy', nameZh: '政策与关税监测', nameEn: 'Policy & tariff monitoring', platform: 'general', taskCount: 1, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),
  Object.freeze({ subId: 'MP4', scenarioId: 'going_global_readiness_policy', nameZh: '新平台开通', nameEn: 'New platform launch', platform: 'multi_platform', taskCount: 1, leadExpertId: 'AGT-024', storeWorkflowSlugs: Object.freeze([]) }),
])

const SCENARIO_BY_ID: ReadonlyMap<BusinessScenarioId, BusinessScenarioCategory> = new Map(
  BUSINESS_SCENARIO_CATEGORIES.map((category) => [category.id, category]),
)

const FOCUS_BY_SUB_ID: ReadonlyMap<string, BusinessFocusArea> = new Map(
  BUSINESS_FOCUS_AREAS.map((focus) => [focus.subId, focus]),
)

export function isBusinessScenarioId(value: unknown): value is BusinessScenarioId {
  return typeof value === 'string' && SCENARIO_BY_ID.has(value as BusinessScenarioId)
}

export function getScenarioById(id: BusinessScenarioId): BusinessScenarioCategory {
  return SCENARIO_BY_ID.get(id)!
}

export function getScenarioByName(name: string): BusinessScenarioCategory | undefined {
  const trimmed = name.trim()
  return BUSINESS_SCENARIO_CATEGORIES.find(
    (item) => item.nameZh === trimmed || item.nameEn === trimmed || item.shortNameEn === trimmed,
  )
}

export function getFocusAreaById(subId: string): BusinessFocusArea | undefined {
  return FOCUS_BY_SUB_ID.get(subId)
}

export function listFocusAreasByScenario(scenarioId: BusinessScenarioId): readonly BusinessFocusArea[] {
  return BUSINESS_FOCUS_AREAS.filter((focus) => focus.scenarioId === scenarioId)
}

export interface ExpertScenarioBinding {
  readonly category: BusinessScenarioCategory
  readonly role: 'lead' | 'collab'
  readonly focusAreas: readonly BusinessFocusArea[]
}

/** Aggregate every Business Scenario and Focus Area where an expert leads or collaborates. */
export function listScenariosForExpert(expertId: string): readonly ExpertScenarioBinding[] {
  const bindings: ExpertScenarioBinding[] = []
  for (const category of BUSINESS_SCENARIO_CATEGORIES) {
    const scenarioFocusAreas = listFocusAreasByScenario(category.id)
    const ownedFocusAreas = scenarioFocusAreas.filter((focus) => focus.leadExpertId === expertId)
    const isLead = category.leadExpertIds.includes(expertId) || ownedFocusAreas.length > 0
    const isCollab = !isLead && category.collabExpertIds.includes(expertId)
    if (!isLead && !isCollab) continue
    bindings.push(Object.freeze({
      category,
      role: isLead ? 'lead' : 'collab',
      focusAreas: Object.freeze(ownedFocusAreas.length > 0 ? ownedFocusAreas : scenarioFocusAreas),
    }))
  }
  return Object.freeze(bindings)
}

/** Seller-visible scenario + focus label derived from internal `subScenarioId`; never leaks raw codes. */
export function formatScenarioFocusBadge(subId: string | null | undefined, locale: 'zh' | 'en' = 'zh'): string | null {
  if (typeof subId !== 'string' || subId.trim() === '') return null
  const focus = getFocusAreaById(subId.trim())
  if (focus === undefined) return null
  const category = getScenarioById(focus.scenarioId)
  return locale === 'en'
    ? `${category.shortNameEn} · ${focus.nameEn}`
    : `${category.nameZh} · ${focus.nameZh}`
}
