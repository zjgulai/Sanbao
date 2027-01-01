import { useEffect, useState, type ReactNode } from 'react'

import {
  ONBOARDING_CATEGORIES,
  ONBOARDING_CHANNELS,
  ONBOARDING_CURRENCIES,
  ONBOARDING_MARKETS,
  type OnboardingCurrency,
} from '../../../../appservice/contracts.js'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import {
  fetchDesktopBillingAccounts,
  fetchDesktopCloudBilling,
  formatDesktopCreditDisplay,
  selectDesktopBillingAccount,
  type DesktopCloudBillingSnapshot,
  type DesktopReadoutDiagnostics,
} from '../client/client.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { resolveDocumentDisplayVersion } from '../../../shipped-version.js'
import { BILLING_ROLE_LABEL, BILLING_STATUS_LABEL } from './billing-account-modals.js'
import {
  CloudAccountSection,
  dispatchCloudAuthInvalidated,
  isAuthInvalidationCode,
  resolveProjectionAuthInvalidationCode,
} from './cloud-account-section.js'
import type { SettingsController } from './settings-controller.js'

export interface SettingsProfileAccountProps {
  readonly auth: 'signed-in' | 'signed-out' | 'pending'
  readonly busy: boolean
  readonly onAction: (action: 'login' | 'logout') => void | Promise<void>
  readonly onRefresh?: () => void | Promise<void>
}

function toggleListItem(list: readonly string[], item: string): readonly string[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]
}

