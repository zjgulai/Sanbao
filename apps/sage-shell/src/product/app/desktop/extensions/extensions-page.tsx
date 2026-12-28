import { useEffect, useState, type ReactNode } from 'react'
import type { ConnectorSystemCategory } from '../../../../domain/evo-contracts.js'
import { readPluginInstallStatus, type PluginInstallStatusRead } from './extensions-controller.js'
import { ExtensionsMarketView } from './extensions-market.js'
import { isMarketResilienceMode } from './store-resilience-views.js'
import { buildPluginInventoryProjection, type InstalledPluginView } from '../../../plugin-inventory-projection.js'
import { presetSkillCatalog, type PresetSkill } from './preset-skills.js'
import { BUILTIN_MCP_TOOL_SCHEMAS } from '../../../commerce/overseas-commerce-engine.js'
import { readSessionWindowBag, writeSessionWindowBag } from '../settings/settings-view.js'
import { InfoPopover, StatusDot } from '../ui/atelier-primitives.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { BuiltinConnectorDetail, InstalledEntryDetail, type InstalledExtensionDetail } from './extension-items.js'
import { readDesktopMcpServers, type DesktopMcpCatalog, type DesktopMcpServer } from '../lifecycle-actions.js'
import {
  readInitialLocalExtensions,
  useCachedExtensionsRead,
  type LocalExtensionsMap,
} from './extensions-failure-surfaces.js'
import {
  useExtensionsLocalActions,
  useExtensionsMcpActions,
  useExtensionsPluginLifecycle,
  type ExtensionsPageProps,
} from './extensions-page-actions.js'
import {
  EXTENSION_ADD_NOTE,
  EXTENSION_CATEGORY_KEY,
  ExtensionsDetailOverlay,
  ExtensionsInstalledTabBody,
  ExtensionsInstallToolbar,
  LocalExtensionRegisterSection,
} from './extensions-page-sections.js'

export interface LocalSkillPick {
  readonly dirName: string
  readonly id: string | null
  readonly version: string
  readonly fileCount: number
  readonly skipped: readonly string[]
  readonly token: string
}

export const EXTENSION_TABS = ['市场', '扩展包', '连接器', '技能'] as const
export type ExtensionTab = (typeof EXTENSION_TABS)[number]

const EXTENSION_KINDS = ['扩展包', '连接器', '技能'] as const
export type ExtensionKind = (typeof EXTENSION_KINDS)[number]

