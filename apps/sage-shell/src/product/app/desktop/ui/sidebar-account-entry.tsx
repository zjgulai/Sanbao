import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import {
  fetchDesktopBillingAccounts,
  fetchDesktopCloudBilling,
  formatDesktopCreditDisplay,
  selectDesktopBillingAccount,
  type DesktopBootstrapRead,
  type DesktopCloudBillingSnapshot,
} from '../client/client.js'
import type { DesktopAppUpdaterStatus } from '../client/client-readout-parsers.js'
import type { Page } from '../desktop-home-content.js'
import { runDesktopUpdaterAction } from '../session/governance.js'
import { BILLING_ROLE_LABEL, BILLING_STATUS_LABEL } from '../settings/billing-account-modals.js'
import { requestOpenUsageLedger } from '../settings/usage-ledger-refunds-page.js'
import {
  DEVICE_PREFERENCE_OPTIONS,
  DEVICE_PREFERENCE_OPTION_LABELS,
  type DevicePreferencePatch,
  type DevicePreferencesController,
} from '../settings/device-preferences.js'
import type { SettingsNavPaneId } from '../settings/settings-nav-schema.js'
import { Modal } from './dialog.js'
import { useDesktopCopy, useDesktopLocale } from './i18n.js'
import { Icon, SageBrandMark } from './icons.js'
import { PortalFloatingLayer } from './portal-layer.js'
import { explainRefusal } from './reason-copy.js'
import type { DesktopMonitorSummary } from './sidebar-usage-entry.js'
import {
  CLOUD_AUTH_INVALIDATED_EVENT,
  dispatchCloudAuthInvalidated,
  isAuthInvalidationCode,
  resolveProjectionAuthInvalidationCode,
} from './use-desktop-account-and-lock.js'

export const ACCOUNT_MENU_REFRESH_THROTTLE_MS = 1_500

export interface DesktopAccountState {
  readonly read: DesktopBootstrapRead | { readonly kind: 'loading' }
  readonly busy: boolean
  readonly authStaleCode?: string | null | undefined
  readonly onAction: (action: 'login' | 'logout') => Promise<void>
  readonly onRefresh: () => Promise<void>
}

const QUICK_APPEARANCE_FIELDS = [
  { key: 'theme', label: '明暗模式' },
  { key: 'language', label: '语言' },
  { key: 'fontStyle', label: '字体风格' },
  { key: 'contentWidth', label: '内容宽度' },
] as const

