import { useMemo, useRef, useState, type ReactNode } from 'react'

import type { DesktopAutomation } from '../lifecycle-actions.js'
import { Icon } from '../ui/icons.js'
import { PageHeader } from '../ui/page-header.js'
import { StoreWorkflowSection } from './store-workflow-section.js'
import { WorkflowCadenceSection } from './workflow-cadence-section.js'
import { WorkflowDetailDrawer, type WorkflowCatalogItem } from './workflow-detail-drawer.js'

export type { WorkflowCatalogItem }

/** Why the catalogue could not be read. The code stays in `data-reason`; the sentence is for the user. */
export type WorkflowsPaneUnavailableReason =
  | 'workflow-catalogue-unwired'
  | 'workflow-catalogue-unreachable'

export interface WorkflowsPaneProps {
  /** Absent means no read was attempted yet; a reason means it was attempted and could not complete. */
  readonly unavailableReason?: WorkflowsPaneUnavailableReason
  /** Re-reads the catalogue. Absent keeps the 刷新 action disabled. */
  readonly onRefresh?: () => void
  readonly refreshing?: boolean
  /** Opens 进行中, where a running instance is tracked. */
  readonly onOpenInProgress?: () => void
  /** T-W4-02-WIRE: opens the expert page on a handoff seat. */
  readonly onOpenExpert?: (expertId: string) => void
  /** T-W4-04: the automation slot that owns `workflow_ref` definitions. */
  readonly automation?: DesktopAutomation | undefined
  readonly onOpenAutomationForWorkflow?: (workflowSlug: string) => void
  readonly onOpenAutomation?: () => void
  /** Optional catalog projection supplied by host or test seam; defaults to wired live workflow. */
  readonly catalog?: readonly WorkflowCatalogItem[]
  /** Switches to the market browse tab in 扩展. */
  readonly onOpenMarket?: () => void
  readonly onOpenExternal?: (url: string) => void
  /** Opens 成果 when deliverables are ready. */
  readonly onOpenDeliverables?: () => void
}

const UNAVAILABLE_COPY: Readonly<Record<WorkflowsPaneUnavailableReason, string>> = {
  'workflow-catalogue-unwired': '工作流目录尚未接入，本轮只交付页面外壳。',
  'workflow-catalogue-unreachable': '工作流目录暂时读不出来，这不代表没有工作流。',
}

const LIVE_SENTIMENT_WORKFLOW: WorkflowCatalogItem = {
  slug: 'user-sentiment-analysis',
  title: '用户情绪分析',
  scenario: '新品机会与老品改良',
  status: 'live',
  badgeLabel: '可试跑',
  summary: '抓取近 90 天商品评论并聚类痛点，交付分析简报、主题编码表与合规客服话术',
  description: '读取近 30 或 90 天 Amazon 有效评论样本，拆解差评聚类与核心痛点，输出分析简报、主题编码表与合规客服话术。',
  priceLabel: '按实际有效评论计价',
  priceBadge: '内测白名单免扣费',
  policyNote: '先确认商品与时间窗生成报价，交付合格后按规则结算，交付后 3 天内可申诉。',
  ruleVersion: 'v1.0 · Amazon 有效评论规则',
  supportedInputs: 'Amazon 商品链接或 10 位 ASIN（近 30 / 90 天）',
  deliverables: '分析简报 + 主题编码表 + 合规客服话术',
  used: true,
}

const UPCOMING_WORKFLOWS: readonly WorkflowCatalogItem[] = [
  {
    slug: 'listing-localization',
    title: '多语言 Listing 本地化核查',
    scenario: '新市场进入与上架',
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '按目标站点合规规则核查多语种标题、五点卖点与包装标识。',
    description: '结合目标站点法规与类目禁用词表核查上架前文案与包装合规项，暂未开放调用。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '商品卖点表 + 目标站点清单',
    deliverables: '合规核查清单 + 本地化修改建议',
    used: false,
  },
  {
    slug: 'listing-compliance-audit',
    title: '商品图文合规预审',
    scenario: '合规与风控',
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '排查主图、详情页与广告素材中的宣称、认证与类目违规风险。',
    description: '基于站点政策条款对图文与卖点宣称执行发布前风险定位，暂未开放调用。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '详情页文案 + 素材清单',
    deliverables: '风险定位报告 + 整改建议',
    used: false,
  },
  {
    slug: 'visual-storyboard-plan',
    title: '跨境商品视觉分镜脚本',
    scenario: '视觉与内容创作',
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '围绕核心痛点与使用场景生成主图、A+ 与短视频分镜脚本。',
    description: '将评论痛点与核心卖点映射为可拍摄的视觉分镜与卖点画面清单，暂未开放调用。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '商品卖点 + 目标人群说明',
    deliverables: '视觉分镜脚本 + 拍摄清单',
    used: false,
  },
  {
    slug: 'ad-funnel-diagnosis',
    title: '广告投放漏斗诊断',
    scenario: '广告与流量增长',
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '拆解曝光、点击与转化漏斗，定位高花费低转化的投放词与预算泄漏点。',
    description: '按活动结构与搜索词报表定位异常花费与预算优化方向，暂未开放调用。',
    priceLabel: '开放后按次报价',
    priceBadge: '筹备中',
    policyNote: '尚未开放调用；上线后需先确认报价再执行。',
    ruleVersion: 'v0.1 · 筹备中',
    supportedInputs: '搜索词报表 + 广告活动汇总',
    deliverables: '投放诊断简报 + 否定词建议表',
    used: false,
  },
]

