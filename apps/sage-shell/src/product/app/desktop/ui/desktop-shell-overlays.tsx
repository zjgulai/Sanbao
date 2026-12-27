/** Wave M4 (ADR-0695): Extracted desktop shell overlays (`SearchOverlay`, `FirstAccountModal`,
 *  and `WorkspaceLockModal`) to keep `page.tsx` comfortably under 670 lines. */
import { useEffect, useRef, useState, type RefObject, type ReactNode } from 'react'

import { isRecord } from '../../../../base/record.js'
import type { SageRuntimeStatus } from '../../../contracts.js'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { dismissDesktopBillingFallback, selectDesktopBillingAccount } from '../client/client.js'
import type { DesktopReadState } from '../session/session-controller.js'
import type { Page } from '../desktop-home-content.js'
import { BillingFallbackNoticeBanner, FirstAccountModal } from '../settings/billing-account-modals.js'
import type { SettingsPane } from '../settings/settings-view.js'
import { CommandPaletteModal } from './command-palette-modal.js'
import { Icon } from './icons.js'
import { explainRefusal } from './reason-copy.js'
import { ToplineUpdaterPill } from './topline-updater-pill.js'

export function Zone0ToplineControls({
  state,
  page,
  readOnlyOffline,
  online,
  busy,
  runtimeLabels,
  retry,
  onOpenAbout,
  onOpenDiagnostics,
  onOpenNotifications,
}: {
  readonly state: DesktopReadState
  readonly page: Page
  readonly readOnlyOffline: boolean
  readonly online: boolean
  readonly busy: boolean
  readonly runtimeLabels: Readonly<Record<SageRuntimeStatus, string>>
  readonly retry: () => void
  readonly onOpenAbout: () => void
  readonly onOpenDiagnostics: () => void
  readonly onOpenNotifications: () => void
}): ReactNode {
  return (
    <>
      <ToplineUpdaterPill
        {...(state.kind === 'read' && state.readoutDiagnostics?.updater !== undefined ? { updater: state.readoutDiagnostics.updater } : {})}
        onOpenAbout={onOpenAbout}
      />
      {readOnlyOffline ? (
        <button type="button" className="shell-status" data-runtime="unavailable" data-stale-offline="true"
          aria-label={!online ? '运行状态：离线只读' : '运行状态：连接中断（只读快照）'}
          title="已保留上次同步的只读快照，点击重试恢复连接"
          disabled={busy}
          onClick={retry}>
          <span className="shell-status-dot" aria-hidden="true" />
          {!online ? '离线只读' : '连接中断（只读）'}
        </button>
      ) : state.kind === 'read' ? (
        <button type="button" className="shell-status" data-runtime={state.runtime.status}
          aria-label={`运行状态：${runtimeLabels[state.runtime.status]}`}
          title={state.runtime.message}
          onClick={onOpenDiagnostics}>
          <span className="shell-status-dot" aria-hidden="true" />
          {runtimeLabels[state.runtime.status]}
        </button>
      ) : (
        <button type="button" className="shell-status"
          data-runtime={state.kind === 'loading' ? 'recovering' : 'unavailable'}
          aria-label={state.kind === 'loading' ? '运行状态：连接中' : state.kind === 'blocked' ? '运行状态：连接受限' : '运行状态：未连接'}
          title={state.kind === 'blocked' ? '本机连接异常，点击打开帮助与诊断' : '点击重新连接本机服务'}
          disabled={state.kind === 'loading' && busy}
          onClick={() => { if (state.kind === 'blocked') onOpenDiagnostics(); else retry() }}>
          <span className="shell-status-dot" aria-hidden="true" />
          {state.kind === 'loading' ? '连接中…' : state.kind === 'blocked' ? '连接受限' : '未连接'}
        </button>
      )}
      <button type="button" className="icon-button" aria-label="通知中心" title="通知中心"
        aria-current={page === '通知中心' ? 'page' : undefined}
        onClick={onOpenNotifications}>
        <Icon name="bell" size={16} />
        {state.kind === 'read' && state.notifications?.state === 'read' && state.notifications.unread > 0
          ? <span className="sidebar-badge" aria-label={`未读通知 ${String(state.notifications.unread)}`}>{state.notifications.unread}</span>
          : null}
      </button>
    </>
  )
}