export function AccountEntry({
  account,
  navigate,
  preferences,
  diagnostics,
  currentPage,
  monitor,
  billingAccounts,
  cloudBilling,
  onOpenUsage,
  onOpenSettingsPane,
}: {
  readonly account: DesktopAccountState
  readonly navigate: (page: Page) => void
  readonly preferences: DevicePreferencesController
  /** T-W1-04 A1: settings subpages all highlight 账号与设置 in the rail. */
  readonly currentPage?: Page
  readonly diagnostics?: {
    readonly appVersion?: string | null
    readonly build?: { readonly distribution: string; readonly trialBuild: boolean } | null
    readonly dataRoot?: string | null
    readonly harnessVersion: string | null
    readonly profileGeneration: string | null
    readonly manifestSha256Short: string | null
    readonly updater?: DesktopAppUpdaterStatus | undefined
  }
  readonly monitor?: DesktopMonitorSummary
  readonly billingAccounts?: BillingAccountProjection | null
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly onOpenUsage?: () => void
  readonly onOpenSettingsPane?: (pane: SettingsNavPaneId) => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(() => (
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('scenario') === '25b-usage-context-popover'
  ))
  const [usageNote, setUsageNote] = useState('')
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const locale = useDesktopLocale()
  const copy = useDesktopCopy()
  const [aboutOpen, setAboutOpen] = useState(false)
  const [updateNote, setUpdateNote] = useState<string | null>(null)
  const [liveProjection, setLiveProjection] = useState<BillingAccountProjection | null>(null)
  const [liveBilling, setLiveBilling] = useState<DesktopCloudBillingSnapshot | null>(() => cloudBilling ?? monitor?.cloudBilling ?? null)
  const [localByokMode, setLocalByokMode] = useState(false)
  const [cloudAuthRevokedCode, setCloudAuthRevokedCode] = useState<string | null>(null)
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null)
  const [accountSwitchNote, setAccountSwitchNote] = useState<{ readonly text: string; readonly reason?: string } | null>(null)
  const [preferenceState, setPreferenceState] = useState(() => preferences.snapshot())
  useEffect(() => preferences.subscribe(setPreferenceState), [preferences])
  useEffect(() => {
    const nextBilling = cloudBilling ?? monitor?.cloudBilling ?? null
    if (nextBilling !== null) {
      setLiveBilling(nextBilling)
      setLocalByokMode(false)
    }
  }, [cloudBilling, monitor?.cloudBilling])

  const prevAuthStaleCodeRef = useRef<string | null | undefined>(account.authStaleCode)
  const menuRefreshInflightRef = useRef<AbortController | null>(null)
  const lastMenuBillingRefreshAtRef = useRef(-Infinity)
  const reloginPendingProbeRef = useRef(false)
  const isAuthInvalidatedRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onInvalidated = (event: Event): void => {
      const rawCode = (event as CustomEvent<{ readonly code?: unknown }>).detail?.code
      const trimmed = typeof rawCode === 'string' ? rawCode.trim() : ''
      const code = isAuthInvalidationCode(trimmed) ? trimmed : 'desktop-token-revoked'
      isAuthInvalidatedRef.current = true
      setLocalByokMode(false)
      setCloudAuthRevokedCode(code)
    }
    window.addEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onInvalidated)
    return () => window.removeEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onInvalidated)
  }, [])

  useEffect(() => {
    const prev = prevAuthStaleCodeRef.current
    prevAuthStaleCodeRef.current = account.authStaleCode
    if (isAuthInvalidationCode(account.authStaleCode)) {
      isAuthInvalidatedRef.current = true
      setLocalByokMode(false)
      setCloudAuthRevokedCode(account.authStaleCode)
    } else if (prev !== null && prev !== undefined && account.authStaleCode === null) {
      setCloudAuthRevokedCode(null)
      lastMenuBillingRefreshAtRef.current = -Infinity
      reloginPendingProbeRef.current = false
    }
  }, [account.authStaleCode])

  useEffect(() => () => { menuRefreshInflightRef.current?.abort() }, [])

  const authState = account.read.kind === 'read' ? account.read.state.auth : null
  const hasStaticBilling = cloudBilling !== undefined && cloudBilling !== null
    || billingAccounts !== undefined && billingAccounts !== null
    || monitor?.cloudBilling !== undefined && monitor?.cloudBilling !== null
    || monitor?.billingAccounts !== undefined && monitor?.billingAccounts !== null
  const unlinkedRefreshSentRef = useRef(false)
  const onRefreshStateRef = useRef(monitor?.onRefreshState)
  onRefreshStateRef.current = monitor?.onRefreshState

  useEffect(() => {
    if (authState !== 'signed-in') {
      unlinkedRefreshSentRef.current = false
      setLocalByokMode(false)
      setCloudAuthRevokedCode(null)
      return undefined
    }
    if (hasStaticBilling) return undefined
    const controller = new AbortController()
    void fetchDesktopCloudBilling(controller.signal).then((billRes) => {
      if (controller.signal.aborted) return
      if (billRes.kind === 'refused' && billRes.code === 'cloud-signed-out') {
        setLocalByokMode(true)
      } else if (billRes.kind === 'refused' && billRes.code === 'desktop-account-not-linked') {
        setLocalByokMode(false)
        if (!unlinkedRefreshSentRef.current) {
          unlinkedRefreshSentRef.current = true
          onRefreshStateRef.current?.()
        }
      } else if (billRes.kind === 'refused' && isAuthInvalidationCode(billRes.code)) {
        isAuthInvalidatedRef.current = true
        setLocalByokMode(false)
        setCloudAuthRevokedCode(billRes.code)
        dispatchCloudAuthInvalidated(billRes.code)
      } else if (billRes.kind === 'read') {
        setLiveBilling(billRes.snapshot)
        setLocalByokMode(false)
        setCloudAuthRevokedCode(null)
      }
    }).catch(() => undefined)
    return () => { controller.abort() }
  }, [authState, hasStaticBilling])

  const loadMenuBilling = useCallback(async (signal?: AbortSignal) => {
    const [acctRes, billRes] = await Promise.all([
      fetchDesktopBillingAccounts(signal),
      fetchDesktopCloudBilling(signal),
    ])
    if (signal?.aborted) return
    let acctRevokedCode: string | null = null
    if (acctRes.kind === 'read') {
      setLiveProjection(acctRes.projection)
      acctRevokedCode = resolveProjectionAuthInvalidationCode(acctRes.projection)
    } else if (acctRes.kind === 'rate-limited' && acctRes.cachedProjection !== null) {
      setLiveProjection(acctRes.cachedProjection)
    } else if (acctRes.kind === 'refused' && isAuthInvalidationCode(acctRes.code)) {
      acctRevokedCode = acctRes.code
    }
    let billRevokedCode: string | null = null
    if (billRes.kind === 'read') {
      setLiveBilling(billRes.snapshot)
    } else if (billRes.kind === 'rate-limited' && billRes.cachedSnapshot !== null) {
      setLiveBilling(billRes.cachedSnapshot)
    } else if (billRes.kind === 'refused' && isAuthInvalidationCode(billRes.code)) {
      billRevokedCode = billRes.code
    }
    const revokedCode = acctRevokedCode === 'desktop-token-revoked' || billRevokedCode === 'desktop-token-revoked'
      ? 'desktop-token-revoked'
      : acctRevokedCode ?? billRevokedCode
    if (revokedCode !== null) {
      isAuthInvalidatedRef.current = true
      setLocalByokMode(false)
      setCloudAuthRevokedCode(revokedCode)
      dispatchCloudAuthInvalidated(revokedCode)
    } else if (billRes.kind === 'read') {
      setCloudAuthRevokedCode(null)
    }
  }, [])

  const handleSelectBillingAccount = async (targetAccountId: string): Promise<void> => {
    const currentId = (liveProjection ?? billingAccounts ?? monitor?.billingAccounts)?.activeBillingAccountId ?? null
    if (switchingAccountId !== null || targetAccountId === currentId) return
    setSwitchingAccountId(targetAccountId)
    setAccountSwitchNote(null)
    try {
      const outcome = await selectDesktopBillingAccount({ accountId: targetAccountId, confirmInitial: true })
      if (!outcome.ok) {
        setAccountSwitchNote({ text: explainRefusal('切换计费账户未完成', outcome.code), reason: outcome.code })
        return
      }
      if (outcome.projection !== null) setLiveProjection(outcome.projection)
      await loadMenuBilling()
      monitor?.onRefreshState?.()
      await account.onRefresh()
      setAccountSwitchNote({ text: '已切换默认计费账户。' })
    } finally {
      setSwitchingAccountId(null)
    }
  }
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuPortal = useRef<HTMLDivElement>(null)
  const usageDialog = useRef<HTMLDivElement>(null)
  const usagePortal = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); setAppearanceOpen(false); setUpdateNote(null); opener.current?.focus() }
  const closeUsage = () => { setUsageOpen(false); setUsageNote(''); opener.current?.focus() }
  const openAbout = () => {
    setOpen(false)
    setUsageOpen(false)
    setAppearanceOpen(false)
    setAboutOpen(true)
  }
  const closeAbout = () => {
    setAboutOpen(false)
    opener.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    const first = menu.current?.querySelector<HTMLElement>('button:not([disabled]), select:not([disabled]), input:not([disabled])')
    if (first !== undefined && first !== null) first.focus()
    else menu.current?.focus()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      setOpen(false)
      setAppearanceOpen(false)
      if (menu.current?.contains(document.activeElement)) opener.current?.focus()
    }
    const outside = (event: Event) => {
      if (
        event.target instanceof Node
        && event.target.isConnected
        && !root.current?.contains(event.target)
        && !menuPortal.current?.contains(event.target)
        && !menu.current?.contains(event.target)
      ) {
        setOpen(false)
        setAppearanceOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [open])
  useEffect(() => {
    if (!usageOpen) return
    usageDialog.current?.focus()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      setUsageOpen(false)
      setUsageNote('')
      if (usageDialog.current?.contains(document.activeElement)) opener.current?.focus()
    }
    const outside = (event: Event) => {
      if (
        event.target instanceof Node
        && event.target.isConnected
        && !root.current?.contains(event.target)
        && !usagePortal.current?.contains(event.target)
        && !usageDialog.current?.contains(event.target)
      ) {
        setUsageOpen(false)
        setUsageNote('')
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [usageOpen])
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  }
  const effectiveProjection = liveProjection ?? billingAccounts ?? monitor?.billingAccounts ?? null
  const activeBillingAccount = effectiveProjection?.accounts.find((a) => a.accountId === effectiveProjection.activeBillingAccountId) ?? null
  const matchedBilling = liveBilling !== null && (activeBillingAccount === null || liveBilling.accountId === activeBillingAccount.accountId)
    ? liveBilling
    : null
  const rawDisplayName = account.read.kind === 'read'
    ? ((account.read.state as { readonly displayName?: string | null }).displayName?.trim() || null)
    : null
  const isLocalByok = account.read.kind === 'read' && account.read.state.auth === 'signed-in' && (localByokMode || rawDisplayName === '本机密钥模式') && matchedBilling === null && activeBillingAccount === null
  const isSignedInAccount = account.read.kind === 'read' && account.read.state.auth === 'signed-in' && !isLocalByok
  const identityFailure = account.read.kind === 'read' ? account.read.state.identityFailure : null
  const effectiveStaleCode = cloudAuthRevokedCode
    ?? account.authStaleCode
    ?? (identityFailure === 'identity-refresh-unavailable' || identityFailure === 'identity-refresh-rejected'
      ? identityFailure
      : resolveProjectionAuthInvalidationCode(effectiveProjection))
  const isAuthInvalidated = effectiveStaleCode !== null
  isAuthInvalidatedRef.current = isAuthInvalidated

  useEffect(() => {
    if (!open || authState !== 'signed-in' || isLocalByok || account.busy) return
    if (isAuthInvalidatedRef.current && !reloginPendingProbeRef.current) return
    if (menuRefreshInflightRef.current !== null && !menuRefreshInflightRef.current.signal.aborted) return
    const now = Date.now()
    if (now - lastMenuBillingRefreshAtRef.current < ACCOUNT_MENU_REFRESH_THROTTLE_MS) return
    lastMenuBillingRefreshAtRef.current = now
    reloginPendingProbeRef.current = false
    const controller = new AbortController()
    menuRefreshInflightRef.current = controller
    void loadMenuBilling(controller.signal).finally(() => {
      if (menuRefreshInflightRef.current === controller) menuRefreshInflightRef.current = null
    })
  }, [open, authState, isLocalByok, account.busy, loadMenuBilling])
  const personalAccountName = effectiveProjection?.accounts.find((a) => a.kind === 'personal')?.displayName?.trim() || null
  const derivedPersonalFirst = personalAccountName ? (personalAccountName.split(/[·\s(（]/)[0]?.trim() || null) : null
  const profileName = rawDisplayName ?? derivedPersonalFirst
  const avatarInitial = isSignedInAccount
    ? (profileName && profileName.toLowerCase() !== 'lillian li' ? profileName.charAt(0) : '李')
    : '本'
  const identity = account.read.kind === 'read'
    ? (isLocalByok
      ? '本机密钥直连'
      : ({ 'signed-in': '已登录', 'signed-out': '未登录', pending: '登录中' } as const)[account.read.state.auth])
    : '身份状态未知'
  const runtime = account.read.kind === 'read'
    ? ({ ready: '已连接', recovering: '恢复中', unavailable: '未连接' } as const)[account.read.state.runtime]
    : null
  const billingUnreadable = activeBillingAccount !== null && matchedBilling === null && (
    activeBillingAccount.status !== 'active'
    || activeBillingAccount.availableCredits === null
    || effectiveProjection?.syncState === 'failed'
    || effectiveProjection?.syncState === 'auth_error'
  )
  const parseNum = (v: number | string | null | undefined): number | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v.replaceAll(',', ''))
      return Number.isFinite(n) ? n : null
    }
    return null
  }
  const cycleQuotaCredits = parseNum(matchedBilling?.credits.sharedPoolQuota ?? activeBillingAccount?.cycleQuotaCredits ?? null)
  const cycleUsedCredits = matchedBilling !== null
    ? parseNum(matchedBilling.credits.consumed)
    : (!billingUnreadable && activeBillingAccount !== null && activeBillingAccount.availableCredits !== null && cycleQuotaCredits !== null
      ? Math.max(0, cycleQuotaCredits - activeBillingAccount.availableCredits)
      : null)
  const cyclePct = cycleUsedCredits !== null && cycleQuotaCredits !== null && cycleQuotaCredits > 0
    ? ((cycleUsedCredits / cycleQuotaCredits) * 100).toFixed(1)
    : null
  const roundUsage = monitor?.usage !== undefined && monitor.usage !== null
    ? monitor.usage.uncachedInputTokens + monitor.usage.outputTokens
    : null
  const footerSummary = isLocalByok
    ? '本机密钥直连'
    : isSignedInAccount && billingUnreadable
      ? '额度暂不可读'
      : isSignedInAccount && cycleUsedCredits !== null
        ? `本期已用 ${cycleUsedCredits.toLocaleString('en-US')} credits`
        : roundUsage !== null && roundUsage > 0
          ? `${identity} · 本期 ${roundUsage.toLocaleString('en-US')}`
          : identity
  const activePlanLine = matchedBilling !== null || activeBillingAccount !== null
    ? (() => {
        const plan = matchedBilling?.planLabel ?? activeBillingAccount?.planLabel ?? copy.shell.accountPlanHint
        const role = matchedBilling?.accountContext?.role ?? activeBillingAccount?.role ?? null
        const avail = matchedBilling !== null
          ? formatDesktopCreditDisplay(matchedBilling.credits.available)
          : billingUnreadable
            ? '—'
            : formatDesktopCreditDisplay(activeBillingAccount?.availableCredits ?? null)
        return avail === '—'
          ? `${plan}${role === null ? '' : ` · ${BILLING_ROLE_LABEL[role]}`} · 额度暂不可读（—）`
          : `${plan}${role === null ? '' : ` · ${BILLING_ROLE_LABEL[role]}`} · 可用 ${avail} credits`
      })()
    : copy.shell.accountPlanHint
  const ctxTotal = monitor?.contextUsage !== undefined && monitor.contextUsage !== null
    ? monitor.contextUsage.systemTokens + monitor.contextUsage.toolsTokens + monitor.contextUsage.messageTokens
    : null
  const ctxPct = ctxTotal !== null && ctxTotal > 0 && monitor?.contextUsage
    ? {
        sys: Math.round((monitor.contextUsage.systemTokens / ctxTotal) * 100),
        tools: Math.round((monitor.contextUsage.toolsTokens / ctxTotal) * 100),
        msg: Math.round((monitor.contextUsage.messageTokens / ctxTotal) * 100),
      }
    : null
  const versionSuffix = diagnostics?.appVersion ? ` v${diagnostics.appVersion}` : ''
  const openDiagnostics = () => {
    close()
    if (onOpenSettingsPane !== undefined) onOpenSettingsPane('diagnostics')
    else navigate('账号与设置')
  }
  return <div className="account-root" ref={root} onKeyDown={open ? keys : undefined}
    onBlur={(event) => {
      const related = event.relatedTarget
      if (
        related !== null
        && !event.currentTarget.contains(related)
        && !menuPortal.current?.contains(related)
        && !menu.current?.contains(related)
        && !usagePortal.current?.contains(related)
        && !usageDialog.current?.contains(related)
      ) {
        setOpen(false)
        setAppearanceOpen(false)
      }
    }}>
    <button type="button" className={`account-row${currentPage === '账号与设置' ? ' active' : ''}`} ref={opener} aria-label="账号与设置" title="账号与设置" aria-haspopup="menu"
      aria-current={currentPage === '账号与设置' ? 'page' : undefined}
      aria-expanded={open} aria-controls={open ? 'sage-account-menu' : undefined}
      onClick={() => { if (open) close(); else { setUsageOpen(false); setOpen(true) } }}>
      <span className="avatar sidebar-account-avatar" data-avatar-kind="human" aria-hidden="true">{avatarInitial}</span><span className="sidebar-account-copy"><strong>账号与设置</strong><small className="sidebar-credits-num">{footerSummary}</small></span><Icon name="down" size={14} />
    </button>
    <PortalFloatingLayer
      anchorRef={opener}
      floatingRef={usagePortal}
      open={usageOpen}
      preferredVertical="above"
      preferredHorizontal="start"
      gap={8}
      className="sg-portal-billing-layer"
    >
      <div id="usage-popover-dialog" className="small-menu usage-menu" ref={usageDialog} role="dialog" aria-label="实时用量与上下文状态" tabIndex={-1}>
        <div className="usage-menu-head">
          <div className="usage-menu-head-copy">
            <div className="usage-menu-title-row">
              <strong>实时用量与上下文状态</strong>
              <span className="usage-status-pill" data-state={cycleUsedCredits !== null || monitor?.state === 'read' ? 'ready' : 'idle'}>
                {cycleUsedCredits !== null || monitor?.state === 'read' ? '在线' : '待连接'}
              </span>
            </div>
            {activeBillingAccount !== null ? <span className="usage-kpi-sub ds1-num">{`${activeBillingAccount.displayName}（${activeBillingAccount.planLabel}）`}</span> : null}
          </div>
          <button type="button" className="usage-close-btn" aria-label="关闭实时用量浮层" title="关闭实时用量浮层" onClick={closeUsage}>
            <Icon name="close" size={14} />
          </button>
        </div>
        <div className="usage-pop-summary ds1-num">
          <span className="usage-metric-label">本期已用</span>
          <div className="usage-pop-headline">
            <div>
              <strong>{cycleUsedCredits !== null && cycleQuotaCredits !== null ? `${cycleUsedCredits.toLocaleString('en-US')} / ${cycleQuotaCredits.toLocaleString('en-US')}` : '—'}</strong>
              <span className="usage-pop-headline-unit">credits</span>
            </div>
            {cyclePct !== null ? <span className="usage-pop-headline-pct">{`${cyclePct}%`}</span> : null}
          </div>
          {cyclePct !== null ? (
            <div className="usage-pop-track" role="img" aria-label={`本期配额占比 ${cyclePct}%`}>
              <span className="usage-pop-fill" style={{ width: `${Math.min(100, Number(cyclePct))}%` }} />
            </div>
          ) : null}
        </div>
        {monitor?.usage !== undefined && monitor.usage !== null ? (
          <div className="usage-metric-box ds1-num">
            <div className="usage-metric-grid ds1-num">
              <div className="usage-metric-cell"><span className="usage-metric-label">非缓存输入</span><span className="usage-metric-val">{monitor.usage.uncachedInputTokens.toLocaleString('en-US')}</span></div>
              <div className="usage-metric-cell"><span className="usage-metric-label">模型输出</span><span className="usage-metric-val">{monitor.usage.outputTokens.toLocaleString('en-US')}</span></div>
              <div className="usage-metric-cell"><span className="usage-metric-label">缓存命中读取</span><span className="usage-metric-val">{monitor.usage.cacheReadTokens === null ? '—' : monitor.usage.cacheReadTokens.toLocaleString('en-US')}</span></div>
              {ctxTotal !== null ? <div className="usage-metric-cell"><span className="usage-metric-label">上下文占用</span><span className="usage-metric-val">{ctxTotal.toLocaleString('en-US')}{ctxPct !== null ? <span className="usage-metric-val-pct">{` · 系统 ${String(ctxPct.sys)}% / 工具 ${String(ctxPct.tools)}% / 消息 ${String(ctxPct.msg)}%`}</span> : null}</span></div> : null}
            </div>
          </div>
        ) : null}
        <div className="usage-actions">
          <button type="button" className="text-button" aria-label="刷新状态" onClick={() => { monitor?.onRefreshState?.(); setUsageNote('已触发状态刷新。') }}>刷新状态</button>
          <button type="button" className="text-button" aria-label="查看用量详情" onClick={() => { closeUsage(); requestOpenUsageLedger(); if (onOpenUsage !== undefined) onOpenUsage(); else navigate('用量与账单') }}>查看用量详情 →</button>
          <button type="button" className="primary-button" aria-label="用量与账单" onClick={() => { closeUsage(); if (onOpenUsage !== undefined) onOpenUsage(); else navigate('用量与账单') }}>打开用量与账单</button>
        </div>
        {usageNote !== '' ? <p className="usage-row" role="status">{usageNote}</p> : null}
      </div>
    </PortalFloatingLayer>
    <PortalFloatingLayer
      anchorRef={opener}
      floatingRef={menuPortal}
      open={open}
      preferredVertical="above"
      preferredHorizontal="start"
      gap={8}
      className="sg-portal-billing-layer"
    >
      <div className="small-menu account-menu sg-account-menu" id="sage-account-menu" ref={menu} role="menu" aria-label="账号菜单" tabIndex={-1} onKeyDown={keys}>
      <div className="sg-account-profile">
        <span className="avatar sg-account-avatar sidebar-account-avatar" data-avatar-kind="human" aria-hidden="true">{avatarInitial}</span>
        <div>
          <strong>{isSignedInAccount && profileName !== null ? profileName : 'Sage 桌面账号'}</strong>
          <small className="account-menu-status">账号：{identity}{runtime === null ? '' : ` · 服务：${runtime}`}</small>
        </div>
      </div>
      <small className="account-menu-status ds1-num">{`套餐状态：${activePlanLine}`}</small>
      {effectiveProjection !== null && effectiveProjection.accounts.length > 1 ? (
        <div role="group" aria-label="切换计费账户" data-sidebar-account-switcher="true">
          {effectiveProjection.accounts.map((entry) => {
            const isCurrent = entry.accountId === effectiveProjection.activeBillingAccountId
            const isUnavailable = entry.status !== 'active'
            const quotaText = isUnavailable || entry.availableCredits === null
              ? '额度暂不可读 · —'
              : entry.cycleQuotaCredits !== undefined && entry.cycleQuotaCredits !== null
                ? `${entry.availableCredits.toLocaleString('en-US')} / ${entry.cycleQuotaCredits.toLocaleString('en-US')} credits`
                : `可用 ${entry.availableCredits.toLocaleString('en-US')} credits`
            return (
              <button
                key={entry.accountId}
                type="button"
                role="menuitemradio"
                className={`sg-menu-item ds1-num${isUnavailable ? ' ds1-solid-disabled' : ''}`}
                aria-checked={isCurrent}
                disabled={isUnavailable || switchingAccountId !== null}
                title={isUnavailable ? (entry.disabledReason ?? BILLING_STATUS_LABEL[entry.status]) : undefined}
                onClick={() => { void handleSelectBillingAccount(entry.accountId) }}
              >
                <Icon name="user" size={16} />
                <span>{`${entry.displayName}（${entry.planLabel} · ${BILLING_ROLE_LABEL[entry.role]}）${isCurrent ? ' · 当前' : ''} · ${quotaText}`}</span>
              </button>
            )
          })}
        </div>
      ) : null}
      {accountSwitchNote !== null ? (
        <p
          className="account-menu-status"
          role="status"
          {...(accountSwitchNote.reason === undefined ? {} : { 'data-reason': accountSwitchNote.reason })}
        >
          {accountSwitchNote.text}
        </p>
      ) : null}
      {effectiveStaleCode === 'desktop-token-revoked'
        ? <p className="account-menu-status" role="status" data-reason="desktop-token-revoked">当前登录已在其他设备撤销，请重新登录 Sage 账号。</p>
        : isAuthInvalidated
          ? <p className="account-menu-status" role="status" data-reason={effectiveStaleCode ?? undefined}>会话自动续期失败，请重新登录。</p>
          : null}
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="实时用量与上下文"
        onClick={(event) => { event.stopPropagation(); setOpen(false); setAppearanceOpen(false); setUsageOpen(true) }}><Icon name="chart" size={18} />实时用量与上下文</button>
      {isLocalByok
        ? <button type="button" role="menuitem" className="sg-menu-item" data-account-action="login-sage" aria-label="登录 Sage 账号"
            disabled={account.busy} onClick={() => { close(); void account.onAction('login') }}><Icon name="user" size={18} />登录 Sage 账号</button>
        : isAuthInvalidated
          ? <button type="button" role="menuitem" className="sg-menu-item" data-account-action="relogin-sage" aria-label="重新登录 Sage 账号"
              disabled={account.busy} onClick={() => {
                reloginPendingProbeRef.current = true
                lastMenuBillingRefreshAtRef.current = -Infinity
                close()
                void account.onAction('login')
              }}><Icon name="user" size={18} />重新登录 Sage 账号</button>
          : account.read.kind === 'read' && account.read.state.auth === 'signed-out'
            ? <button type="button" role="menuitem" className="sg-menu-item" aria-label="登录"
                disabled={account.busy} onClick={() => { void account.onAction('login') }}><Icon name="user" size={18} />登录</button>
            : null}
      {account.read.kind === 'read' && account.read.state.auth === 'signed-in' && <button type="button" role="menuitem" className="sg-menu-item" data-danger="true" aria-label="退出登录"
        disabled={account.busy} onClick={() => { void account.onAction('logout') }}><Icon name="logout" size={18} />退出登录</button>}
      {account.read.kind !== 'read' && <button type="button" role="menuitem" className="sg-menu-item" aria-label="重新读取账号状态"
        disabled={account.busy} onClick={() => { void account.onRefresh() }}><Icon name="refresh" size={18} />重新读取账号状态</button>}
      {account.read.kind === 'read' && account.read.state.auth === 'pending' && <button type="button" role="menuitem" className="sg-menu-item" aria-label="重新读取身份状态"
        disabled={account.busy} onClick={() => { void account.onRefresh() }}><Icon name="refresh" size={18} />重新读取身份状态</button>}
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="外观" aria-expanded={appearanceOpen} aria-controls="sage-account-appearance"
        onClick={() => setAppearanceOpen(value => !value)}><Icon name="theme" size={18} />外观<Icon name="right" size={16} /></button>
      {appearanceOpen && <div className="small-menu appearance-menu" role="group" aria-label="快捷外观" id="sage-account-appearance">
        {preferenceState.read.kind !== 'read'
          ? <p className="appearance-note" data-reason={preferenceState.read.code ?? 'device-preferences-unavailable'}>偏好暂时读不出来。</p>
          : QUICK_APPEARANCE_FIELDS.map((field) => <label key={field.key} className="appearance-field">
            {field.label}
            <select
              aria-label={field.label}
              value={preferenceState.read.kind === 'read' ? preferenceState.read.value.requested[field.key] : ''}
              disabled={preferenceState.saving}
              onChange={(event) => { void preferences.save({ [field.key]: event.target.value } as DevicePreferencePatch) }}
            >
              {(DEVICE_PREFERENCE_OPTIONS[field.key] as readonly string[]).map((option) => <option key={option} value={option}>{DEVICE_PREFERENCE_OPTION_LABELS[option] ?? option}</option>)}
            </select>
          </label>)}
      </div>}
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="检查更新"
        onClick={() => {
          const updater = diagnostics?.updater
          if (
            updater === undefined
            || updater.state === 'disabled-unnotarized'
            || updater.state === 'unconfigured'
            || updater.state === 'unsupported'
          ) {
            setUpdateNote(copy.shell.updateUnavailable)
            return
          }
          setUpdateNote(locale === 'en' ? 'Checking for updates…' : '正在检查更新…')
          void runDesktopUpdaterAction({ action: 'check' }).then((outcome) => {
            if (outcome.state === 'refused') {
              setUpdateNote(copy.shell.updateUnavailable)
              return
            }
            const status = outcome.status
            if (status === undefined) {
              setUpdateNote(locale === 'en' ? 'Check complete.' : '已完成更新检查。')
              return
            }
            if (status.state === 'available' || status.state === 'downloading') {
              setUpdateNote(locale === 'en'
                ? `Update ${status.availableVersion ?? ''} found — open Settings → About Sage`
                : `发现可用更新${status.availableVersion ? ` ${status.availableVersion}` : ''}，请在 设置 → 关于 Sage 安装`)
              return
            }
            if (status.state === 'downloaded') {
              setUpdateNote(locale === 'en'
                ? `Update ${status.availableVersion ?? ''} ready — restart in Settings → About Sage`
                : `新版本${status.availableVersion ? ` ${status.availableVersion}` : ''} 已就绪，请在 设置 → 关于 Sage 重启安装`)
              return
            }
            if (status.state === 'up-to-date') {
              setUpdateNote(locale === 'en'
                ? `Up to date (${status.currentVersion})`
                : `当前已是最新版本（${status.currentVersion}）`)
              return
            }
            setUpdateNote(locale === 'en'
              ? 'Update check could not complete. Retry shortly.'
              : '检查更新未完成，请稍后重试。')
          })
        }}><Icon name="refresh" size={18} />{locale === 'en' ? `Check for Updates${versionSuffix}` : `检查更新${versionSuffix}`}</button>
      {updateNote !== null && <p className="account-menu-status" role="status">{updateNote}</p>}
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="局域网手机扫码审批"
        onClick={() => {
          close()
          if (onOpenSettingsPane !== undefined) onOpenSettingsPane('security')
          else navigate('账号与设置')
        }}><Icon name="monitor" size={18} />局域网手机扫码审批</button>
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="帮助与诊断"
        onClick={openDiagnostics}><Icon name="info" size={18} />帮助与诊断</button>
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="帮助与反馈"
        onClick={openDiagnostics}><Icon name="info" size={18} />帮助与反馈</button>
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="关于 Sage"
        onClick={openAbout}><Icon name="info" size={18} />关于 Sage</button>
      <button type="button" role="menuitem" className="sg-menu-item" aria-label="账号与设置页" onClick={() => { close(); navigate('账号与设置') }}>
        <Icon name="settings" size={18} />账号与设置<kbd className="sidebar-kbd">⌘,</kbd>
      </button>
      </div>
    </PortalFloatingLayer>
    {aboutOpen && <Modal className="sg-about" labelledBy="sage-about-title" onClose={closeAbout} restoreFocus={false}>
      <button type="button" className="icon-button sg-dialog-close" aria-label="关闭关于 Sage" title="关闭关于 Sage" onClick={closeAbout}>
        <Icon name="close" size={18} />
      </button>
      <div className="sg-about-content">
        <SageBrandMark width={72} height={93} className="sg-about-mark" />
        <h2 id="sage-about-title">Sage</h2>
        <dl>
          <dt>版本</dt><dd>{diagnostics?.appVersion ?? '—'}（{diagnostics?.harnessVersion ?? '—'}）</dd>
          <dt>构建</dt><dd>{diagnostics?.profileGeneration ?? '—'}</dd>
          <dt>发布日期</dt><dd>{diagnostics?.manifestSha256Short !== undefined && diagnostics.manifestSha256Short !== null ? `manifest:${diagnostics.manifestSha256Short}` : '—'}</dd>
        </dl>
        <div className="sg-divider" />
        <p>Copyright © 2026 Sage</p>
      </div>
    </Modal>}
  </div>
}
