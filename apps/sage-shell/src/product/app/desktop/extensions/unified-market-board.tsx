/**
 * PM07–PM09 (ADR-0533) + WP6.3 / WP6.6 / ADR-0659 D5: Seller Official-Source Market Board
 * (`发现 / 可安装 / 已安装` with single-step direct install `preview -> confirm` and no `来源` tab).
 */
import { useEffect, useState, type ReactNode } from 'react'

import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import type { InstalledPluginView, PluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { reconcileDesktopOperation, retryDesktopOperation } from '../client/external-governance.js'
import type { ExtensionEntryView } from './extensions-controller.js'
import { InstalledPluginDetail, InstalledPluginsSection, type PluginLifecycleAction } from './installed-plugins-section.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { AtelierSkeleton, InfoPopover } from '../ui/atelier-primitives.js'
import { FloatingToast } from '../ui/floating-toast.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import {
  formatPluginVersion,
  isRetiredMarketPlugin,
  MarketPrelaunchBlank,
  normalizeExtensionDisplayName,
  sanitizeCapabilityTerm,
} from './extensions-failure-surfaces.js'
import {
  fetchMarketV2Page,
  fetchMarketV2Sources,
  postMarketV2Action,
  type MarketV2AssetKind,
  type MarketV2Item,
  type MarketV2PageRead,
  type MarketV2Preview,
  type MarketV2SourcesConfig,
  type MarketV2View,
} from '../market/market-v2-client.js'

const VIEWS: ReadonlyArray<readonly [Exclude<MarketV2View, 'sources'>, string]> = [
  ['discover', '发现'],
  ['installable', '可安装'],
  ['installed', '已安装'],
]

const TRUST_TEXT: Readonly<Record<MarketV2Item['trust'], string>> = {
  official: '官方',
  verified: '精选已验',
  community: '社区',
}