type WorkflowViewFilter = 'all' | 'used' | 'scheduled'

/** Stitch 2.7 (`A01–A03`) Workflows directory paired with live Store execution and 400px drawer. */
export function WorkflowsPane({
  unavailableReason,
  onRefresh,
  refreshing = false,
  onOpenInProgress,
  onOpenExpert,
  automation,
  onOpenAutomationForWorkflow,
  onOpenAutomation,
  catalog,
  onOpenMarket,
  onOpenExternal,
  onOpenDeliverables,
}: WorkflowsPaneProps): ReactNode {
  const [query, setQuery] = useState('')
  const [scenarioFilter, setScenarioFilter] = useState<string>('all')
  const [viewFilter, setViewFilter] = useState<WorkflowViewFilter>('all')
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null)
  const storeSectionRef = useRef<HTMLDivElement | null>(null)

  const scheduledSlugs = useMemo(() => {
    if (automation?.state !== 'read') return new Set<string>()
    return new Set(
      automation.definitions.flatMap((definition) => (
        definition.workflow === undefined ? [] : [definition.workflow.workflowSlug]
      )),
    )
  }, [automation])

  const items = useMemo(
    () => (catalog !== undefined && catalog.length > 0 ? catalog : [LIVE_SENTIMENT_WORKFLOW, ...UPCOMING_WORKFLOWS]),
    [catalog],
  )

  const scenarios = useMemo(() => {
    const unique: string[] = []
    for (const item of items) {
      if (item.scenario.trim() !== '' && !unique.includes(item.scenario)) unique.push(item.scenario)
    }
    return unique
  }, [items])

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return items.filter((item) => {
      if (scenarioFilter !== 'all' && item.scenario !== scenarioFilter) return false
      if (viewFilter === 'used' && item.used !== true) return false
      if (viewFilter === 'scheduled' && item.scheduled !== true && !scheduledSlugs.has(item.slug)) return false
      if (keyword === '') return true
      return item.title.toLowerCase().includes(keyword)
        || item.summary.toLowerCase().includes(keyword)
        || item.scenario.toLowerCase().includes(keyword)
    })
  }, [items, query, scenarioFilter, scheduledSlugs, viewFilter])

  const selectedItem = selectedSlug === null
    ? null
    : items.find((item) => item.slug === selectedSlug) ?? null

  const clearFilters = (): void => {
    setQuery('')
    setScenarioFilter('all')
    setViewFilter('all')
  }

  const activateWorkflow = (item: WorkflowCatalogItem): void => {
    if (item.status !== 'live') return
    setSelectedSlug(null)
    storeSectionRef.current?.scrollIntoView?.({ block: 'nearest' })
    storeSectionRef.current?.querySelector<HTMLElement>('input, button')?.focus()
  }

  return (
    <section className="workflows-pane" aria-label="工作流">
      <PageHeader
        title="工作流"
        subtitle="结果确定、可报价验收的标准交付流程；运行中的实例可在「进行中」追踪"
        secondaryActions={
          <>
            <button
              type="button"
              className="text-button"
              disabled={onRefresh === undefined || refreshing}
              onClick={() => { onRefresh?.() }}
            >
              <Icon name="refresh" size={14} />
              刷新
            </button>
            {onOpenInProgress === undefined ? null : (
              <button type="button" className="text-button" onClick={onOpenInProgress}>
                去进行中
              </button>
            )}
          </>
        }
      />
      <p className="page-note">
        工作流入口：内置与市场工作流在此统一管理；“已启用 / 已保存”不等于“运行已验证”，仅在各自详情中执行验证与授权。
      </p>

      {unavailableReason !== undefined
        ? <div className="empty-card">
          <p className="page-note" role="status" data-reason={unavailableReason}>
            {UNAVAILABLE_COPY[unavailableReason]}
          </p>
          <p className="page-note">接入后此处显示市场与内置工作流列表。</p>
        </div>
        : <>
          <div className="wf-tabs" role="tablist" aria-label="工作流分类">
            <button
              type="button"
              role="tab"
              aria-selected={false}
              className="wf-tab"
              disabled={onOpenMarket === undefined}
              onClick={() => onOpenMarket?.()}>
              <span>市场</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="wf-tab is-active">
              <span>工作流</span>
              <span className="wf-tab-count">{String(items.length)}</span>
            </button>
          </div>

          <div className="wf-filter-bar">
            <label className="wf-search-box">
              <Icon name="search" size={14} />
              <input
                type="search"
                aria-label="搜索工作流"
                placeholder="搜索工作流"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <div className="wf-scenario-chips" role="group" aria-label="经营场景筛选">
              <button
                type="button"
                aria-pressed={scenarioFilter === 'all'}
                className={scenarioFilter === 'all' ? 'wf-chip is-active' : 'wf-chip'}
                onClick={() => setScenarioFilter('all')}>
                全部场景
              </button>
              {scenarios.map((scenario) => <button
                key={scenario}
                type="button"
                aria-pressed={scenarioFilter === scenario}
                className={scenarioFilter === scenario ? 'wf-chip is-active' : 'wf-chip'}
                onClick={() => setScenarioFilter(scenario)}>
                {scenario}
              </button>)}
            </div>
            <div className="wf-view-switch" role="group" aria-label="工作流视图切换">
              {([
                { key: 'all', label: '全部' },
                { key: 'used', label: '用过的' },
                { key: 'scheduled', label: '定期运行' },
              ] as const).map((entry) => <button
                key={entry.key}
                type="button"
                aria-pressed={viewFilter === entry.key}
                className={viewFilter === entry.key ? 'wf-view-btn is-active' : 'wf-view-btn'}
                onClick={() => setViewFilter(entry.key)}>
                {entry.label}
              </button>)}
            </div>
          </div>

          {filteredItems.length === 0
            ? <div className="wf-empty-search" role="status">
              <h3>没有找到匹配的工作流</h3>
              <p>换个关键词或经营场景试试，或清空当前筛选条件。</p>
              <button type="button" className="sg-button" onClick={clearFilters}>清空搜索</button>
            </div>
            : <div className="wf-card-grid">
              {filteredItems.map((item) => <article
                key={item.slug}
                className={selectedSlug === item.slug ? 'wf-card is-active' : 'wf-card'}
                data-workflow-slug={item.slug}
                data-selected={selectedSlug === item.slug ? 'true' : undefined}>
                <div className="wf-card-head">
                  <div className="wf-card-head-copy">
                    <h3>{item.title}</h3>
                    <span className="wf-card-scenario">{item.scenario}</span>
                  </div>
                  <span className="wf-status-pill" data-status={item.status}>{item.badgeLabel}</span>
                </div>
                <p className="wf-card-summary">{item.summary}</p>
                <div className="wf-card-foot">
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`查看「${item.title}」工作流详情`}
                    onClick={() => setSelectedSlug(item.slug)}>
                    详情
                  </button>
                  {item.status === 'live'
                    ? <button type="button" className="primary-button" onClick={() => activateWorkflow(item)}>使用</button>
                    : <button type="button" className="wf-disabled-cta" disabled>筹备中</button>}
                </div>
              </article>)}
            </div>}

          <WorkflowDetailDrawer
            item={selectedItem}
            onClose={() => setSelectedSlug(null)}
            onUse={activateWorkflow}
            {...(onOpenExternal === undefined ? {} : { onOpenDocs: onOpenExternal })}
          />
        </>}

      <div ref={storeSectionRef} tabIndex={-1}>
        <StoreWorkflowSection
          {...(onOpenExpert === undefined ? {} : { onOpenExpert })}
          {...(onOpenDeliverables === undefined ? {} : { onOpenDeliverables })}
        />
      </div>
      <WorkflowCadenceSection
        {...(automation === undefined ? {} : { automation })}
        {...(onOpenAutomationForWorkflow === undefined ? {} : { onOpenAutomationForWorkflow })}
        {...(onOpenAutomation === undefined ? {} : { onOpenAutomation })}
      />
    </section>
  )
}
