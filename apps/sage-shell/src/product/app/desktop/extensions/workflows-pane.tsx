import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  BUSINESS_SCENARIO_CATEGORIES,
  PLATFORM_TAGS,
  getFocusAreaById,
  listFocusAreasByScenario,
  type BusinessScenarioCategory,
  type BusinessScenarioId,
  type PlatformTag,
} from '../../../../domain/business-scenarios-catalog.js'
import type { BillingAccountProjection, StoreResilienceState } from '../../../../domain/billing-account-state.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import { InfoPopover, StatusDot } from '../ui/atelier-primitives.js'
import { useDesktopLocale } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { PageHeader } from '../ui/page-header.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import {
  WorkflowsAccessDeniedPanel,
  WorkflowsFallbackBanner,
  WorkflowsReadFailedPanel,
  WorkflowsRefreshFailedBanner,
  WorkflowsSlowLoadingPanel,
} from './store-resilience-views.js'
import {
  dismissBillingFallbackNotice,
  readStoreWorkflows,
  signupStoreWorkflow,
} from './store-run-client.js'
import {
  canonicalStoreWorkflowSlug,
  type StoreCatalogSnapshotView,
} from './store-run-contract.js'
import type { StoreRunnableWorkflowOption } from './store-run-panel.js'
import {
  STORE_CANONICAL_WORKFLOWS,
  deriveStoreRunnableWorkflows,
  mergeDynamicWorkflowCatalog,
} from './store-workflow-catalog.js'
import { StoreWorkflowSection } from './store-workflow-section.js'
import { WorkflowCadenceSection } from './workflow-cadence-section.js'
import {
  WorkflowDetailDrawer,
  type WorkflowCatalogItem,
  type WorkflowSignupReceipt,
} from './workflow-detail-drawer.js'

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
type DynamicCatalogLoadState = 'idle' | 'live' | 'stale' | 'empty-unreachable'

function formatBillingSwitcherLabel(projection: BillingAccountProjection | null | undefined): string {
  const active = projection?.accounts.find((entry) => entry.accountId === projection.activeBillingAccountId)
    ?? projection?.accounts.find((entry) => entry.status === 'active')
    ?? null
  if (active === null) return '众妙之门 · 6,820 credits ▾'
  const creditsText = active.availableCredits === null
    ? '—'
    : active.availableCredits.toLocaleString('en-US')
  return `${active.displayName} · ${creditsText} credits ▾`
}