export interface DesktopShellOverlaysProps {
  readonly state: DesktopReadState
  readonly currentPage?: Page
  readonly searchOpen: boolean
  readonly setSearchOpen: (next: boolean) => void
  readonly searchTrigger: RefObject<HTMLButtonElement | null>
  readonly navigate: (next: Page) => void
  readonly setPage: (next: Page) => void
  readonly setComposeNew: (next: boolean) => void
  readonly setSelectedWorkspaceId: (id: string | null) => void
  readonly setInitialExpertId: (id: string | null) => void
  readonly setFocusTaskInput: (updater: (n: number) => number) => void
  readonly setNotice: (text: string) => void
  readonly openMatterFromRoster: (matterRef: string) => void
  readonly openArtifactById: (artifactId: string) => void
  readonly refreshNow: () => void
  readonly billingAccounts?: BillingAccountProjection
  readonly firstAccountConfirmed: boolean
  readonly onConfirmFirstAccount: () => void
  readonly workspaceLocked: boolean
  readonly workspaceLockReason: string | null
  readonly onUnlockWorkspace: () => void
  readonly onOpenSettingsPane?: (pane: SettingsPane) => void
  readonly onInvokeCalculator?: (prompt: string, expertId: string) => void
  readonly onOpenFullSearch?: () => void
}

export function WorkspaceLockModal({
  reason,
  onUnlock,
}: {
  readonly reason: string | null
  readonly onUnlock: () => void
}): ReactNode {
  const headline = reason === 'idle-timeout'
    ? '已闲置超过 15 分钟，工作台已自动锁定'
    : reason === 'system-lock' || reason === 'system-suspend'
      ? '检测到系统锁屏或休眠，工作台已锁定'
      : '工作台已锁定'
  return (
    <div className="ds1-modal-backdrop sage-lockscreen-overlay" role="dialog" aria-modal="true" aria-label="工作台已锁定" data-workspace-lock="true">
      <div className="ds1-modal-card is-switch-confirm">
        <div className="models-section-head">
          <h2><Icon name="settings" size={16} /> {headline}</h2>
        </div>
        <p>锁定期间自动化规则仍在后台按计划执行，未保存的草稿与会话状态已完整保留。</p>
        <div className="ds1-modal-actions">
          <button type="button" className="primary-button" aria-label="解锁工作台" onClick={onUnlock}>
            解锁工作台
          </button>
        </div>
      </div>
    </div>
  )
}

