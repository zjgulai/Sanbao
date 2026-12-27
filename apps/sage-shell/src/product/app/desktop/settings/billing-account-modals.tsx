/** Wave M3 (ADR-0694): DS1-A2/A3/A4/A5b/A5c/B3a/B5 billing account selector, modals & state panels. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  BillingAccountEntry,
  BillingAccountProjection,
  BillingAccountStatus,
  BillingFallbackNotice,
} from '../../../../domain/billing-account-state.js'
import { formatDesktopCreditDisplay, type DesktopCloudBillingSnapshot } from '../client/client-commerce-settings-parsers.js'
import { runDesktopUpdaterAction } from '../session/governance.js'
import { Button } from '../ui/button.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { PortalFloatingLayer } from '../ui/portal-layer.js'
import { StatePanel } from '../ui/state-panel.js'

export const BILLING_ROLE_LABEL: Readonly<Record<BillingAccountEntry['role'], string>> = {
  owner: '所有者',
  admin: '计费管理员',
  member: '成员',
}

export const BILLING_STATUS_LABEL: Readonly<Record<BillingAccountStatus, string>> = {
  active: '正常',
  disabled: '已停用',
  expired: '已过期',
  frozen: '已冻结',
}

function formatCredits(value: number | string | null): string {
  const formatted = formatDesktopCreditDisplay(value)
  return formatted === '—' ? '—' : `${formatted} credits`
}

export function BillingAccountSelector({
  projection,
  defaultOpen = false,
  disabled = false,
  disabledTitle,
  onRequestSwitch,
  onOpenLedger,
}: {
  readonly projection: BillingAccountProjection
  readonly defaultOpen?: boolean
  readonly disabled?: boolean
  readonly disabledTitle?: string
  readonly onRequestSwitch: (targetAccountId: string) => void
  readonly onOpenLedger?: () => void
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const floatingRef = useRef<HTMLDivElement>(null)
  const active = projection.accounts.find((a) => a.accountId === projection.activeBillingAccountId) ?? null
  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || isImeComposing(event)) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    const onOutside = (event: Event): void => {
      if (
        event.target instanceof Node
        && !rootRef.current?.contains(event.target)
        && !floatingRef.current?.contains(event.target)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('click', onOutside)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('click', onOutside)
    }
  }, [open])
  return (
    <div className="ds1-account-selector" ref={rootRef} data-ds1-account-selector="true">
      <button
        ref={triggerRef}
        type="button"
        className={`ds1-account-trigger${disabled ? ' ds1-solid-disabled' : ''}`}
        aria-label="切换计费账户"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        title={disabled ? (disabledTitle ?? '同步恢复后可切换计费账户') : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ds1-account-trigger-meta">
          <strong>{active === null ? '未选择计费账户' : `${active.displayName} · ${active.planLabel}`}</strong>
          <small>
            {active === null
              ? '请选择默认计费主体'
              : `本人角色：${BILLING_ROLE_LABEL[active.role]} · 可用 ${formatCredits(active.availableCredits)}`}
          </small>
        </span>
        <span>{open ? '收起' : '切换'}</span>
      </button>
      <PortalFloatingLayer
        anchorRef={triggerRef}
        floatingRef={floatingRef}
        open={open}
        preferredVertical="below"
        preferredHorizontal="start"
        gap={6}
        className="sg-portal-billing-layer"
      >
        <div className="ds1-account-popover" role="listbox" aria-label="计费账户列表" data-ds1-account-popover="true">
          {projection.accounts.map((acc) => {
            const isSelected = acc.accountId === projection.activeBillingAccountId
            const isUnavailable = acc.status !== 'active'
            const statusText = acc.status === 'disabled'
              ? '席位已停用（不可选）'
              : acc.status === 'expired'
                ? '授权已过期（不可选）'
                : acc.status === 'frozen'
                  ? '账户已冻结（不可选）'
                  : isSelected
                    ? '当前使用'
                    : '可切换'
            return (
              <button
                key={acc.accountId}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={isUnavailable}
                title={isUnavailable ? (acc.disabledReason ?? statusText) : undefined}
                className={`ds1-account-option${isSelected ? ' is-active' : ''}${isUnavailable ? ' is-disabled' : ''}`}
                onClick={() => {
                  if (isUnavailable) return
                  setOpen(false)
                  if (!isSelected) onRequestSwitch(acc.accountId)
                }}
              >
                <span className="ds1-account-option-copy">
                  <strong>{`${acc.displayName} · ${acc.planLabel}`}</strong>
                  <small>{`${BILLING_ROLE_LABEL[acc.role]} · 可用 ${formatCredits(acc.availableCredits)}`}</small>
                </span>
                <span className="ds1-num">{statusText}</span>
              </button>
            )
          })}
          {onOpenLedger !== undefined ? (
            <button
              type="button"
              className="text-button"
              data-testid="ds1-a2-open-ledger"
              onClick={() => { setOpen(false); onOpenLedger() }}
            >
              查看用量详情 →
            </button>
          ) : null}
        </div>
      </PortalFloatingLayer>
    </div>
  )
}

export function FirstAccountModal({
  accounts,
  initialSelectedId,
  busy = false,
  errorText = null,
  errorReason,
  onConfirm,
  onCancel,
}: {
  readonly accounts: readonly BillingAccountEntry[]
  readonly initialSelectedId?: string | null
  readonly busy?: boolean
  readonly errorText?: string | null
  readonly errorReason?: string | null
  readonly onConfirm: (accountId: string) => void
  readonly onCancel?: () => void
}): ReactNode {
  const activeAccounts = accounts.filter((a) => a.status === 'active')
  const [selected, setSelected] = useState<string>(
    () => (initialSelectedId && activeAccounts.some((a) => a.accountId === initialSelectedId)
      ? initialSelectedId
      : activeAccounts[0]?.accountId ?? ''),
  )
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || busyRef.current) return
      if (cancelRef.current === undefined) return
      event.preventDefault()
      event.stopPropagation()
      cancelRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected === true && cancelRef.current !== undefined) opener.focus()
    }
  }, [])
  return (
    <div className="ds1-modal-backdrop" role="presentation" data-ds1-modal="first-select">
      <div className="ds1-modal-card is-first-select" role="dialog" aria-modal="true" aria-label="选择默认计费账户">
        <h2>选择默认计费账户</h2>
        <p>选择默认用于云端工作流与市场资源的计费主体；之后可随时在设置或报价确认前切换。</p>
        <div className="ds1-modal-options" role="radiogroup" aria-label="默认计费账户选项">
          {activeAccounts.map((acc) => {
            const isSelected = acc.accountId === selected
            return (
              <button
                key={acc.accountId}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={busy}
                className={`ds1-modal-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => setSelected(acc.accountId)}
              >
                <span className="ds1-modal-option-copy">
                  <strong>{`${acc.displayName}（${acc.kind === 'enterprise' ? 'Teams' : 'Pro+'}）`}</strong>
                  <small>{acc.kind === 'enterprise' ? '从企业 Teams 共享额度池扣除，账单统一归属企业主体。' : '优先使用个人 Pro+ 月度额度，超出后可按需加购。'}</small>
                </span>
                <span className="ds1-modal-option-credits">{formatCredits(acc.availableCredits)}</span>
              </button>
            )
          })}
        </div>
        {errorText !== null && errorText !== '' ? (
          <p role="alert" {...(errorReason === undefined || errorReason === null ? {} : { 'data-reason': errorReason })}>
            {errorText}
          </p>
        ) : null}
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button"
            disabled={selected === '' || busy}
            onClick={() => onConfirm(selected)}
          >
            {busy ? '正在确认…' : '确认并进入工作台'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function SwitchAccountConfirmModal({
  currentAccount,
  targetAccount,
  busy = false,
  errorText = null,
  errorReason,
  onCancel,
  onConfirm,
}: {
  readonly currentAccount: BillingAccountEntry | null
  readonly targetAccount: BillingAccountEntry
  readonly busy?: boolean
  readonly errorText?: string | null
  readonly errorReason?: string | null
  readonly onCancel: () => void
  readonly onConfirm: (targetAccountId: string) => void
}): ReactNode {
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || busyRef.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [])
  return (
    <div className="ds1-modal-backdrop" role="presentation" data-ds1-modal="switch-confirm">
      <div className="ds1-modal-card is-switch-confirm" role="dialog" aria-modal="true" aria-label="确认切换默认计费账户？">
        <h2>确认切换默认计费账户？</h2>
        <div className="ds1-compare-grid">
          <div className="ds1-compare-cell">
            <span>切换前</span>
            <strong>{currentAccount ? `${currentAccount.displayName}` : '未选择'}</strong>
            <small>{currentAccount ? `可用 ${formatCredits(currentAccount.availableCredits)}` : '—'}</small>
          </div>
          <div className="ds1-compare-cell">
            <span>切换后</span>
            <strong>{targetAccount.displayName}</strong>
            <small>{`可用 ${formatCredits(targetAccount.availableCredits)}`}</small>
          </div>
        </div>
        <p>仅对后续新发起的任务与工作流报价生效，已在运行中的任务继续沿用启动时锁定的原计费账户。</p>
        {errorText !== null && errorText !== '' ? (
          <p role="alert" {...(errorReason === undefined || errorReason === null ? {} : { 'data-reason': errorReason })}>
            {errorText}
          </p>
        ) : null}
        <div className="ds1-modal-actions">
          <button type="button" className="text-button" disabled={busy} onClick={onCancel}>取消</button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => onConfirm(targetAccount.accountId)}>
            {busy ? '正在切换…' : '确认切换账户'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function BillingAccountStatusView({
  projection,
  onSwitchPersonal,
  onRefresh,
  onOpenWebsite,
  onRelogin,
  checkForUpdates = () => runDesktopUpdaterAction({ action: 'check' }),
}: {
  readonly projection: BillingAccountProjection
  readonly onSwitchPersonal: () => void
  readonly onRefresh: () => void
  readonly onOpenWebsite?: () => void
  readonly onRelogin?: () => void
  readonly checkForUpdates?: () => Promise<{
    readonly state: 'ok' | 'refused'
    readonly code?: string
    readonly status?: {
      readonly state: string
      readonly currentVersion: string
      readonly availableVersion: string | null
      readonly reason: string | null
    }
  }>
}): ReactNode {
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateMessage, setUpdateMessage] = useState<string | null>(null)
  const handleCheckForUpdates = (): void => {
    if (updateBusy) return
    setUpdateBusy(true)
    setUpdateMessage(null)
    void checkForUpdates().then((outcome) => {
      if (outcome.state === 'refused') {
        setUpdateMessage(outcome.code === 'updater-disabled-unnotarized' || outcome.code === 'updater-unsupported-platform' || outcome.code === 'updater-unconfigured'
          ? '当前构建不支持应用内自动更新，请使用下方「前往官网下载」。'
          : '暂时没能检查更新，请稍后重试，或使用下方「前往官网下载」。')
        return
      }
      const status = outcome.status
      if (status === undefined) {
        setUpdateMessage('已发起更新检查，请稍后在设置中查看状态，或使用下方「前往官网下载」。')
        return
      }
      if (status.state === 'available' || status.state === 'downloading' || status.state === 'downloaded') {
        const version = status.availableVersion ? ` v${status.availableVersion}` : ''
        setUpdateMessage(status.state === 'downloaded'
          ? `最新版本${version} 已下载完成，请前往设置 · 关于安装并重启。`
          : `发现新版本${version}，正在应用内下载；也可以使用下方「前往官网下载」。`)
        return
      }
      if (status.state === 'up-to-date') {
        setUpdateMessage(`当前已是最新版本（v${status.currentVersion}）；如仍提示需升级，请前往官网下载。`)
        return
      }
      setUpdateMessage('当前未发现可用的应用内更新，请使用下方「前往官网下载」。')
    }).catch(() => {
      setUpdateMessage('暂时没能检查更新，请稍后重试，或使用下方「前往官网下载」。')
    }).finally(() => {
      setUpdateBusy(false)
    })
  }
  if (projection.syncState === 'auth_error') {
    const needsUpgrade = projection.syncErrorKind === 'upgrade_required'
    const needsWebsiteActivation = projection.syncErrorKind === 'website_unlinked'
    const title = projection.syncErrorKind === 'signed_out'
      ? '尚未登录 Sage 云端账号'
      : needsWebsiteActivation
        ? '当前账号尚未关联官网计费账户'
        : needsUpgrade
          ? '当前桌面端版本需要升级'
          : '云端登录已过期'
    const detail = needsUpgrade
      ? '本机任务、草稿与已下载成果均不受影响；安装最新版本桌面端后即可恢复云端同步。'
      : needsWebsiteActivation
        ? '请先在官网完成首次账号激活，返回后即可同步余额与账单；本机任务、草稿与已下载成果均不受影响。'
        : '本机任务、草稿与已下载成果均不受影响；重新登录后即可同步余额与账单。'
    return (
      <div className="ds1-state-wrap" data-ds1-screen="ds1-b3a">
        {needsUpgrade ? (
          <>
            <div className="state-panel" role="status" data-tone="denied">
              <span className="state-panel-icon" aria-hidden="true"><Icon name="user" size={18} /></span>
              <h3>{title}</h3>
              <p>{detail}</p>
              <div className="state-panel-actions">
                <Button variant="primary" busy={updateBusy} disabled={updateBusy} onClick={handleCheckForUpdates}>
                  {updateBusy ? '正在检查更新…' : '检查更新'}
                </Button>
                <Button variant="secondary" disabled={updateBusy} onClick={() => onOpenWebsite?.()}>
                  前往官网下载
                </Button>
              </div>
            </div>
            {updateMessage !== null ? (
              <p role="status" data-updater-check-status="true" className="page-note">
                {updateMessage}
                {updateMessage.includes('当前已是最新版本') ? (
                  <>
                    {' '}
                    <Button variant="secondary" disabled={updateBusy} onClick={onRefresh}>刷新状态</Button>
                  </>
                ) : null}
              </p>
            ) : null}
          </>
        ) : (
          <StatePanel
            tone="denied"
            icon="user"
            title={title}
            detail={detail}
            primary={needsWebsiteActivation
              ? {
                  label: '打开官网完成首次账号激活 ↗',
                  onClick: () => {
                    void fetch('/.sage/cloud-commerce', {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ action: 'open-website', section: 'account-activate' }),
                    }).catch(() => {})
                  },
                }
              : { label: '重新登录 Sage 账号', onClick: () => onRelogin?.() }}
            secondary={{ label: needsWebsiteActivation ? '刷新状态' : '重试同步', onClick: onRefresh }}
          />
        )}
      </div>
    )
  }
  if (projection.accountState === 'none_available') {
    return (
      <div className="ds1-state-wrap" data-ds1-screen="ds1-a5c">
        <StatePanel
          tone="empty"
          icon="user"
          title="这个账户还没有可用的计费账户"
          detail="请先在官网完成开通或加入企业，返回刷新后即可使用云端工作流；本机能力不受影响。"
          primary={{ label: '前往官网开通', onClick: () => onOpenWebsite?.() }}
          secondary={{ label: '刷新状态', onClick: onRefresh }}
        />
      </div>
    )
  }
  if (projection.accountState === 'unavailable' || projection.accountState === 'unselected') {
    const isUnselected = projection.accountState === 'unselected'
    return (
      <div className="ds1-state-wrap" data-ds1-screen="ds1-a5b">
        <StatePanel
          tone="unavailable"
          icon="clock"
          title={isUnselected ? '尚未选择默认计费账户' : '所选计费账户暂不可用'}
          detail={isUnselected
            ? '当前账号下有多个计费主体，请切换至个人账户或指定可用主体后继续。'
            : '当前企业计费账户已冻结或授权不可用，请切换为个人计费账户或稍后刷新状态。'}
          primary={{ label: '切换为个人计费账户', onClick: onSwitchPersonal }}
          secondary={{ label: '刷新状态', onClick: onRefresh }}
        />
      </div>
    )
  }
  return null
}

export function BillingSyncOfflineBanner({
  lastSyncedAt,
  onRetry,
}: {
  readonly lastSyncedAt?: string | null | undefined
  readonly onRetry: () => void
}): ReactNode {
  return (
    <div className="ds1-banner" data-tone="warning" role="status" data-ds1-screen="ds1-b5">
      <div className="ds1-banner-copy">
        <strong>连接中断 · 本地只读</strong>
        <span>{` — 余额暂时没读到，重试后再报价。${lastSyncedAt ? `（上次同步：${lastSyncedAt}）` : '（暂无历史快照，余额显示 —）'}`}</span>
      </div>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onRetry}>重试</button>
      </div>
    </div>
  )
}

export function BillingRateLimitBanner({
  code,
  retryAfterSeconds,
  hasCachedSnapshot,
  lastSyncedAt,
  onRetry,
}: {
  readonly code: string
  readonly retryAfterSeconds: number | null
  readonly hasCachedSnapshot: boolean
  readonly lastSyncedAt?: string | null | undefined
  readonly onRetry: () => void
}): ReactNode {
  const retryClause = retryAfterSeconds !== null && retryAfterSeconds > 0
    ? `请于 ${String(retryAfterSeconds)} 秒后重试`
    : '请稍后重试'
  const cacheClause = hasCachedSnapshot
    ? `已保留上次同步余额快照${lastSyncedAt ? `（${lastSyncedAt}）` : ''}`
    : '暂无历史余额快照，当前显示 —'
  return (
    <div
      className="ds1-banner"
      data-tone="warning"
      role="status"
      data-rate-limited="true"
      data-reason={code}
      data-ds1-screen="ds1-b5"
    >
      <div className="ds1-banner-copy ds1-num">
        <strong>请求过于频繁 · 稍后重试</strong>
        <span>{` — ${retryClause}；${cacheClause}。`}</span>
      </div>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onRetry}>稍后重试</button>
      </div>
    </div>
  )
}

export function BillingFallbackNoticeBanner({
  notice,
  busy = false,
  onDismiss,
}: {
  readonly notice: BillingFallbackNotice
  readonly busy?: boolean
  readonly onDismiss: () => void
}): ReactNode {
  return (
    <div className="ds1-banner" data-tone="warning" role="status" data-ds1-screen="ds1-a5a">
      <span className="ds1-banner-copy">
        {`原企业计费账户「${notice.previousAccountName}」${notice.reason}，已自动切换至「${notice.fallbackAccountName}」以免中断工作`}
      </span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" disabled={busy} onClick={onDismiss}>知道了</button>
      </div>
    </div>
  )
}

export function BillingActionNoticeBanner({
  notice,
  onClose,
}: {
  readonly notice: { readonly text: string; readonly reason?: string; readonly tone: 'warning' | 'info' }
  readonly onClose: () => void
}): ReactNode {
  return (
    <div
      className="ds1-banner"
      data-tone={notice.tone === 'warning' ? 'warning' : undefined}
      role={notice.tone === 'warning' ? 'alert' : 'status'}
      {...(notice.reason === undefined ? {} : { 'data-reason': notice.reason })}
    >
      <span className="ds1-banner-copy">{notice.text}</span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onClose}>关闭</button>
      </div>
    </div>
  )
}

export function CloudLedgerKpiCard({
  billing,
  account,
  rateLimited,
  syncOffline,
  fallbackSyncedAt,
  onOpenLedger,
}: {
  readonly billing: DesktopCloudBillingSnapshot | null
  readonly account: BillingAccountEntry | null
  readonly rateLimited: boolean
  readonly syncOffline: boolean
  readonly fallbackSyncedAt?: string | null | undefined
  readonly onOpenLedger?: () => void
}): ReactNode {
  const ctx = billing?.accountContext ?? null
  const kind = ctx?.kind ?? account?.kind ?? null
  const role = ctx?.role ?? account?.role ?? null
  const name = ctx?.tenantName ?? account?.displayName ?? (billing?.displayName || null)
  const plan = billing?.planLabel ?? account?.planLabel ?? null
  const status = account?.status ?? billing?.accountStatus ?? null
  const syncedAt = billing?.syncedAt ?? fallbackSyncedAt ?? null
  const available = billing !== null
    ? formatDesktopCreditDisplay(billing.credits.available)
    : rateLimited || syncOffline
      ? '—'
      : formatDesktopCreditDisplay(account?.availableCredits ?? null)
  const consumed = billing !== null ? formatDesktopCreditDisplay(billing.credits.consumed) : '—'
  const reserved = billing !== null ? formatDesktopCreditDisplay(billing.credits.reserved) : '—'
  const sharedQuota = billing !== null && billing.credits.sharedPoolQuota !== null
    ? formatDesktopCreditDisplay(billing.credits.sharedPoolQuota)
    : rateLimited && billing === null
      ? '—'
      : formatDesktopCreditDisplay(account?.cycleQuotaCredits ?? null)
  const consumedNum = billing !== null ? Number(String(billing.credits.consumed).replaceAll(',', '')) : Number.NaN
  const quotaNum = billing !== null && billing.credits.sharedPoolQuota !== null
    ? Number(String(billing.credits.sharedPoolQuota).replaceAll(',', ''))
    : (account?.cycleQuotaCredits ?? Number.NaN)
  const consumedPct = Number.isFinite(consumedNum) && Number.isFinite(quotaNum) && quotaNum > 0
    ? ((consumedNum / quotaNum) * 100).toFixed(1)
    : null
  const summary = [
    name,
    kind === 'enterprise' ? '企业账户' : kind === 'personal' ? '个人账户' : null,
    plan,
    role === null ? null : `角色：${BILLING_ROLE_LABEL[role]}`,
    status === null ? null : `状态：${BILLING_STATUS_LABEL[status]}`,
    syncedAt === null ? null : `同步：${syncedAt}`,
  ].filter((part): part is string => part !== null && part !== '').join(' · ')

  return (
    <div className="usage-ledger-strip ds1-num" role="region" aria-label="云端计费账本" data-cloud-ledger-card="true">
      <div className="usage-ledger-tiles">
        <section className="usage-kpi-card" aria-label="可用余额">
          <h2>可用余额</h2>
          <p className="usage-kpi-value ds1-num">
            <strong data-ledger-available="true">{available}</strong>
            <span>credits</span>
          </p>
          <p className="usage-kpi-sub ds1-num">
            {sharedQuota === '—' ? '实际扣费以云端账户为准' : `共享池配额 ${sharedQuota} credits`}
          </p>
        </section>
        <section className="usage-kpi-card" aria-label="本期已用与占比">
          <h2>本期已用与占比</h2>
          <p className="usage-kpi-value ds1-num">
            <strong>{consumed}</strong>
            <span>{consumedPct === null ? 'credits' : `credits · ${consumedPct}%`}</span>
          </p>
          {consumedPct === null ? (
            <p className="usage-kpi-sub ds1-num">占比暂不可读</p>
          ) : (
            <div className="usage-bar is-slim" role="img" aria-label={`本期已用占比 ${consumedPct}%`}>
              <span style={{ width: `${Math.min(100, Number(consumedPct))}%` }} />
            </div>
          )}
        </section>
        <section className="usage-kpi-card" aria-label="预留结算中">
          <h2>预留结算中</h2>
          <p className="usage-kpi-value ds1-num">
            <strong>{reserved}</strong>
            <span>credits</span>
          </p>
          <p className="usage-kpi-sub ds1-num" data-ledger-breakdown="true">
            {`本期已消耗 ${consumed} · 预留冻结 ${reserved}${sharedQuota === '—' ? '' : ` · 共享池配额 ${sharedQuota}`}`}
          </p>
        </section>
      </div>
      {summary !== '' || onOpenLedger !== undefined ? (
        <div className="usage-ledger-meta-row">
          {summary !== '' ? <p className="usage-kpi-sub ds1-num" data-ledger-context="true">{summary}</p> : <span />}
          {onOpenLedger !== undefined ? (
            <button type="button" className="text-button" onClick={onOpenLedger}>查看用量详情 →</button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
