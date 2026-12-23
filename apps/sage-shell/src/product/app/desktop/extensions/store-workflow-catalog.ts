/**
 * WP1 / WP19 / WP20 / M16 / X6 / ADR-0659 D3, D4, D6 & Wave F3 (TKT-F3-02):
 * Store canonical workflow catalog + dynamic cloud/cached snapshot merge.
 *
 * Every entry passes `validateObjectAdmission` (mandatory `subScenarioId` & `stepKnowledgeBaseIds`)
 * and `isObjectVisibleToSeller` (`A19` Store release trimming) before entering seller UI.
 * Status badges strictly follow `workflows-pane.spec.tsx` & `E7`: `'可试跑' | '准备中' | '筹备中'`.
 */

import {
  getFocusAreaById,
  getScenarioById,
  type PlatformTag,
} from '../../../../domain/business-scenarios-catalog.js'
import {
  isObjectVisibleToSeller,
  validateObjectAdmission,
  type StoreActorRole,
  type StoreReleaseDeclaration,
  type WorkflowAdmissionSpec,
} from '../../../../domain/evo-admission.js'
import {
  canonicalStoreWorkflowSlug,
  isContentReviewWorkflow,
  type StoreDynamicWorkflowEntry,
} from './store-run-contract.js'
import type { WorkflowCatalogItem, WorkflowSignupReceipt } from './workflow-detail-drawer.js'

interface WorkflowCatalogPresentation {
  readonly status: 'live' | 'coming-soon'
  readonly badgeLabel: '可试跑' | '准备中' | '筹备中'
  readonly summary: string
  readonly description: string
  readonly priceLabel: string
  readonly priceBadge: string
  readonly policyNote: string
  readonly ruleVersion: string
  readonly supportedInputs: string
  readonly used?: boolean
}