export function DesktopShellOverlays(props: DesktopShellOverlaysProps): ReactNode {
  const {
    state,
    currentPage,
    searchOpen,
    setSearchOpen,
    searchTrigger,
    navigate,
    setPage,
    setInitialExpertId,
    setNotice,
    openMatterFromRoster,
    refreshNow,
    billingAccounts,
    firstAccountConfirmed,
    onConfirmFirstAccount,
    workspaceLocked,
    workspaceLockReason,
    onUnlockWorkspace,
    onOpenSettingsPane,
    onInvokeCalculator,
    onOpenFullSearch,
  } = props

  const [firstSelectBusy, setFirstSelectBusy] = useState(false)
  const [firstSelectError, setFirstSelectError] = useState<{ readonly text: string; readonly reason: string } | null>(null)
  const [fallbackBusy, setFallbackBusy] = useState(false)
  const [fallbackDismissed, setFallbackDismissed] = useState(false)
  const isWebsiteUnlinked = state.kind === 'read' && billingAccounts?.syncErrorKind === 'website_unlinked'
  const [accountUnlinked, setAccountUnlinked] = useState(isWebsiteUnlinked)
  const [activateBusy, setActivateBusy] = useState(false)
  const refreshNowRef = useRef(refreshNow)
  refreshNowRef.current = refreshNow

  useEffect(() => {
    if (billingAccounts?.fallbackNotice != null) setFallbackDismissed(false)
  }, [billingAccounts?.fallbackNotice])

  useEffect(() => {
    setAccountUnlinked(isWebsiteUnlinked)
  }, [isWebsiteUnlinked])

  useEffect(() => {
    if (!accountUnlinked || typeof window === 'undefined' || typeof fetch !== 'function') return
    let active: AbortController | null = null
    const recheck = () => {
      active?.abort()
      const controller = new AbortController()
      active = controller
      void Promise.resolve(fetch('/.sage/cloud-commerce?resource=account', { signal: controller.signal }))
        .then((res) => (res && typeof res.json === 'function' ? res.json() : null))
        .then((body: unknown) => {
          if (!controller.signal.aborted && isRecord(body) && body.state === 'read') {
            setAccountUnlinked(false)
            refreshNowRef.current()
          }
        })
        .catch(() => {})
    }
    const onVisibility = () => { if (typeof document !== 'undefined' && !document.hidden) recheck() }
    window.addEventListener('focus', recheck)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', recheck)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      active?.abort()
    }
  }, [accountUnlinked])

  const openAccountActivation = async (): Promise<void> => {
    if (activateBusy || typeof fetch !== 'function') return
    setActivateBusy(true)
    try {
      await Promise.resolve(fetch('/.sage/cloud-commerce', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'open-website', section: 'account-activate' }),
      }))
    } catch { /* ignore */ } finally {
      setActivateBusy(false)
    }
  }

  const confirmInitialBillingAccount = async (selectedAccountId: string): Promise<void> => {
    if (firstSelectBusy) return
    setFirstSelectBusy(true)
    setFirstSelectError(null)
    try {
      const outcome = await selectDesktopBillingAccount({ accountId: selectedAccountId, confirmInitial: true })
      if (!outcome.ok) {
        const text = explainRefusal('默认计费账户保存未完成', outcome.code)
        setFirstSelectError({ text, reason: outcome.code })
        setNotice(text)
        return
      }
      onConfirmFirstAccount()
      refreshNow()
      setNotice('已设置默认计费账户，可随时在「用量与账单」更改。')
    } finally {
      setFirstSelectBusy(false)
    }
  }

  const dismissOverlayFallback = async (): Promise<void> => {
    if (fallbackBusy) return
    setFallbackBusy(true)
    try {
      const outcome = await dismissDesktopBillingFallback()
      if (!outcome.ok) {
        setNotice(explainRefusal('回退提示未能确认清除', outcome.code))
        return
      }
      setFallbackDismissed(true)
      refreshNow()
    } finally {
      setFallbackBusy(false)
    }
  }

  const pageOwnsFallbackBanner = currentPage === '工作流' || currentPage === '用量与账单' || currentPage === '账号与设置'
  const activationUrl = (billingAccounts as (BillingAccountProjection & { readonly activationUrl?: string }) | undefined)?.activationUrl ?? '/pages/auth.html?return=%2Fstore%2F'

  return (
    <>
      {searchOpen ? (
        <CommandPaletteModal
          searchTrigger={searchTrigger}
          navigate={(next) => { setSearchOpen(false); navigate(next) }}
          onClose={() => { setSearchOpen(false) }}
          onOpenExpert={(expertId) => { setSearchOpen(false); setInitialExpertId(expertId); setPage('专家') }}
          onOpenMatter={(targetMatterRef) => { setSearchOpen(false); openMatterFromRoster(targetMatterRef) }}
          onOpenSettingsPane={(pane) => {
            setSearchOpen(false)
            if (onOpenSettingsPane !== undefined) onOpenSettingsPane(pane)
            else setPage('账号与设置')
          }}
          onInvokeCalculator={(prompt, expertId) => {
            setSearchOpen(false)
            if (onInvokeCalculator !== undefined) onInvokeCalculator(prompt, expertId)
            else { setInitialExpertId(expertId); setPage('专家') }
          }}
          onOpenFullSearch={() => {
            setSearchOpen(false)
            if (onOpenFullSearch !== undefined) onOpenFullSearch()
            else setPage('搜索')
          }}
          {...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {})}
        />
      ) : null}
      {state.kind === 'read' && accountUnlinked ? (
        <div
          className="ds1-banner"
          data-tone="warning"
          role="status"
          data-account-activation-banner="true"
          data-activation-url={activationUrl}
        >
          <span className="ds1-banner-copy">当前云端账号尚未在官网完成首次激活，请前往官网登录后返回 Sage。</span>
          <div className="ds1-banner-actions">
            <button
              type="button"
              className="primary-button"
              data-action="activate-website-account"
              disabled={activateBusy}
              onClick={() => { void openAccountActivation() }}
            >
              打开官网完成首次账号激活 ↗
            </button>
          </div>
        </div>
      ) : null}
      {state.kind === 'read' && !pageOwnsFallbackBanner && billingAccounts?.fallbackNotice != null && !fallbackDismissed ? (
        <BillingFallbackNoticeBanner
          notice={billingAccounts.fallbackNotice}
          busy={fallbackBusy}
          onDismiss={() => { void dismissOverlayFallback() }}
        />
      ) : null}
      {state.kind === 'read' && billingAccounts !== undefined && (billingAccounts.needsInitialSelection || billingAccounts.initialModal === 'first-select') && !firstAccountConfirmed ? (
        <FirstAccountModal
          accounts={billingAccounts.accounts}
          initialSelectedId={billingAccounts.activeBillingAccountId}
          busy={firstSelectBusy}
          errorText={firstSelectError?.text ?? null}
          errorReason={firstSelectError?.reason ?? null}
          onConfirm={(selectedAccountId) => { void confirmInitialBillingAccount(selectedAccountId) }}
        />
      ) : null}
      {workspaceLocked ? (
        <WorkspaceLockModal reason={workspaceLockReason} onUnlock={onUnlockWorkspace} />
      ) : null}
    </>
  )
}