export function ProfilePane({
  account,
  settings,
  diagnostics,
  billingAccounts,
  cloudBilling,
  onRefreshState,
  onOpenUsage,
}: {
  readonly account: SettingsProfileAccountProps | undefined
  readonly settings?: SettingsController
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly billingAccounts?: BillingAccountProjection | null
  readonly cloudBilling?: DesktopCloudBillingSnapshot | null
  readonly onRefreshState?: () => void
  readonly onOpenUsage?: () => void
}): ReactNode {
  const [settingsSnap, setSettingsSnap] = useState(() => settings?.snapshot() ?? null)
  const [dirty, setDirty] = useState(false)
  const [roleTitle, setRoleTitle] = useState('')
  const [defaultCurrency, setDefaultCurrency] = useState<OnboardingCurrency | ''>('')
  const [markets, setMarkets] = useState<readonly string[]>([])
  const [channels, setChannels] = useState<readonly string[]>([])
  const [categories, setCategories] = useState<readonly string[]>([])
  const [newMarket, setNewMarket] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveNote, setSaveNote] = useState('')

  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((next) => {
      setSettingsSnap(next)
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])

  const onboarding = settingsSnap?.read.kind === 'read' ? settingsSnap.read.value.onboarding : null

  useEffect(() => {
    if (dirty || onboarding === null) return
    setRoleTitle(onboarding.roleTitle ?? '')
    setDefaultCurrency(onboarding.defaultCurrency ?? '')
    setMarkets(onboarding.markets)
    setChannels(onboarding.channels)
    setCategories(onboarding.categories)
  }, [dirty, onboarding])

  const scopeItems = onboarding === null
    ? []
    : [...onboarding.markets, ...onboarding.channels, ...onboarding.categories].filter((part) => part.trim() !== '')
  const displayVersion = resolveDocumentDisplayVersion(diagnostics?.appVersion)
  const authLabel = account === undefined
    ? '身份状态未知'
    : ({ 'signed-in': '已登录', 'signed-out': '未登录', pending: '登录中' } as const)[account.auth]
  const canSave = settings !== undefined && settings.saveOnboarding !== undefined && settingsSnap?.read.kind === 'read' && !busy

  const handleSave = (): void => {
    if (!canSave || settings?.saveOnboarding === undefined) return
    setBusy(true)
    setSaveNote('')
    void settings.saveOnboarding({
      roleTitle: roleTitle.trim(),
      ...(defaultCurrency === '' ? {} : { defaultCurrency }),
      markets,
      channels,
      categories,
    }).then((result) => {
      setBusy(false)
      if (result.outcome === 'saved') {
        setDirty(false)
        setSaveNote('资料已保存。')
      } else {
        setSaveNote('没保存成功，请重试。')
      }
    }, () => {
      setBusy(false)
      setSaveNote('没保存成功，请重试。')
    })
  }

  const addTag = (raw: string, list: readonly string[], setter: (next: readonly string[]) => void, clear: () => void): void => {
    const trimmed = raw.trim()
    if (trimmed === '') return
    if (!list.includes(trimmed)) {
      setDirty(true)
      setSaveNote('')
      setter([...list, trimmed])
    }
    clear()
  }
  const [liveProjection, setLiveProjection] = useState<BillingAccountProjection | null>(null)
  const [liveBilling, setLiveBilling] = useState<DesktopCloudBillingSnapshot | null>(() => cloudBilling ?? null)
  const [rateLimitHint, setRateLimitHint] = useState<string | null>(null)
  const [revokedNote, setRevokedNote] = useState<string | null>(null)
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null)
  const [accountSwitchNote, setAccountSwitchNote] = useState<{ readonly text: string; readonly reason?: string } | null>(null)

  useEffect(() => {
    if (cloudBilling !== undefined && cloudBilling !== null) setLiveBilling(cloudBilling)
  }, [cloudBilling])

  useEffect(() => {
    if (account?.auth !== 'signed-in') {
      setRevokedNote(null)
      return
    }
    if (account.busy) return
    const controller = new AbortController()
    void (async () => {
      const [acctRes, billRes] = await Promise.all([
        fetchDesktopBillingAccounts(controller.signal),
        fetchDesktopCloudBilling(controller.signal),
      ])
      if (controller.signal.aborted) return
      let rlHint: string | null = null
      const acctInvalidCode = acctRes.kind === 'refused' && isAuthInvalidationCode(acctRes.code)
        ? acctRes.code
        : acctRes.kind === 'read'
          ? resolveProjectionAuthInvalidationCode(acctRes.projection)
          : null
      const billInvalidCode = billRes.kind === 'refused' && isAuthInvalidationCode(billRes.code)
        ? billRes.code
        : null
      const invalidCode = acctInvalidCode === 'desktop-token-revoked' || billInvalidCode === 'desktop-token-revoked'
        ? 'desktop-token-revoked'
        : acctInvalidCode ?? billInvalidCode
      if (acctRes.kind === 'read') {
        setLiveProjection(acctRes.projection)
        if (acctRes.rateLimited) {
          rlHint = acctRes.retryAfterSeconds !== null ? `请求频繁，请 ${String(acctRes.retryAfterSeconds)} 秒后重试` : '请求频繁，请稍后重试'
        }
      } else if (acctRes.kind === 'rate-limited') {
        if (acctRes.cachedProjection !== null) setLiveProjection(acctRes.cachedProjection)
        rlHint = acctRes.retryAfterSeconds !== null ? `请求频繁，请 ${String(acctRes.retryAfterSeconds)} 秒后重试` : '请求频繁，请稍后重试'
      }
      if (invalidCode !== null) {
        dispatchCloudAuthInvalidated(invalidCode)
        setLiveBilling(null)
        if (invalidCode === 'desktop-token-revoked') {
          setRevokedNote('当前登录已在其他设备撤销，请重新登录 Sage 账号。')
        }
      } else if (billRes.kind === 'read') {
        setLiveBilling(billRes.snapshot)
        setRevokedNote(null)
      } else if (billRes.kind === 'rate-limited') {
        if (billRes.cachedSnapshot !== null) setLiveBilling(billRes.cachedSnapshot)
        rlHint = billRes.retryAfterSeconds !== null ? `请求频繁，请 ${String(billRes.retryAfterSeconds)} 秒后重试` : '请求频繁，请稍后重试'
      }
      setRateLimitHint(rlHint)
    })()
    return () => { controller.abort() }
  }, [account?.auth, account?.busy])

  const effectiveProjection = liveProjection ?? billingAccounts ?? null
  const activeAccount = effectiveProjection?.accounts.find((entry) => entry.accountId === effectiveProjection.activeBillingAccountId) ?? null
  const matchedBilling = liveBilling !== null && (activeAccount === null || liveBilling.accountId === activeAccount.accountId)
    ? liveBilling
    : null

  const switchBillingAccountFromProfile = async (targetAccountId: string): Promise<void> => {
    if (switchingAccountId !== null || targetAccountId === effectiveProjection?.activeBillingAccountId) return
    setSwitchingAccountId(targetAccountId)
    setAccountSwitchNote(null)
    try {
      const outcome = await selectDesktopBillingAccount({ accountId: targetAccountId, confirmInitial: true })
      if (!outcome.ok) {
        setAccountSwitchNote({ text: explainRefusal('切换计费账户未完成', outcome.code), reason: outcome.code })
        return
      }
      if (outcome.projection !== null) setLiveProjection(outcome.projection)
      const [acctRes, billRes] = await Promise.all([fetchDesktopBillingAccounts(), fetchDesktopCloudBilling()])
      if (acctRes.kind === 'read') setLiveProjection(acctRes.projection)
      if (billRes.kind === 'read') setLiveBilling(billRes.snapshot)
      else if (billRes.kind === 'rate-limited') setLiveBilling(billRes.cachedSnapshot)
      else setLiveBilling(null)
      setAccountSwitchNote({ text: '已更新默认计费账户。' })
      onRefreshState?.()
    } finally {
      setSwitchingAccountId(null)
    }
  }

  return (
    <section className="settings-observed settings-profile" aria-label="个人资料">
      <header>
        <div className="settings-pane-head">
          <h2>个人资料</h2>
          <div className="ds1-banner-actions">
            {saveNote === '资料已保存。' ? <span className="settings-saved-pill" role="status">✓ 已保存</span> : null}
            <button
              type="button"
              className="primary-button"
              aria-label="保存资料"
              disabled={!canSave}
              onClick={handleSave}
            >
              {busy ? '正在保存…' : '保存资料'}
            </button>
          </div>
        </div>
        <p>管理当前登录身份与跨境业务经营范围，不会显示密码或密钥。</p>
      </header>

      <div className="settings-group-block">
        <h3 className="settings-group-eyebrow">当前账号</h3>
        <section className="settings-grouped-card" aria-label="身份">
          <div className="settings-grouped-row settings-profile-row">
            <div className="settings-profile-identity">
              <span className="settings-profile-avatar" data-avatar-kind="human" aria-hidden="true">李</span>
              <span><strong>{authLabel}</strong><small>Sage 桌面账号</small></span>
            </div>
            {account !== undefined && account.auth !== 'pending'
              ? <button type="button" className={account.auth === 'signed-in' ? 'text-button danger-button' : 'primary-button'} disabled={account.busy}
                aria-label={account.auth === 'signed-in' ? '退出登录' : '登录'}
                onClick={() => { void account.onAction(account.auth === 'signed-in' ? 'logout' : 'login') }}>
                {account.auth === 'signed-in' ? '退出登录' : '登录'}
              </button>
              : null}
            {account !== undefined && account.auth === 'pending' && account.onRefresh !== undefined
              ? <button type="button" className="text-button" disabled={account.busy}
                aria-label="重新读取身份状态" onClick={() => { void account.onRefresh?.() }}>
                重新读取身份状态
              </button>
              : null}
          </div>
        </section>
      </div>

      {account !== undefined ? <CloudAccountSection auth={account.auth} busy={account.busy} /> : null}

      <div className="settings-group-block">
        <h3 className="settings-group-eyebrow">经营范围与默认业务上下文</h3>
        <section className="settings-grouped-card" aria-label="经营范围与默认业务上下文">
          <div className="settings-grouped-row is-column">
            <div className="settings-profile-fields">
              <label className="settings-inline-field">
                <span>岗位职责</span>
                <input
                  type="text"
                  className="settings-field-well"
                  aria-label="岗位职责"
                  maxLength={60}
                  placeholder="例如：欧洲跨境运营负责人"
                  value={roleTitle}
                  disabled={!canSave}
                  onChange={(event) => {
                    setDirty(true)
                    setSaveNote('')
                    setRoleTitle(event.currentTarget.value)
                  }}
                />
              </label>
              <label className="settings-inline-field">
                <span>默认结算币种</span>
                <select
                  className="settings-field-well"
                  aria-label="默认结算币种"
                  value={defaultCurrency}
                  disabled={!canSave}
                  onChange={(event) => {
                    setDirty(true)
                    setSaveNote('')
                    setDefaultCurrency(event.currentTarget.value as OnboardingCurrency | '')
                  }}
                >
                  <option value="">未指定</option>
                  {ONBOARDING_CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>{currency}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="settings-grouped-row is-column">
            <div className="settings-chip-block">
              <span className="settings-chip-label">主营目标市场</span>
              <div className="settings-chip-group" role="group" aria-label="已选目标市场">
                {markets.map((item) => (
                  <button
                    key={`sel-mkt-${item}`}
                    type="button"
                    className="settings-chip is-selected"
                    aria-label={`移除市场 ${item}`}
                    disabled={!canSave}
                    onClick={() => { setDirty(true); setSaveNote(''); setMarkets((prev) => prev.filter((x) => x !== item)) }}
                  >
                    {`${item} ×`}
                  </button>
                ))}
                <input
                  type="text"
                  className="m4-tag-input settings-field-well"
                  aria-label="添加市场"
                  placeholder="+ 添加市场"
                  maxLength={24}
                  value={newMarket}
                  disabled={!canSave}
                  onChange={(event) => setNewMarket(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addTag(newMarket, markets, setMarkets, () => setNewMarket(''))
                    }
                  }}
                />
                <button
                  type="button"
                  className="text-button"
                  aria-label="确认添加市场"
                  disabled={!canSave || newMarket.trim() === ''}
                  onClick={() => addTag(newMarket, markets, setMarkets, () => setNewMarket(''))}
                >
                  + 添加市场
                </button>
              </div>
              <div className="settings-chip-group" role="group" aria-label="主营目标市场">
                {ONBOARDING_MARKETS.map((item) => {
                  const selected = markets.includes(item)
                  return (
                    <button
                      key={item}
                      type="button"
                      className={`settings-chip${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      disabled={!canSave}
                      onClick={() => {
                        setDirty(true)
                        setSaveNote('')
                        setMarkets((prev) => toggleListItem(prev, item))
                      }}
                    >
                      {item}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          <div className="settings-grouped-row is-column">
            <div className="settings-chip-block">
              <span className="settings-chip-label">主要销售渠道</span>
              <div className="settings-chip-group" role="group" aria-label="主要销售渠道">
                {ONBOARDING_CHANNELS.map((item) => {
                  const selected = channels.includes(item)
                  return (
                    <button
                      key={item}
                      type="button"
                      className={`settings-chip${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      disabled={!canSave}
                      onClick={() => {
                        setDirty(true)
                        setSaveNote('')
                        setChannels((prev) => toggleListItem(prev, item))
                      }}
                    >
                      {item}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          <div className="settings-grouped-row is-column">
            <div className="settings-chip-block">
              <span className="settings-chip-label">核心品类</span>
              <div className="settings-chip-group" role="group" aria-label="已选核心品类">
                {categories.map((item) => (
                  <button
                    key={`sel-cat-${item}`}
                    type="button"
                    className="settings-chip is-selected"
                    aria-label={`移除品类 ${item}`}
                    disabled={!canSave}
                    onClick={() => { setDirty(true); setSaveNote(''); setCategories((prev) => prev.filter((x) => x !== item)) }}
                  >
                    {`${item} ×`}
                  </button>
                ))}
                <input
                  type="text"
                  className="m4-tag-input settings-field-well"
                  aria-label="添加品类"
                  placeholder="+ 添加品类"
                  maxLength={24}
                  value={newCategory}
                  disabled={!canSave}
                  onChange={(event) => setNewCategory(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addTag(newCategory, categories, setCategories, () => setNewCategory(''))
                    }
                  }}
                />
                <button
                  type="button"
                  className="text-button"
                  aria-label="确认添加品类"
                  disabled={!canSave || newCategory.trim() === ''}
                  onClick={() => addTag(newCategory, categories, setCategories, () => setNewCategory(''))}
                >
                  + 添加品类
                </button>
              </div>
              <div className="settings-chip-group" role="group" aria-label="核心品类">
                {ONBOARDING_CATEGORIES.map((item) => {
                  const selected = categories.includes(item)
                  return (
                    <button
                      key={item}
                      type="button"
                      className={`settings-chip${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      disabled={!canSave}
                      onClick={() => {
                        setDirty(true)
                        setSaveNote('')
                        setCategories((prev) => toggleListItem(prev, item))
                      }}
                    >
                      {item}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          {settings?.saveOnboarding === undefined
            ? <div className="settings-grouped-row"><p className="settings-observed-note">当前仅展示，连接本机设置服务后可保存经营范围。</p></div>
            : null}
          {saveNote !== '' && saveNote !== '资料已保存。'
            ? <div className="settings-grouped-row"><p className="settings-observed-note" role="status">{saveNote}</p></div>
            : null}
        </section>
      </div>

      {scopeItems.length > 0
        ? <div className="settings-group-block">
          <h3 className="settings-group-eyebrow">业务范围</h3>
          <section className="settings-grouped-card" aria-label="业务范围">
            <div className="settings-grouped-row">
              <p className="settings-observed-note">{scopeItems.join(' · ')}</p>
            </div>
          </section>
        </div>
        : null}

      <div className="settings-group-block">
        <h3 className="settings-group-eyebrow">当前计费主体摘要</h3>
        <section className="settings-grouped-card" aria-label="订阅">
          {revokedNote !== null ? (
            <div className="settings-grouped-row">
              <p className="settings-observed-note" role="status" data-reason="desktop-token-revoked">{revokedNote}</p>
            </div>
          ) : null}
          {activeAccount !== null || matchedBilling !== null
            ? <>
              <div className="settings-grouped-row settings-profile-row">
                <span className="settings-row-text">
                  <strong>
                    {`${matchedBilling?.accountContext?.tenantName ?? activeAccount?.displayName ?? (matchedBilling?.displayName || '当前计费主体')} · ${matchedBilling?.planLabel ?? activeAccount?.planLabel ?? '云端计划'}`}
                  </strong>
                  <small className="ds1-num">
                    {(() => {
                      const availText = matchedBilling !== null
                        ? formatDesktopCreditDisplay(matchedBilling.credits.available)
                        : rateLimitHint !== null
                          ? '—'
                          : formatDesktopCreditDisplay(activeAccount?.availableCredits ?? null)
                      const roleKey = matchedBilling?.accountContext?.role ?? activeAccount?.role ?? null
                      const statusKey = activeAccount?.status ?? matchedBilling?.accountStatus ?? null
                      return [
                        availText === '—' ? '当前可用余额：—（待云端同步）' : `当前可用余额：${availText} credits`,
                        matchedBilling === null ? null : `已消耗 ${formatDesktopCreditDisplay(matchedBilling.credits.consumed)} · 预留 ${formatDesktopCreditDisplay(matchedBilling.credits.reserved)}`,
                        roleKey === null ? null : `角色：${BILLING_ROLE_LABEL[roleKey]}`,
                        statusKey === null ? null : `状态：${BILLING_STATUS_LABEL[statusKey]}`,
                      ].filter((x): x is string => x !== null).join(' · ')
                    })()}
                  </small>
                </span>
                <span className="settings-policy-badge">
                  {(matchedBilling?.accountContext?.kind ?? activeAccount?.kind) === 'enterprise' ? '企业共享' : '个人主力'}
                </span>
                {onOpenUsage !== undefined
                  ? <button type="button" className="text-button" aria-label="查看用量与账单" onClick={onOpenUsage}>查看用量与账单</button>
                  : null}
              </div>
              {rateLimitHint !== null ? (
                <div className="settings-grouped-row">
                  <p className="settings-observed-note ds1-num" role="status" data-rate-limited="true">{rateLimitHint}</p>
                </div>
              ) : null}
              {effectiveProjection !== null && effectiveProjection.accounts.length > 1 ? (
                <div className="settings-grouped-row is-column">
                  <div className="settings-chip-group" role="group" aria-label="快捷切换计费账户">
                    {effectiveProjection.accounts.map((entry) => {
                      const isCurrent = entry.accountId === effectiveProjection.activeBillingAccountId
                      const isUnavailable = entry.status !== 'active'
                      return (
                        <button
                          key={entry.accountId}
                          type="button"
                          className={`settings-chip${isCurrent ? ' is-selected' : ''}${isUnavailable ? ' ds1-solid-disabled' : ''}`}
                          aria-pressed={isCurrent}
                          disabled={isUnavailable || switchingAccountId !== null}
                          title={isUnavailable ? (entry.disabledReason ?? BILLING_STATUS_LABEL[entry.status]) : undefined}
                          onClick={() => { void switchBillingAccountFromProfile(entry.accountId) }}
                        >
                          {`${entry.displayName}（${BILLING_ROLE_LABEL[entry.role]}）`}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
              {accountSwitchNote !== null ? (
                <div className="settings-grouped-row">
                  <p
                    className="settings-observed-note"
                    role="status"
                    {...(accountSwitchNote.reason === undefined ? {} : { 'data-reason': accountSwitchNote.reason })}
                  >
                    {accountSwitchNote.text}
                  </p>
                </div>
              ) : null}
            </>
            : <div className="settings-grouped-row settings-profile-row">
              <FeatureGateNotice gateId="billing.cloud-quota" variant="inline" />
              {onOpenUsage !== undefined
                ? <button type="button" className="text-button" aria-label="查看用量与账单" onClick={onOpenUsage}>查看用量与账单</button>
                : null}
            </div>}
        </section>
      </div>

      {diagnostics !== undefined
        ? <div className="settings-group-block">
          <h3 className="settings-group-eyebrow">数据目录归属与版本验证</h3>
          <section className="settings-grouped-card" aria-label="数据根归属门控">
            <div className="settings-grouped-row settings-profile-row">
              <p className="settings-observed-note">
                {`Sage v${displayVersion} · ${diagnostics.build?.notarized === true ? '已公证正式发行版' : '本机权限与安全启动保护已启用'}`}
              </p>
              <span className="settings-policy-badge" data-seal-state={diagnostics.dataRoot !== '' ? 'sealed' : 'pending'}>
                {diagnostics.dataRoot !== '' ? `仅本机可读 · Sage v${displayVersion}` : '待核验'}
              </span>
            </div>
            <div className="settings-grouped-row">
              <details className="matter-admin-details" data-tech-detail="true">
                <summary>查看归属回执</summary>
                <p className="settings-observed-note ds1-num">{`数据位置：${sanitizeDisplayDataRoot(diagnostics.rootSealSummary?.displayRootPath ?? diagnostics.dataRoot)} · 清单校验：${diagnostics.manifestSha256Short ?? '未读到'}`}</p>
              </details>
            </div>
          </section>
        </div>
        : null}
    </section>
  )
}
