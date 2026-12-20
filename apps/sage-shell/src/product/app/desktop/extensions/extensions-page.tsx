import { useEffect, useState, type ReactNode } from 'react'
import type { ConnectorSystemCategory, OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { createDesktopKnowledgeBase, pickDesktopSkillSource } from '../client/client.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { reconcileDesktopOperation, retryDesktopOperation } from '../client/external-governance.js'
import { readPluginInstallStatus, type ExtensionsController } from './extensions-controller.js'
import { ExtensionsMarketView } from './extensions-market.js'
import { isMarketResilienceMode } from './store-resilience-views.js'
import type { StoreResilienceState } from '../../../../domain/billing-account-state.js'
import type { AccessPlanDeepLinkTrigger } from './use-access-plan-deeplink.js'
import { buildPluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import type { PluginLifecycleAction } from './installed-plugins-section.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { postMarketV2Action } from '../market/market-v2-client.js'
import { presetSkillCatalog } from './preset-skills.js'
import { BUILTIN_MCP_TOOL_SCHEMAS } from '../../../commerce/overseas-commerce-engine.js'
import { readSessionWindowBag, writeSessionWindowBag } from '../settings/settings-view.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { ExtensionsControllerSnapshot, PluginInstallStatusRead } from './extensions-controller.js'
import type { InstalledPluginView } from '../../../plugin-inventory-projection.js'
import type { InstalledExtensionDetail } from './extension-items.js'
import { BuiltinConnectorDetail, InstalledEntryDetail } from './extension-items.js'
import {
  readDesktopMcpServers, resolveKnownMcpPresetRef,
  restartDesktopMcpHost, revokeDesktopMcpOAuth, type DesktopMcpCatalog, type DesktopMcpServer,
} from '../lifecycle-actions.js'
import type { PresetSkill } from './preset-skills.js'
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

export function ExtensionsPage({ controller, initialTab, accessPlanTrigger, onRequestDesktopLogin, onKnowledgeChanged, onUseSkill, onCreateViaChat, readoutKnowledge, onOpenConnectorSetup, onReturnToSession, storeResilience, onRetryStore }: { readonly controller?: ExtensionsController; readonly initialTab?: ExtensionTab; readonly accessPlanTrigger?: AccessPlanDeepLinkTrigger | null; readonly onRequestDesktopLogin?: () => void; readonly onKnowledgeChanged?: () => void; readonly onUseSkill?: (skill: PresetSkill) => void; readonly onCreateViaChat?: (kind: '扩展包' | '技能') => void; readonly readoutKnowledge?: DesktopReadoutKnowledge; readonly onOpenConnectorSetup?: () => void; readonly onReturnToSession?: () => void; readonly storeResilience?: StoreResilienceState | null; readonly onRetryStore?: () => void } = {}): ReactNode {
  const [tab, setTab] = useState<ExtensionTab>(() => accessPlanTrigger != null || isMarketResilienceMode(storeResilience) ? '市场' : (initialTab ?? '扩展包'))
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
  const [localItems, setLocalItems] = useState<Readonly<Record<ExtensionKind, readonly { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user' }[]>>>(() => {
    const p = readSessionWindowBag() as { sageLocalExtensions?: Record<string, unknown> }
    if (p.sageLocalExtensions && typeof p.sageLocalExtensions === "object") {
      const bag = p.sageLocalExtensions as Partial<Record<ExtensionKind, readonly { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user' }[]>>
      return { 扩展包: [], 技能: bag.技能 ?? [], 连接器: bag.连接器 ?? [] }
    }
    return { 扩展包: [], 技能: [], 连接器: [] }
  })
  const addLocalItem = (targetKind: ExtensionKind, entry: { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user', readonly files?: readonly { readonly path: string, readonly content: string }[], readonly sourceToken?: string, readonly catalogRef?: string }, onRecorded?: (ok: boolean, code: string | null) => void) => {
    if (targetKind === '扩展包') return
    const bagEntry = { id: entry.id, displayName: entry.displayName, version: entry.version, origin: entry.origin }
    setLocalItems((prev) => {
      const next = { ...prev, [targetKind]: [...prev[targetKind].filter((x) => x.id !== entry.id), bagEntry] }
      writeSessionWindowBag({ sageLocalExtensions: next })
      return next
    })
    const catKey = EXTENSION_CATEGORY_KEY[targetKind]
    if (catKey !== 'plugins') {
      void createDesktopKnowledgeBase({
        kind: 'install-extension',
        category: catKey,
        id: entry.id,
        displayName: entry.displayName,
        version: entry.version,
        ...(entry.files === undefined ? {} : { files: entry.files }),
        ...(entry.sourceToken === undefined ? {} : { sourceToken: entry.sourceToken }),
        ...(entry.catalogRef === undefined ? {} : { catalogRef: entry.catalogRef }),
      }).then((outcome) => {
        if (!outcome.ok) {
          setAddNote(explainRefusal('扩展声明未写入', outcome.code ?? 'knowledge-store-unavailable'))
        }
        onRecorded?.(outcome.ok, outcome.code ?? null)
        void controller?.refresh()
      })
    } else {
      void controller?.refresh()
    }
  }
  const pickSkillFolder = async () => {
    setLocalSkillNote('正在选择技能文件夹…')
    const outcome = await pickDesktopSkillSource()
    if (!outcome.ok) {
      setLocalSkillPick(null)
      setLocalSkillNote(outcome.cancelled ? '' : explainRefusal('技能文件夹未生效', outcome.code ?? 'source-pick-unavailable'))
      return
    }
    setLocalSkillPick({
      dirName: outcome.dirName, id: outcome.id, version: outcome.version,
      fileCount: outcome.fileCount, skipped: outcome.skipped, token: outcome.token,
    })
    setLocalName(outcome.dirName)
    setLocalId(outcome.id ?? '')
    setLocalSkillNote(`已读取「${outcome.dirName}」：${String(outcome.fileCount)} 个文件${outcome.skipped.length > 0 ? `，跳过 ${String(outcome.skipped.length)} 个不符合安装约束的文件` : ''}。`)
  }
  const removeLocalItem = (targetKind: ExtensionKind, id: string) => {
    setLocalItems((prev) => {
      const next = { ...prev, [targetKind]: prev[targetKind].filter((x) => x.id !== id) }
      writeSessionWindowBag({ sageLocalExtensions: next })
      return next
    })
    const catKey = EXTENSION_CATEGORY_KEY[targetKind]
    if (catKey !== 'plugins') {
      void createDesktopKnowledgeBase({ kind: 'uninstall-extension', category: catKey, id }).then((outcome) => {
        if (!outcome.ok) {
          setAddNote(explainRefusal('扩展移除未生效', outcome.code ?? 'knowledge-store-unavailable'))
        }
        void controller?.refresh()
      })
    } else {
      void controller?.refresh()
    }
  }
  const [snapshot, setSnapshot] = useState<ExtensionsControllerSnapshot | null>(controller?.snapshot() ?? null)
  const [detail, setDetail] = useState<{ readonly kind: 'skill'; readonly skill: PresetSkill } | { readonly kind: 'plugin'; readonly plugin: InstalledPluginView } | InstalledExtensionDetail | null>(null)
  const [mcpCatalog, setMcpCatalog] = useState<DesktopMcpCatalog | null>(null)
  const [mcpPrefillName, setMcpPrefillName] = useState<string | undefined>(undefined)
  const [pluginInstallStatus, setPluginInstallStatus] = useState<PluginInstallStatusRead | undefined>(undefined)
  const [pluginActionBusy, setPluginActionBusy] = useState(false)
  const [pluginReceipts, setPluginReceipts] = useState<readonly OperationStepReceipt[] | null | undefined>(undefined)
  const [pluginReceiptNotice, setPluginReceiptNotice] = useState<string | null>(null)
  const [connectorCategory, setConnectorCategory] = useState<'all' | ConnectorSystemCategory>('all')
  const runtimeAvailable = snapshot !== null && snapshot.read.kind === 'read' && snapshot.read.runtime.state === 'read'
  useEffect(() => {
    if (accessPlanTrigger === undefined || accessPlanTrigger === null) return
    setDetail(null)
    setTab('市场')
  }, [accessPlanTrigger])
  useEffect(() => {
    if (controller === undefined) return
    const unsubscribe = controller.subscribe(setSnapshot)
    void controller.refresh()
    return unsubscribe
  }, [controller])
  useEffect(() => {
    if (!runtimeAvailable) return
    let cancelled = false
    void readPluginInstallStatus().then((status) => { if (!cancelled) setPluginInstallStatus(status) })
    return () => { cancelled = true }
  }, [runtimeAvailable, market])
  useEffect(() => {
    if (kind !== '连接器' && kind !== '技能') return
    let cancelled = false
    void readDesktopMcpServers().then((catalog) => { if (!cancelled) setMcpCatalog(catalog) })
    return () => { cancelled = true }
  }, [kind])
  const refreshMcpCatalog = () => {
    void readDesktopMcpServers().then(setMcpCatalog)
    onKnowledgeChanged?.()
  }
  const handleQuickBindKb = (server: DesktopMcpServer) => {
    const presetRef = resolveKnownMcpPresetRef(server.serverName)
    void createDesktopKnowledgeBase({
      kind: 'mcp-base-create', name: server.displayName ?? server.serverName,
      mcpServerName: server.serverName, ...(presetRef === undefined ? {} : { recommendedPresetRef: presetRef }),
    }).then((outcome) => {
      if (outcome.ok) {
        setAddNote(`已绑定「${server.displayName ?? server.serverName}」到外部知识库并关联推荐专家。`)
        refreshMcpCatalog()
      } else {
        setAddNote(explainRefusal('绑定外部知识库未生效', outcome.code ?? 'knowledge-store-unavailable'))
      }
    })
  }
  const handleRestartMcpHost = () => {
    void restartDesktopMcpHost(false).then(async (res) => {
      if (!res.ok && res.code === 'session-busy-confirm-required') return restartDesktopMcpHost(true)
      return res
    }).then((res) => {
      setAddNote(res.ok ? '正在重启 Sage 以挂载连接器工具…' : explainRefusal('重启未生效', res.code ?? 'mcp-store-unavailable'))
    })
  }
  const handleRevokeMcpOAuth = async (server: DesktopMcpServer) => {
    const outcome = await revokeDesktopMcpOAuth(server.serverName)
    if (outcome.kind === 'revoked') refreshMcpCatalog()
    return outcome
  }
  const pluginsCategory = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories.plugins : null
  const pluginProjection = runtimeAvailable && snapshot !== null && snapshot.read.kind === 'read'
    ? buildPluginInventoryProjection({
        runtime: snapshot.read.runtime,
        declaredPlugins: pluginsCategory?.state === 'read' ? pluginsCategory.items : [],
        installStatus: pluginInstallStatus,
      })
    : null
  const pluginsCount = pluginProjection !== null
    ? pluginProjection.totalCount
    : (pluginsCategory?.state === 'read' ? pluginsCategory.count : null)
  const countOf = (label: ExtensionKind): string => {
    if (label === '扩展包' && pluginProjection !== null) return String(pluginProjection.totalCount)
    const cat = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories[EXTENSION_CATEGORY_KEY[label]] : null
    const locals = localItems[label]
    const preset = label === '技能' ? presetSkillCatalog().total : label === '连接器' ? Object.keys(BUILTIN_MCP_TOOL_SCHEMAS).length : 0
    if (cat?.state === 'read') {
      const extra = locals.filter((l) => !cat.items.some((b) => b.id === l.id)).length
      return String((cat.count ?? cat.items.length) + extra + preset)
    }
    if (locals.length > 0 || preset > 0) return String(locals.length + preset)
    return '—'
  }
  const activeCategory = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories[EXTENSION_CATEGORY_KEY[kind]] : null
  const unavailableCode = activeCategory !== null && activeCategory.state === 'unavailable'
    ? activeCategory.code
    : snapshot !== null && snapshot.read.kind === 'unavailable' ? snapshot.read.code : null
  const setMarketKind = (next: ExtensionKind) => { setMarketKindState(next); setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null); setPluginReceiptNotice(null) }
  const runPluginRetryStep = (receipt: OperationStepReceipt): void => {
    setPluginActionBusy(true)
    void retryDesktopOperation(receipt.operationId, receipt.stepKey).then((outcome) => {
      setPluginActionBusy(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setPluginReceiptNotice('已执行单步重试；结果以回执为准。')
        void controller?.refresh()
        if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
        return
      }
      setPluginReceiptNotice(explainRefusal('单步重试未生效', outcome.reason))
    })
  }
  const runPluginReconcile = (receipt: OperationStepReceipt): void => {
    setPluginActionBusy(true)
    void reconcileDesktopOperation(receipt.operationId).then((outcome) => {
      setPluginActionBusy(false)
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setPluginReceipts(parsed)
        setPluginReceiptNotice('已核对结果；未重建任何对象。')
        void controller?.refresh()
        if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
        return
      }
      setPluginReceiptNotice(explainRefusal('结果核对未完成', outcome.reason))
    })
  }
  const runPluginLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView) => {
    setPluginActionBusy(true)
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean; operationSteps?: unknown }>({
      action, name: plugin.packageName,
    })
    setPluginActionBusy(false)
    if (res === null) { setAddNote(explainRefusal('扩展包操作未生效', 'plugin-install-unavailable')); return }
    if (action === 'check-update') {
      setAddNote(res.state === 'read'
        ? (res.updatable === true ? `发现可用更新（${plugin.displayName}）。` : `已是最新版本（${plugin.displayName}）。`)
        : explainRefusal('检查更新未通过', res.code ?? 'plugin-install-unavailable'))
      return
    }
    if (res.state === 'saved' || res.state === 'accepted' || res.state === 'partial_success') {
      setPluginReceipts(Array.isArray(res.operationSteps) ? parseOperationStepReceipts(res.operationSteps) : null)
      setAddNote(res.state === 'partial_success'
        ? `${plugin.displayName} 部分步骤未完成，可在详情内单独重试失败步骤。`
        : action === 'toggle'
          ? `已${res.enabled === false ? '停用' : '启用'} ${plugin.displayName}，重启后生效。`
          : `已受理${action === 'update' ? '更新' : '卸载'} ${plugin.displayName}，重启后生效。`)
      void controller?.refresh()
      if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
      return
    }
    setAddNote(res.message ?? explainRefusal('扩展包操作未生效', res.code ?? 'plugin-install-unavailable'))
  }
  const pendingRestartTotal = (pluginProjection?.pendingRestartCount ?? 0) + (mcpCatalog?.state === 'read' ? mcpCatalog.servers.filter((s) => s.state === 'saved').length : 0)
  const tabsRow = <div className="page-tabs" role="tablist" aria-label="扩展类型" onKeyDown={handleTablistKeyDown}>
    {EXTENSION_TABS.map((label) => <button key={label} type="button" role="tab" aria-label={label}
      id={`extensions-management-tab-${label}`} aria-controls="extensions-management-panel"
      aria-selected={tab === label} tabIndex={tab === label ? 0 : -1} className={tab === label ? 'active' : ''}
      onClick={() => { setTab(label); if (label !== '市场') setMarketKindState(label); setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null); setPluginReceiptNotice(null); setConnectorCategory('all') }}>{label}
      {label === '市场' ? null : <span className="extensions-count">{countOf(label)}</span>}</button>)}
  </div>
  if (detail !== null && detail.kind !== 'mcp-server' && detail.kind !== 'plugin' && detail.kind !== 'skill') {
    return <section className="extensions-page" aria-label="扩展详情">
      {detail.kind === 'builtin-connector'
        ? <BuiltinConnectorDetail id={detail.id} onBack={() => setDetail(null)}
          onAddConnector={() => { setMcpPrefillName(detail.id.replace(/^mcp:/u, '')); setDetail(null); setAdding(true) }} />
        : <InstalledEntryDetail entry={detail.entry} removable={detail.removable}
          onBack={() => setDetail(null)} onRemove={(entry) => removeLocalItem(kind, entry.id)} />}
    </section>
  }
  if (market) {
    const skillsCat = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories.skills : null
    const installedSkills = skillsCat?.state === 'read' ? skillsCat.items : localItems.技能
    return <>
      <PageHeader title="扩展管理" subtitle="管理本机已安装的扩展包、连接器和技能。" />
      <div className="sg-toolbar page-tools extensions-install-row">{tabsRow}</div>
      <section className="extensions-page" aria-label="扩展市场">
        <ExtensionsMarketView kind={kind} onKind={setMarketKind}
          onBack={() => { setTab(kind); void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) }}
          installedPluginsCount={pluginsCount} installedConnectorsCount={mcpCatalog?.state === 'read' ? mcpCatalog.servers.length : null}
          pluginRuntime={snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.runtime : undefined}
          pluginProjection={pluginProjection} installedSkills={installedSkills}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} accessPlanTrigger={accessPlanTrigger} {...(storeResilience === undefined ? {} : { storeResilience })} {...(onRetryStore === undefined ? {} : { onRetryStore })}
          {...(onRequestDesktopLogin === undefined ? {} : { onRequestDesktopLogin })}
          onMarketInstalled={() => { void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus); onKnowledgeChanged?.() }}
          onAddConnector={() => { setTab('连接器'); setAdding(true) }}
          onInstallExtension={(targetKind, entry, onRecorded) => addLocalItem(targetKind, entry, onRecorded)} />
      </section>
    </>
  }
  return <section className="extensions-page" aria-label="扩展管理">
    <PageHeader title="扩展管理" subtitle="管理本机已安装的扩展包、连接器和技能。" />
    {returnToSession
      ? <div className="sg-global-notice" role="status" data-return-to-session="true">
        <span>已就绪 · 点击返回原会话继续执行</span>
        <button type="button" className="text-button" aria-label="返回原会话"
          onClick={() => { writeSessionWindowBag({ sageReturnToSession: null }); setReturnToSession(false); onReturnToSession?.() }}>返回原会话</button>
      </div>
      : null}
    {pendingRestartTotal > 0
      ? <div className="sg-global-notice" role="region" aria-label="待重启生效提示" data-pending-restart="true">
        <span>{`有 ${String(pendingRestartTotal)} 项扩展或连接变更待重启生效。`}</span>
        <button type="button" className="text-button" aria-label="立即重启生效" onClick={handleRestartMcpHost}>立即重启生效</button>
      </div>
      : null}
    <ExtensionsInstallToolbar
      tabsRow={tabsRow} kind={kind} query={query} setQuery={setQuery} addMenuOpen={addMenuOpen} setAddMenuOpen={setAddMenuOpen}
      onRefresh={() => { if (controller === undefined) setAddNote('暂不能刷新，请稍后再试。'); else { void controller.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) } }}
      onCreateViaChat={onCreateViaChat}
      onOpenPluginMarket={() => { setAddNote(''); setMarketKind('扩展包'); setTab('市场') }}
      onOpenLocalSkillForm={onUseSkill === undefined ? undefined : () => { setLocalFormOpen(true); setLocalSkillPick(null); setLocalSkillNote(''); setAddNote('') }}
      onFallbackAddNote={() => setAddNote(EXTENSION_ADD_NOTE)}
      onOpenAddConnector={() => { setEditingMcpServer(null); setAdding(true) }}
    />
    <TabPanel id="extensions-management-panel" labelledBy={`extensions-management-tab-${kind}`}>
      {localFormOpen && kind !== '扩展包' && <LocalExtensionRegisterSection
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
      />}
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
        onOpenEntry={(entry, removable) => setDetail({ kind: 'entry', entry, removable })}
        onRemoveLocalEntry={(id) => removeLocalItem(kind, id)}
      />
    </TabPanel>
    <ExtensionsDetailOverlay
      detail={detail} onCloseDetail={() => { setDetail(null); setPluginReceiptNotice(null) }}
      onEditMcpServer={(server) => { setDetail(null); setEditingMcpServer(server); setAdding(true) }}
      onRevokeMcpOAuth={handleRevokeMcpOAuth} onQuickBindKb={handleQuickBindKb} onRestartMcpHost={handleRestartMcpHost}
      onRunPluginLifecycle={(action, plugin) => { void runPluginLifecycle(action, plugin) }}
      pluginActionBusy={pluginActionBusy} pluginReceipts={pluginReceipts}
      onRetryStep={runPluginRetryStep} onReconcile={runPluginReconcile} pluginReceiptNotice={pluginReceiptNotice}
      readoutKnowledge={readoutKnowledge} onUseSkill={onUseSkill} mcpCatalog={mcpCatalog} onOpenConnectorSetup={onOpenConnectorSetup}
    />
  </section>
}