export const STORE_WORKFLOW_ADMISSIONS: readonly WorkflowAdmissionSpec[] = Object.freeze([
  {
    kind: 'workflow',
    slug: 'user-sentiment-analysis',
    title: '用户情绪分析',
    subScenarioId: '2.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['分析简报', '主题编码表', '合规客服话术'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: ['amazon-sp-api'],
    leadExpertId: 'AGT-006',
    skillIds: ['customer-voice-analyzer', 'p2s-causal-sentiment-attribution'],
    stepKnowledgeBaseIds: ['sage-voc-baseline'],
    minVerificationLevel: 'L2',
  },
  {
    kind: 'workflow',
    slug: 'industrial-content-audit',
    title: '商品内容合规预审',
    subScenarioId: '1.3',
    inputsSchemaVersion: '1.0',
    deliverables: ['合规核查清单', '风险批注与修改建议'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: ['content-audit'],
    leadExpertId: 'AGT-030',
    skillIds: ['content-strategy', 'product-marketing-brief'],
    stepKnowledgeBaseIds: ['sage-compliance-rules'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'external-data-collection',
    title: '多站点商品证据采集',
    subScenarioId: '2.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['结构化采集样本表', '异常缺口说明'],
    billingUnit: 'per_run',
    requiredConnectors: ['browser-skill'],
    optionalConnectors: [],
    leadExpertId: 'AGT-006',
    skillIds: ['customer-voice-analyzer', 'jtbd-analyzer'],
    stepKnowledgeBaseIds: ['sage-voc-baseline'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'ad-diagnosis',
    title: '广告投放漏斗诊断',
    subScenarioId: '3.4',
    inputsSchemaVersion: '1.0',
    deliverables: ['投放诊断简报', '否定词与预算调优清单'],
    billingUnit: 'per_report',
    requiredConnectors: ['amazon-ads'],
    optionalConnectors: ['kb-agent-qa'],
    leadExpertId: 'AGT-023',
    skillIds: ['optimize-ecommerce-page-conversion', 'amazon-ppc-campaign-manager'],
    stepKnowledgeBaseIds: ['kb-agent-qa'],
    minVerificationLevel: 'L2',
  },
  {
    kind: 'workflow',
    slug: 'product-storyboard',
    title: '跨境商品视觉分镜脚本',
    subScenarioId: '8.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['视觉分镜脚本', '主图与短视频拍摄清单'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: [],
    leadExpertId: 'AGT-030',
    skillIds: ['product-marketing-brief', 'p2s-ai-video-script-generation'],
    stepKnowledgeBaseIds: ['sage-creative-guide'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'viral-video-replication',
    title: '爆款短视频结构拆解',
    subScenarioId: '8.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['黄金 3 秒钩子拆解表', '复拍脚本草案'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: ['tiktok-shop'],
    leadExpertId: 'AGT-031',
    skillIds: ['video-prompt-guide', 'p2s-brand-video-generation'],
    stepKnowledgeBaseIds: ['sage-creative-guide'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'voc-opportunity-insight',
    title: '新品机会点洞察',
    subScenarioId: '2.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['高价值机会点矩阵', '未满足需求证据摘录'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: ['amazon-sp-api'],
    leadExpertId: 'AGT-006',
    skillIds: ['jtbd-analyzer', 'p2s-latent-class-demand-segmentation'],
    stepKnowledgeBaseIds: ['sage-voc-baseline'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'voc-nps-estimation',
    title: '用户口碑净推荐推算',
    subScenarioId: '2.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['口碑分段与推算报告', '失分主因归因表'],
    billingUnit: 'per_report',
    requiredConnectors: [],
    optionalConnectors: ['amazon-sp-api'],
    leadExpertId: 'AGT-006',
    skillIds: ['customer-rfm-analyzer', 'customer-voice-analyzer'],
    stepKnowledgeBaseIds: ['sage-voc-baseline'],
    minVerificationLevel: 'L1',
  },
  {
    kind: 'workflow',
    slug: 'internal-eval-canary',
    title: '内部回归金丝雀流程',
    subScenarioId: '6.1',
    inputsSchemaVersion: '1.0',
    deliverables: ['内部对账单'],
    billingUnit: 'free',
    requiredConnectors: [],
    optionalConnectors: [],
    leadExpertId: 'AGT-003',
    skillIds: ['attribution'],
    stepKnowledgeBaseIds: ['sage-voc-baseline'],
    minVerificationLevel: 'L0',
  },
])

export const STORE_WORKFLOW_RELEASES: Readonly<Record<string, StoreReleaseDeclaration>> = Object.freeze({
  'user-sentiment-analysis': { objectKind: 'workflow', objectId: 'user-sentiment-analysis', releaseState: 'released' },
  'industrial-content-audit': { objectKind: 'workflow', objectId: 'industrial-content-audit', releaseState: 'preparing' },
  'external-data-collection': { objectKind: 'workflow', objectId: 'external-data-collection', releaseState: 'preparing' },
  'ad-diagnosis': { objectKind: 'workflow', objectId: 'ad-diagnosis', releaseState: 'preparing' },
  'product-storyboard': { objectKind: 'workflow', objectId: 'product-storyboard', releaseState: 'preparing' },
  'viral-video-replication': { objectKind: 'workflow', objectId: 'viral-video-replication', releaseState: 'preparing' },
  'voc-opportunity-insight': { objectKind: 'workflow', objectId: 'voc-opportunity-insight', releaseState: 'preparing' },
  'voc-nps-estimation': { objectKind: 'workflow', objectId: 'voc-nps-estimation', releaseState: 'preparing' },
  'internal-eval-canary': { objectKind: 'workflow', objectId: 'internal-eval-canary', releaseState: 'internal_only' },
})

const PRESENTATION_BY_SLUG: Readonly<Record<string, WorkflowCatalogPresentation>> = {
  'user-sentiment-analysis': {
    status: 'live',
    badgeLabel: '可试跑',
    summary: '抓取近 90 天商品评论并聚类痛点，交付分析简报、主题编码表与合规客服话术',
    description: '读取近 30 或 90 天 Amazon 有效评论样本，拆解差评聚类与核心痛点，输出分析简报、主题编码表与合规客服话术。',
    priceLabel: '以报价为准',
    priceBadge: '内测白名单免扣费',
    policyNote: '先确认商品与时间窗生成报价，交付合格后按规则结算，交付后 3 天内可申诉。',
    ruleVersion: 'v1.0 · Amazon 有效评论规则',
    supportedInputs: 'Amazon 商品链接（示例 https://www.amazon.com/dp/SYN0000101）、10 位编码或本地评论 CSV/XLSX（近 30 / 90 天）',
    used: true,
  },
  'industrial-content-audit': {
    status: 'coming-soon',
    badgeLabel: '准备中',
    summary: '按目标站点法规、类目禁用词表与品牌宣称规范核查图文及卖点合规风险。',
    description: '对上架前商品标题、五点卖点、主图与详情宣称执行发布前风险定位，输出整改清单。',
    priceLabel: '开放后按次报价',
    priceBadge: '准备中',
    policyNote: '执行器联调中，开放后需先确认报价再执行。',
    ruleVersion: 'v0.9 · 准备中',
    supportedInputs: '商品审核品类 + 1–20 张本地商品图片（PNG / JPG / WEBP，单张 < 20 MB）',
  },
  'external-data-collection': {
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '在已登录受控浏览器中结构化采集竞品页面价格、评分与高频评价样本。',
    description: '按指定商品清单受控采集多站点公开页面结构化字段，交付样本台账供研究复盘使用。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '目标商品链接清单 + 站点代码',
  },
  'ad-diagnosis': {
    status: 'coming-soon',
    badgeLabel: '准备中',
    summary: '拆解曝光、点击与转化漏斗，定位高花费低转化投放词与预算泄漏点。',
    description: '结合搜索词报表与广告活动结构识别无效花费并给出否定词与出价调优建议（内测白名单准入）。',
    priceLabel: '开放后按次报价',
    priceBadge: '准备中',
    policyNote: '执行器已进入内测评测，开放调用后按报告确认报价结算。',
    ruleVersion: 'v0.9 · 内测白名单准备中',
    supportedInputs: '搜索词报表 + 广告活动汇总',
  },
  'product-storyboard': {
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '围绕核心痛点与使用场景生成主图、A+ 与短视频分镜脚本。',
    description: '将用户真实评论痛点与核心卖点映射为可拍摄的视觉分镜与卖点画面清单。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '商品卖点 + 目标人群说明',
  },
  'viral-video-replication': {
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '拆解高互动短视频的黄金 3 秒钩子、节奏卡点与合规卖点承接结构。',
    description: '对比爆款视频镜头节奏与评论高频关注点，生成合规可复拍分镜方案。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '参考视频拆解描述 + 商品核心卖点',
  },
  'voc-opportunity-insight': {
    status: 'coming-soon',
    badgeLabel: '准备中',
    summary: '从多商品评论与问答中聚合未满足需求，输出可立项的切入机会点（VOC 形态一）。',
    description: '基于有效评论与差评证据交叉聚类未满足场景，给出优先度排序与竞品空白带分析。',
    priceLabel: '开放后按次报价',
    priceBadge: '准备中',
    policyNote: '与用户情绪分析共用数据与证据规范，独立按份计价；当前处于上线前准备中。',
    ruleVersion: 'v0.9 · VOC 洞察形态一',
    supportedInputs: '竞品 ASIN 列表或品类样本文件',
  },
  'voc-nps-estimation': {
    status: 'coming-soon',
    badgeLabel: '准备中',
    summary: '结合评论星级结构与情绪倾向推算品牌口碑净推荐区间与主要失分项（VOC 形态二）。',
    description: '利用公开评价文本与情感强度推算口碑结构分布并定位导致贬损的关键产品缺陷。',
    priceLabel: '开放后按次报价',
    priceBadge: '准备中',
    policyNote: '按报告计价；模型推算结果严格标注推导边界，当前处于上线前准备中。',
    ruleVersion: 'v0.9 · VOC 口碑推算形态二',
    supportedInputs: '品牌商品近 90 天评价样本',
  },
  'internal-eval-canary': {
    status: 'coming-soon',
    badgeLabel: '准备中',
    summary: '内部评测流程。',
    description: '仅供内部质量检验。',
    priceLabel: '免费',
    priceBadge: '内部',
    policyNote: '仅限内部账号验证。',
    ruleVersion: 'v0.1',
    supportedInputs: '内部测试样本',
  },
}

export function buildStoreWorkflowCatalog(actorRole: StoreActorRole = 'seller'): readonly WorkflowCatalogItem[] {
  const items: WorkflowCatalogItem[] = []
  for (const spec of STORE_WORKFLOW_ADMISSIONS) {
    const verdict = validateObjectAdmission(spec)
    if (!verdict.ok || verdict.derivedScenarioId === undefined) continue
    const release = STORE_WORKFLOW_RELEASES[spec.slug]
    if (!isObjectVisibleToSeller(release, actorRole)) continue
    const presentation = PRESENTATION_BY_SLUG[spec.slug]
    if (presentation === undefined) continue
    const category = getScenarioById(verdict.derivedScenarioId)
    const focus = getFocusAreaById(spec.subScenarioId)
    const platform: PlatformTag = focus?.platform ?? 'general'
    items.push({
      slug: spec.slug,
      backendSlug: canonicalStoreWorkflowSlug(spec.slug),
      title: spec.title,
      scenario: category.nameZh,
      subScenarioId: spec.subScenarioId,
      platform,
      leadExpertId: spec.leadExpertId,
      status: presentation.status,
      badgeLabel: presentation.badgeLabel,
      summary: presentation.summary,
      description: presentation.description,
      priceLabel: presentation.priceLabel,
      priceBadge: presentation.priceBadge,
      policyNote: presentation.policyNote,
      ruleVersion: presentation.ruleVersion,
      supportedInputs: presentation.supportedInputs,
      deliverables: spec.deliverables.join(' + '),
      signupEligible: presentation.status === 'coming-soon',
      ...(presentation.used === undefined ? {} : { used: presentation.used }),
    })
  }
  return Object.freeze(sortWorkflowCatalogLiveFirst(items))
}

export const STORE_CANONICAL_WORKFLOWS: readonly WorkflowCatalogItem[] = buildStoreWorkflowCatalog('seller')

export interface StoreWorkflowRunnableOption {
  readonly slug: string
  readonly title: string
}

export interface StoreWorkflowAutomationOption {
  readonly workflowSlug: string
  readonly name: string
}

/** Stable partition: live workflows always lead; relative order inside each group is preserved. */
export function sortWorkflowCatalogLiveFirst(
  items: readonly WorkflowCatalogItem[],
): readonly WorkflowCatalogItem[] {
  const live: WorkflowCatalogItem[] = []
  const upcoming: WorkflowCatalogItem[] = []
  for (const item of items) {
    if (item.status === 'live') live.push(item)
    else upcoming.push(item)
  }
  return [...live, ...upcoming]
}

/** Single-source runnable workflow options for Store quote/run surfaces; never injects static slugs. */
export function deriveStoreRunnableWorkflows(
  items: readonly WorkflowCatalogItem[] = STORE_CANONICAL_WORKFLOWS,
): readonly StoreWorkflowRunnableOption[] {
  return sortWorkflowCatalogLiveFirst(items)
    .filter((item) => item.status === 'live')
    .map((item) => ({
      slug: canonicalStoreWorkflowSlug(item.backendSlug ?? item.slug),
      title: item.title,
    }))
}

/** Single-source automation workflow options derived from the same store catalog. */
export function deriveStoreAutomationWorkflowOptions(
  items: readonly WorkflowCatalogItem[] = STORE_CANONICAL_WORKFLOWS,
): readonly StoreWorkflowAutomationOption[] {
  return deriveStoreRunnableWorkflows(items).map((option) => ({
    workflowSlug: option.slug,
    name: option.title,
  }))
}

function formatUnitPrice(slug: string, unitPrice: number): string {
  const unit = isContentReviewWorkflow(slug) ? '图' : '份'
  return `${String(unitPrice)} credits / ${unit}`
}

export function mergeDynamicWorkflowCatalog(
  baseItems: readonly WorkflowCatalogItem[],
  dynamicItems: readonly StoreDynamicWorkflowEntry[] | null,
  localSignups: ReadonlyMap<string, WorkflowSignupReceipt>,
): readonly WorkflowCatalogItem[] {
  const byCanonical = new Map<string, StoreDynamicWorkflowEntry>()
  if (dynamicItems !== null) {
    for (const dyn of dynamicItems) {
      byCanonical.set(canonicalStoreWorkflowSlug(dyn.slug), dyn)
      byCanonical.set(canonicalStoreWorkflowSlug(dyn.uiSlug), dyn)
    }
  }
  const seenCanonical = new Set<string>()
  const merged: WorkflowCatalogItem[] = baseItems.map((base) => {
    const canonical = canonicalStoreWorkflowSlug(base.backendSlug ?? base.slug)
    seenCanonical.add(canonical)
    const dyn = byCanonical.get(canonical)
    const localSignup = localSignups.get(canonical)
    if (dyn === undefined) {
      if (localSignup === undefined) return base
      return { ...base, signup: localSignup }
    }
    const isListed = dyn.status === 'listed'
    const nextStatus = isListed ? 'live' : 'coming-soon'
    const nextBadgeLabel = isListed
      ? '可试跑'
      : base.status === 'coming-soon'
        ? base.badgeLabel
        : '筹备中'
    const nextPriceLabel = dyn.unitPrice !== null
      ? formatUnitPrice(canonical, dyn.unitPrice)
      : base.priceLabel
    const nextPriceBadge = dyn.trialAvailable === true
      ? '首次免费试用'
      : isListed
        ? (base.status === 'live' ? base.priceBadge : '按报价结算')
        : base.priceBadge
    const dynSignup: WorkflowSignupReceipt | null = localSignup ?? (dyn.signup === null
      ? null
      : {
          registered: dyn.signup.registered,
          syncState: dyn.signup.syncState,
          receiptText: dyn.signup.receiptText,
          createdAt: dyn.signup.createdAt,
        })
    return {
      ...base,
      backendSlug: dyn.slug,
      status: nextStatus,
      badgeLabel: nextBadgeLabel,
      priceLabel: nextPriceLabel,
      priceBadge: nextPriceBadge,
      unitPrice: dyn.unitPrice,
      ...(dyn.trialAvailable !== undefined ? { trialAvailable: dyn.trialAvailable } : {}),
      runnable: dyn.runnable,
      signupEligible: !isListed,
      signup: dynSignup,
    }
  })

  if (dynamicItems !== null) {
    for (const dyn of dynamicItems) {
      const canonical = canonicalStoreWorkflowSlug(dyn.slug)
      if (seenCanonical.has(canonical) || canonical === 'internal-eval-canary') continue
      seenCanonical.add(canonical)
      const isListed = dyn.status === 'listed'
      const localSignup = localSignups.get(canonical)
      const dynSignup: WorkflowSignupReceipt | null = localSignup ?? (dyn.signup === null
        ? null
        : {
            registered: dyn.signup.registered,
            syncState: dyn.signup.syncState,
            receiptText: dyn.signup.receiptText,
            createdAt: dyn.signup.createdAt,
          })
      merged.push({
        slug: dyn.uiSlug,
        backendSlug: dyn.slug,
        title: dyn.nameZh,
        scenario: '新品机会与老品改良',
        status: isListed ? 'live' : 'coming-soon',
        badgeLabel: isListed ? '可试跑' : '筹备中',
        summary: isListed ? '已开放云端标准工作流调用，先确认报价再开始执行。' : '云端标准工作流筹备中，可先登记需求并在开放时收到通知。',
        description: isListed ? '云端标准工作流已开放报价与交付验收。' : '云端标准工作流正在筹备中，暂未开放调用。',
        priceLabel: dyn.unitPrice !== null ? formatUnitPrice(canonical, dyn.unitPrice) : '开放后按次报价',
        priceBadge: dyn.trialAvailable === true ? '首次免费试用' : isListed ? '按报价结算' : '筹备中',
        policyNote: isListed ? '先确认报价再执行，交付合格结算，72 小时内可申诉。' : '尚未开放调用；可登记需求以接收上线通知。',
        ruleVersion: isListed ? 'v1.0' : 'v0.1 · 筹备中',
        supportedInputs: '以工作流报价参数为准',
        deliverables: '标准交付报告与明细数据',
        unitPrice: dyn.unitPrice,
        ...(dyn.trialAvailable !== undefined ? { trialAvailable: dyn.trialAvailable } : {}),
        runnable: dyn.runnable,
        signupEligible: !isListed,
        signup: dynSignup,
      })
    }
  }

  return sortWorkflowCatalogLiveFirst(merged)
}