export function ExtensionsPage(props: ExtensionsPageProps = {}): ReactNode {
  const {
    controller, initialTab, accessPlanTrigger, onRequestDesktopLogin, onKnowledgeChanged, onUseSkill,
    onCreateViaChat, readoutKnowledge, onOpenConnectorSetup, onReturnToSession, storeResilience,
    onRetryStore, marketPrelaunch, initialMarketEntryId, initialPluginId, initialPluginReceipts,
    initialUninstallConfirm, initialMarketInstallError, onOpenDiagnostics,
  } = props
  const [tab, setTab] = useState<ExtensionTab>(() => (
    accessPlanTrigger != null || isMarketResilienceMode(storeResilience) ? '市场' : (initialTab ?? '扩展包')
  ))
  const market = tab === '市场'
  useEffect(() => { if (isMarketResilienceMode(storeResilience)) setTab('市场') }, [storeResilience?.mode])
  const [marketKind, setMarketKindState] = useState<ExtensionKind>('扩展包')
  const kind: ExtensionKind = market ? marketKind : tab
  const [adding, setAdding] = useState(false)
  const [editingMcpServer, setEditingMcpServer] = useState<DesktopMcpServer | null>(null)
  const [query, setQuery] = useState('')
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [addNote, setAddNote] = useState('')
  const [localFormOpen, setLocalFormOpen] = useState(false)
  const [localName, setLocalName] = useState('')
  const [localId, setLocalId] = useState('')
  const [localSkillPick, setLocalSkillPick] = useState<LocalSkillPick | null>(null)
  const [localSkillNote, setLocalSkillNote] = useState('')
  const [returnToSession, setReturnToSession] = useState(() => readSessionWindowBag().sageReturnToSession === true)
  const [localItems, setLocalItems] = useState<LocalExtensionsMap>(readInitialLocalExtensions)
  const { effectiveRead, initialReadFailed, refreshFailed, refreshErrorCode, unavailableCode: readUnavailableCode } =
    useCachedExtensionsRead(controller)
  const [detail, setDetail] = useState<
    | { readonly kind: 'skill'; readonly skill: PresetSkill }
    | { readonly kind: 'plugin'; readonly plugin: InstalledPluginView }
    | InstalledExtensionDetail
    | null
  >(null)
  const [mcpCatalog, setMcpCatalog] = useState<DesktopMcpCatalog | null>(null)
  const [mcpPrefillName, setMcpPrefillName] = useState<string | undefined>(undefined)
  const [pluginInstallStatus, setPluginInstallStatus] = useState<PluginInstallStatusRead | undefined>(undefined)
  const [connectorCategory, setConnectorCategory] = useState<'all' | ConnectorSystemCategory>('all')
  const runtimeAvailable = effectiveRead !== null && effectiveRead.runtime.state === 'read'

  const { addLocalItem, pickSkillFolder, removeLocalItem } = useExtensionsLocalActions({
    controller, setLocalItems, setAddNote, setLocalSkillPick, setLocalSkillNote, setLocalName, setLocalId,
  })
  const { refreshMcpCatalog, handleQuickBindKb, handleRestartMcpHost, handleRevokeMcpOAuth } =
    useExtensionsMcpActions({ setMcpCatalog, setAddNote, onKnowledgeChanged })
  const {
    pluginActionBusy, pluginReceipts, pluginReceiptNotice, setPluginReceiptNotice,
    runPluginRetryStep, runPluginReconcile, runPluginLifecycle,
  } = useExtensionsPluginLifecycle({
    controller, runtimeAvailable, initialPluginReceipts, setAddNote, setPluginInstallStatus,
  })

  useEffect(() => {
    if (accessPlanTrigger == null) return
    setDetail(null)
    setTab('市场')
  }, [accessPlanTrigger])
  useEffect(() => {
    if (!runtimeAvailable) return undefined
    let cancelled = false
    void readPluginInstallStatus().then((status) => { if (!cancelled) setPluginInstallStatus(status) })
    return () => { cancelled = true }
  }, [runtimeAvailable, market])
  useEffect(() => {
    if (kind !== '连接器' && kind !== '技能') return undefined
    let cancelled = false
    void readDesktopMcpServers().then((catalog) => { if (!cancelled) setMcpCatalog(catalog) })
    return () => { cancelled = true }
  }, [kind])

  const pluginsCategory = effectiveRead !== null ? effectiveRead.categories.plugins : null
  const pluginProjection = runtimeAvailable && effectiveRead !== null
    ? buildPluginInventoryProjection({
        runtime: effectiveRead.runtime,
        declaredPlugins: pluginsCategory?.state === 'read' ? pluginsCategory.items : [],
        installStatus: pluginInstallStatus,
      })
    : null
  const hasPluginProjection = pluginProjection !== null
  useEffect(() => {
    if (initialPluginId == null || pluginProjection === null) return
    const target = [...pluginProjection.preinstalled, ...pluginProjection.community, ...(pluginProjection.uninstalled ?? [])]
      .find((p) => p.id === initialPluginId || p.packageName === initialPluginId)
    if (target !== undefined) setDetail({ kind: 'plugin', plugin: target })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once projection resolves
  }, [initialPluginId, hasPluginProjection])
  useEffect(() => {
    if (pluginProjection === null) return
    setDetail((prev) => {
      if (prev === null || prev.kind !== 'plugin') return prev
      const next = [...pluginProjection.preinstalled, ...pluginProjection.community, ...(pluginProjection.uninstalled ?? [])]
        .find((p) => p.id === prev.plugin.id || p.packageName === prev.plugin.packageName)
      if (next === undefined) return prev
      return next.lifecycleState === prev.plugin.lifecycleState && next.runtimeDetail === prev.plugin.runtimeDetail
        ? prev
        : { kind: 'plugin', plugin: next }
    })
  }, [pluginProjection])
  useEffect(() => {
    if (effectiveRead === null) return
    setLocalItems((prev) => {
      const skillsCat = effectiveRead.categories.skills
      const connectorsCat = effectiveRead.categories.connectors
      const nextSkills = skillsCat.state === 'read'
        ? prev.技能.filter((item) => skillsCat.items.some((b) => b.id === item.id))
        : prev.技能
      const nextConnectors = connectorsCat.state === 'read'
        ? prev.连接器.filter((item) => connectorsCat.items.some((b) => b.id === item.id))
        : prev.连接器
      if (nextSkills.length === prev.技能.length && nextConnectors.length === prev.连接器.length) return prev
      const next = { ...prev, 技能: nextSkills, 连接器: nextConnectors }
      writeSessionWindowBag({ sageLocalExtensions: next })
      return next
    })
  }, [effectiveRead])

  const pluginsCount = pluginProjection !== null
    ? pluginProjection.totalCount
    : (pluginsCategory?.state === 'read' ? pluginsCategory.count : null)
  const countOf = (label: ExtensionKind): string => {
    if (label === '扩展包' && pluginProjection !== null) return String(pluginProjection.totalCount)
    const cat = effectiveRead !== null ? effectiveRead.categories[EXTENSION_CATEGORY_KEY[label]] : null
    const locals = localItems[label]
    const preset = label === '技能' ? presetSkillCatalog().total : label === '连接器' ? Object.keys(BUILTIN_MCP_TOOL_SCHEMAS).length : 0
    if (cat?.state === 'read') {
      return String((cat.count ?? cat.items.length) + preset)
    }
    if (locals.length > 0 || preset > 0) return String(locals.length + preset)
    return '—'
  }
  const activeCategory = effectiveRead !== null ? effectiveRead.categories[EXTENSION_CATEGORY_KEY[kind]] : null
  const unavailableCode = activeCategory !== null && activeCategory.state === 'unavailable'
    ? activeCategory.code
    : readUnavailableCode
  const refreshAll = (): void => {
    if (controller === undefined) { setAddNote('暂不能刷新，请稍后再试。'); return }
    void controller.refresh()
    if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
  }
  const setMarketKind = (next: ExtensionKind) => {
    setMarketKindState(next); setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null); setPluginReceiptNotice(null)
  }
  const pendingRestartTotal = (pluginProjection?.pendingRestartCount ?? 0)
    + (mcpCatalog?.state === 'read' ? mcpCatalog.servers.filter((s) => s.state === 'saved').length : 0)
  const tabsRow = <div className="page-tabs sg-segmented ext-sliding-pill" role="tablist" aria-label="扩展类型" onKeyDown={handleTablistKeyDown}>
    {EXTENSION_TABS.map((label) => <button key={label} type="button" role="tab" aria-label={label}
      id={`extensions-management-tab-${label}`} aria-controls="extensions-management-panel"
      aria-selected={tab === label} tabIndex={tab === label ? 0 : -1}
      className={tab === label ? 'sg-segmented-item active' : 'sg-segmented-item'}
      onClick={() => {
        setTab(label); if (label !== '市场') setMarketKindState(label)
        setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null); setPluginReceiptNotice(null); setConnectorCategory('all')
      }}>{label}
      {label === '市场' ? null : <span className="extensions-count">{countOf(label)}</span>}</button>)}
  </div>

  const extTopbarLayer1 = (
    <div className="ext-topbar-layer1">
      <div className="wf-topbar-title">
        <h1>扩展管理</h1>
        <InfoPopover
          label="查看官方源与生效说明"
          content="仅展示 Sage 官方源 · 配置修改需重启生效；安装无需二次确认。"
        />
        <span className="ext-topbar-subtitle">管理本机已安装的扩展包、连接器和技能。</span>
      </div>
      <div className="wf-topbar-actions">
        <span className="wf-ready-pill">
          <StatusDot tone="success" label="已就绪" />
        </span>
      </div>
    </div>
  )

  if (detail !== null && detail.kind !== 'mcp-server' && detail.kind !== 'plugin' && detail.kind !== 'skill') {
    return <section className="extensions-page" aria-label="扩展详情" data-zone0-inline="false">
      {detail.kind === 'builtin-connector'
        ? <BuiltinConnectorDetail id={detail.id} onBack={() => setDetail(null)}
          onAddConnector={() => { setMcpPrefillName(detail.id.replace(/^mcp:/u, '')); setDetail(null); setAdding(true) }} />
        : <InstalledEntryDetail entry={detail.entry} removable={detail.removable}
          onBack={() => setDetail(null)} onRemove={(entry) => removeLocalItem(kind, entry.id)} />}
    </section>
  }
  if (market) {
    const skillsCat = effectiveRead !== null ? effectiveRead.categories.skills : null
    const installedSkills = skillsCat?.state === 'read' ? skillsCat.items : localItems.技能
    return <>
      <header className="ext-atelier-header" data-ext-topbar-layers="2" data-zone0-inline="false">
        {extTopbarLayer1}
        <div className="ext-topbar-layer2">{tabsRow}</div>
      </header>
      <section className="extensions-page" aria-label="扩展市场" data-zone0-inline="false">
        <ExtensionsMarketView kind={kind} onKind={setMarketKind}
          onBack={() => { setTab(kind); void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) }}
          installedPluginsCount={pluginsCount} installedConnectorsCount={mcpCatalog?.state === 'read' ? mcpCatalog.servers.length : null}
          pluginRuntime={effectiveRead?.runtime} pluginProjection={pluginProjection} installedSkills={installedSkills}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} accessPlanTrigger={accessPlanTrigger}
          {...(storeResilience === undefined ? {} : { storeResilience })} {...(onRetryStore === undefined ? {} : { onRetryStore })}
          {...(onRequestDesktopLogin === undefined ? {} : { onRequestDesktopLogin })}
          {...(marketPrelaunch === undefined ? {} : { marketPrelaunch })}
          {...(initialMarketEntryId === undefined ? {} : { initialMarketEntryId })}
          {...(initialMarketInstallError === undefined ? {} : { initialMarketInstallError })}
          onMarketInstalled={() => { refreshAll(); onKnowledgeChanged?.() }}
          onAddConnector={() => { setTab('连接器'); setAdding(true) }}
          onInstallExtension={(targetKind, entry, onRecorded) => addLocalItem(targetKind, entry, onRecorded)} />
      </section>
    </>
  }
  return <section className="extensions-page" aria-label="扩展管理" data-zone0-inline="false">
    <header className="ext-atelier-header" data-ext-topbar-layers="2">
      {extTopbarLayer1}
      <ExtensionsInstallToolbar
        tabsRow={tabsRow} kind={kind} query={query} setQuery={setQuery} addMenuOpen={addMenuOpen} setAddMenuOpen={setAddMenuOpen}
        onRefresh={refreshAll} onCreateViaChat={onCreateViaChat}
        onOpenPluginMarket={() => { setAddNote(''); setMarketKind('扩展包'); setTab('市场') }}
        onOpenLocalSkillForm={onUseSkill === undefined ? undefined : () => { setLocalFormOpen(true); setLocalSkillPick(null); setLocalSkillNote(''); setAddNote('') }}
        onFallbackAddNote={() => setAddNote(EXTENSION_ADD_NOTE)}
        onOpenAddConnector={() => { setEditingMcpServer(null); setAdding(true) }}
      />
    </header>
    {returnToSession ? <div className="sg-global-notice first-connect-return-bar" role="status" data-return-to-session="true">
      <span>已就绪 · 点击返回原会话继续执行</span>
      <button type="button" className="text-button" aria-label="返回原会话"
        onClick={() => { writeSessionWindowBag({ sageReturnToSession: null }); setReturnToSession(false); onReturnToSession?.() }}>返回原会话</button>
    </div> : null}
    {pendingRestartTotal > 0 ? <div className="sg-global-notice" role="region" aria-label="待重启生效提示" data-pending-restart="true">
      <span>{`有 ${String(pendingRestartTotal)} 项扩展或连接变更待重启生效。`}</span>
      <button type="button" className="text-button" aria-label="立即重启生效" onClick={handleRestartMcpHost}>立即重启生效</button>
    </div> : null}
    <TabPanel id="extensions-management-panel" labelledBy={`extensions-management-tab-${kind}`}>
      {localFormOpen && kind !== '扩展包' ? <LocalExtensionRegisterSection
        kind={kind} localSkillPick={localSkillPick} localSkillNote={localSkillNote} localName={localName}
        setLocalName={setLocalName} localId={localId} setLocalId={setLocalId}
        onPickSkillFolder={() => { void pickSkillFolder() }}
        onSaveLocalItem={() => {
          const idVal = (localId.trim()
            || (kind === '技能' ? localSkillPick?.id ?? '' : '')
            || localName.trim().toLowerCase().replace(/\s+/gu, '-')).slice(0, 64)
          addLocalItem(kind, {
            id: idVal, displayName: localName.trim(),
            version: kind === '技能' ? localSkillPick?.version ?? '1.0.0' : '1.0.0',
            origin: 'user',
            ...(kind === '技能' && localSkillPick !== null ? { sourceToken: localSkillPick.token } : {}),
          })
          setLocalName(''); setLocalId(''); setLocalSkillPick(null); setLocalSkillNote(''); setLocalFormOpen(false)
          setAddNote(`已添加本机${kind}「${localName.trim()}」。`)
        }}
        onCancel={() => { setLocalFormOpen(false); setLocalSkillPick(null); setLocalSkillNote('') }}
      /> : null}
      <ExtensionsInstalledTabBody
        kind={kind} query={query} adding={adding} editingMcpServer={editingMcpServer} mcpPrefillName={mcpPrefillName}
        onCloseMcpForm={() => { setAdding(false); setEditingMcpServer(null); setMcpPrefillName(undefined) }}
        onRefreshMcpCatalog={refreshMcpCatalog} connectorCategory={connectorCategory} setConnectorCategory={setConnectorCategory}
        mcpCatalog={mcpCatalog} onOpenSkill={(skill) => setDetail({ kind: 'skill', skill })} onUseSkill={onUseSkill}
        readoutKnowledge={readoutKnowledge} onOpenConnectorSetup={onOpenConnectorSetup}
        onOpenMcpServer={(server) => setDetail({ kind: 'mcp-server', server })}
        onEditMcpServer={(server) => { setEditingMcpServer(server); setAdding(true) }}
        onQuickBindKb={handleQuickBindKb} onRestartMcpHost={handleRestartMcpHost}
        onOpenBuiltinConnector={(id) => setDetail({ kind: 'builtin-connector', id })}
        pluginProjection={pluginProjection} addNote={addNote}
        onOpenPlugin={(plugin) => setDetail({ kind: 'plugin', plugin })} onOpenMarket={() => setTab('市场')}
        activeCategory={activeCategory} localItemsForKind={localItems[kind]} unavailableCode={unavailableCode}
        initialReadFailed={initialReadFailed} refreshFailed={refreshFailed} refreshErrorCode={refreshErrorCode}
        onRetryExtensions={refreshAll} onOpenDiagnostics={onOpenDiagnostics}
        onOpenEntry={(entry, removable) => setDetail({ kind: 'entry', entry, removable })}
        onRemoveLocalEntry={(id) => removeLocalItem(kind, id)}
      />
    </TabPanel>
    <ExtensionsDetailOverlay
      detail={detail !== null && detail.kind === 'mcp-server' && mcpCatalog?.state === 'read'
        ? { kind: 'mcp-server', server: mcpCatalog.servers.find((s) => s.serverName === detail.server.serverName) ?? detail.server }
        : detail}
      onCloseDetail={() => { setDetail(null); setPluginReceiptNotice(null) }}
      onEditMcpServer={(server) => { setDetail(null); setEditingMcpServer(server); setAdding(true) }}
      onRevokeMcpOAuth={handleRevokeMcpOAuth} onQuickBindKb={handleQuickBindKb} onRestartMcpHost={handleRestartMcpHost}
      onRunPluginLifecycle={(action, plugin) => { void runPluginLifecycle(action, plugin) }}
      pluginActionBusy={pluginActionBusy} pluginReceipts={pluginReceipts}
      onRetryStep={runPluginRetryStep} onReconcile={runPluginReconcile} pluginReceiptNotice={pluginReceiptNotice}
      initialArmedUninstall={initialUninstallConfirm === true}
      readoutKnowledge={readoutKnowledge} onUseSkill={onUseSkill} mcpCatalog={mcpCatalog} onOpenConnectorSetup={onOpenConnectorSetup}
    />
  </section>
}
