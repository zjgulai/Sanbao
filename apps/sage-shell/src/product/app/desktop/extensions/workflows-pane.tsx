import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  BUSINESS_SCENARIO_CATEGORIES,
  PLATFORM_TAGS,
  getFocusAreaById,
  listFocusAreasByScenario,
  type BusinessScenarioCategory,
  type BusinessScenarioId,
  type PlatformTag,
} from '../../../../domain/business-scenarios-catalog.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import { useDesktopLocale } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { PageHeader } from '../ui/page-header.js'
import { STORE_CANONICAL_WORKFLOWS } from './store-workflow-catalog.js'
import { StoreWorkflowSection } from './store-workflow-section.js'
import { WorkflowCadenceSection } from './workflow-cadence-section.js'
import { WorkflowDetailDrawer, type WorkflowCatalogItem } from './workflow-detail-drawer.js'
import type { BillingAccountProjection, StoreResilienceState } from '../../../../domain/billing-account-state.js'
import {
  WorkflowsAccessDeniedPanel,
  WorkflowsFallbackBanner,
  WorkflowsReadFailedPanel,
  WorkflowsRefreshFailedBanner,
  WorkflowsSlowLoadingPanel,
} from './store-resilience-views.js'

export type { WorkflowCatalogItem }

/** Why the catalogue could not be read. The code stays in `data-reason`; the sentence is for the user. */
export type WorkflowsPaneUnavailableReason =
  | 'workflow-catalogue-unwired'
  | 'workflow-catalogue-unreachable'

export interface WorkflowsPaneProps {
  readonly unavailableReason?: WorkflowsPaneUnavailableReason
  readonly onRefresh?: () => void
  readonly refreshing?: boolean
  readonly onOpenInProgress?: () => void
  /** T-W4-02-WIRE: opens the expert page on a handoff seat. */
  readonly onOpenExpert?: (expertId: string) => void
  /** T-W4-04: the automation slot that owns `workflow_ref` definitions. */
  readonly automation?: DesktopAutomation | undefined
  readonly onOpenAutomationForWorkflow?: (workflowSlug: string) => void
  readonly onOpenAutomation?: () => void
  readonly catalog?: readonly WorkflowCatalogItem[]
  readonly onOpenMarket?: () => void
  readonly onOpenExternal?: (url: string) => void
  readonly onOpenDeliverables?: () => void
  readonly initialWorkflowSlug?: string | null
  readonly onConsumedWorkflowSlug?: () => void
  readonly billingAccounts?: BillingAccountProjection | null
  readonly storeResilience?: StoreResilienceState | null
  readonly onOpenAccountSettings?: () => void
  readonly onCreateFreeTask?: () => void
}

const UNAVAILABLE_COPY: Readonly<Record<WorkflowsPaneUnavailableReason, string>> = {
  'workflow-catalogue-unwired': '工作流目录尚未接入，本轮只交付页面外壳。',
  'workflow-catalogue-unreachable': '工作流目录暂时读不出来，这不代表没有工作流。',
}

type WorkflowViewFilter = 'all' | 'used' | 'scheduled'

