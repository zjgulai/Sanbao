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
import type { DesktopReadoutDiagnostics } from '../client/client.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { CloudAccountSection } from './cloud-account-section.js'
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
  onOpenUsage,
}: {
  readonly account: SettingsProfileAccountProps | undefined
  readonly settings?: SettingsController
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly billingAccounts?: BillingAccountProjection | null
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
  const activeAccount = billingAccounts?.accounts.find((entry) => entry.accountId === billingAccounts.activeBillingAccountId) ?? null

  return (
    <section className="settings-observed settings-profile" aria-label="个人资料与账户">
      <header>
        <div className="settings-pane-head">
          <h2>个人资料与账户</h2>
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

      <section className="settings-observed-group settings-observed-card" aria-label="身份">
        <h3>当前账号</h3>
        <div className="settings-profile-row">
          <div className="settings-profile-identity">
            <span className="settings-profile-avatar" aria-hidden="true">S</span>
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

      {account !== undefined ? <CloudAccountSection auth={account.auth} busy={account.busy} /> : null}

      <section className="settings-observed-group settings-observed-card" aria-label="经营范围与默认业务上下文">
        <div className="models-section-head">
          <h3>经营范围与默认业务上下文</h3>
        </div>
        <div className="settings-profile-fields">
          <label className="settings-inline-field">
            <span>岗位职责</span>
            <input
              type="text"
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
              className="m4-tag-input"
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
              className="m4-tag-input"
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
        {settings?.saveOnboarding === undefined
          ? <p className="settings-observed-note">当前仅展示，连接本机设置服务后可保存经营范围。</p>
          : null}
        {saveNote !== '' && saveNote !== '资料已保存。'
          ? <p className="settings-observed-note" role="status">{saveNote}</p>
          : null}
      </section>

      {scopeItems.length > 0
        ? <section className="settings-observed-group settings-observed-card" aria-label="业务范围">
          <h3>业务范围</h3>
          <p className="settings-observed-note">{scopeItems.join(' · ')}</p>
        </section>
        : null}

      <section className="settings-observed-group settings-observed-card" aria-label="订阅">
        <div className="models-section-head">
          <h3>当前计费主体摘要</h3>
          {onOpenUsage !== undefined
            ? <button type="button" className="text-button" aria-label="查看用量与账单" onClick={onOpenUsage}>查看用量与账单</button>
            : null}
        </div>
        {activeAccount !== null
          ? <div className="settings-profile-row">
              <span className="settings-row-text">
                <strong>{`${activeAccount.displayName} · ${activeAccount.planLabel}`}</strong>
                <small className="ds1-num">
                  {activeAccount.availableCredits === null
                    ? '当前可用余额：—（待云端同步）'
                    : `当前可用余额：${activeAccount.availableCredits.toLocaleString('en-US')} credits`}
                </small>
              </span>
              <span className="settings-policy-badge">{activeAccount.kind === 'enterprise' ? '企业共享' : '个人主力'}</span>
            </div>
          : <FeatureGateNotice gateId="billing.cloud-quota" variant="inline" />}
      </section>

      {diagnostics !== undefined
        ? <section className="settings-observed-group settings-observed-card" aria-label="数据根归属门控">
          <div className="models-section-head">
            <h3>数据根归属门控与客户端公证</h3>
            <span className="settings-policy-badge" data-seal-state={diagnostics.dataRoot !== '' ? 'sealed' : 'pending'}>
              {diagnostics.dataRoot !== '' ? `0600 已封印 · Sage v${diagnostics.appVersion ?? '0.2.11'}` : '待核验'}
            </span>
          </div>
          <p className="settings-observed-note">
            {`Sage v${diagnostics.appVersion ?? '0.2.11'} · ${diagnostics.build?.notarized === true ? '已公证正式发行版' : '本机权限与安全启动保护已启用'}`}
          </p>
          <details className="matter-admin-details">
            <summary>查看归属回执</summary>
            <p className="settings-observed-note ds1-num">{`数据位置：${sanitizeDisplayDataRoot(diagnostics.rootSealSummary?.displayRootPath ?? diagnostics.dataRoot)} · 清单校验：${diagnostics.manifestSha256Short ?? '未读到'}`}</p>
          </details>
        </section>
        : null}
    </section>
  )
}