function formatWorkflowCardCredits(item: WorkflowCatalogItem): string {
  if (item.priceLabel.trim() !== '') {
    return item.priceLabel.replace(/\bcredits\b/giu, 'credits')
  }
  if (typeof item.unitPrice === 'number') {
    return `${item.unitPrice.toLocaleString('en-US')} credits / 次`
  }
  return ''
}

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
  const [activeBillingAccounts, setActiveBillingAccounts] = useState<BillingAccountProjection | null | undefined>(
    billingAccounts,
  )
  useEffect(() => {
    setActiveBillingAccounts(billingAccounts)
    if (billingAccounts?.fallbackNotice == null) setFallbackDismissed(false)
  }, [billingAccounts])

  const [slowCancelled, setSlowCancelled] = useState(false)
  const slowAbortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    setSlowCancelled(false)
    if (storeResilience?.mode === 'workflows_slow_loading') {
      slowAbortRef.current = new AbortController()
    }
    return () => { slowAbortRef.current?.abort(); slowAbortRef.current = null }
  }, [storeResilience?.mode])

  const [dynamicSnapshot, setDynamicSnapshot] = useState<StoreCatalogSnapshotView | null>(null)
  const dynamicSnapshotRef = useRef<StoreCatalogSnapshotView | null>(null)
  const [catalogStatus, setCatalogStatus] = useState<DynamicCatalogLoadState>('idle')
  const [localSignups, setLocalSignups] = useState<ReadonlyMap<string, WorkflowSignupReceipt>>(
    () => new Map(),
  )
  const [signingUpSlug, setSigningUpSlug] = useState<string | null>(null)
  const [signupNotice, setSignupNotice] = useState<{
    readonly slug: string
    readonly text: string
    readonly tone: 'ok' | 'warning'
  } | null>(null)
  const [activeStoreWorkflowSlug, setActiveStoreWorkflowSlug] = useState<string | null>(null)

  const loadDynamicCatalog = useCallback(async () => {
    if (unavailableReason !== undefined) return
    if (catalog !== undefined && catalog.length > 0) return
    const result = await readStoreWorkflows()
    if (result.state === 'read') {
      dynamicSnapshotRef.current = result.data
      setDynamicSnapshot(result.data)
      setCatalogStatus(result.data.cacheState)
      return
    }
    if (result.cacheState === 'unwired-env') {
      return
    }
    if (dynamicSnapshotRef.current !== null) {
      setCatalogStatus('stale')
      return
    }
    setCatalogStatus('empty-unreachable')
  }, [catalog, unavailableReason])

  useEffect(() => {
    void loadDynamicCatalog()
  }, [loadDynamicCatalog])

  const [query, setQuery] = useState('')
  const [scenarioFilter, setScenarioFilter] = useState<string>('all')
  const [focusFilter, setFocusFilter] = useState<string>('all')
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformTag>('all')
  const [viewFilter, setViewFilter] = useState<WorkflowViewFilter>('all')
  const [liveOnly, setLiveOnly] = useState(false)
  const [roadmapExpanded, setRoadmapExpanded] = useState(false)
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

  const items = useMemo(() => {
    const base = catalog !== undefined && catalog.length > 0 ? catalog : STORE_CANONICAL_WORKFLOWS
    return mergeDynamicWorkflowCatalog(base, dynamicSnapshot?.items ?? null, localSignups)
  }, [catalog, dynamicSnapshot, localSignups])

  const runnableWorkflowOptions = useMemo<readonly StoreRunnableWorkflowOption[]>(
    () => deriveStoreRunnableWorkflows(items),
    [items],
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
      if (liveOnly && item.status !== 'live') return false
      if (keyword === '') return true
      return item.title.toLowerCase().includes(keyword)
        || item.summary.toLowerCase().includes(keyword)
        || item.scenario.toLowerCase().includes(keyword)
    })
  }, [focusFilter, items, liveOnly, platformFilter, query, scenarioFilter, scheduledSlugs, viewFilter])

  const liveFilteredItems = useMemo(
    () => filteredItems.filter((item) => item.status === 'live'),
    [filteredItems],
  )
  const upcomingFilteredItems = useMemo(
    () => filteredItems.filter((item) => item.status !== 'live'),
    [filteredItems],
  )
  useEffect(() => {
    if (liveFilteredItems.length === 0 && upcomingFilteredItems.length > 0) {
      setRoadmapExpanded(true)
    }
  }, [liveFilteredItems.length, upcomingFilteredItems.length])

  const selectedItem = selectedSlug === null
    ? null
    : items.find((item) => item.slug === selectedSlug) ?? null

  const clearFilters = (): void => {
    setQuery('')
    setScenarioFilter('all')
    setFocusFilter('all')
    setPlatformFilter('all')
    setViewFilter('all')
    setLiveOnly(false)
  }

  const selectScenario = (nextScenario: string): void => {
    setScenarioFilter(nextScenario)
    setFocusFilter('all')
  }

  const activateWorkflow = (item: WorkflowCatalogItem): void => {
    if (item.status !== 'live') return
    setActiveStoreWorkflowSlug(canonicalStoreWorkflowSlug(item.backendSlug ?? item.slug))
    setSelectedSlug(null)
    storeSectionRef.current?.scrollIntoView?.({ block: 'nearest' })
    storeSectionRef.current?.querySelector<HTMLElement>('input, select, button')?.focus()
  }

  const handleDismissFallback = (): void => {
    setFallbackDismissed(true)
    void dismissBillingFallbackNotice().then((res) => {
      if (res.state === 'read') setActiveBillingAccounts(res.data)
      onRefresh?.()
    })
  }

  const handleRetryCatalog = (): void => {
    onRefresh?.()
    void loadDynamicCatalog()
  }

  const handleSignup = async (item: WorkflowCatalogItem): Promise<void> => {
    const targetSlug = item.backendSlug ?? item.slug
    setSigningUpSlug(item.slug)
    setSignupNotice(null)
    const outcome = await signupStoreWorkflow(targetSlug, true)
    setSigningUpSlug(null)
    if (outcome.state === 'read') {
      const canonical = canonicalStoreWorkflowSlug(targetSlug)
      const receipt: WorkflowSignupReceipt = {
        registered: true,
        syncState: outcome.data.syncState,
        receiptText: outcome.data.receiptText,
        createdAt: outcome.data.createdAt,
      }
      setLocalSignups((prev) => {
        const next = new Map(prev)
        next.set(canonical, receipt)
        return next
      })
      setSignupNotice({ slug: item.slug, text: outcome.data.receiptText, tone: 'ok' })
      return
    }
    recordRefusal('登记需求未完成', outcome.code)
    setSignupNotice({
      slug: item.slug,
      text: explainRefusal('登记需求未完成', outcome.code),
      tone: 'warning',
    })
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
    && !liveOnly
    && items.every((item) => item.scenario !== activeCategory.nameZh)

  const showStaleBanner = storeResilience?.mode === 'workflows_refresh_failed' || catalogStatus === 'stale'
  const showReadFailedPanel = storeResilience?.mode === 'workflows_read_failed'
    || (storeResilience === undefined && catalogStatus === 'empty-unreachable')

  const renderWorkflowCard = (item: WorkflowCatalogItem): ReactNode => (
    <article
      key={item.slug}
      className={selectedSlug === item.slug ? 'wf-card is-active' : 'wf-card'}
      data-workflow-slug={item.slug}
      data-selected={selectedSlug === item.slug ? 'true' : undefined}>
      <div className="wf-card-head">
        <div className="wf-card-head-copy">
          <h3>{item.title}</h3>
          <span className="wf-card-scenario">{item.scenario}</span>
        </div>
        <StatusDot tone={item.status === 'live' ? 'success' : 'neutral'} label={item.badgeLabel} />
      </div>
      <p className="wf-card-summary" title={item.summary}>{item.summary}</p>
      {item.unitPrice !== undefined && item.unitPrice !== null ? (
        <p className="wf-card-credits ds1-num">
          {formatWorkflowCardCredits(item)}
          {item.trialAvailable === true ? ' · 首次免费试用' : ''}
        </p>
      ) : null}
      {item.signup?.registered === true ? (
        <p className="wf-card-scenario" data-signup-state={item.signup.syncState}>
          {item.signup.receiptText}
        </p>
      ) : null}
      <div className="wf-card-foot">
        <button
          type="button"
          className="text-button wf-card-secondary"
          aria-label={`查看「${item.title}」工作流详情`}
          onClick={() => setSelectedSlug(item.slug)}>
          {item.status === 'live' ? '示例试跑（免授权）' : '查看详情'}
        </button>
        {item.status === 'live'
          ? <button type="button" className="primary-button" onClick={() => activateWorkflow(item)}>使用</button>
          : item.signup?.registered === true
            ? (
              <button
                type="button"
                className="wf-disabled-cta ds1-solid-disabled"
                disabled
                data-signup-state={item.signup.syncState}
                title={item.signup.receiptText}
              >
                已登记需求
              </button>
            )
            : item.signupEligible === true
              ? (
                <button
                  type="button"
                  className="sg-button wf-signup-cta"
                  disabled={signingUpSlug === item.slug}
                  onClick={() => { void handleSignup(item) }}
                >
                  {signingUpSlug === item.slug ? '登记中…' : '登记需求'}
                </button>
              )
              : (
                <button
                  type="button"
                  className="wf-disabled-cta ds1-solid-disabled"
                  disabled
                  title="该工作流筹备中，开放后即可启用"
                >
                  登记需求
                </button>
              )}
      </div>
    </article>
  )

  return (
    <section className="workflows-pane" aria-label="工作流" data-zone0-inline="false">
      {unavailableReason !== undefined ? (
        <>
          <PageHeader
            title="工作流"
            showZone0={false}
            subtitle="结果确定、可报价验收的标准交付流程；运行中的实例可在「进行中」追踪"
            secondaryActions={
              <>
                <button
                  type="button"
                  className="text-button"
                  disabled={onRefresh === undefined || refreshing}
                  onClick={handleRetryCatalog}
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
        </>
      ) : (
        <header className="wf-atelier-header" data-wf-topbar-layers="2">
          <div className="wf-topbar-layer1">
            <div className="wf-topbar-title">
              <h1>工作流</h1>
              <InfoPopover
                label="查看工作流规则说明"
                content="结果确定、可报价验收的标准交付流程；运行中的实例可在「进行中」追踪。“已启用 / 已保存”不等于“运行已验证”，仅在各自详情中执行验证与授权。"
              />
            </div>
            <div className="wf-topbar-actions">
              <label className="wf-search-s3">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  aria-label="搜索工作流"
                  placeholder="搜索工作流"
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                />
              </label>
              <button
                type="button"
                className="wf-billing-switcher ds1-num"
                aria-label="切换计费账户"
                title="打开账户与计费设置"
                onClick={() => onOpenAccountSettings?.()}
              >
                {formatBillingSwitcherLabel(activeBillingAccounts)}
              </button>
              <span className="wf-ready-pill">
                <StatusDot tone="success" label="已就绪" />
              </span>
              <button
                type="button"
                className="icon-button wf-refresh-icon"
                aria-label="刷新"
                title="刷新工作流目录"
                disabled={refreshing}
                onClick={handleRetryCatalog}
              >
                <Icon name="refresh" size={14} />
              </button>
            </div>
          </div>
          <div className="wf-topbar-layer2">
            <div className="sg-segmented wf-sliding-pill" role="group" aria-label="工作流视图切换">
              <button
                type="button"
                aria-pressed={viewFilter === 'all' && !liveOnly}
                className={viewFilter === 'all' && !liveOnly ? 'sg-segmented-item is-active' : 'sg-segmented-item'}
                onClick={() => { setViewFilter('all'); setLiveOnly(false) }}
              >
                全部
              </button>
              <button
                type="button"
                aria-pressed={liveOnly}
                data-testid="wf-live-only-toggle"
                className={liveOnly ? 'sg-segmented-item is-active' : 'sg-segmented-item'}
                onClick={() => setLiveOnly((prev) => !prev)}
              >
                仅看可试跑
              </button>
              <button
                type="button"
                aria-pressed={viewFilter === 'used'}
                className={viewFilter === 'used' ? 'sg-segmented-item is-active' : 'sg-segmented-item'}
                onClick={() => setViewFilter('used')}
              >
                用过的
              </button>
              <button
                type="button"
                aria-pressed={viewFilter === 'scheduled'}
                className={viewFilter === 'scheduled' ? 'sg-segmented-item is-active' : 'sg-segmented-item'}
                onClick={() => setViewFilter('scheduled')}
              >
                定期运行
              </button>
              {onOpenMarket === undefined ? null : (
                <button
                  type="button"
                  className="sg-segmented-item"
                  aria-label="前往市场"
                  onClick={() => onOpenMarket()}
                >
                  市场
                </button>
              )}
            </div>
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
          </div>
        </header>
      )}

      {activeBillingAccounts?.fallbackNotice != null && !fallbackDismissed ? (
        <WorkflowsFallbackBanner
          notice={activeBillingAccounts.fallbackNotice}
          onOpenAccountSettings={() => onOpenAccountSettings?.()}
          onDismiss={handleDismissFallback}
        />
      ) : null}
      {showStaleBanner ? (
        <WorkflowsRefreshFailedBanner onRetry={handleRetryCatalog} />
      ) : null}
      {signupNotice !== null ? (
        <div className="ds1-banner" data-tone={signupNotice.tone === 'warning' ? 'warning' : undefined} role="status" data-testid="wf-signup-banner">
          <span className="ds1-banner-copy">{signupNotice.text}</span>
        </div>
      ) : null}

      {showReadFailedPanel ? (
        <WorkflowsReadFailedPanel
          onRetry={handleRetryCatalog}
          onCreateFreeTask={() => (onCreateFreeTask ?? onOpenInProgress)?.()}
        />
      ) : storeResilience?.mode === 'workflows_access_denied' ? (
        <WorkflowsAccessDeniedPanel
          subVariant={storeResilience.subVariant}
          onApplyBeta={() => onOpenExternal?.('https://sagegogo.com/store/#apply')}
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
          {scenarioFilter !== 'all' ? (
            <div className="wf-secondary-filters">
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
            </div>
          ) : null}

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
              : <>
                {liveFilteredItems.length > 0 ? (
                  <div className="wf-card-grid" data-section="live">
                    {liveFilteredItems.map(renderWorkflowCard)}
                  </div>
                ) : null}
                {upcomingFilteredItems.length > 0 ? (
                  <section
                    className="wf-roadmap-section"
                    aria-labelledby="wf-roadmap-toggle"
                    data-section="roadmap"
                    style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <button
                      id="wf-roadmap-toggle"
                      type="button"
                      className="text-button"
                      aria-expanded={roadmapExpanded}
                      aria-controls="wf-roadmap-grid"
                      style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => setRoadmapExpanded((prev) => !prev)}>
                      <Icon name={roadmapExpanded ? 'chevron-up' : 'down'} size={14} />
                      <span>筹备中路线图</span>
                      <span className="wf-tab-count">{String(upcomingFilteredItems.length)}</span>
                    </button>
                    <div id="wf-roadmap-grid" hidden={!roadmapExpanded}>
                      <div className="wf-card-grid">
                        {upcomingFilteredItems.map(renderWorkflowCard)}
                      </div>
                    </div>
                  </section>
                ) : null}
              </>}

          <WorkflowDetailDrawer
            item={selectedItem}
            onClose={() => setSelectedSlug(null)}
            onUse={activateWorkflow}
            onSignup={(target) => { void handleSignup(target) }}
            signingUp={selectedItem !== null && signingUpSlug === selectedItem.slug}
            signupNotice={selectedItem !== null && signupNotice?.slug === selectedItem.slug && signupNotice.tone === 'warning'
              ? signupNotice.text
              : null}
            {...(onOpenExternal === undefined ? {} : { onOpenDocs: onOpenExternal })}
          />
        </>}

      <div ref={storeSectionRef} tabIndex={-1}>
        <StoreWorkflowSection
          {...(activeStoreWorkflowSlug === null ? {} : { activeWorkflowSlug: activeStoreWorkflowSlug })}
          runnableWorkflows={runnableWorkflowOptions}
          onSelectWorkflow={(slug) => setActiveStoreWorkflowSlug(slug)}
          {...(activeBillingAccounts !== undefined ? { billingAccounts: activeBillingAccounts } : {})}
          onBillingAccountChanged={(projection) => setActiveBillingAccounts(projection)}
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
