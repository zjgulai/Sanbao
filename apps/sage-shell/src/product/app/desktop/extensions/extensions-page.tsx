import { useEffect, useState, type ReactNode } from 'react'
import type { ConnectorSystemCategory, OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { createDesktopKnowledgeBase, pickDesktopSkillSource } from '../client/client.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { reconcileDesktopOperation, retryDesktopOperation } from '../client/external-governance.js'
import { readPluginInstallStatus, type ExtensionsController } from './extensions-controller.js'
import { ExtensionsMarketView } from './extensions-market.js'
import type { AccessPlanDeepLinkTrigger } from './use-access-plan-deeplink.js'
import { buildPluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import { InstalledPluginDetail, InstalledPluginsSection, type PluginLifecycleAction } from './installed-plugins-section.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { postMarketV2Action } from '../market/market-v2-client.js'
import { McpForm } from './mcp-form.js'
import { presetSkillCatalog } from './preset-skills.js'
import { buildPresetSkillDependencies } from './preset-skill-dependencies.js'
import { PresetSkillDetail, PresetSkillGroups } from './preset-skills-view.js'
import { BUILTIN_MCP_TOOL_SCHEMAS } from '../../../commerce/overseas-commerce-engine.js'
import { readSessionWindowBag, writeSessionWindowBag } from '../settings/settings-view.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { ExtensionsControllerSnapshot, PluginInstallStatusRead } from './extensions-controller.js'
import type { InstalledPluginView } from '../../../plugin-inventory-projection.js'
import type { InstalledExtensionDetail } from './extension-items.js'
import {
  BuiltinConnectorDetail, BuiltinConnectorGrid, CONNECTOR_SYSTEM_CATEGORIES, InstalledEntriesGrid, InstalledEntryDetail,
  McpServerGrid,
} from './extension-items.js'
import { ConnectorDrawer } from './connector-drawer.js'
import {
  probeDesktopMcpServer, readDesktopMcpServers, resolveKnownMcpPresetRef,
  restartDesktopMcpHost, revokeDesktopMcpOAuth, type DesktopMcpCatalog, type DesktopMcpServer,
} from '../lifecycle-actions.js'
import type { PresetSkill } from './preset-skills.js'

/** BR-65: a picked skill bundle is a main-issued token plus display metadata —
 *  the renderer never holds bundle bytes or machine paths. */
interface LocalSkillPick {
  readonly dirName: string
  readonly id: string | null
  readonly version: string
  readonly fileCount: number
  readonly skipped: readonly string[]
  readonly token: string
}

/**
 * T-W2-01 (Stitch A14/A16/A20/A21, C2 裁定): the top level is four tabs.
 * `市场` is a browse surface, not an installed category — the three installed kinds keep their
 * existing wire keys (`plugins` / `connectors` / `skills`), so no persisted key changes.
 */
export const EXTENSION_TABS = ['市场', '扩展包', '连接器', '技能'] as const
export type ExtensionTab = (typeof EXTENSION_TABS)[number]

const EXTENSION_KINDS = ['扩展包', '连接器', '技能'] as const
export type ExtensionKind = (typeof EXTENSION_KINDS)[number]
const EXTENSION_ADD_MENUS: Partial<Record<ExtensionKind, { readonly trigger: string; readonly items: readonly [readonly [string, string], readonly [string, string]] }>> = {
  扩展包: {
    trigger: '添加扩展包',
    items: [
      ['通过对话创建', '在新任务中创建个性化扩展包，并保存在本地使用。'],
      ['从扩展市场安装', '前往「市场」完成安全校验并安装到本地。'],
    ],
  },
  技能: {
    trigger: '添加技能',
    items: [
      ['通过对话创建', '在新任务中创建个性化技能，并保存在本地使用。'],
      ['导入本地技能', '选择包含 SKILL.md 的技能文件夹，仅安装到本机。'],
    ],
  },
}
const EXTENSION_ADD_NOTE = '可在扩展市场安装连接器与技能包，或直接在代码文件夹管理本地扩展。'
/** The pane tab → the wire's category key, so the unavailable line can speak the code the
 *  category actually carried (extensions-controller keeps each category's code verbatim). */
const EXTENSION_CATEGORY_KEY: Record<ExtensionKind, 'plugins' | 'skills' | 'connectors'> = {
  扩展包: 'plugins', 技能: 'skills', 连接器: 'connectors',
}
/** P04 follow-up: the pane's unavailable line, per code. A broken plugin declaration FILE
 *  (unreadable / unparseable / unsupported-shape) needs a file fixed; saying "未接通" made users
 *  wait for an update that would never come. Unknown codes keep the generic sentence with the
 *  actual code echoed — never a manufactured one. */
const EXTENSIONS_UNAVAILABLE_TEXT: Readonly<Record<string, string>> = {
  'extensions-home-absent': '还没有安装这一类扩展，可以从市场或本地文件夹导入',
  'extensions-plugins-unreadable': '扩展配置文件打不开，请检查文件夹权限后再试',
  'extensions-plugins-unparseable': '扩展配置文件格式有误，请检查修改后再试',
  'extensions-plugins-unsupported-shape': '扩展配置格式不匹配，请对照模板修正后再试',
  'extensions-store-unavailable': '扩展列表暂时没加载出来，请点「刷新」再试',
}

function extensionsUnavailableText(code: string | null): string {
  if (code !== null && EXTENSIONS_UNAVAILABLE_TEXT[code] !== undefined) return EXTENSIONS_UNAVAILABLE_TEXT[code]!
  return '扩展列表暂时没加载出来，请点「刷新」再试'
}

/** ADR-0306 + Loop-Q R11 line A: the extension-management page. ADR-0306's add-custom-MCP entry
 *  and form are preserved inside the connector tab; the form is a local unsaved draft (see
 *  mcp-form.tsx). The market button switches to the observed market shell (see
 *  extensions-market.tsx); 刷新 is local only — no provider is polled, no text changes. */
export function ExtensionsPage({ controller, initialTab, accessPlanTrigger, onRequestDesktopLogin, onKnowledgeChanged, onUseSkill, onCreateViaChat, readoutKnowledge, onOpenConnectorSetup, onReturnToSession }: { readonly controller?: ExtensionsController; readonly initialTab?: ExtensionTab; readonly accessPlanTrigger?: AccessPlanDeepLinkTrigger | null; readonly onRequestDesktopLogin?: () => void; readonly onKnowledgeChanged?: () => void; readonly onUseSkill?: (skill: PresetSkill) => void; readonly onCreateViaChat?: (kind: '扩展包' | '技能') => void; readonly readoutKnowledge?: DesktopReadoutKnowledge; readonly onOpenConnectorSetup?: () => void; readonly onReturnToSession?: () => void } = {}): ReactNode {
  const [tab, setTab] = useState<ExtensionTab>(() => accessPlanTrigger != null ? '市场' : (initialTab ?? '扩展包'))
  // `市场` is a browse surface; the installed panels always need a concrete kind, and the
  // market keeps its own browse kind so its category tabs never leave the market shell.
  const market = tab === '市场'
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
  // T-W2-04 / WP8.2: the first-connect guide writes this marker before opening 连接器 so the
  // user can return to the same session with one click after authorization. It is session-window
  // scoped, never a routing authority.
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
    // The session bag keeps identity fields only — file payloads are install input,
    // not roster state (ADR-0517 D2).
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
  // ADR-0491 D12: the full-page detail replaces the whole pane (same contract as the market
  // detail); it stores the resolved object so a refresh can never orphan the view.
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
  /** Installed-count badge per tab. The 市场 tab browses the catalogue, so it carries no local count. */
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
  // The unavailable line's code comes from THIS tab's category first; only when the whole store
  // read failed (no categories at all) does the store-level code apply. Null means "no read at
  // all" and keeps the generic sentence.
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
  // PM11 (ADR-0534): lifecycle actions from the plugin detail — same endpoint grammar
  // the market board uses; a landed mutation refreshes projection + install status.
  const runPluginLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView) => {
    setPluginActionBusy(true)
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean; operationSteps?: unknown }>({
      action,
      name: plugin.packageName,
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
      setPluginReceipts(Array.isArray(res.operationSteps)
        ? parseOperationStepReceipts(res.operationSteps)
        : null)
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
  const pendingPluginCount = pluginProjection?.pendingRestartCount ?? 0
  const pendingMcpCount = mcpCatalog?.state === 'read' ? mcpCatalog.servers.filter((s) => s.state === 'saved').length : 0
  const pendingRestartTotal = pendingPluginCount + pendingMcpCount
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
      <PageHeader
        title="扩展管理"
        subtitle="管理本机已安装的扩展包、连接器和技能。"
      />
      <div className="sg-toolbar page-tools extensions-install-row">{tabsRow}</div>
      <section className="extensions-page" aria-label="扩展市场">
        <ExtensionsMarketView kind={kind} onKind={setMarketKind}
          onBack={() => { setTab(kind); void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) }}
          installedPluginsCount={pluginsCount}
          installedConnectorsCount={mcpCatalog?.state === 'read' ? mcpCatalog.servers.length : null}
          pluginRuntime={snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.runtime : undefined}
          pluginProjection={pluginProjection}
          installedSkills={installedSkills}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
          accessPlanTrigger={accessPlanTrigger}
          {...(onRequestDesktopLogin === undefined ? {} : { onRequestDesktopLogin })}
          onMarketInstalled={() => { void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus); onKnowledgeChanged?.() }}
          onAddConnector={() => { setTab('连接器'); setAdding(true) }}
          onInstallExtension={(targetKind, entry, onRecorded) => addLocalItem(targetKind, entry, onRecorded)} />
      </section>
    </>
  }
  return <section className="extensions-page" aria-label="扩展管理">
    <PageHeader
      title="扩展管理"
      subtitle="管理本机已安装的扩展包、连接器和技能。"
    />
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
    <div className="sg-toolbar page-tools extensions-install-row">
      {tabsRow}
      <div className="extensions-install-tools">
        <button type="button" className="text-button" aria-label="刷新已安装项"
          onClick={() => { if (controller === undefined) setAddNote('暂不能刷新，请稍后再试。'); else { void controller.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) } }}>刷新</button>
        <input aria-label="搜索已安装项" placeholder="搜索已安装项" value={query}
          onChange={(event) => setQuery(event.target.value)} />
        {(EXTENSION_ADD_MENUS[kind] !== undefined) && <div className="page-tools" aria-label={`${kind}添加工具`}>
          <div className="relative">
            <button type="button" className="market-add" aria-label={EXTENSION_ADD_MENUS[kind]!.trigger}
              aria-haspopup="menu" aria-expanded={addMenuOpen} onClick={() => setAddMenuOpen(value => !value)}>添加</button>
            {addMenuOpen
              ? <div className="small-menu extensions-add-menu" role="menu" aria-label={`${kind}添加菜单`}>
                {EXTENSION_ADD_MENUS[kind]!.items.map(([label, hint]) => <button key={label} type="button"
                  role="menuitem" aria-label={`${kind}添加 ${label}`} onClick={() => {
                    setAddMenuOpen(false)
                    if (label === '通过对话创建' && onCreateViaChat !== undefined && (kind === '扩展包' || kind === '技能')) {
                      onCreateViaChat(kind)
                    } else if (kind === '扩展包' && label === '从扩展市场安装') {
                      setAddNote('')
                      setMarketKind('扩展包')
                      setTab('市场')
                    } else if (onUseSkill !== undefined) {
                      setLocalFormOpen(true)
                      setLocalSkillPick(null)
                      setLocalSkillNote('')
                      setAddNote('')
                    } else {
                      setAddNote(EXTENSION_ADD_NOTE)
                    }
                  }}>
                  <strong>{label}</strong><small>{hint}</small>
                </button>)}
              </div>
              : null}
          </div>
        </div>}
        {kind === '连接器' && <div className="page-tools" aria-label="连接器添加工具">
          <button type="button" className="market-add" aria-label="添加连接" onClick={() => { setEditingMcpServer(null); setAdding(true) }}>添加连接</button>
        </div>}
      </div>
    </div>
    <TabPanel id="extensions-management-panel" labelledBy={`extensions-management-tab-${kind}`}>
    {localFormOpen && kind !== '扩展包' && <section className="usage-card" aria-label={`登记本机${kind}`}>
      <h2>{`添加本机${kind}`}</h2>
      {kind === '技能' ? <div className="page-tools">
        <button type="button" className="text-button" aria-label="选择技能文件夹"
          onClick={() => void pickSkillFolder()}>选择技能文件夹</button>
        {localSkillPick !== null ? <span className="page-note">{`已选「${localSkillPick.dirName}」`}</span> : null}
      </div> : null}
      {kind === '技能' && localSkillNote !== '' ? <p className="page-note" role="status">{localSkillNote}</p> : null}
      {kind === '技能' && localSkillPick === null
        ? <p className="page-note">安装技能需要文件夹——请选择包含 SKILL.md 的目录。</p>
        : null}
      <div className="page-tools">
        <input aria-label={`本机${kind}名称`} placeholder={`${kind}显示名称（如：跨境周报生成器）`} value={localName}
          onChange={(e) => setLocalName(e.currentTarget.value)} />
        <input aria-label={`本机${kind}标识`} placeholder="唯一标识 ID（如：custom-weekly-report）" value={localId}
          onChange={(e) => setLocalId(e.currentTarget.value)} />
        <button type="button" className="primary-button" aria-label="保存到本机"
          disabled={localName.trim() === '' || (kind === '技能' && localSkillPick === null)}
          onClick={() => {
            const idVal = (localId.trim()
              || (kind === '技能' ? localSkillPick?.id ?? '' : '')
              || localName.trim().toLowerCase().replace(/\s+/gu, '-')).slice(0, 64)
            addLocalItem(kind, {
              id: idVal, displayName: localName.trim(),
              version: kind === '技能' ? localSkillPick?.version ?? '1.0.0' : '1.0.0',
              origin: 'user',
              ...(kind === '技能' && localSkillPick !== null ? { sourceToken: localSkillPick.token } : {}),
            })
            setLocalName('')
            setLocalId('')
            setLocalSkillPick(null)
            setLocalSkillNote('')
            setLocalFormOpen(false)
            setAddNote(`已添加本机${kind}「${localName.trim()}」。`)
          }}>保存到本机</button>
        <button type="button" className="text-button" onClick={() => { setLocalFormOpen(false); setLocalSkillPick(null); setLocalSkillNote('') }}>取消</button>
      </div>
    </section>}
    {kind === '技能'
      ? <PresetSkillGroups
          query={query}
          onOpen={(skill) => setDetail({ kind: 'skill', skill })}
          {...(onUseSkill === undefined ? {} : { onUseSkill })}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
          {...(mcpCatalog?.state === 'read' ? { mcpServers: mcpCatalog.servers, mcpCatalogRead: true } : {})}
          {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })}
        />
      : null}
    {kind === '连接器' && adding
      ? <McpForm onClose={() => { setAdding(false); setEditingMcpServer(null); setMcpPrefillName(undefined) }}
        onSaved={refreshMcpCatalog} onDeleted={refreshMcpCatalog}
        {...(editingMcpServer === null ? {} : { editingServer: editingMcpServer })}
        {...(editingMcpServer === null && mcpPrefillName !== undefined ? { initialName: mcpPrefillName } : {})} />
      : null}
    {kind === '连接器'
      ? <>
        <div className="sg-facet-row" role="group" aria-label="连接器系统类型筛选">
          {CONNECTOR_SYSTEM_CATEGORIES.map((item) => (
            <button key={item.id} type="button" className="sg-facet-chip"
              aria-pressed={connectorCategory === item.id}
              onClick={() => setConnectorCategory(item.id)}>{item.label}</button>
          ))}
        </div>
        <McpServerGrid catalog={mcpCatalog} query={query} category={connectorCategory} onOpen={(server) => setDetail({ kind: 'mcp-server', server })}
          onEdit={(server) => { setEditingMcpServer(server); setAdding(true) }}
          onQuickBindKb={handleQuickBindKb}
          onRestartHost={handleRestartMcpHost} />
        <BuiltinConnectorGrid query={query} category={connectorCategory} onOpen={(id) => setDetail({ kind: 'builtin-connector', id })} />
      </>
      : null}
    {kind === '扩展包' && pluginProjection !== null
      ? <>
        {addNote !== '' && <p className="extensions-note" role="status">{addNote}</p>}
        <InstalledPluginsSection
          projection={pluginProjection}
          query={query}
          onOpen={(plugin) => setDetail({ kind: 'plugin', plugin })}
          onOpenMarket={() => setTab('市场')} />
      </>
      : <>
        <p className="page-note extensions-section-label">{kind === '技能' || kind === '连接器' ? '本机安装项' : '已安装项'}</p>
        {addNote !== '' && <p className="extensions-note" role="status">{addNote}</p>}
        {activeCategory?.state === 'read' || localItems[kind].length > 0
          ? (() => {
            const baseItems = activeCategory?.state === 'read' ? activeCategory.items : []
            const locals = localItems[kind]
            const merged = [...baseItems, ...locals.filter((c) => !baseItems.some((b) => b.id === c.id))]
              .map((entry) => ({ entry, removable: locals.some((l) => l.id === entry.id) }))
            const q = query.trim().toLowerCase()
            const visibleCount = merged.filter(({ entry }) => q === '' || entry.displayName.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q)).length
            return visibleCount === 0
              ? <div className="extensions-empty" role="status"><strong>暂无已安装扩展</strong><small>从市场安装或本地上传的扩展会显示在这里。</small></div>
              : <InstalledEntriesGrid entries={merged} query={query} kindLabel={kind}
                onOpen={(entry, removable) => setDetail({ kind: 'entry', entry, removable })}
                onRemove={(entry) => removeLocalItem(kind, entry.id)} />
          })()
          : <div className="extensions-empty" role="status" data-reason={unavailableCode ?? 'extensions-store-unavailable'}>{extensionsUnavailableText(unavailableCode)}</div>}
      </>}
    </TabPanel>
    {detail !== null && detail.kind === 'mcp-server'
      ? <ConnectorDrawer server={detail.server} onClose={() => setDetail(null)}
        onEdit={(server) => { setDetail(null); setEditingMcpServer(server); setAdding(true) }}
        onProbe={probeDesktopMcpServer}
        onRevoke={handleRevokeMcpOAuth}
        onQuickBindKb={handleQuickBindKb}
        onRestartHost={handleRestartMcpHost} />
      : detail !== null && detail.kind === 'plugin'
        ? <InstalledPluginDetail plugin={detail.plugin} onBack={() => { setDetail(null); setPluginReceiptNotice(null) }}
            onAction={(action, plugin) => { void runPluginLifecycle(action, plugin) }}
            actionBusy={pluginActionBusy} receipts={pluginReceipts}
            onRetryStep={runPluginRetryStep}
            onReconcile={runPluginReconcile}
            receiptNotice={pluginReceiptNotice}
            {...(readoutKnowledge?.state === 'read'
              ? {
                  affectedKnowledgeBases: readoutKnowledge.bases
                    .filter((base) => base.kind === 'mcp' && base.mcpBinding !== undefined
                      && detail.plugin.declaredConnectors.includes(base.mcpBinding.mcpServerName))
                    .map((base) => base.name),
                }
              : {})} />
        : detail !== null && detail.kind === 'skill'
          ? <PresetSkillDetail skill={detail.skill} onBack={() => setDetail(null)} {...(onUseSkill === undefined ? {} : { onUseSkill })}
              dependencies={buildPresetSkillDependencies(detail.skill, {
                ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
                ...(mcpCatalog?.state === 'read' ? { mcpServers: mcpCatalog.servers } : {}),
                mcpCatalogRead: mcpCatalog?.state === 'read',
              })}
              {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })} />
          : null}
  </section>
}
