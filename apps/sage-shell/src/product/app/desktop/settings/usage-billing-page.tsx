import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { BillingEstimateSection } from './billing-estimate-section.js'
import {
  dismissDesktopBillingFallback,
  fetchDesktopBillingAccounts,
  fetchDesktopCloudBilling,
  openDesktopCloudWebsite,
  selectDesktopBillingAccount,
  type DesktopCloudBillingSnapshot,
  type DesktopLocalTokenLimits,
  type DesktopReadoutDomainStores,
  type DesktopUsage,
  type DesktopUsageTokens,
  type UsageLedgerSnapshotDTO,
} from '../client/client.js'
import { UsageLedgerRefundsPage, useUsageLedgerSubView } from './usage-ledger-refunds-page.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { Page } from '../desktop-home-content.js'
import { ParameterField } from '../composer/parameter-field.js'
import type { DesktopAgentPresetMetrics, DesktopRouteMetrics } from './route-metrics-parsers.js'
import type { SettingsController, SettingsControllerSnapshot } from './settings-controller.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { PageHeader } from '../ui/page-header.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { dispatchCloudAuthInvalidated, isAuthInvalidationCode, resolveProjectionAuthInvalidationCode } from './cloud-account-section.js'
import { decideUsageAlert, usageAlertSentence } from './usage-alert.js'
import { UsageCompactStatus } from './usage-compact-status.js'
import { TopupConfirmModal } from './topup-confirm-modal.js'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import {
  BillingAccountSelector,
  BillingAccountStatusView,
  BillingActionNoticeBanner,
  BillingFallbackNoticeBanner,
  BillingRateLimitBanner,
  BillingSyncOfflineBanner,
  CloudLedgerKpiCard,
  SwitchAccountConfirmModal,
} from './billing-account-modals.js'

function formatCompactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`
  return value.toLocaleString('en-US')
}

function UsageThresholds({ settings, usage }: { readonly settings?: SettingsController, readonly usage: DesktopUsage | undefined }): ReactNode {
  const [snapshot, setSnapshot] = useState<SettingsControllerSnapshot | undefined>(() => settings?.snapshot())
  useEffect(() => {
    if (settings === undefined) return undefined
    const unsubscribe = settings.subscribe(setSnapshot)
    void settings.refresh()
    return unsubscribe
  }, [settings])

  if (settings === undefined) {
    return <p className="workspace-note" role="status">告警线暂时不能在这里设置。</p>
  }
  if (snapshot === undefined) return <p className="workspace-note" role="status">还没有读到告警线。</p>
  if (snapshot.read.kind === 'unavailable') {
    return <p className="workspace-note" role="status">
      {'告警线暂时读不出来，这不代表没有告警。'}
    </p>
  }

  const save = settings.saveUsageThresholds
  const stored = snapshot.read.value.usage
  const activeContextPct: 75 | 90 = stored.contextWarningPercent ?? 75
  const busy = snapshot.saving
  const note = snapshot.lastSave === 'saved'
    ? '已保存到本机。'
    : snapshot.lastSave === 'refused'
      ? '保存未完成：本机未确认，仍显示上次保存的值。'
      : undefined
  return <>
    <ParameterField label="套餐额度告警阈值" value={stored.planRemainingPercent} min={0} max={100}
      step={1} snap="integer" unit="%" defaultValue={0} disabled={busy || save === undefined}
      onChange={(next) => { void settings.saveUsageThresholds?.({ planRemainingPercent: next }) }}
      {...(note === undefined ? {} : { note })} />
    <ParameterField label="资源包告警阈值" value={stored.resourcesRemainingPercent} min={0} max={100}
      step={1} snap="integer" unit="%" defaultValue={0} disabled={busy || save === undefined}
      onChange={(next) => { void settings.saveUsageThresholds?.({ resourcesRemainingPercent: next }) }} />
    <div className="sg-facet-row" role="group" aria-label="默认上下文预警阈值">
      <span className="page-note">默认上下文预警水位</span>
      {([75, 90] as const).map((pct) => (
        <button key={pct} type="button" className="sg-facet-chip"
          aria-label={`默认上下文预警阈值 ${String(pct)}%`}
          aria-pressed={activeContextPct === pct}
          disabled={busy || save === undefined}
          onClick={() => { void settings.saveUsageThresholds?.({ contextWarningPercent: pct }) }}>
          {`${String(pct)} 档`}
        </button>
      ))}
    </div>
    <p className="workspace-note" role="status">
      {save === undefined
        ? '当前仅查看阈值。'
        : '留空不告警，不同于设为 0。'}
    </p>
    <UsageAlertVerdict usage={usage} thresholds={{
      state: 'read',
      planRemainingPercent: stored.planRemainingPercent,
      resourcesRemainingPercent: stored.resourcesRemainingPercent,
    }} />
  </>
}

function UsageAlertVerdict({ usage, thresholds }: {
  readonly usage: DesktopUsage | undefined
  readonly thresholds: { readonly state: 'read', readonly planRemainingPercent: number | null, readonly resourcesRemainingPercent: number | null }
}): ReactNode {
  if (thresholds.planRemainingPercent === null && thresholds.resourcesRemainingPercent === null) {
    return <p className="workspace-note" role="status">还没有设置告警线，因此不会提示。</p>
  }
  if (usage === undefined) return <p className="workspace-note" role="status">还没有读到用量，读到后才会判断是否告警。</p>

  const decision = decideUsageAlert({ usage, thresholds })
  if (decision.state === 'alerting') {
    return <div className="usage-alert" role="alert" aria-label="额度告警">
      {decision.alerts.map((alert) => <p key={alert.quota} className="usage-alert-line">{usageAlertSentence(alert)}</p>)}
    </div>
  }
  if (decision.state === 'unknown') {
    return <p className="workspace-note" role="status">
      {'告警线已设置，但用量暂时读不出来，这不代表额度充足。'}
    </p>
  }
  return <p className="workspace-note" role="status">当前剩余比例高于告警线，没有告警。</p>
}

function percentOf(quota: { readonly remaining: number, readonly total: number }): number | null {
  if (quota.total <= 0) return null
  return Math.max(0, Math.min(100, Math.round((quota.remaining / quota.total) * 100)))
}

function parsePositiveLimitInput(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (!/^[1-9]\d*$/u.test(trimmed)) return 'invalid'
  const num = Number(trimmed)
  return Number.isSafeInteger(num) && num >= 1 ? num : 'invalid'
}

function RouteConsumptionSparkline({ routeMetrics }: { readonly routeMetrics?: DesktopRouteMetrics | null }): ReactNode {
  const bars = (routeMetrics?.routes ?? [])
    .map((entry) => ({
      route: entry.route,
      label: entry.route.split('/').at(-1) ?? entry.route,
      total: entry.inputTokens + entry.outputTokens + entry.cacheReadTokens,
      turns: entry.turns,
    }))
    .sort((left, right) => right.total - left.total)
    .slice(0, 6)
  const totalTurns = (routeMetrics?.routes ?? []).reduce((sum, entry) => sum + entry.turns, 0)
  const maxVal = Math.max(1, ...bars.map((entry) => entry.total))
  return <section className="usage-kpi-card" aria-label="分模型消耗分布">
    <h2>分模型消耗分布</h2>
    {bars.length === 0
      ? <>
        <p className="usage-kpi-value"><strong>—</strong><span>暂无分模型记录</span></p>
        <p className="usage-kpi-sub">发起对话后按模型汇总消耗柱图。</p>
      </>
      : <>
        <svg className="usage-sparkline" viewBox="0 0 240 64" role="img" aria-label={`共 ${String(bars.length)} 个模型，${String(totalTurns)} 轮对话`}>
          {bars.map((bar, index) => {
            const slot = 240 / Math.max(bars.length, 3)
            const width = Math.min(28, Math.max(14, slot - 12))
            const x = Math.round(index * slot + (slot - width) / 2)
            const h = Math.max(6, Math.round((bar.total / maxVal) * 42))
            const y = 46 - h
            return <g key={bar.route}>
              <title>{`${bar.route} · ${String(bar.turns)} 轮 · ${formatCompactCount(bar.total)} token`}</title>
              <rect className="usage-sparkline-track" x={x} y={4} width={width} height={42} rx={3} />
              <rect className="usage-sparkline-bar" x={x} y={y} width={width} height={h} rx={3} />
              <text className="usage-sparkline-label" x={x + width / 2} y={60} textAnchor="middle">
                {bar.label.slice(0, 8)}
              </text>
            </g>
          })}
        </svg>
        <p className="usage-kpi-sub">{`已统计 ${String(totalTurns)} 轮 · ${String(bars.length)} 个活跃模型`}</p>
      </>}
  </section>
}

function LocalTokenLimitsCard({ localTokenLimits, settings, onRefreshState }: {
  readonly localTokenLimits?: DesktopLocalTokenLimits
  readonly settings?: SettingsController
  readonly onRefreshState?: () => void
}): ReactNode {
  const copy = useDesktopCopy().localTokenLimits
  const [dailyInput, setDailyInput] = useState(() => localTokenLimits?.dailyTokenLimit == null ? '' : String(localTokenLimits.dailyTokenLimit))
  const [sessionInput, setSessionInput] = useState(() => localTokenLimits?.sessionTokenLimit == null ? '' : String(localTokenLimits.sessionTokenLimit))
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setDailyInput(localTokenLimits?.dailyTokenLimit == null ? '' : String(localTokenLimits.dailyTokenLimit))
    setSessionInput(localTokenLimits?.sessionTokenLimit == null ? '' : String(localTokenLimits.sessionTokenLimit))
  }, [localTokenLimits?.dailyTokenLimit, localTokenLimits?.sessionTokenLimit])

  const saveLimits = async (): Promise<void> => {
    if (localTokenLimits === undefined) { setNote(copy.pendingNote); return }
    if (settings?.saveLocalTokenLimits === undefined) { setNote('当前页面仅支持查看上限，修改不会保存。'); return }
    const daily = parsePositiveLimitInput(dailyInput)
    const session = parsePositiveLimitInput(sessionInput)
    if (daily === 'invalid' || session === 'invalid') { setNote('请输入大于 0 的整数，或留空。'); return }
    setSaving(true)
    setNote(null)
    try {
      const res = await settings.saveLocalTokenLimits({ dailyTokenLimit: daily, sessionTokenLimit: session })
      setNote(res.outcome === 'saved' ? '已保存到本机。' : '保存未完成：本机未确认，仍显示上次保存的值。')
      if (res.outcome === 'saved') onRefreshState?.()
    } finally {
      setSaving(false)
    }
  }

  return <section className="usage-section-card" aria-label={copy.cardTitle} data-local-token-limits="true">
    <div className="usage-section-head">
      <h2>{copy.cardTitle}</h2>
    </div>
    <div className="usage-limit-form">
      <label className="usage-limit-field">
        <span>{copy.dailyLabel}</span>
        <input type="text" inputMode="numeric" aria-label={copy.dailyLabel} placeholder="未设置" value={dailyInput}
          disabled={saving || localTokenLimits === undefined} onChange={(e) => setDailyInput(e.target.value)} />
      </label>
      <label className="usage-limit-field">
        <span>{copy.sessionLabel}</span>
        <input type="text" inputMode="numeric" aria-label={copy.sessionLabel} placeholder="未设置" value={sessionInput}
          disabled={saving || localTokenLimits === undefined} onChange={(e) => setSessionInput(e.target.value)} />
      </label>
      <button type="button" className="primary-button" disabled={saving || localTokenLimits === undefined || settings?.saveLocalTokenLimits === undefined}
        onClick={() => { void saveLimits() }}>保存上限</button>
    </div>
    {localTokenLimits === undefined
      ? <p className="workspace-note" role="status">{copy.pendingNote}</p>
      : localTokenLimits.state === 'unavailable'
        ? <p className="workspace-note" role="status" data-reason={localTokenLimits.reason}>{copy.unavailableNote}</p>
        : <p className="workspace-note" role="status" data-limit-status={localTokenLimits.status}>
            {`今日已用 ${String(localTokenLimits.dailyTokens)} token${localTokenLimits.sessionTokens === null ? '' : ` · 当前任务已用 ${String(localTokenLimits.sessionTokens)} token`}。${localTokenLimits.status === 'unset' ? copy.unsetNote : localTokenLimits.status === 'exceeded' ? copy.bannerDailyExceeded : '当前未超出上限。'}`}
          </p>}
    {note === null ? null : <p className="workspace-note" role="status">{note}</p>}
  </section>
}

const DOMAIN_STORE_LABELS: Readonly<Record<keyof DesktopReadoutDomainStores, string>> = {
  briefs: '简报记录',
  specs: '规格文档',
  outcomes: '交付成果',
  goals: '业务目标',
  schedules: '计划调度',
  flowRuns: '编排运行',
  reviews: '评审报告',
  dreams: '记忆归档',
  auditEvents: '审计事件',
  metricsIndicators: '经营指标',
}

function expertLabelForPreset(presetId: string): string {
  const lower = presetId.toLowerCase()
  if (lower === 'standard') return 'Sage 助手（默认）'
  const match = EXPERT_REGISTRY.experts.find((e) => e.id.toLowerCase() === lower || EXPERT_PRESET_BUNDLES[e.id]?.presetId?.toLowerCase() === lower)
  return match === undefined ? presetId : `${match.alias} · ${match.title}`
}

export function UsageBillingPage({ usage, tokens, localTokenLimits, routeMetrics, agentPresetMetrics, domainStores, contextUsage, onRefreshState, settings, billingAccounts, cloudBilling, cloudSyncEnabled = true, onRelogin, initialSubView = 'overview', usageLedger }: {
  readonly usage: DesktopUsage | undefined
  readonly tokens?: DesktopUsageTokens
  readonly localTokenLimits?: DesktopLocalTokenLimits
  readonly routeMetrics?: DesktopRouteMetrics | null
  readonly agentPresetMetrics?: DesktopAgentPresetMetrics | null
  readonly domainStores?: DesktopReadoutDomainStores | null
  readonly contextUsage?: { readonly pressureTokens: number | null; readonly contextWindow: number | null; readonly systemTokens?: number | null; readonly toolsTokens?: number | null; readonly messageTokens?: number | null } | null
  readonly onRefreshState?: () => void
  readonly navigate?: (page: Page) => void
  readonly settings?: SettingsController
  readonly billingAccounts?: BillingAccountProjection | null
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly cloudSyncEnabled?: boolean
  readonly onRelogin?: () => void
  readonly initialSubView?: 'overview' | 'ledger'
  readonly usageLedger?: UsageLedgerSnapshotDTO | null
}): ReactNode {
  const copy = useDesktopCopy()
  const ledger = useUsageLedgerSubView({
    initialSubView,
    cloudSyncEnabled,
    ...(usageLedger === undefined ? {} : { usageLedger }),
  })
  const [topupOpen, setTopupOpen] = useState(false)
  const [liveProjection, setLiveProjection] = useState<BillingAccountProjection | null>(null)
  const [cachedBilling, setCachedBilling] = useState<DesktopCloudBillingSnapshot | null>(() => cloudBilling ?? null)
  const cachedBillingRef = useRef<DesktopCloudBillingSnapshot | null>(cloudBilling ?? null)
  const billingAccountsRef = useRef<BillingAccountProjection | null | undefined>(billingAccounts)
  billingAccountsRef.current = billingAccounts
  const [rateLimitNotice, setRateLimitNotice] = useState<{ readonly code: string; readonly retryAfterSeconds: number | null } | null>(null)
  const [actionNotice, setActionNotice] = useState<{ readonly text: string; readonly reason?: string; readonly tone: 'warning' | 'info' } | null>(null)
  const [pendingSwitchId, setPendingSwitchId] = useState<string | null>(() => (
    billingAccounts?.initialModal === 'switch-confirm' ? (billingAccounts.pendingSwitchAccountId ?? null) : null
  ))
  const [switchingBusy, setSwitchingBusy] = useState(false)
  const [switchError, setSwitchError] = useState<{ readonly text: string; readonly reason: string } | null>(null)
  const [dismissingFallback, setDismissingFallback] = useState(false)
  const [fallbackCleared, setFallbackCleared] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    if (cloudBilling !== undefined && cloudBilling !== null) {
      cachedBillingRef.current = cloudBilling
      setCachedBilling(cloudBilling)
    }
  }, [cloudBilling])

  useEffect(() => {
    setPendingSwitchId(billingAccounts?.initialModal === 'switch-confirm' ? (billingAccounts.pendingSwitchAccountId ?? null) : null)
    if (billingAccounts?.fallbackNotice != null) setFallbackCleared(false)
  }, [billingAccounts?.initialModal, billingAccounts?.pendingSwitchAccountId, billingAccounts?.fallbackNotice])

  const loadCloudLedger = useCallback(async (signal?: AbortSignal, expectedAccountId?: string | null) => {
    const [accountsOutcome, billingOutcome] = await Promise.all([
      fetchDesktopBillingAccounts(signal),
      fetchDesktopCloudBilling(signal),
    ])
    if (signal?.aborted) return

    let nextRateLimit: { readonly code: string; readonly retryAfterSeconds: number | null } | null = null
    const acctInvalid = accountsOutcome.kind === 'refused' && isAuthInvalidationCode(accountsOutcome.code)
      ? accountsOutcome.code
      : accountsOutcome.kind === 'read' ? resolveProjectionAuthInvalidationCode(accountsOutcome.projection) : null
    const billInvalid = billingOutcome.kind === 'refused' && isAuthInvalidationCode(billingOutcome.code) ? billingOutcome.code : null
    const inv = acctInvalid === 'desktop-token-revoked' || billInvalid === 'desktop-token-revoked' ? 'desktop-token-revoked' : (acctInvalid ?? billInvalid)
    if (inv !== null) dispatchCloudAuthInvalidated(inv)
    if (accountsOutcome.kind === 'refused' && inv === 'desktop-token-revoked') {
      setLiveProjection((prev) => ({
        ...(prev ?? billingAccountsRef.current ?? { accounts: [], activeBillingAccountId: null, initialAccountConfirmed: false, accountState: 'none_available', needsInitialSelection: false, fallbackNotice: null }),
        syncState: 'auth_error',
        syncErrorKind: 'desktop-token-revoked',
      }))
    }

    if (accountsOutcome.kind === 'read') {
      setLiveProjection(accountsOutcome.projection)
      if (accountsOutcome.projection.fallbackNotice !== null) setFallbackCleared(false)
      if (accountsOutcome.rateLimited) {
        nextRateLimit = { code: 'PROVISIONING_RATE_LIMITED', retryAfterSeconds: accountsOutcome.retryAfterSeconds }
      }
    } else if (accountsOutcome.kind === 'rate-limited') {
      if (accountsOutcome.cachedProjection !== null) setLiveProjection(accountsOutcome.cachedProjection)
      nextRateLimit = { code: accountsOutcome.code, retryAfterSeconds: accountsOutcome.retryAfterSeconds }
    }

    if (billingOutcome.kind === 'read') {
      cachedBillingRef.current = billingOutcome.snapshot
      setCachedBilling(billingOutcome.snapshot)
    } else if (billingOutcome.kind === 'rate-limited') {
      nextRateLimit = { code: billingOutcome.code, retryAfterSeconds: billingOutcome.retryAfterSeconds }
      if (billingOutcome.cachedSnapshot !== null) {
        cachedBillingRef.current = billingOutcome.cachedSnapshot
        setCachedBilling(billingOutcome.cachedSnapshot)
      } else if (
        expectedAccountId !== undefined
        && expectedAccountId !== null
        && cachedBillingRef.current !== null
        && cachedBillingRef.current.accountId !== expectedAccountId
      ) {
        cachedBillingRef.current = null
        setCachedBilling(null)
      }
    }

    setRateLimitNotice(nextRateLimit)
  }, [])

  useEffect(() => {
    if (!cloudSyncEnabled) return
    const controller = new AbortController()
    void loadCloudLedger(controller.signal)
    return () => { controller.abort() }
  }, [cloudSyncEnabled, loadCloudLedger, reloadTick])

  const baseProjection: BillingAccountProjection | null = liveProjection ?? billingAccounts ?? null
  const effectiveProjection: BillingAccountProjection | null = baseProjection === null
    ? null
    : {
        ...baseProjection,
        ...(billingAccounts?.initialModal !== undefined && liveProjection !== null && baseProjection.initialModal === 'none'
          ? { initialModal: billingAccounts.initialModal }
          : {}),
        ...(fallbackCleared ? { fallbackNotice: null } : {}),
        accounts: baseProjection.accounts.map((entry) => {
          if (cachedBilling !== null && cachedBilling.accountId === entry.accountId) {
            const parsedAvail = Number(cachedBilling.credits.available)
            if (Number.isFinite(parsedAvail)) {
              return { ...entry, availableCredits: parsedAvail }
            }
          }
          return entry
        }),
      }

  const activeAcctId = effectiveProjection?.activeBillingAccountId ?? cachedBilling?.accountId ?? null
  const syncOffline = effectiveProjection?.syncState === 'failed' && rateLimitNotice === null
  const statusBlocksKpi = effectiveProjection !== null && (
    effectiveProjection.syncState === 'auth_error'
    || effectiveProjection.accountState === 'none_available'
    || effectiveProjection.accountState === 'unavailable'
    || effectiveProjection.accountState === 'unselected'
  )

  const openWebsiteBilling = async (): Promise<void> => {
    setActionNotice(null)
    const outcome = await openDesktopCloudWebsite('billing-credits')
    if (outcome.ok) {
      setActionNotice({ text: '已请求在默认浏览器打开官网计费页面。', tone: 'info' })
      return
    }
    setActionNotice({
      text: explainRefusal('官网计费页面未能打开', outcome.code),
      reason: outcome.code,
      tone: 'warning',
    })
  }

  const commitAccountSelection = async (nextAccountId: string): Promise<void> => {
    if (switchingBusy) return
    setSwitchingBusy(true)
    setSwitchError(null)
    setActionNotice(null)
    try {
      const outcome = await selectDesktopBillingAccount({ accountId: nextAccountId, confirmInitial: true })
      if (!outcome.ok) {
        const text = explainRefusal('切换计费账户未完成', outcome.code)
        setSwitchError({ text, reason: outcome.code })
        setActionNotice({ text, reason: outcome.code, tone: 'warning' })
        return
      }
      if (outcome.projection !== null) setLiveProjection(outcome.projection)
      if (cachedBillingRef.current !== null && cachedBillingRef.current.accountId !== nextAccountId) {
        cachedBillingRef.current = null
        setCachedBilling(null)
      }
      setPendingSwitchId(null)
      await loadCloudLedger(undefined, nextAccountId)
      onRefreshState?.()
    } finally {
      setSwitchingBusy(false)
    }
  }

  const switchToPersonal = (): void => {
    const personal = effectiveProjection?.accounts.find((a) => a.kind === 'personal' && a.status === 'active')
    if (personal !== undefined) void commitAccountSelection(personal.accountId)
  }

  const dismissFallback = async (): Promise<void> => {
    if (dismissingFallback) return
    setDismissingFallback(true)
    setActionNotice(null)
    try {
      const outcome = await dismissDesktopBillingFallback()
      if (!outcome.ok) {
        setActionNotice({
          text: explainRefusal('回退提示未能确认清除', outcome.code),
          reason: outcome.code,
          tone: 'warning',
        })
        return
      }
      setFallbackCleared(true)
      if (outcome.projection !== null) setLiveProjection(outcome.projection)
      onRefreshState?.()
    } finally {
      setDismissingFallback(false)
    }
  }

  const retryCloudSync = (): void => {
    setReloadTick((n) => n + 1)
    onRefreshState?.()
  }

  const currentAcct = effectiveProjection?.accounts.find((a) => a.accountId === activeAcctId) ?? null
  const targetAcct = pendingSwitchId === null
    ? null
    : effectiveProjection?.accounts.find((a) => a.accountId === pendingSwitchId) ?? null

  const activeLedgerBilling = cachedBilling !== null && (activeAcctId === null || cachedBilling.accountId === activeAcctId)
    ? cachedBilling
    : null
  const showCloudLedgerCard = activeLedgerBilling !== null || rateLimitNotice !== null || (effectiveProjection !== null && !statusBlocksKpi)
  const ledgerSyncedAt = activeLedgerBilling?.syncedAt ?? effectiveProjection?.lastSyncedAt ?? null
  const [settingsSnap, setSettingsSnap] = useState<SettingsControllerSnapshot | undefined>(() => settings?.snapshot())
  useEffect(() => {
    if (settings === undefined) return undefined
    setSettingsSnap(settings.snapshot())
    return settings.subscribe(setSettingsSnap)
  }, [settings])
  const warningPct: 75 | 90 = settingsSnap?.read.kind === 'read'
    ? (settingsSnap.read.value.usage.contextWarningPercent ?? 75)
    : 75
  const planPct = usage !== undefined && usage.state === 'read' ? percentOf(usage.plan) : null
  const resourcePct = usage !== undefined && usage.state === 'read' ? percentOf(usage.resources) : null
  const contextRatio = tokens !== undefined && tokens.state === 'read' && tokens.pressureTokens !== null && tokens.contextWindow !== null && tokens.contextWindow > 0
    ? Math.max(2, Math.min(100, Math.round((tokens.pressureTokens / tokens.contextWindow) * 100)))
    : null
  const localDailyPct = localTokenLimits !== undefined && localTokenLimits.state === 'read' && localTokenLimits.dailyTokenLimit !== null && localTokenLimits.dailyTokenLimit > 0
    ? Math.max(2, Math.min(100, Math.round((localTokenLimits.dailyTokens / localTokenLimits.dailyTokenLimit) * 100)))
    : null
  const routeRows = routeMetrics?.routes ?? []
  const presetRows = agentPresetMetrics?.presets ?? []
  const sysTok = contextUsage?.systemTokens ?? null
  const toolTok = contextUsage?.toolsTokens ?? null
  const msgTok = contextUsage?.messageTokens ?? null
  const hasCtxBreakdown = sysTok !== null || toolTok !== null || msgTok !== null
  const ctxSum = (sysTok ?? 0) + (toolTok ?? 0) + (msgTok ?? 0)

  if (ledger.subView === 'ledger') {
    return (
      <UsageLedgerRefundsPage
        snapshot={ledger.snapshot}
        loading={ledger.loading}
        loadingMore={ledger.loadingMore}
        hasMore={ledger.nextOffset !== null}
        unavailableNote={ledger.error}
        onBack={() => ledger.setSubView('overview')}
        onRefresh={() => ledger.refresh()}
        onLoadMore={() => ledger.loadMore()}
      />
    )
  }

  return <section
    className="welcome-content partition-page usage-page"
    aria-label={copy.settings.usageTitle}
    style={{ gap: '12px', paddingTop: '16px', paddingBottom: '48px' }}
  >
    <PageHeader
      title={copy.settings.usageTitle}
      subtitle={copy.settings.usageSubtitle}
      secondaryActions={
        <div className="sg-row-actions">
          <button type="button" className="text-button" data-testid="a13-open-ledger" onClick={() => ledger.setSubView('ledger')}>
            查看用量详情 →
          </button>
          <button
            type="button"
            className={`primary-button${syncOffline ? ' ds1-solid-disabled' : ''}`}
            aria-label="前往官网加购额度"
            disabled={syncOffline}
            title={syncOffline ? '余额同步恢复后可加购 credits' : undefined}
            onClick={() => setTopupOpen(true)}
          >
            加购 credits
          </button>
        </div>
      }
    />
    {rateLimitNotice !== null ? (
      <BillingRateLimitBanner
        code={rateLimitNotice.code}
        retryAfterSeconds={rateLimitNotice.retryAfterSeconds}
        hasCachedSnapshot={activeLedgerBilling !== null}
        lastSyncedAt={ledgerSyncedAt}
        onRetry={retryCloudSync}
      />
    ) : null}
    {syncOffline ? <BillingSyncOfflineBanner lastSyncedAt={effectiveProjection?.lastSyncedAt} onRetry={retryCloudSync} /> : null}
    {effectiveProjection?.fallbackNotice != null ? (
      <BillingFallbackNoticeBanner
        notice={effectiveProjection.fallbackNotice}
        busy={dismissingFallback}
        onDismiss={() => { void dismissFallback() }}
      />
    ) : null}
    {actionNotice !== null ? (
      <BillingActionNoticeBanner notice={actionNotice} onClose={() => setActionNotice(null)} />
    ) : null}
    {effectiveProjection !== null && !statusBlocksKpi ? (
      <BillingAccountSelector
        projection={effectiveProjection}
        defaultOpen={effectiveProjection.initialModal === 'switcher'}
        disabled={syncOffline || switchingBusy}
        onRequestSwitch={(targetId) => { setSwitchError(null); setPendingSwitchId(targetId) }}
        onOpenLedger={() => ledger.setSubView('ledger')}
      />
    ) : null}
    {statusBlocksKpi ? (
      <BillingAccountStatusView
        projection={effectiveProjection}
        onSwitchPersonal={switchToPersonal}
        onRefresh={retryCloudSync}
        onOpenWebsite={() => { void openWebsiteBilling() }}
        {...(onRelogin === undefined ? {} : { onRelogin })}
      />
    ) : <>
    {/* T-W1-04 A2 (Stitch A13): the board's one scope sentence. Local ledgers are an estimate —
        the cloud account is the only billing truth, so the page must say so before any number. */}
    <p className="page-note usage-scope-note">本地参考估算 · 实际扣费以云端账户为准</p>
    {showCloudLedgerCard ? (
      <CloudLedgerKpiCard
        billing={activeLedgerBilling}
        account={currentAcct}
        rateLimited={rateLimitNotice !== null}
        syncOffline={syncOffline}
        fallbackSyncedAt={effectiveProjection?.lastSyncedAt}
        onOpenLedger={() => ledger.setSubView('ledger')}
      />
    ) : null}
    <div className={`usage-kpi-grid${showCloudLedgerCard ? ' is-2' : ''}`}>
      {showCloudLedgerCard
        ? null
        : usage !== undefined && usage.state === 'read'
          ? <section className="usage-kpi-card" aria-label="本期额度">
            <h2>本期剩余额度</h2>
            <p className="usage-kpi-value">
              <strong>{String(usage.plan.remaining)}</strong>
              <span>{`/ ${String(usage.plan.total)} 套餐`}</span>
            </p>
            {planPct === null ? null : <div className="usage-bar is-slim" role="img" aria-label={`套餐剩余 ${String(planPct)}%`}><span style={{ width: `${String(planPct)}%` }} /></div>}
            <p className="usage-kpi-sub">{`资源包 ${String(usage.resources.remaining)} / ${String(usage.resources.total)}${resourcePct === null ? '' : ` · 更新 ${usage.readAt}`}`}</p>
          </section>
          : <section className="usage-kpi-card" aria-label="今日用量">
            <h2>今日用量</h2>
            <p className="usage-kpi-value">
              <strong>{localTokenLimits?.state === 'read' ? formatCompactCount(localTokenLimits.dailyTokens) : '—'}</strong>
              <span>{localTokenLimits?.state === 'read' && localTokenLimits.dailyTokenLimit !== null ? `/ ${formatCompactCount(localTokenLimits.dailyTokenLimit)}` : '今日累计'}</span>
            </p>
            {localDailyPct === null ? null : <div className="usage-bar is-slim" role="img" aria-label="今日用量进度"><span style={{ width: `${String(localDailyPct)}%` }} /></div>}
            <p className="usage-kpi-sub">{localTokenLimits?.state === 'read' ? '统计来自本机对话记录' : '尚未读取今日用量'}</p>
          </section>}
      <section className="usage-kpi-card" aria-label="本轮对话用量">
        <h2>本轮对话用量</h2>
        {tokens === undefined
          ? <p className="usage-kpi-sub" role="status">还没加载到本轮用量。</p>
          : tokens.state === 'unavailable'
            ? <p className="usage-kpi-sub" role="status" data-reason={tokens.reason}>{'本轮用量没加载出来，请重试。'}</p>
            : <>
              <p className="usage-kpi-value">
                <strong>{tokens.pressureTokens === null ? '—' : String(tokens.pressureTokens)}</strong>
                {tokens.contextWindow === null ? null : <span>{`/ ${String(tokens.contextWindow)}（上下文窗口）`}</span>}
              </p>
              {contextRatio === null ? null : <div className="usage-bar is-slim" role="img" aria-label={`当前上下文占用 ${String(contextRatio)}%`}><span style={{ width: `${String(contextRatio)}%` }} /></div>}
              <p className="usage-kpi-sub" role="status">当前对话窗口的实时占用量，不计入套餐扣费。</p>
            </>}
      </section>
      <RouteConsumptionSparkline routeMetrics={routeMetrics ?? null} />
    </div>

    {/* T-W1-04 A4 (Stitch A13): the context watermarks are their own section, exactly as the
        board draws them. Keeping them out of the 本轮对话用量 card is deliberate: that card must
        never carry a percent, or a raw token count reads as a quota share. */}
    {contextRatio === null ? null : (
      <section className="usage-section-card" aria-label="上下文用量预警水位">
        <div className="usage-section-head">
          <h2>上下文用量预警水位</h2>
          <span className="usage-kpi-sub">单会话上下文窗口提醒阈值</span>
        </div>
        <p className="usage-kpi-sub">达到设定水位后将在任务头部展示琥珀色预警，提示压缩摘要或开启新任务</p>
        <div className="usage-watermarks" role="group" aria-label="上下文预警水位">
          <button type="button" className="usage-watermark"
            aria-pressed={warningPct === 75}
            data-triggered={contextRatio >= 75 ? 'true' : undefined}
            disabled={settings?.saveUsageThresholds === undefined}
            onClick={() => { void settings?.saveUsageThresholds?.({ contextWarningPercent: 75 }) }}>75% 预警</button>
          <button type="button" className="usage-watermark"
            aria-pressed={warningPct === 90}
            data-triggered={contextRatio >= 90 ? 'true' : undefined}
            disabled={settings?.saveUsageThresholds === undefined}
            onClick={() => { void settings?.saveUsageThresholds?.({ contextWarningPercent: 90 }) }}>90% 预警</button>
          <span className="usage-watermark-current" data-triggered={contextRatio >= warningPct ? 'true' : undefined} aria-live="polite">
            {`${String(contextRatio)}%`}{contextRatio >= warningPct ? ' · 琥珀预警' : ''}
          </span>
        </div>
      </section>
    )}

    {([
      routeRows.length > 0 ? { aria: '各模型消耗明细', title: '各模型消耗明细', countLabel: `${String(routeRows.length)} 个模型`, col: '模型', rows: routeRows.map((r) => ({ key: r.route, name: r.route, ...r })) } : null,
      presetRows.length > 0 ? { aria: '各专家消耗明细', title: '各专家调用与消耗明细', countLabel: `${String(presetRows.length)} 个专家预设`, col: '专家岗位', rows: presetRows.map((r) => ({ key: r.agentPreset, name: expertLabelForPreset(r.agentPreset), ...r })) } : null,
    ].filter((s): s is NonNullable<typeof s> => s !== null)).map((tbl) => (
      <section key={tbl.aria} className="usage-section-card" aria-label={tbl.aria}>
        <div className="usage-section-head"><h2>{tbl.title}</h2><span className="usage-kpi-sub">{tbl.countLabel}</span></div>
        <table className="usage-table">
          <thead><tr><th scope="col">{tbl.col}</th><th scope="col" className="is-num">轮次</th><th scope="col" className="is-num">输入</th><th scope="col" className="is-num">输出</th><th scope="col" className="is-num">缓存读</th><th scope="col" className="is-num">缓存写</th><th scope="col" className="is-num">失败</th></tr></thead>
          <tbody>{tbl.rows.map((row) => <tr key={row.key}><td>{row.name}</td><td className="is-num">{String(row.turns)}</td><td className="is-num">{formatCompactCount(row.inputTokens)}</td><td className="is-num">{formatCompactCount(row.outputTokens)}</td><td className="is-num">{formatCompactCount(row.cacheReadTokens)}</td><td className="is-num">{formatCompactCount(row.cacheWriteTokens)}</td><td className="is-num">{String(row.failedTurns)}</td></tr>)}</tbody>
        </table>
      </section>
    ))}

    {hasCtxBreakdown && ctxSum > 0
      ? <section className="usage-section-card" aria-label="上下文组成明细">
        <div className="usage-section-head">
          <h2>上下文组成明细</h2>
          <span className="usage-kpi-sub">{`合计 ${formatCompactCount(ctxSum)} tokens`}</span>
        </div>
        <div className="usage-context-bar" role="img" aria-label="系统 工具与消息 token 占比">
          {sysTok !== null && sysTok > 0 ? <span className="usage-context-seg" data-part="system" style={{ width: `${String(Math.max(4, Math.round((sysTok / ctxSum) * 100)))}%` }} title={`系统提示词 ${formatCompactCount(sysTok)}`} /> : null}
          {toolTok !== null && toolTok > 0 ? <span className="usage-context-seg" data-part="tools" style={{ width: `${String(Math.max(4, Math.round((toolTok / ctxSum) * 100)))}%` }} title={`工具声明 ${formatCompactCount(toolTok)}`} /> : null}
          {msgTok !== null && msgTok > 0 ? <span className="usage-context-seg" data-part="messages" style={{ width: `${String(Math.max(4, Math.round((msgTok / ctxSum) * 100)))}%` }} title={`对话内容 ${formatCompactCount(msgTok)}`} /> : null}
        </div>
        <p className="usage-kpi-sub">{[
          sysTok === null ? null : `系统 ${formatCompactCount(sysTok)}`,
          toolTok === null ? null : `工具 ${formatCompactCount(toolTok)}`,
          msgTok === null ? null : `消息 ${formatCompactCount(msgTok)}`,
        ].filter((v): v is string => v !== null).join(' · ')}</p>
      </section>
      : null}

    {domainStores !== undefined && domainStores !== null
      ? <section className="usage-section-card" aria-label="业务数据脉搏">
        <div className="usage-section-head">
          <h2>本机业务台账概览</h2>
          <span className="usage-kpi-sub">本设备实时存储记录数</span>
        </div>
        <dl className="usage-domain-grid">
          {(Object.keys(DOMAIN_STORE_LABELS) as Array<keyof DesktopReadoutDomainStores>).map((key) => (
            <div key={key} className="usage-domain-cell">
              <dt>{DOMAIN_STORE_LABELS[key]}</dt>
              <dd>{String(domainStores[key])}</dd>
            </div>
          ))}
        </dl>
      </section>
      : null}

    <div className="usage-controls-grid">
      <LocalTokenLimitsCard {...(localTokenLimits === undefined ? {} : { localTokenLimits })} {...(settings === undefined ? {} : { settings })} {...(onRefreshState === undefined ? {} : { onRefreshState })} />
      <section className="usage-section-card" aria-label="额度告警阈值">
        <div className="usage-section-head"><h2>额度告警阈值</h2></div>
        <UsageThresholds {...(settings === undefined ? {} : { settings })} usage={usage} />
      </section>
    </div>

    <BillingEstimateSection />
    <UsageCompactStatus usage={usage} />
    </>}
    {topupOpen ? (
      <TopupConfirmModal
        usage={usage}
        cloudBilling={activeLedgerBilling}
        activeAccount={currentAcct}
        onClose={() => setTopupOpen(false)}
      />
    ) : null}
    {targetAcct !== null ? (
      <SwitchAccountConfirmModal
        currentAccount={currentAcct}
        targetAccount={targetAcct}
        busy={switchingBusy}
        errorText={switchError?.text ?? null}
        errorReason={switchError?.reason ?? null}
        onCancel={() => { if (!switchingBusy) { setSwitchError(null); setPendingSwitchId(null) } }}
        onConfirm={(nextId) => { void commitAccountSelection(nextId) }}
      />
    ) : null}
  </section>
}