export function UnifiedMarketBoard({
  assetKind,
  query,
  pluginProjection,
  installedSkills,
  readoutKnowledge,
  onInstalled,
}: {
  readonly assetKind: MarketV2AssetKind
  readonly query: string
  readonly pluginProjection?: PluginInventoryProjection | null | undefined
  readonly installedSkills?: readonly ExtensionEntryView[] | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly onInstalled?: (() => void) | undefined
}): ReactNode {
  const [view, setView] = useState<Exclude<MarketV2View, 'sources'>>('discover')
  const [category, setCategory] = useState('全部')
  const [sourcesConfig, setSourcesConfig] = useState<MarketV2SourcesConfig | null>(null)
  const [pageRead, setPageRead] = useState<MarketV2PageRead | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyAction, setBusyAction] = useState(false)
  const [pluginReceipts, setPluginReceipts] = useState<readonly OperationStepReceipt[] | null>(null)
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [listToastError, setListToastError] = useState<{ readonly item: MarketV2Item; readonly message: string } | null>(null)
  const [drawerInlineErrors, setDrawerInlineErrors] = useState<Readonly<Record<string, string>>>({})
  const [openedPlugin, setOpenedPlugin] = useState<InstalledPluginView | null>(null)
  const [inspectedItem, setInspectedItem] = useState<MarketV2Item | null>(null)

  useEffect(() => {
    setCategory('全部')
    setNotice('')
    setNoticeError(false)
    setListToastError(null)
    setDrawerInlineErrors({})
    setOpenedPlugin(null)
    setInspectedItem(null)
  }, [assetKind])

  useEffect(() => {
    if (inspectedItem === null) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        event.preventDefault()
        setInspectedItem(null)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [inspectedItem])

  useEffect(() => {
    let cancelled = false
    void fetchMarketV2Sources().then((res) => {
      if (!cancelled && res.state === 'read') setSourcesConfig(res.config)
    })
    return () => { cancelled = true }
  }, [])

  const activeSourceId = sourcesConfig === null
    ? undefined
    : (assetKind === 'plugin' ? sourcesConfig.activePluginSourceId : sourcesConfig.activeSkillSourceId)

  useEffect(() => {
    if (view !== 'discover' && view !== 'installable') return
    let cancelled = false
    setLoading(true)
    void fetchMarketV2Page({
      kind: assetKind,
      view,
      query,
      category,
      ...(activeSourceId === undefined ? {} : { sourceId: activeSourceId }),
    }).then((res) => {
      if (!cancelled) {
        setPageRead(res)
        setLoading(false)
      }
    })
    return () => { cancelled = true }
  }, [assetKind, view, query, category, activeSourceId])

  const installDirect = async (item: MarketV2Item, source: 'list' | 'drawer'): Promise<void> => {
    setBusyAction(true)
    setNotice('')
    setNoticeError(false)
    if (source === 'list') setListToastError(null)
    const displayName = normalizeExtensionDisplayName(item.id, item.displayName)
    const previewRes = await postMarketV2Action<{ ok?: boolean; preview?: MarketV2Preview; message?: string; code?: string }>({
      action: 'preview',
      sourceId: item.sourceId,
      itemId: item.id,
    })
    if (!previewRes?.ok || previewRes.preview === undefined) {
      setBusyAction(false)
      const msg = previewRes?.message ?? explainRefusal('安装预检未通过', previewRes?.code ?? 'plugin-install-unavailable')
      if (source === 'drawer') {
        setDrawerInlineErrors((curr) => ({ ...curr, [item.id]: msg }))
      } else {
        setListToastError({ item, message: `「${displayName}」安装失败：${msg}` })
      }
      return
    }
    const target = previewRes.preview
    const confirmRes = await postMarketV2Action<{ state?: string; code?: string; message?: string }>({
      action: 'confirm',
      previewId: target.previewId,
    })
    setBusyAction(false)
    if (confirmRes?.state === 'accepted' || confirmRes?.state === 'saved') {
      setNoticeError(false)
      setListToastError(null)
      setDrawerInlineErrors((curr) => {
        const next = { ...curr }
        delete next[item.id]
        return next
      })
      setNotice(target.kind === 'plugin'
        ? `已受理安装 ${target.displayName}（${formatPluginVersion(target.resolvedVersion)}），已同步至「扩展 › 扩展包」并将在重启后激活。`
        : `已安装技能「${target.displayName}」，已同步至「扩展 › 技能」并立即生效。`)
      onInstalled?.()
      return
    }
    const errMsg = confirmRes?.message ?? explainRefusal('扩展安装未生效', confirmRes?.code ?? 'plugin-install-unavailable')
    if (source === 'drawer') {
      setDrawerInlineErrors((curr) => ({ ...curr, [item.id]: errMsg }))
    } else {
      setListToastError({ item, message: `「${displayName}」安装失败：${errMsg}` })
    }
  }

  /** PM11 (ADR-0534): installed-plugin lifecycle — toggle/check-update/update/uninstall
   *  ride the same `/.sage/extensions/install` action grammar; the answer's own `state`
   *  field is the verdict, refusals surface through `explainRefusal`. */
  const runLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView) => {
    setBusyAction(true)
    setNotice('')
    setNoticeError(false)
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean; operationSteps?: unknown }>({
      action,
      name: plugin.packageName,
    })
    setBusyAction(false)
    if (res === null) {
      setNoticeError(true)
      setNotice(explainRefusal('插件操作未生效', 'plugin-install-unavailable'))
      return
    }
    if (action === 'check-update') {
      setNotice(res.state === 'read'
        ? (res.updatable === true ? `发现可用更新（${plugin.displayName}）。` : `已是最新版本（${plugin.displayName}）。`)
        : explainRefusal('检查更新未通过', res.code ?? 'plugin-install-unavailable'))
      return
    }
    if (res.state === 'saved' || res.state === 'accepted' || res.state === 'partial_success') {
      setPluginReceipts(Array.isArray(res.operationSteps) ? parseOperationStepReceipts(res.operationSteps) : null)
      setReceiptNotice(res.state === 'partial_success' ? '部分步骤未完成，可在下方单独重试失败步骤。' : null)
      setNotice(res.state === 'partial_success'
        ? `${plugin.displayName} 部分步骤未完成，可在详情内单独重试失败步骤。`
        : action === 'toggle'
          ? `已${res.enabled === false ? '停用' : '启用'} ${plugin.displayName}，重启后生效。`
          : `已受理${action === 'update' ? '更新' : '卸载'} ${plugin.displayName}，重启后生效。`)
      onInstalled?.()
      return
    }
    setNoticeError(true)
    setNotice(res.message ?? explainRefusal('插件操作未生效', res.code ?? 'plugin-install-unavailable'))
  }

  const retryMarketStep = (receipt: OperationStepReceipt): void => {
    setBusyAction(true)
    void retryDesktopOperation(receipt.operationId, receipt.stepKey).then((outcome) => {
      setBusyAction(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setReceiptNotice('已执行单步重试；结果以回执为准。')
        onInstalled?.()
        return
      }
      setReceiptNotice(explainRefusal('单步重试未生效', outcome.reason))
    })
  }

  const reconcileMarketStep = (receipt: OperationStepReceipt): void => {
    setBusyAction(true)
    void reconcileDesktopOperation(receipt.operationId).then((outcome) => {
      setBusyAction(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setReceiptNotice('已核对结果；未重建任何对象。')
        onInstalled?.()
        return
      }
      setReceiptNotice(explainRefusal('结果核对未完成', outcome.reason))
    })
  }

  if (openedPlugin !== null) {
    return <InstalledPluginDetail
      plugin={openedPlugin}
      onBack={() => { setOpenedPlugin(null); setPluginReceipts(null); setReceiptNotice(null) }}
      onAction={(action, plugin) => { void runLifecycle(action, plugin) }}
      actionBusy={busyAction}
      receipts={pluginReceipts}
      onRetryStep={retryMarketStep}
      onReconcile={reconcileMarketStep}
      receiptNotice={receiptNotice}
      {...(readoutKnowledge?.state === 'read'
        ? {
            affectedKnowledgeBases: readoutKnowledge.bases
              .filter((base) => base.kind === 'mcp' && base.mcpBinding !== undefined
                && openedPlugin.declaredConnectors.includes(base.mcpBinding.mcpServerName))
              .map((base) => base.name),
          }
        : {})} />
  }

  const settledCommunity = (pluginProjection?.community ?? []).filter(
    (p) => p.lifecycleState !== 'error' && p.lifecycleState !== 'installing',
  )
  const installedIds = new Set<string>([
    ...(pluginProjection?.preinstalled.map((p) => p.packageName) ?? []),
    ...(pluginProjection?.preinstalled.map((p) => p.id) ?? []),
    ...settledCommunity.map((p) => p.packageName),
    ...settledCommunity.map((p) => p.id),
    ...(installedSkills?.map((s) => s.id) ?? []),
  ])

  const visibleMarketItems = pageRead?.state === 'read'
    ? pageRead.items.filter((item) => {
        if (isRetiredMarketPlugin(item.id) || isRetiredMarketPlugin(item.name)) return false
        if (view === 'installable' && (installedIds.has(item.name) || installedIds.has(item.id))) return false
        return true
      })
    : []

  return <section className="unified-market-board" aria-label={assetKind === 'plugin' ? '统一插件市场' : '统一技能市场'}>
    <div className="page-tools" role="tablist" aria-label="市场视图" onKeyDown={handleTablistKeyDown}>
      {VIEWS.map(([id, label]) => <button
        key={id}
        type="button"
        role="tab"
        aria-label={`市场视图 ${label}`}
        id={`market-view-tab-${id}`}
        aria-controls="market-view-panel"
        aria-selected={view === id}
        tabIndex={view === id ? 0 : -1}
        className={view === id ? 'active' : ''}
        onClick={() => { setView(id); setNotice(''); setNoticeError(false); setListToastError(null) }}>
        {label}
      </button>)}
      <InfoPopover
        label="查看官方源与生效说明"
        content="仅展示 Sage 官方源 · 配置修改需重启生效；安装无需二次确认。"
      />
    </div>

    {notice !== '' ? <p className="page-note" role={noticeError ? 'alert' : 'status'}>{notice}</p> : null}

    <TabPanel id="market-view-panel" labelledBy={`market-view-tab-${view}`}>
    {view === 'installed'
      ? (assetKind === 'plugin' && pluginProjection !== null && pluginProjection !== undefined
        ? <InstalledPluginsSection
            projection={pluginProjection}
            query={query}
            onOpen={(p) => setOpenedPlugin(p)}
            onOpenMarket={() => setView('discover')} />
        : <section className="preset-skills" aria-label="已安装技能列表">
            <p className="page-note">{`已安装本机技能 · ${String(installedSkills?.length ?? 0)} 项`}</p>
            {(installedSkills?.length ?? 0) === 0
              ? <p className="page-note">还没有安装技能，切到「发现」或「可安装」挑选安装。</p>
              : <div className="market-snapshot-grid">
                {installedSkills!.map((s) => <article key={s.id} className="market-snapshot-card" data-extension-id={s.id}>
                  <strong>{s.displayName}</strong>
                  <span className="page-note">{s.version}</span>
                </article>)}
              </div>}
          </section>)
      : null}

    {(view === 'discover' || view === 'installable') ? <>
      {pageRead?.state === 'read' && pageRead.categories.length > 1
        ? <div className="page-tools" aria-label="目录源分类">
          {pageRead.categories.map((cat) => <button key={cat} type="button"
            aria-pressed={category === cat}
            className={category === cat ? 'active' : ''}
            onClick={() => setCategory(cat)}>{cat}</button>)}
        </div>
        : null}

      {loading ? (
        <div className="ds1-skeleton-grid" role="status" aria-label="正在加载目录条目">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="ds1-skeleton-card">
              <AtelierSkeleton className="ds1-skeleton-line is-short" />
              <AtelierSkeleton className="ds1-skeleton-line" />
              <AtelierSkeleton className="ds1-skeleton-line is-short" />
            </div>
          ))}
        </div>
      ) : null}
      {!loading && pageRead?.state === 'unavailable'
        ? <div className="extensions-empty" role="status" data-reason={pageRead.code}>{pageRead.message}</div>
        : null}
      {!loading && pageRead?.state === 'read' && visibleMarketItems.length === 0
        ? (query.trim() === '' && assetKind === 'plugin'
          ? <MarketPrelaunchBlank headingLabel="市场 · 扩展包" />
          : <p className="page-note" role="status">当前筛选条件下没有匹配的条目。</p>)
        : null}
      {!loading && pageRead?.state === 'read' && visibleMarketItems.length > 0
        ? <div className="market-snapshot-grid" role="region" aria-label={view === 'discover' ? '发现列表' : '可安装列表'}>
          {visibleMarketItems.map((item) => {
            const displayName = normalizeExtensionDisplayName(item.id, item.displayName)
            const already = installedIds.has(item.name) || installedIds.has(item.id)
            const blocked = item.blacklistedReason !== null
            return <article key={`${item.sourceId}:${item.id}`} className="market-snapshot-card" data-market-v2-item={item.id}>
              <header className="market-card-head">
                <strong>{displayName}</strong>
                <span className="market-card-badges">
                  <span className="market-badge" data-badge="trust">{TRUST_TEXT[item.trust]}</span>
                  <span className="market-badge" data-badge="info">{item.category}</span>
                  {item.peerStatus === 'incompatible' ? <span className="market-badge" data-badge="bad">不兼容</span> : null}
                </span>
              </header>
              <p className="extension-card-desc">{sanitizeCapabilityTerm(item.summary)}</p>
              {item.exclusiveOwnerWarning !== null ? <small className="page-note">{item.exclusiveOwnerWarning}</small> : null}
              {blocked ? <small className="page-note" role="note">{`已阻断：${item.blacklistedReason}`}</small> : null}
              {!blocked && !item.installable && item.nonInstallableReason !== null
                ? <small className="page-note">{item.nonInstallableReason}</small>
                : null}
              <div className="market-card-actions">
                <button type="button" className="text-button"
                  aria-label={`安装 ${displayName}`}
                  disabled={busyAction || already || !item.installable}
                  onClick={() => { void installDirect(item, 'list') }}>
                  {already ? '已安装' : blocked ? '已阻断' : item.installable ? '安装' : '仅浏览'}
                </button>
                <button type="button" className="text-button"
                  aria-label={`查看市场条目详情 ${displayName}`}
                  onClick={() => setInspectedItem(item)}>
                  查看详情
                </button>
              </div>
            </article>
          })}
        </div>
        : null}
    </> : null}
    </TabPanel>
    {inspectedItem !== null ? (() => {
      const displayName = normalizeExtensionDisplayName(inspectedItem.id, inspectedItem.displayName)
      const already = installedIds.has(inspectedItem.name) || installedIds.has(inspectedItem.id)
      const blocked = inspectedItem.blacklistedReason !== null
      const inlineError = drawerInlineErrors[inspectedItem.id] ?? null
      const disabled = busyAction || already || !inspectedItem.installable
      const isBrowserSkill = inspectedItem.id.includes('browser') || displayName.includes('BrowserSkill')
      return <>
        <div className="sage-drawer-scrim" aria-hidden="true" onClick={() => setInspectedItem(null)} />
        <section className="plugin-drawer" role="dialog" aria-modal="true"
          aria-label={`市场条目详情 ${displayName}`}>
        <section className="plugin-drawer-body">
          <header className="plugin-drawer-head">
            <div>
              <strong>{displayName}</strong>
              <span className="page-note">{`${TRUST_TEXT[inspectedItem.trust]} · ${inspectedItem.category}${inspectedItem.version !== null ? ` · ${formatPluginVersion(inspectedItem.version)}` : ''}`}</span>
            </div>
            <button type="button" className="text-button" aria-label="关闭市场条目详情" title="关闭市场条目详情"
              onClick={() => setInspectedItem(null)}>关闭</button>
          </header>
          <p className="page-note">{sanitizeCapabilityTerm(inspectedItem.summary)}</p>
          <section aria-label="能力说明与兼容状态">
            <h2>能力与兼容性</h2>
            <dl className="market-card-facts">
              {isBrowserSkill ? <div><dt>核心能力</dt><dd>页面结构快照</dd></div> : null}
              <div><dt>可信等级</dt><dd>{TRUST_TEXT[inspectedItem.trust]}</dd></div>
              <div><dt>分类</dt><dd>{inspectedItem.category}</dd></div>
              <div><dt>兼容性</dt><dd>{inspectedItem.peerStatus === 'incompatible' ? '不兼容' : '兼容'}</dd></div>
            </dl>
            <details className="sage-tech-detail-flat" data-tech-detail="true">
              <summary>包标识详情</summary>
              <p className="page-note">{inspectedItem.name}</p>
            </details>
            {inspectedItem.exclusiveOwnerWarning !== null ? <p className="page-note">{inspectedItem.exclusiveOwnerWarning}</p> : null}
            {blocked ? <p className="page-note" role="note">{`已阻断：${inspectedItem.blacklistedReason}`}</p> : null}
            {!blocked && !inspectedItem.installable && inspectedItem.nonInstallableReason !== null
              ? <p className="page-note">{inspectedItem.nonInstallableReason}</p>
              : null}
          </section>
          <footer className="plugin-drawer-foot">
            <div className="plugin-drawer-step">
              <button type="button" className={disabled ? 'plugin-uninstall-locked' : 'primary-button'}
                aria-label={`抽屉安装 ${displayName}`}
                disabled={disabled}
                onClick={() => { void installDirect(inspectedItem, 'drawer') }}>
                {already ? '已安装' : blocked ? '已阻断' : !inspectedItem.installable ? '仅浏览' : inlineError !== null ? '重试安装' : '安装'}
              </button>
              {!already && !blocked && inspectedItem.installable && inlineError !== null ? (
                <p className="m5-drawer-inline-error" role="alert" data-install-error-inline="true">
                  {`安装失败：${inlineError}`}
                </p>
              ) : null}
            </div>
          </footer>
        </section>
        </section>
      </>
    })() : null}
    {inspectedItem === null && listToastError !== null ? (
      <FloatingToast
        tone="danger"
        message={listToastError.message}
        actionLabel="重试"
        actionBusy={busyAction}
        onAction={() => { void installDirect(listToastError.item, 'list') }}
        onDismiss={() => setListToastError(null)}
      />
    ) : null}
  </section>
}
