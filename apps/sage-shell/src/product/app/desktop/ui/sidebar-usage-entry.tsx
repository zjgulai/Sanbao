import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import {
  fetchDesktopBillingAccounts,
  fetchDesktopCloudBilling,
  formatDesktopCreditDisplay,
  type DesktopCloudBillingSnapshot,
} from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import { BILLING_ROLE_LABEL, BILLING_STATUS_LABEL } from '../settings/billing-account-modals.js'
import { Icon } from './icons.js'
import { useDesktopCopy } from './i18n.js'
import { PortalFloatingLayer } from './portal-layer.js'

/** ADR-0493 D13 (A02): the monitor facts the sidebar renders — steps plus optional real usage. */
export interface DesktopMonitorSummary {
  readonly state: 'read' | 'unavailable' | 'unverified'
  readonly steps?: { readonly state: string; readonly observedRecords: number }
  readonly usage?: {
    readonly uncachedInputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number | null
    readonly cacheWriteTokens: number | null
    readonly at: string
  } | null
  readonly contextUsage?: {
    readonly systemTokens: number
    readonly toolsTokens: number
    readonly messageTokens: number
    readonly at: string
  } | null
  readonly cloudOnline?: boolean
  readonly billingAccounts?: BillingAccountProjection | null
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly onRefreshState?: () => void
}

