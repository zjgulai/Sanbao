/**
 * PM07–PM09 (ADR-0533): Unified Four-View Extension Market (`发现 / 可安装 / 已安装 / 来源`),
 * aligned with `anywhere-labs/dsh-desktop` (`dsh-community-market`) and shared symmetrically by
 * both `插件 (Plugins)` and `技能 (Skills)`.
 */
import { useEffect, useState, type ReactNode } from 'react'

import type { InstalledPluginView, PluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import type { ExtensionEntryView } from './extensions-controller.js'
import { InstalledPluginDetail, InstalledPluginsSection, type PluginLifecycleAction } from './installed-plugins-section.js'
import { MarketInstallConfirmDialog } from '../market/market-install-confirm-dialog.js'
import { MarketSourcesPanel } from '../market/market-sources-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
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

const VIEWS: ReadonlyArray<readonly [MarketV2View, string]> = [
  ['discover', '发现'],
  ['installable', '可安装'],
  ['installed', '已安装'],
  ['sources', '来源'],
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
  onInstalled,
}: {
  readonly assetKind: MarketV2AssetKind
  readonly query: string
  readonly pluginProjection?: PluginInventoryProjection | null | undefined
  readonly installedSkills?: readonly ExtensionEntryView[] | undefined
  readonly onInstalled?: (() => void) | undefined
}): ReactNode {
  const [view, setView] = useState<MarketV2View>('discover')
  const [category, setCategory] = useState('全部')
  const [sourcesConfig, setSourcesConfig] = useState<MarketV2SourcesConfig | null>(null)
  const [pageRead, setPageRead] = useState<MarketV2PageRead | null>(null)
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState<MarketV2Preview | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [notice, setNotice] = useState('')
  const [openedPlugin, setOpenedPlugin] = useState<InstalledPluginView | null>(null)
  const [inspectedItem, setInspectedItem] = useState<MarketV2Item | null>(null)

  useEffect(() => {
    setCategory('全部')
    setPreview(null)
    setNotice('')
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

  const requestPreview = async (item: MarketV2Item) => {
    setBusyAction(true)
    setNotice('')
    const res = await postMarketV2Action<{ ok?: boolean; preview?: MarketV2Preview; message?: string; code?: string }>({
      action: 'preview',
      sourceId: item.sourceId,
      itemId: item.id,
    })
    setBusyAction(false)
    if (res?.ok && res.preview !== undefined) {
      setPreview(res.preview)
      return
    }
    setNotice(res?.message ?? explainRefusal('安装预检未通过', res?.code ?? 'plugin-install-unavailable'))
  }

  const confirmInstall = async () => {
    if (preview === null) return
    setBusyAction(true)
    const target = preview
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string }>({
      action: 'confirm',
      previewId: target.previewId,
    })
    setBusyAction(false)
    setPreview(null)
    if (res?.state === 'accepted' || res?.state === 'saved') {
      setNotice(target.kind === 'plugin'
        ? `已受理安装 ${target.displayName}（${target.packageName}@${target.resolvedVersion}），已同步至「扩展 › 扩展包」并将在重启后激活。`
        : `已安装技能「${target.displayName}」，已同步至「扩展 › 技能」并立即生效。`)
      onInstalled?.()
      return
    }
    setNotice(res?.message ?? explainRefusal('扩展安装未生效', res?.code ?? 'plugin-install-unavailable'))
  }

  /** PM11 (ADR-0534): installed-plugin lifecycle — toggle/check-update/update/uninstall
   *  ride the same `/.sage/extensions/install` action grammar; the answer's own `state`
   *  field is the verdict, refusals surface through `explainRefusal`. */
  const runLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView) => {
    setBusyAction(true)
    setNotice('')
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean }>({
      action,
      name: plugin.packageName,
    })
    setBusyAction(false)
    if (res === null) {
      setNotice(explainRefusal('插件操作未生效', 'plugin-install-unavailable'))
      return
    }
    if (action === 'check-update') {
      setNotice(res.state === 'read'
        ? (res.updatable === true ? `发现可用更新（${plugin.displayName}）。` : `已是最新版本（${plugin.displayName}）。`)
        : explainRefusal('检查更新未通过', res.code ?? 'plugin-install-unavailable'))
      return
    }
    if (res.state === 'saved' || res.state === 'accepted') {
      setNotice(action === 'toggle'
        ? `已${res.enabled === false ? '停用' : '启用'} ${plugin.displayName}，重启后生效。`
        : `已受理${action === 'update' ? '更新' : '卸载'} ${plugin.displayName}，重启后生效。`)
      onInstalled?.()
      return
    }
    setNotice(res.message ?? explainRefusal('插件操作未生效', res.code ?? 'plugin-install-unavailable'))
  }

  if (openedPlugin !== null) {
    return <InstalledPluginDetail
      plugin={openedPlugin}
      onBack={() => setOpenedPlugin(null)}
      onAction={(action, plugin) => { void runLifecycle(action, plugin) }}
      actionBusy={busyAction} />
  }

  const installedIds = new Set<string>([
    ...(pluginProjection?.preinstalled.map((p) => p.packageName) ?? []),
    ...(pluginProjection?.preinstalled.map((p) => p.id) ?? []),
    ...(pluginProjection?.community.map((p) => p.packageName) ?? []),
    ...(pluginProjection?.community.map((p) => p.id) ?? []),
    ...(installedSkills?.map((s) => s.id) ?? []),
  ])

  return <section className="unified-market-board" aria-label={assetKind === 'plugin' ? '统一插件市场' : '统一技能市场'}>
    <div className="page-tools" role="tablist" aria-label="市场四视图" onKeyDown={handleTablistKeyDown}>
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
        onClick={() => { setView(id); setNotice('') }}>
        {label}
      </button>)}
      {pageRead?.state === 'read' ? <span className="page-note">{`当前来源：${pageRead.source.name}`}</span> : null}
    </div>

    {notice !== '' ? <p className="page-note" role="status">{notice}</p> : null}
    {preview !== null ? <MarketInstallConfirmDialog
      preview={preview}
      busy={busyAction}
      onConfirm={() => { void confirmInstall() }}
      onCancel={() => setPreview(null)} /> : null}

    <TabPanel id="market-view-panel" labelledBy={`market-view-tab-${view}`}>
    {view === 'sources' ? <MarketSourcesPanel
      kind={assetKind}
      config={sourcesConfig}
      onChanged={(next) => { setSourcesConfig(next); setView('discover') }} /> : null}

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
                  <span className="page-note">{`${s.id} · ${s.version}`}</span>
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

      {loading ? <p className="page-note" role="status">正在加载目录条目…</p> : null}
      {!loading && pageRead?.state === 'unavailable'
        ? <div className="extensions-empty" role="status" data-reason={pageRead.code}>{pageRead.message}</div>
        : null}
      {!loading && pageRead?.state === 'read' && pageRead.items.length === 0
        ? <p className="page-note" role="status">当前筛选条件下没有匹配的条目。</p>
        : null}
      {!loading && pageRead?.state === 'read' && pageRead.items.length > 0
        ? <div className="market-snapshot-grid" role="region" aria-label={view === 'discover' ? '发现列表' : '可安装列表'}>
          {pageRead.items.map((item) => {
            const already = installedIds.has(item.name) || installedIds.has(item.id)
            const blocked = item.blacklistedReason !== null
            return <article key={`${item.sourceId}:${item.id}`} className="market-snapshot-card" data-market-v2-item={item.id}>
              <header className="market-card-head">
                <strong>{item.displayName}</strong>
                <span className="market-card-badges">
                  <span className="market-badge" data-badge="trust">{TRUST_TEXT[item.trust]}</span>
                  <span className="market-badge" data-badge="info">{item.category}</span>
                  {item.peerStatus === 'incompatible' ? <span className="market-badge" data-badge="bad">不兼容</span> : null}
                </span>
              </header>
              <p className="extension-card-desc">{item.summary}</p>
              {item.exclusiveOwnerWarning !== null ? <small className="page-note">{item.exclusiveOwnerWarning}</small> : null}
              {blocked ? <small className="page-note" role="note">{`已阻断：${item.blacklistedReason}`}</small> : null}
              {!blocked && !item.installable && item.nonInstallableReason !== null
                ? <small className="page-note">{item.nonInstallableReason}</small>
                : null}
              <div className="market-card-actions">
                <button type="button" className="text-button"
                  aria-label={`安装 ${item.displayName}`}
                  disabled={busyAction || already || !item.installable}
                  onClick={() => { void requestPreview(item) }}>
                  {already ? '已安装' : blocked ? '已阻断' : item.installable ? '安装' : '仅浏览'}
                </button>
                <button type="button" className="text-button"
                  aria-label={`查看市场条目详情 ${item.displayName}`}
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
      const already = installedIds.has(inspectedItem.name) || installedIds.has(inspectedItem.id)
      const blocked = inspectedItem.blacklistedReason !== null
      const disabled = busyAction || already || !inspectedItem.installable
      return <aside className="plugin-drawer" role="dialog" aria-modal="true"
        aria-label={`市场条目详情 ${inspectedItem.displayName}`}>
        <section className="plugin-drawer-body">
          <header className="plugin-drawer-head">
            <div>
              <strong>{inspectedItem.displayName}</strong>
              <span className="page-note">{`${inspectedItem.name} · ${TRUST_TEXT[inspectedItem.trust]} · ${inspectedItem.category}`}</span>
            </div>
            <button type="button" className="text-button" aria-label="关闭市场条目详情"
              onClick={() => setInspectedItem(null)}>关闭</button>
          </header>
          <p className="page-note">{inspectedItem.summary}</p>
          <section aria-label="能力说明与兼容状态">
            <h2>能力与兼容性</h2>
            <dl className="market-card-facts">
              <div><dt>可信等级</dt><dd>{TRUST_TEXT[inspectedItem.trust]}</dd></div>
              <div><dt>分类</dt><dd>{inspectedItem.category}</dd></div>
              <div><dt>兼容性</dt><dd>{inspectedItem.peerStatus === 'incompatible' ? '不兼容' : '兼容'}</dd></div>
            </dl>
            {inspectedItem.exclusiveOwnerWarning !== null ? <p className="page-note">{inspectedItem.exclusiveOwnerWarning}</p> : null}
            {blocked ? <p className="page-note" role="note">{`已阻断：${inspectedItem.blacklistedReason}`}</p> : null}
            {!blocked && !inspectedItem.installable && inspectedItem.nonInstallableReason !== null
              ? <p className="page-note">{inspectedItem.nonInstallableReason}</p>
              : null}
          </section>
          <footer className="plugin-drawer-foot">
            <button type="button" className={disabled ? 'plugin-uninstall-locked' : 'primary-button'}
              aria-label={`抽屉安装 ${inspectedItem.displayName}`}
              disabled={disabled}
              onClick={() => { void requestPreview(inspectedItem) }}>
              {already ? '已安装' : blocked ? '已阻断' : inspectedItem.installable ? '安装' : '仅浏览'}
            </button>
          </footer>
        </section>
      </aside>
    })() : null}
  </section>
}
