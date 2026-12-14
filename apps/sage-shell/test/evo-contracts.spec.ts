import { describe, expect, it } from 'vitest'

import {
  isReviewFullyClear,
  metricValue,
  parseKnowledgeSelectionIntent,
  reviewOperationState,
  roasFromBackend,
  type CommerceDiagnosticsDTO,
  type ContentReviewReportDTO,
  type KnowledgeSelectionIntent,
  type MetricCell,
} from '../src/domain/evo-contracts.js'
import {
  BUSINESS_FOCUS_AREAS,
  BUSINESS_SCENARIO_CATEGORIES,
  PLATFORM_TAGS,
  formatScenarioFocusBadge,
  listScenariosForExpert,
} from '../src/domain/business-scenarios-catalog.js'
import {
  BUSINESS_DOMAINS,
  CONNECTOR_PERMISSION_TIERS,
  CONNECTOR_SYSTEM_CATEGORIES,
  CONNECTOR_TIERS_DISABLED,
  EXPERT_WORKBENCH_BINDINGS,
  EXTENSION_POINTS,
  KNOWLEDGE_ACCESS_TIERS,
  STORE_BUSINESS_SCENARIOS,
  WP13_3_HOOKS,
  acceptCatalogueCategories,
  buildGenericConnectionKey,
  isBusinessDomain,
  isConnectorPermissionTier,
  isConnectorSystemCategory,
  isConnectorTierOpen,
  isDeclaredExtensionPoint,
  isKnowledgeAccessTier,
  isTierScaleAmbiguous,
  listWorkbenchesForExpert,
  prefixSkillScenario,
} from '../src/domain/evo-registry.js'

/**
 * T-W0-02 negative controls (ADR-0652 D3).
 *
 * Each block asserts a property the types make structural, through the runtime guard that
 * backs it. The acceptance lines of T-W0-02 are: an empty array is never silently read as a
 * default or as "none"; a missing revision id never reaches a saved/approved green state; a
 * `missing` metric never becomes `0` and never yields a frontend-computed ROI.
 */

describe('EVO-T01 选库意图：空数组绝不静默推断', () => {
  it('use_default 缺 resolvedDefaultKbIds 或为空数组时拒绝', () => {
    expect(parseKnowledgeSelectionIntent({ mode: 'use_default' })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'use_default', resolvedDefaultKbIds: [] })).toBeNull()
  })

  it('explicit_selected 缺 selectedKbIds 或为空数组时拒绝', () => {
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected' })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: [] })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: [], strictFailClosed: true })).toBeNull()
  })

  it('空数组不会退化成 explicit_none，也不会退化成 use_default', () => {
    // 任何带空数组的形状都不得被解析成 explicit_none（那是另一个显式意图）
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_none', selectedKbIds: [] })).toEqual({ mode: 'explicit_none' })
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_none', resolvedDefaultKbIds: [] })).toEqual({ mode: 'explicit_none' })
    // 未知 mode 带空数组一律拒绝
    expect(parseKnowledgeSelectionIntent({ mode: 'default', selectedKbIds: [] })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: '', selectedKbIds: [] })).toBeNull()
  })

  it('非对象与非数组输入一律拒绝', () => {
    expect(parseKnowledgeSelectionIntent(null)).toBeNull()
    expect(parseKnowledgeSelectionIntent(undefined)).toBeNull()
    expect(parseKnowledgeSelectionIntent([])).toBeNull()
    expect(parseKnowledgeSelectionIntent('explicit_none')).toBeNull()
  })

  it('列表含空串或非字符串时拒绝', () => {
    expect(parseKnowledgeSelectionIntent({ mode: 'use_default', resolvedDefaultKbIds: [''] })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'use_default', resolvedDefaultKbIds: [1] })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: ['kb-1', ''] })).toBeNull()
  })

  it('三种合法意图各自解析成功且 strictFailClosed 恒为 true', () => {
    const useDefault = parseKnowledgeSelectionIntent({ mode: 'use_default', resolvedDefaultKbIds: ['kb-1'] })
    expect(useDefault).toEqual({ mode: 'use_default', resolvedDefaultKbIds: ['kb-1'] })
    const selected = parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: ['kb-1'] })
    expect(selected).toEqual({ mode: 'explicit_selected', selectedKbIds: ['kb-1'], strictFailClosed: true })
    const none = parseKnowledgeSelectionIntent({ mode: 'explicit_none' })
    expect(none).toEqual({ mode: 'explicit_none' })
  })

  it('explicit_selected 的 strictFailClosed 由解析器强制，不接受调用方关闭', () => {
    const parsed = parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: ['kb-1'], strictFailClosed: false })
    expect(parsed).toEqual({ mode: 'explicit_selected', selectedKbIds: ['kb-1'], strictFailClosed: true })
    const intent = parsed as KnowledgeSelectionIntent
    expect(intent.mode === 'explicit_selected' && intent.strictFailClosed).toBe(true)
  })
})