/** SUI-05 (ADR-0589 D1): compact bottom-sidebar usage entry popover, extracted for sub-720-line budget. */
export function UsageEntry({
  page,
  monitor,
  billingAccounts,
  cloudBilling,
  cloudSyncEnabled,
  onRefreshState,
  onOpenUsage,
}: {
  readonly page?: Page
  readonly monitor?: DesktopMonitorSummary
  readonly billingAccounts?: BillingAccountProjection | null
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly cloudSyncEnabled?: boolean
  readonly onRefreshState?: () => void
  readonly onOpenUsage?: () => void
} = {}): ReactNode {
  const copy = useDesktopCopy()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const seedBilling = cloudBilling ?? monitor?.cloudBilling ?? null
  const [liveProjection, setLiveProjection] = useState<BillingAccountProjection | null>(null)
  const [cachedBilling, setCachedBilling] = useState<DesktopCloudBillingSnapshot | null>(() => seedBilling)
  const cachedBillingRef = useRef<DesktopCloudBillingSnapshot | null>(seedBilling)
  const [rateLimitInfo, setRateLimitInfo] = useState<{ readonly code: string; readonly retryAfterSeconds: number | null } | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const dialogPortal = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); setNote(''); opener.current?.focus() }
  const canSyncCloud = cloudSyncEnabled ?? (monitor === undefined ? true : monitor.cloudOnline === true)

  useEffect(() => {
    const nextSeed = cloudBilling ?? monitor?.cloudBilling ?? null
    if (nextSeed !== null) {
      cachedBillingRef.current = nextSeed
      setCachedBilling(nextSeed)
    }
  }, [cloudBilling, monitor?.cloudBilling])

  const loadCloudUsage = useCallback(async (signal?: AbortSignal) => {
    const [acctRes, billRes] = await Promise.all([
      fetchDesktopBillingAccounts(signal),
      fetchDesktopCloudBilling(signal),
    ])
    if (signal?.aborted) return
    let nextRl: { readonly code: string; readonly retryAfterSeconds: number | null } | null = null
    if (acctRes.kind === 'read') {
      setLiveProjection(acctRes.projection)
      if (acctRes.rateLimited) {
        nextRl = { code: 'PROVISIONING_RATE_LIMITED', retryAfterSeconds: acctRes.retryAfterSeconds }
      }
    } else if (acctRes.kind === 'rate-limited') {
      if (acctRes.cachedProjection !== null) setLiveProjection(acctRes.cachedProjection)
      nextRl = { code: acctRes.code, retryAfterSeconds: acctRes.retryAfterSeconds }
    }
    if (billRes.kind === 'read') {
      cachedBillingRef.current = billRes.snapshot
      setCachedBilling(billRes.snapshot)
    } else if (billRes.kind === 'rate-limited') {
      nextRl = { code: billRes.code, retryAfterSeconds: billRes.retryAfterSeconds }
      if (billRes.cachedSnapshot !== null) {
        cachedBillingRef.current = billRes.cachedSnapshot
        setCachedBilling(billRes.cachedSnapshot)
      }
    }
    setRateLimitInfo(nextRl)
  }, [])

  useEffect(() => {
    if (!open || !canSyncCloud) return
    const controller = new AbortController()
    void loadCloudUsage(controller.signal)
    return () => { controller.abort() }
  }, [open, canSyncCloud, loadCloudUsage, reloadTick])
  // Navigating away must never leave the popover stuck over the sidebar navigation.
  useEffect(() => { setOpen(false); setNote('') }, [page])
  useEffect(() => {
    if (!open) return
    dialog.current?.focus()
    // Both pointerdown and click: synthetic clicks and pointer-only presses outside the
    // popover must both land on the close path.
    const outside = (event: Event) => {
      if (
        event.target instanceof Node
        && !root.current?.contains(event.target)
        && !dialogPortal.current?.contains(event.target)
        && !dialog.current?.contains(event.target)
      ) {
        setOpen(false)
        setNote('')
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      const restore = dialog.current?.contains(document.activeElement) === true
      setOpen(false); setNote('')
      if (restore) opener.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  const monitorStatus = monitor?.state === 'read' && monitor.steps !== undefined
    ? `运行监控已读（记录 ${String(monitor.steps.observedRecords)} 条）`
    : null
  // ADR-0493 D13 / Wave M2 (`app_25b`): real usage and context share without raw `token` jargon.
  const usageLine = monitor?.usage === undefined || monitor.usage === null ? null
    : `本轮用量：输入 ${String(monitor.usage.uncachedInputTokens)} · 输出 ${String(monitor.usage.outputTokens)}${monitor.usage.cacheReadTokens === null ? '' : ` · 缓存读 ${String(monitor.usage.cacheReadTokens)}`}`
  const contextLine = monitor?.contextUsage === undefined || monitor.contextUsage === null ? null
    : `上下文构成：系统 ${String(monitor.contextUsage.systemTokens)} · 工具 ${String(monitor.contextUsage.toolsTokens)} · 消息 ${String(monitor.contextUsage.messageTokens)}`
  const contextTotal = monitor?.contextUsage === undefined || monitor.contextUsage === null
    ? null
    : monitor.contextUsage.systemTokens + monitor.contextUsage.toolsTokens + monitor.contextUsage.messageTokens
  const contextPct = contextTotal !== null && contextTotal > 0
    ? {
        sys: Math.round((monitor!.contextUsage!.systemTokens / contextTotal) * 100),
        tools: Math.round((monitor!.contextUsage!.toolsTokens / contextTotal) * 100),
        msg: Math.round((monitor!.contextUsage!.messageTokens / contextTotal) * 100),
      }
    : null
  const effectiveProjection = liveProjection ?? billingAccounts ?? monitor?.billingAccounts ?? null
  const refreshHandler = onRefreshState ?? monitor?.onRefreshState
  const activeAcctId = effectiveProjection?.activeBillingAccountId ?? cachedBilling?.accountId ?? null
  const activeAccount = effectiveProjection?.accounts.find((a) => a.accountId === activeAcctId) ?? null
  const activeBilling = cachedBilling !== null && (activeAcctId === null || cachedBilling.accountId === activeAcctId)
    ? cachedBilling
    : null
  const hasCloudFacts = activeBilling !== null || rateLimitInfo !== null || activeAccount !== null
  const acctCtx = activeBilling?.accountContext ?? null
  const cloudRole = acctCtx?.role ?? activeAccount?.role ?? null
  const cloudKind = acctCtx?.kind ?? activeAccount?.kind ?? null
  const cloudStatus = activeAccount?.status ?? activeBilling?.accountStatus ?? null
  const cloudName = acctCtx?.tenantName ?? activeAccount?.displayName ?? (activeBilling?.displayName || null)
  const cloudPlan = activeBilling?.planLabel ?? activeAccount?.planLabel ?? null
  const cloudSyncedAt = activeBilling?.syncedAt ?? effectiveProjection?.lastSyncedAt ?? null
  const cloudAvailable = activeBilling !== null
    ? formatDesktopCreditDisplay(activeBilling.credits.available)
    : rateLimitInfo !== null || effectiveProjection?.syncState === 'failed'
      ? '—'
      : formatDesktopCreditDisplay(activeAccount?.availableCredits ?? null)
  const cloudConsumed = activeBilling !== null ? formatDesktopCreditDisplay(activeBilling.credits.consumed) : '—'
  const cloudReserved = activeBilling !== null ? formatDesktopCreditDisplay(activeBilling.credits.reserved) : '—'
  const cloudSharedQuota = activeBilling !== null && activeBilling.credits.sharedPoolQuota !== null
    ? formatDesktopCreditDisplay(activeBilling.credits.sharedPoolQuota)
    : rateLimitInfo !== null && activeBilling === null
      ? '—'
      : formatDesktopCreditDisplay(activeAccount?.cycleQuotaCredits ?? null)
  const consumedNum = activeBilling !== null ? Number(String(activeBilling.credits.consumed).replaceAll(',', '')) : Number.NaN
  const quotaNum = activeBilling !== null && activeBilling.credits.sharedPoolQuota !== null
    ? Number(String(activeBilling.credits.sharedPoolQuota).replaceAll(',', ''))
    : (activeAccount?.cycleQuotaCredits ?? Number.NaN)
  const headlinePct = Number.isFinite(consumedNum) && Number.isFinite(quotaNum) && quotaNum > 0
    ? ((consumedNum / quotaNum) * 100).toFixed(1)
    : null

  const hasFacts = usageLine !== null || contextLine !== null
  const isReady = monitor?.state === 'read' || activeBilling !== null || activeAccount !== null
  return <div className="usage-root" ref={root}>
    <button type="button" ref={opener} className="sidebar-row" aria-label="用量" title="用量" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? 'sidebar-usage-panel' : undefined}
      onClick={() => { if (open) close(); else setOpen(true) }}><Icon name="chart" />用量</button>
    <PortalFloatingLayer
      anchorRef={opener}
      floatingRef={dialogPortal}
      open={open}
      preferredVertical="above"
      preferredHorizontal="start"
      gap={8}
      className="sg-portal-billing-layer"
    >
      <div className="small-menu usage-menu" ref={dialog} tabIndex={-1} role="dialog" aria-modal="false" aria-label="用量"
        id="sidebar-usage-panel" data-usage-monitor={monitor !== undefined && monitor.state !== 'unverified' ? monitor.state : (hasCloudFacts ? 'read' : 'unverified')}>
        <div className="usage-menu-head">
          <div className="usage-menu-head-copy">
            <div className="usage-menu-title-row">
              <strong>本期用量</strong>
              <span className="usage-status-pill" data-state={isReady ? 'ready' : 'idle'}>
                {isReady ? '在线' : '待连接'}
              </span>
            </div>
            {monitorStatus !== null ? <span className="usage-kpi-sub">{monitorStatus}</span> : null}
          </div>
          <button type="button" className="usage-close-btn" aria-label="关闭用量浮层" title="关闭用量浮层" onClick={close}>
            <Icon name="close" size={14} />
          </button>
        </div>
        {rateLimitInfo !== null ? (
          <p className="usage-row ds1-num" role="status" data-rate-limited="true" data-reason={rateLimitInfo.code}>
            {`请求过于频繁，${rateLimitInfo.retryAfterSeconds !== null ? `请于 ${String(rateLimitInfo.retryAfterSeconds)} 秒后重试` : '请稍后重试'}；${activeBilling !== null ? '已保留上次同步余额' : '暂无缓存快照，显示 —'}。`}
          </p>
        ) : null}
        {hasCloudFacts ? (
          <div className="usage-pop-summary ds1-num" data-cloud-billing-summary="true">
            <span className="usage-metric-title">
              {[
                cloudName ?? '云端计费主体',
                cloudKind === 'enterprise' ? '企业' : cloudKind === 'personal' ? '个人' : null,
                cloudPlan,
                cloudRole === null ? null : BILLING_ROLE_LABEL[cloudRole],
                cloudStatus === null ? null : BILLING_STATUS_LABEL[cloudStatus],
              ].filter((part): part is string => part !== null && part !== '').join(' · ')}
            </span>
            <div className="usage-pop-headline">
              <div>
                <strong>{headlinePct !== null ? `${cloudConsumed} / ${cloudSharedQuota}` : cloudAvailable}</strong>
                <span className="usage-pop-headline-unit">credits</span>
              </div>
              {headlinePct !== null ? <span className="usage-pop-headline-pct">{`${headlinePct}%`}</span> : null}
            </div>
            {headlinePct !== null ? (
              <div className="usage-pop-track" role="img" aria-label={`本期配额占比 ${headlinePct}%`}>
                <span className="usage-pop-fill" style={{ width: `${Math.min(100, Number(headlinePct))}%` }} />
              </div>
            ) : null}
            <div className="usage-metric-grid ds1-num">
              <div className="usage-metric-cell">
                <span className="usage-metric-label">可用 credits</span>
                <span className="usage-metric-val ds1-num" data-cloud-available="true">{cloudAvailable}</span>
              </div>
              <div className="usage-metric-cell">
                <span className="usage-metric-label">本期已消耗</span>
                <span className="usage-metric-val ds1-num" data-cloud-consumed="true">{cloudConsumed}</span>
              </div>
              <div className="usage-metric-cell">
                <span className="usage-metric-label">预留冻结</span>
                <span className="usage-metric-val ds1-num" data-cloud-reserved="true">{cloudReserved}</span>
              </div>
              {cloudSharedQuota !== '—' ? (
                <div className="usage-metric-cell">
                  <span className="usage-metric-label">共享池配额</span>
                  <span className="usage-metric-val ds1-num" data-cloud-shared-quota="true">{cloudSharedQuota}</span>
                </div>
              ) : null}
            </div>
            {cloudSyncedAt !== null ? <span className="usage-kpi-sub ds1-num">{`同步时间：${cloudSyncedAt}`}</span> : null}
          </div>
        ) : null}
        {!hasFacts && !hasCloudFacts
          ? <p className="usage-row" role="status" data-reason="usage-provider-unavailable">{copy.shell.usagePopoverEmpty}</p>
          : !hasFacts
            ? null
            : <div className="usage-metric-box">
              <span className="usage-metric-title">当前会话上下文与用量统计</span>
              <div className="usage-metric-grid">
                {monitor?.usage === undefined || monitor.usage === null ? null : <>
                  <div className="usage-metric-cell">
                    <span className="usage-metric-label">非缓存输入</span>
                    <span className="usage-metric-val">{monitor.usage.uncachedInputTokens.toLocaleString('en-US')}</span>
                  </div>
                  <div className="usage-metric-cell">
                    <span className="usage-metric-label">模型输出</span>
                    <span className="usage-metric-val">{monitor.usage.outputTokens.toLocaleString('en-US')}</span>
                  </div>
                  <div className="usage-metric-cell">
                    <span className="usage-metric-label">缓存命中读取</span>
                    <span className="usage-metric-val">{monitor.usage.cacheReadTokens === null ? '—' : monitor.usage.cacheReadTokens.toLocaleString('en-US')}</span>
                  </div>
                </>}
                {contextTotal === null ? null : <div className="usage-metric-cell">
                  <span className="usage-metric-label">上下文占用</span>
                  <span className="usage-metric-val">
                    {contextTotal.toLocaleString('en-US')}
                    {contextPct !== null ? <span className="usage-metric-val-pct">{` · 系统 ${String(contextPct.sys)}% / 工具 ${String(contextPct.tools)}%`}</span> : null}
                  </span>
                </div>}
              </div>
            </div>}
        {usageLine !== null ? <p className="usage-menu-kv" aria-label="本轮用量">{usageLine}</p> : null}
        {contextLine !== null ? <p className="usage-menu-kv" aria-label="上下文构成">{contextLine}</p> : null}
        <div className="usage-actions">
          <button type="button" className="text-button" aria-label="刷新状态"
            onClick={() => { if (canSyncCloud) setReloadTick((n) => n + 1); refreshHandler?.(); setNote('已触发状态刷新。') }}>刷新状态</button>
          <button type="button" className="primary-button" aria-label="用量与账单"
            disabled={onOpenUsage === undefined}
            onClick={() => { if (onOpenUsage === undefined) { setNote(copy.shell.usageDetailUnavailable); return } close(); onOpenUsage() }}>打开用量与账单</button>
        </div>
        {note !== '' ? <p className="usage-row" role="status">{note}</p> : null}
      </div>
    </PortalFloatingLayer>
  </div>
}