/** Stitch 2.7 (`A01–A03`) Workflows directory: 10 canonical scenarios (all listed), focus/platform facets, live Store flow & 400px drawer. */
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
  initialWorkflowSlug,
  onConsumedWorkflowSlug,
  billingAccounts,
  storeResilience,
  onOpenAccountSettings,
  onCreateFreeTask,
}: WorkflowsPaneProps): ReactNode {
  const locale = useDesktopLocale()
  const [fallbackDismissed, setFallbackDismissed] = useState(false)
  const [slowCancelled, setSlowCancelled] = useState(false)
  const slowAbortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    setSlowCancelled(false)
    if (storeResilience?.mode === 'workflows_slow_loading') {
      slowAbortRef.current = new AbortController()
    }
    return () => { slowAbortRef.current?.abort(); slowAbortRef.current = null }
  }, [storeResilience?.mode])
  const [query, setQuery] = useState('')
  const [scenarioFilter, setScenarioFilter] = useState<string>('all')
  const [focusFilter, setFocusFilter] = useState<string>('all')
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformTag>('all')
  const [viewFilter, setViewFilter] = useState<WorkflowViewFilter>('all')
  const [selectedSlug, setSelectedSlug] = useState<string | null>(() => (
    initialWorkflowSlug !== undefined && initialWorkflowSlug !== null && initialWorkflowSlug !== ''
      ? initialWorkflowSlug
      : null
  ))
  const storeSectionRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (initialWorkflowSlug === undefined || initialWorkflowSlug === null || initialWorkflowSlug === '') return
    setSelectedSlug(initialWorkflowSlug)
    onConsumedWorkflowSlug?.()
  }, [initialWorkflowSlug, onConsumedWorkflowSlug])

  const scheduledSlugs = useMemo(() => {
    if (automation?.state !== 'read') return new Set<string>()
    return new Set(
      automation.definitions.flatMap((definition) => (
        definition.workflow === undefined ? [] : [definition.workflow.workflowSlug]
      )),
    )
  }, [automation])

  const items = useMemo(
    () => (catalog !== undefined && catalog.length > 0 ? catalog : STORE_CANONICAL_WORKFLOWS),
    [catalog],
  )

  const scenarioOptions = useMemo(() => {
    const canonicalByZh = new Map<string, BusinessScenarioCategory>(
      BUSINESS_SCENARIO_CATEGORIES.map((category) => [category.nameZh, category]),
    )
    const list: Array<{ readonly key: string; readonly label: string; readonly canonical?: BusinessScenarioCategory }> =
      BUSINESS_SCENARIO_CATEGORIES.map((category) => ({
        key: category.nameZh,
        label: locale === 'en' ? category.nameEn : category.nameZh,
        canonical: category,
      }))
    for (const item of items) {
      const name = item.scenario.trim()
      if (name !== '' && !canonicalByZh.has(name) && !list.some((entry) => entry.key === name)) {
        list.push({ key: name, label: name })
      }
    }
    return list
  }, [items, locale])

  const activeCategory: BusinessScenarioCategory | undefined = useMemo(
    () => BUSINESS_SCENARIO_CATEGORIES.find((cat) => cat.nameZh === scenarioFilter || cat.id === scenarioFilter),
    [scenarioFilter],
  )

  const focusAreas = useMemo(
    () => (activeCategory === undefined ? [] : listFocusAreasByScenario(activeCategory.id as BusinessScenarioId)),
    [activeCategory],
  )

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return items.filter((item) => {
      if (scenarioFilter !== 'all' && item.scenario !== scenarioFilter) return false
      if (focusFilter !== 'all' && item.subScenarioId !== focusFilter) return false
      if (platformFilter !== 'all') {
        const focusPlatform = item.platform ?? getFocusAreaById(item.subScenarioId ?? '')?.platform ?? 'general'
        if (focusPlatform !== platformFilter) return false
      }
      if (viewFilter === 'used' && item.used !== true) return false
      if (viewFilter === 'scheduled' && item.scheduled !== true && !scheduledSlugs.has(item.slug)) return false
      if (keyword === '') return true
      return item.title.toLowerCase().includes(keyword)
        || item.summary.toLowerCase().includes(keyword)
        || item.scenario.toLowerCase().includes(keyword)
    })
  }, [focusFilter, items, platformFilter, query, scenarioFilter, scheduledSlugs, viewFilter])

  const selectedItem = selectedSlug === null
    ? null
    : items.find((item) => item.slug === selectedSlug) ?? null

  const clearFilters = (): void => {
    setQuery('')
    setScenarioFilter('all')
    setFocusFilter('all')
    setPlatformFilter('all')
    setViewFilter('all')
  }

  const selectScenario = (nextScenario: string): void => {
    setScenarioFilter(nextScenario)
    setFocusFilter('all')
  }

  const activateWorkflow = (item: WorkflowCatalogItem): void => {
    if (item.status !== 'live') return
    setSelectedSlug(null)
    storeSectionRef.current?.scrollIntoView?.({ block: 'nearest' })
    storeSectionRef.current?.querySelector<HTMLElement>('input, button')?.focus()
  }

  const leadExpertForEmpty = useMemo(() => {
    if (activeCategory === undefined) return null
    const leadId = activeCategory.leadExpertIds[0]
    if (leadId === undefined) return null
    return EXPERT_REGISTRY.experts.find((expert) => expert.id === leadId) ?? null
  }, [activeCategory])

  const showCategoryOnboarding = activeCategory !== undefined
    && filteredItems.length === 0
    && query.trim() === ''
    && viewFilter === 'all'
    && focusFilter === 'all'
    && platformFilter === 'all'
    && items.every((item) => item.scenario !== activeCategory.nameZh)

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

      {billingAccounts?.fallbackNotice != null && !fallbackDismissed ? (
        <WorkflowsFallbackBanner
          notice={billingAccounts.fallbackNotice}
          onOpenAccountSettings={() => onOpenAccountSettings?.()}
          onDismiss={() => setFallbackDismissed(true)}
        />
      ) : null}
      {storeResilience?.mode === 'workflows_refresh_failed' ? (
        <WorkflowsRefreshFailedBanner onRetry={() => onRefresh?.()} />
      ) : null}

      {storeResilience?.mode === 'workflows_read_failed' ? (
        <WorkflowsReadFailedPanel
          onRetry={() => onRefresh?.()}
          onCreateFreeTask={() => (onCreateFreeTask ?? onOpenInProgress)?.()}
        />
      ) : storeResilience?.mode === 'workflows_access_denied' ? (
        <WorkflowsAccessDeniedPanel
          subVariant={storeResilience.subVariant}
          onApplyBeta={() => onOpenExternal?.('https://sagegogo.com/pages/billing.html#credits')}
          onTryDemo={() => onOpenMarket?.()}
        />
      ) : storeResilience?.mode === 'workflows_slow_loading' ? (
        <WorkflowsSlowLoadingPanel
          waitedSeconds={storeResilience.waitedSeconds ?? 12}
          cancelled={slowCancelled}
          onCancel={() => {
            slowAbortRef.current?.abort()
            setSlowCancelled(true)
          }}
          onViewLocal={() => onOpenInProgress?.()}
        />
      ) : unavailableReason !== undefined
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
                onClick={() => selectScenario('all')}>
                {locale === 'en' ? 'All scenarios' : '全部场景'}
              </button>
              {scenarioOptions.map((entry) => <button
                key={entry.key}
                type="button"
                aria-pressed={scenarioFilter === entry.key}
                className={scenarioFilter === entry.key ? 'wf-chip is-active' : 'wf-chip'}
                onClick={() => selectScenario(entry.key)}>
                {entry.label}
              </button>)}
            </div>
            {focusAreas.length > 0
              ? <div className="wf-scenario-chips" role="group" aria-label="经营细分筛选">
                <button
                  type="button"
                  aria-pressed={focusFilter === 'all'}
                  className={focusFilter === 'all' ? 'wf-chip is-active' : 'wf-chip'}
                  onClick={() => setFocusFilter('all')}>
                  {locale === 'en' ? 'All focus areas' : '全部细分'}
                </button>
                {focusAreas.map((area) => <button
                  key={area.subId}
                  type="button"
                  aria-pressed={focusFilter === area.subId}
                  className={focusFilter === area.subId ? 'wf-chip is-active' : 'wf-chip'}
                  onClick={() => setFocusFilter(area.subId)}>
                  {locale === 'en' ? area.nameEn : area.nameZh}
                </button>)}
              </div>
              : null}
            <div className="wf-scenario-chips" role="group" aria-label="平台筛选">
              <button
                type="button"
                aria-pressed={platformFilter === 'all'}
                className={platformFilter === 'all' ? 'wf-chip is-active' : 'wf-chip'}
                onClick={() => setPlatformFilter('all')}>
                {locale === 'en' ? 'All platforms' : '全部平台'}
              </button>
              {PLATFORM_TAGS.map((tag) => <button
                key={tag.id}
                type="button"
                aria-pressed={platformFilter === tag.id}
                className={platformFilter === tag.id ? 'wf-chip is-active' : 'wf-chip'}
                onClick={() => setPlatformFilter(tag.id)}>
                {locale === 'en' ? tag.labelEn : tag.labelZh}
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

          {showCategoryOnboarding && activeCategory !== undefined
            ? <div className="empty-card" role="region" data-empty-scenario={activeCategory.id} aria-label={`${activeCategory.nameZh} 即将开放`}>
              <h3>即将开放 · 可先和牵头专家聊聊</h3>
              <p className="page-note">
                {leadExpertForEmpty === null
                  ? `「${activeCategory.nameZh}」标准工作流正在筹备接入，可前往专家页发起一对一协作。`
                  : `「${activeCategory.nameZh}」标准工作流正在筹备接入；当前由牵头专家 ${leadExpertForEmpty.alias}（${leadExpertForEmpty.title}）承接目标梳理与实操协作。`}
              </p>
              <div className="wf-card-foot">
                {leadExpertForEmpty !== null
                  ? <button
                    type="button"
                    className="primary-button"
                    disabled={onOpenExpert === undefined}
                    onClick={() => onOpenExpert?.(leadExpertForEmpty.id)}>
                    {`找${leadExpertForEmpty.alias}聊聊`}
                  </button>
                  : null}
                <button type="button" className="text-button" onClick={clearFilters}>查看全部场景</button>
              </div>
            </div>
            : filteredItems.length === 0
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
                      {item.status === 'live' ? '示例试跑（免授权）' : '查看详情'}
                    </button>
                    {item.status === 'live'
                      ? <button type="button" className="primary-button" onClick={() => activateWorkflow(item)}>使用</button>
                      : <button type="button" className="wf-disabled-cta ds1-solid-disabled" disabled title="该工作流筹备中，开放后即可启用">登记需求</button>}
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
