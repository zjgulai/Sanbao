/** Wave M3 (ADR-0694): DS1-A2/A3/A4/A5b/A5c/B3a/B5 billing account selector, modals & state panels. */
import { useState, type ReactNode } from 'react'
import type { BillingAccountEntry, BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { StatePanel } from '../ui/state-panel.js'

const ROLE_LABEL: Readonly<Record<BillingAccountEntry['role'], string>> = {
  owner: '所有者',
  admin: '计费管理员',
  member: '成员',
}

function formatCredits(value: number | null): string {
  return value === null ? '—' : `${value.toLocaleString('en-US')} credits`
}

export function BillingAccountSelector({
  projection,
  defaultOpen = false,
  disabled = false,
  disabledTitle,
  onRequestSwitch,
}: {
  readonly projection: BillingAccountProjection
  readonly defaultOpen?: boolean
  readonly disabled?: boolean
  readonly disabledTitle?: string
  readonly onRequestSwitch: (targetAccountId: string) => void
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const active = projection.accounts.find((a) => a.accountId === projection.activeBillingAccountId) ?? null
  return (
    <div className="ds1-account-selector" data-ds1-account-selector="true">
      <button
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
              : `本人角色：${ROLE_LABEL[active.role]} · 可用 ${formatCredits(active.availableCredits)}`}
          </small>
        </span>
        <span>{open ? '收起' : '切换'}</span>
      </button>
      {open ? (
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
                  <small>{`${ROLE_LABEL[acc.role]} · 可用 ${formatCredits(acc.availableCredits)}`}</small>
                </span>
                <span className="ds1-num">{statusText}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function FirstAccountModal({
  accounts,
  initialSelectedId,
  onConfirm,
}: {
  readonly accounts: readonly BillingAccountEntry[]
  readonly initialSelectedId?: string | null
  readonly onConfirm: (accountId: string) => void
}): ReactNode {
  const activeAccounts = accounts.filter((a) => a.status === 'active')
  const [selected, setSelected] = useState<string>(
    () => (initialSelectedId && activeAccounts.some((a) => a.accountId === initialSelectedId)
      ? initialSelectedId
      : activeAccounts[0]?.accountId ?? ''),
  )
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
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button"
            disabled={selected === ''}
            onClick={() => onConfirm(selected)}
          >
            确认并进入工作台
          </button>
        </div>
      </div>
    </div>
  )
}

export function SwitchAccountConfirmModal({
  currentAccount,
  targetAccount,
  onCancel,
  onConfirm,
}: {
  readonly currentAccount: BillingAccountEntry | null
  readonly targetAccount: BillingAccountEntry
  readonly onCancel: () => void
  readonly onConfirm: (targetAccountId: string) => void
}): ReactNode {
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
        <div className="ds1-modal-actions">
          <button type="button" className="text-button" onClick={onCancel}>取消</button>
          <button type="button" className="primary-button" onClick={() => onConfirm(targetAccount.accountId)}>确认切换账户</button>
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
}: {
  readonly projection: BillingAccountProjection
  readonly onSwitchPersonal: () => void
  readonly onRefresh: () => void
  readonly onOpenWebsite?: () => void
  readonly onRelogin?: () => void
}): ReactNode {
  if (projection.syncState === 'auth_error') {
    const title = projection.syncErrorKind === 'signed_out'
      ? '尚未登录 Sage 云端账号'
      : projection.syncErrorKind === 'website_unlinked'
        ? '当前账号尚未关联官网计费账户'
        : '云端登录已过期'
    return (
      <div className="ds1-state-wrap" data-ds1-screen="ds1-b3a">
        <StatePanel
          tone="denied"
          icon="user"
          title={title}
          detail="本机任务、草稿与已下载成果均不受影响；重新登录后即可同步余额与账单。"
          primary={{ label: '重新登录 Sage 账号', onClick: () => onRelogin?.() }}
          secondary={{ label: '重试同步', onClick: onRefresh }}
        />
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