describe('EVO-T01 审核回执：缺 revisionId 绝不进绿态', () => {
  const base = (overrides: Partial<ContentReviewReportDTO> = {}): ContentReviewReportDTO => ({
    baselinePackageRevisionId: 'rev-base-1',
    coverageState: 'complete',
    riskSummary: 'no_known_risk',
    operationState: 'saved_pending_recheck',
    proposals: [],
    ...overrides,
  })

  it('缺 newPackageRevisionId 时强制回到 awaiting_revision_receipt', () => {
    expect(reviewOperationState(base())).toBe('awaiting_revision_receipt')
    expect(reviewOperationState(base({ newPackageRevisionId: undefined }))).toBe('awaiting_revision_receipt')
    expect(reviewOperationState(base({ newPackageRevisionId: '' }))).toBe('awaiting_revision_receipt')
  })

  it('拿到 newPackageRevisionId 后才进入 saved_pending_recheck', () => {
    expect(reviewOperationState(base({ newPackageRevisionId: 'rev-new-2' }))).toBe('saved_pending_recheck')
  })

  it('failed 与 idle 不被回执存在与否改写', () => {
    expect(reviewOperationState(base({ operationState: 'failed' }))).toBe('failed')
    expect(reviewOperationState(base({ operationState: 'idle' }))).toBe('idle')
    expect(reviewOperationState(base({ operationState: 'failed', newPackageRevisionId: 'rev-new-2' }))).toBe('failed')
  })

  it('绿标要求 complete 且 no_known_risk；partial 永不判绿', () => {
    expect(isReviewFullyClear(base())).toBe(true)
    expect(isReviewFullyClear(base({ coverageState: 'partial' }))).toBe(false)
    expect(isReviewFullyClear(base({ coverageState: 'none' }))).toBe(false)
    expect(isReviewFullyClear(base({ riskSummary: 'has_risk' }))).toBe(false)
    expect(isReviewFullyClear(base({ riskSummary: 'unverified_risk' }))).toBe(false)
    expect(isReviewFullyClear(base({ riskSummary: 'empty' }))).toBe(false)
  })

  it('绿标与回执相互独立：缺 revisionId 也不改变覆盖判定', () => {
    // 覆盖完整且无已知风险时 isReviewFullyClear 为 true，但 operationState 仍是待核定
    const report = base()
    expect(isReviewFullyClear(report)).toBe(true)
    expect(reviewOperationState(report)).toBe('awaiting_revision_receipt')
  })
})

describe('EVO-T01 查算分离：missing 绝不补 0，绝不前端自算 ROI', () => {
  const missing = (periodLabel: string): MetricCell => ({ state: 'missing', periodLabel })
  const ok = (value: number, periodLabel: string): MetricCell => ({ state: 'ok', value, periodLabel })

  it('missing 单元取值为 null，不是 0', () => {
    expect(metricValue(missing('近 30 天'))).toBeNull()
    expect(metricValue(ok(0, '近 30 天'))).toBe(0)
  })

  it('ok 单元的真实 0 与 missing 的 null 可区分', () => {
    expect(metricValue(ok(0, 'P'))).not.toBeNull()
    expect(metricValue(missing('P'))).toBeNull()
  })

  it('ROAS 只由后端下发；adSpend 缺失时不产生任何前端推导值', () => {
    const diagnostics: CommerceDiagnosticsDTO = {
      coreMetrics: {
        sessions: ok(1200, '近 30 天'),
        conversionRatePct: ok(2.4, '近 30 天'),
        adSpend: missing('近 30 天'),
        roas: missing('近 30 天'),
      },
      derivedInsights: [],
      actions: [],
    }
    expect(roasFromBackend(diagnostics)).toBeNull()
    expect(metricValue(diagnostics.coreMetrics.adSpend)).toBeNull()
  })

  it('后端下发 ROAS 时原样透传，不做二次计算', () => {
    const diagnostics: CommerceDiagnosticsDTO = {
      coreMetrics: {
        sessions: ok(1200, '近 30 天'),
        conversionRatePct: ok(2.4, '近 30 天'),
        adSpend: ok(500, '近 30 天'),
        roas: ok(3.2, '近 30 天'),
      },
      derivedInsights: [],
      actions: [],
    }
    expect(roasFromBackend(diagnostics)).toBe(3.2)
  })

  it('missing 单元不携带 value 字段（编译期保证，运行期复核）', () => {
    const cell = missing('P')
    expect('value' in cell).toBe(false)
  })
})

describe('EVO-T01 注册表常量', () => {
  it('八个业务域与 expert-registry.json 的 groups 逐项一致', () => {
    expect(BUSINESS_DOMAINS.length).toBe(8)
    expect([...BUSINESS_DOMAINS].sort()).toEqual([
      '产品与创新', '供应与履约', '品牌与增长', '数据与AI运行', '服务与体验', '渠道经营', '经营与组织', '财务与合规',
    ])
    expect(isBusinessDomain('渠道经营')).toBe(true)
    expect(isBusinessDomain('跨境电商')).toBe(false)
  })

  it('六类连接器系统类型与 DTO 联合一致', () => {
    expect(CONNECTOR_SYSTEM_CATEGORIES.length).toBe(6)
    expect(isConnectorSystemCategory('ecommerce')).toBe(true)
    expect(isConnectorSystemCategory('erp_logistics')).toBe(true)
    expect(isConnectorSystemCategory('crm')).toBe(false)
  })

  it('WP7.8 连接器操作三档齐全，execute 显式标为未开放', () => {
    expect(CONNECTOR_PERMISSION_TIERS).toEqual(['read_only', 'draft_write', 'execute'])
    expect(CONNECTOR_PERMISSION_TIERS.length).toBe(3)
    expect(isConnectorPermissionTier('read_only')).toBe(true)
    expect(isConnectorPermissionTier('draft_write')).toBe(true)
    expect(isConnectorPermissionTier('execute')).toBe(true)
    expect(isConnectorPermissionTier('full_write')).toBe(false)
    expect(CONNECTOR_TIERS_DISABLED).toEqual(['execute'])
    expect(isConnectorTierOpen('read_only')).toBe(true)
    expect(isConnectorTierOpen('draft_write')).toBe(true)
    expect(isConnectorTierOpen('execute')).toBe(false)
  })

  it('WP11.6 知识库访问三档与连接器三档互不重叠', () => {
    expect(KNOWLEDGE_ACCESS_TIERS).toEqual(['retrieve', 'cite_external', 'write'])
    expect(KNOWLEDGE_ACCESS_TIERS.length).toBe(3)
    expect(isKnowledgeAccessTier('retrieve')).toBe(true)
    expect(isKnowledgeAccessTier('cite_external')).toBe(true)
    expect(isKnowledgeAccessTier('write')).toBe(true)
    expect(isKnowledgeAccessTier('read_only')).toBe(false)
    expect(isConnectorPermissionTier('write')).toBe(false)
    // 六个值两两不交：任何值都不可能同时属于两套刻度
    for (const tier of [...CONNECTOR_PERMISSION_TIERS, ...KNOWLEDGE_ACCESS_TIERS]) {
      expect(isTierScaleAmbiguous(tier)).toBe(false)
    }
  })

  it('5 个扩展点官方枚举齐全，未声明调用被拒', () => {
    expect(EXTENSION_POINTS).toEqual(['theme', 'visualization', 'context_management', 'file_format', 'system_tools'])
    expect(EXTENSION_POINTS.length).toBe(5)
    expect(isDeclaredExtensionPoint('theme')).toBe(true)
    expect(isDeclaredExtensionPoint('visualization')).toBe(true)
    expect(isDeclaredExtensionPoint('context_management')).toBe(true)
    expect(isDeclaredExtensionPoint('file_format')).toBe(true)
    expect(isDeclaredExtensionPoint('system_tools')).toBe(true)
    expect(isDeclaredExtensionPoint('network')).toBe(false)
    expect(isDeclaredExtensionPoint('')).toBe(false)
    expect(isDeclaredExtensionPoint(null)).toBe(false)
  })

  it('WP13.3 五项数据层留口子全部登记', () => {
    expect(Object.keys(WP13_3_HOOKS).length).toBe(5)
    expect(WP13_3_HOOKS.industryFieldDefault).toBe('跨境电商')
    expect(WP13_3_HOOKS.skillScenarioIndustryPrefix).toBe(true)
    expect(WP13_3_HOOKS.categoriesReadFromCatalogue).toBe(true)
    expect(WP13_3_HOOKS.genericConnectionIdNaming).toBe(true)
    expect(WP13_3_HOOKS.objectVocabularyGenericCore).toBe(true)
  })

  it('通用连接 ID 命名不含供应商名，任一段为空则拒绝', () => {
    expect(buildGenericConnectionKey('amazon-seller', 'acct-1')).toBe('amazon-seller:acct-1')
    expect(buildGenericConnectionKey('shopify', 'shop-9')).toBe('shopify:shop-9')
    expect(buildGenericConnectionKey('', 'acct-1')).toBeNull()
    expect(buildGenericConnectionKey('amazon-seller', '')).toBeNull()
    expect(buildGenericConnectionKey('  ', '  ')).toBeNull()
  })

  it('技能场景写库时加行业前缀，空场景拒绝', () => {
    expect(prefixSkillScenario('新品机会')).toBe('跨境电商·新品机会')
    expect(prefixSkillScenario('')).toBeNull()
    expect(prefixSkillScenario('   ')).toBeNull()
  })

  it('Store 10 类 × 52 细分从经营场景真源目录读取，第 3 类定稿为店铺增长与促销且全列展示', () => {
    expect(STORE_BUSINESS_SCENARIOS.declaredCount).toBe(10)
    expect(STORE_BUSINESS_SCENARIOS.loadedFromCatalogue).toBe(true)
    expect(STORE_BUSINESS_SCENARIOS.hideEmptyCategories).toBe(false)
    expect(STORE_BUSINESS_SCENARIOS.categories).toHaveLength(10)
    expect(STORE_BUSINESS_SCENARIOS.categories[2]).toBe('店铺增长与促销')
    expect(BUSINESS_SCENARIO_CATEGORIES).toHaveLength(10)
    expect(BUSINESS_FOCUS_AREAS).toHaveLength(52)
    expect(PLATFORM_TAGS).toHaveLength(5)
    expect(BUSINESS_FOCUS_AREAS.reduce((acc, item) => acc + item.taskCount, 0)).toBe(117)
    expect(formatScenarioFocusBadge('3.4', 'zh')).toBe('店铺增长与促销 · 广告投放监控与复盘')
    expect(formatScenarioFocusBadge('3.4', 'zh')).not.toContain('3.4')
    expect(listScenariosForExpert('AGT-032').some((b) => b.category.id === 'store_growth_promotions')).toBe(true)
    expect(EXPERT_WORKBENCH_BINDINGS).toHaveLength(3)
    expect(listWorkbenchesForExpert('AGT-032').map((w) => [w.id, w.deploymentUrl])).toEqual([
      ['ad-growth', 'https://aigc.sagegogo.com'],
    ])
    expect(listWorkbenchesForExpert('AGT-043').map((w) => [w.id, w.deploymentUrl])).toEqual([
      ['content-review', 'https://ca.luteos.com'],
    ])
    expect(listWorkbenchesForExpert('AGT-006').map((w) => [w.id, w.deploymentUrl])).toEqual([
      ['voc-workbench', null],
    ])
  })

  it('目录分类数量不足或含空项时 fail-closed，绝不返回残缺名单', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `cat-${String(i)}`)
    expect(acceptCatalogueCategories(ten, 10)).toEqual(ten)
    expect(acceptCatalogueCategories(ten.slice(0, 9), 10)).toBeNull()
    expect(acceptCatalogueCategories(ten.concat(['cat-10']), 10)).toBeNull()
    expect(acceptCatalogueCategories(['cat-0', ''], 2)).toBeNull()
    expect(acceptCatalogueCategories(null, 10)).toBeNull()
    expect(acceptCatalogueCategories('cat-0', 1)).toBeNull()
  })
})
