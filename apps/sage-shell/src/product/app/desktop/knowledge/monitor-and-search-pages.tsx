import { useEffect, useRef, useState, type ReactNode } from 'react'
import { COMMAND_CANDIDATES, rankCommands, type CommandCandidate } from '../composer/command-score.js'
import { createDesktopKnowledgeBase, pickDesktopSkillSource } from '../client/client.js'
import { readPluginInstallStatus, type ExtensionsController, type ExtensionsControllerSnapshot, type PluginInstallStatusRead } from '../extensions/extensions-controller.js'
import { ExtensionsMarketView } from '../extensions/extensions-market.js'
import { buildPluginInventoryProjection, type InstalledPluginView } from '../../../plugin-inventory-projection.js'
import { InstalledPluginDetail, InstalledPluginsSection, type PluginLifecycleAction } from '../extensions/installed-plugins-section.js'
import { postMarketV2Action } from '../market/market-v2-client.js'
import { McpForm } from '../extensions/mcp-form.js'
import { presetSkillCatalog, type PresetSkill } from '../extensions/preset-skills.js'
import { PresetSkillDetail, PresetSkillGroups } from '../extensions/preset-skills-view.js'
import { BUILTIN_MCP_TOOL_SCHEMAS } from '../../../commerce/overseas-commerce-engine.js'
import {
  BuiltinConnectorDetail, BuiltinConnectorGrid, InstalledEntriesGrid, InstalledEntryDetail,
  McpServerDetail, McpServerGrid,
  type InstalledExtensionDetail,
} from '../extensions/extension-items.js'
import {
  probeDesktopMcpServer, readDesktopMcpServers, resolveKnownMcpPresetRef,
  restartDesktopMcpHost, type DesktopMcpCatalog, type DesktopMcpServer,
} from '../lifecycle-actions.js'
import { readSessionWindowBag, writeSessionWindowBag } from '../settings/settings-view.js'
import { searchDesktop, SEARCH_MATCHED_FIELD_LABELS, type DesktopSearchOutcome, type DesktopSearchSessions } from './search.js'
import { Modal } from '../ui/dialog.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'

/** BR-05: global search is an overlay over the current page, not a page replacement. */
export function SearchOverlay({ onClose, ...search }: { readonly onClose: () => void } & Parameters<typeof SearchPage>[0]): ReactNode {
  return <Modal role="dialog" label="搜索" className="search-dialog" initialFocus="textarea[aria-label='搜索查询']" restoreFocus={false} onClose={onClose}>
    <SearchPage {...search} onClose={onClose} />
  </Modal>
}
import { activateFederatedHit, SEARCH_FILTERS, SearchFederatedAllView, computeFederatedHits, FederatedSectionView, mergeFederatedBackendHits, type FederatedSearchInputs, type SearchFilter } from './search-federated.js'
import { readCommandRecents, recordCommandPick } from '../composer/command-recents.js'
import { explainRefusal } from '../ui/reason-copy.js'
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

/** T03-D: an opaque base session id shown as a short, bounds-safe摘录 — never a substitute for the
 *  real snippet beside it. */
function shortSessionId(value: string): string {
  return value.length > 16 ? `${value.slice(0, 16)}…` : value
}

// T03-D: the sessions section keeps the base's own three states distinct. An unmounted query
// engine (`unavailable`) or a failed call (`failed`) is never rendered as "no hits"; only an
// `available` engine that returned zero items may say so.
function SearchSessions({ sessions, activeIndex, offset, onSelect, onOpenSession, onRetry }: {
  readonly sessions: DesktopSearchSessions
  readonly activeIndex: number
  readonly offset: number
  readonly onSelect: (index: number) => void
  readonly onOpenSession?: (sessionId: string) => void
  readonly onRetry?: (() => void) | undefined
}): ReactNode {
  // F-022: machine codes stay in data-reason for diagnostics; the visible copy stays user-facing.
  if (sessions.state === 'unavailable') return <p className="search-note" role="status" data-reason={sessions.code}>会话搜索暂不可用，请稍后重试。{onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label="重试 会话搜索" onClick={onRetry}>重试</button></>}</p>
  if (sessions.state === 'failed') return <p className="search-note" role="status" data-reason={sessions.code}>会话搜索失败，请稍后重试。{onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label="重试 会话搜索" onClick={onRetry}>重试</button></>}</p>
  if (sessions.items.length === 0) return <p className="search-note" role="status">没有会话命中。</p>
  return <>
    <ul className="search-sessions" role="listbox" aria-label="会话命中列表">
      {sessions.items.map((item, index) => {
        const optionIndex = offset + index
        const selected = optionIndex === activeIndex
        return <li key={`${item.sessionId}:${index}`} id={`search-option-${String(optionIndex)}`}
          role="option" aria-selected={selected} data-option-index={optionIndex}
          tabIndex={selected ? 0 : -1}
          className={selected ? 'search-session search-result-active' : 'search-session'}
          onMouseEnter={() => onSelect(optionIndex)}
          onClick={() => onOpenSession?.(item.sessionId)}>
          <code>{shortSessionId(item.sessionId)}</code><span>{item.snippet}</span>
        </li>
      })}
    </ul>
    {sessions.hasMore && <p className="search-note" role="status">还有更多会话命中；当前只显示本次返回的部分。</p>}
  </>
}

// T03-D: every rendered line comes from one real response. Unknown and refused show no rows at
// all; the two sections are rendered from the same validated read and never borrow each other's
// wording.
function SearchResult({ outcome, activeIndex, onSelect, onOpenMatter, onOpenSession, onRetrySessions, showMatters = true, showSessions = true }: {
  readonly outcome: DesktopSearchOutcome
  readonly activeIndex: number
  readonly onSelect: (index: number) => void
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onOpenSession?: (sessionId: string) => void
  readonly onRetrySessions?: () => void
  readonly showMatters?: boolean
  readonly showSessions?: boolean
}): ReactNode {
  if (outcome.kind === 'unknown') {
    return <p className="search-note" role="status">搜索超时了，没有拿到结果，点「重试」再搜一次。</p>
  }
  if (outcome.kind === 'refused') {
    return <p className="search-note" role="status" data-reason={outcome.code}>搜索暂时没成功，请重试。</p>
  }
  // Frame 26 category pills hide one section at a time; the offset follows the visible rows so
  // the roving option indices stay contiguous.
  const offset = showMatters ? outcome.matters.length : 0
  return <>
    {showMatters
      ? <section className="search-section" aria-label="相关任务">
        <h2>相关任务</h2>
        {outcome.matters.length === 0
          ? <p className="search-note" role="status">没有找到匹配的任务。</p>
          : <ul className="search-hits" role="listbox" aria-label="事项命中列表">
            {outcome.matters.map((hit, index) => {
              const selected = index === activeIndex
              return <li key={`${hit.matterRef}:${index}`} id={`search-option-${String(index)}`}
                role="option" aria-selected={selected} data-option-index={index} data-matter-ref={hit.matterRef}
                aria-label={`${hit.title}，命中字段：${SEARCH_MATCHED_FIELD_LABELS[hit.matchedField]}`}
                tabIndex={selected ? 0 : -1}
                className={selected ? 'search-hit search-result-active' : 'search-hit'}
                onMouseEnter={() => onSelect(index)}
                onClick={() => onOpenMatter?.(hit.matterRef)}>
                <strong>{hit.title}</strong>
                <small>{`命中字段：${SEARCH_MATCHED_FIELD_LABELS[hit.matchedField]}`}</small>
              </li>
            })}
          </ul>}
      </section>
      : null}
    {showSessions
      ? <section className="search-section" aria-label="会话">
        <h2>会话</h2>
        <SearchSessions sessions={outcome.sessions} activeIndex={activeIndex} offset={offset} onSelect={onSelect} onRetry={onRetrySessions} onOpenSession={(sessionId) => { onSelect(activeIndex); onOpenSession?.(sessionId) }} />
      </section>
      : null}
  </>
}

// T03-D: the search page consumes the real `POST /.sage/search` route. A blank query is answered
// locally without a request; every submit replaces the previous result so no stale rows survive
// under a new query.
/** ADR-0304: the task monitor page — the steps axis, the honest unknown axes, and the review
 *  card (updated time from the log's own stamp; outputs/sources stay honest when empty). */
/** Loop-Q R11 line A: the installed-extension tabs (QDR.P04.installed.*). Counts stay "—" and
 *  the data area names the not-wired extension store — "no provider" is never rendered as an
 *  empty list ("暂无已安装…"), because those words claim a working store that does not exist. */
const EXTENSION_KINDS = ['插件', '技能', '连接器'] as const
type ExtensionKind = (typeof EXTENSION_KINDS)[number]
const EXTENSION_ADD_MENUS: Partial<Record<ExtensionKind, { readonly trigger: string; readonly items: readonly [readonly [string, string], readonly [string, string]] }>> = {
  插件: {
    trigger: '添加插件',
    items: [
      ['通过对话创建', '在新任务中创建个性化 Plugin，并保存在本地使用。'],
      ['从扩展市场安装', '前往统一插件市场完成预检与世代持久化安装。'],
    ],
  },
  技能: {
    trigger: '添加技能',
    items: [
      ['通过对话创建', '在新任务中创建个性化 Skill，并保存在本地使用。'],
      ['上传 Skill', '选择包含 SKILL.md 的技能文件夹，仅安装到本机。'],
    ],
  },
}
const EXTENSION_ADD_NOTE = '可在扩展市场安装连接器与技能包，或直接在代码文件夹管理本地扩展。'
/** The pane tab → the wire's category key, so the unavailable line can speak the code the
 *  category actually carried (extensions-controller keeps each category's code verbatim). */
const EXTENSION_CATEGORY_KEY: Record<ExtensionKind, 'plugins' | 'skills' | 'connectors'> = {
  插件: 'plugins', 技能: 'skills', 连接器: 'connectors',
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
export function ExtensionsPage({ controller, initialTab, onKnowledgeChanged, onUseSkill, onCreateViaChat }: { readonly controller?: ExtensionsController; readonly initialTab?: ExtensionKind; readonly onKnowledgeChanged?: () => void; readonly onUseSkill?: (skill: PresetSkill) => void; readonly onCreateViaChat?: (kind: '插件' | '技能') => void } = {}): ReactNode {
  const [kind, setKind] = useState<ExtensionKind>(initialTab ?? '插件')
  const [market, setMarket] = useState(false)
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
  const [localItems, setLocalItems] = useState<Readonly<Record<ExtensionKind, readonly { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user' }[]>>>(() => {
    const p = readSessionWindowBag() as { sageLocalExtensions?: Record<string, unknown> }
    if (p.sageLocalExtensions && typeof p.sageLocalExtensions === "object") {
      const bag = p.sageLocalExtensions as Partial<Record<ExtensionKind, readonly { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user' }[]>>
      return { 插件: [], 技能: bag.技能 ?? [], 连接器: bag.连接器 ?? [] }
    }
    return { 插件: [], 技能: [], 连接器: [] }
  })
  const addLocalItem = (targetKind: ExtensionKind, entry: { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user', readonly files?: readonly { readonly path: string, readonly content: string }[], readonly sourceToken?: string, readonly catalogRef?: string }, onRecorded?: (ok: boolean, code: string | null) => void) => {
    if (targetKind === '插件') return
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
  const runtimeAvailable = snapshot !== null && snapshot.read.kind === 'read' && snapshot.read.runtime.state === 'read'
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
    if (kind !== '连接器') return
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
  // The unavailable line's code comes from THIS tab's category first; only when the whole store
  // read failed (no categories at all) does the store-level code apply. Null means "no read at
  // all" and keeps the generic sentence.
  const activeCategory = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories[EXTENSION_CATEGORY_KEY[kind]] : null
  const unavailableCode = activeCategory !== null && activeCategory.state === 'unavailable'
    ? activeCategory.code
    : snapshot !== null && snapshot.read.kind === 'unavailable' ? snapshot.read.code : null
  const setMarketKind = (next: ExtensionKind) => { setKind(next); setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null) }
  // PM11 (ADR-0534): lifecycle actions from the plugin detail — same endpoint grammar
  // the market board uses; a landed mutation refreshes projection + install status.
  const runPluginLifecycle = async (action: PluginLifecycleAction, plugin: InstalledPluginView) => {
    setPluginActionBusy(true)
    const res = await postMarketV2Action<{ state?: string; code?: string; message?: string; updatable?: boolean; enabled?: boolean }>({
      action,
      name: plugin.packageName,
    })
    setPluginActionBusy(false)
    if (res === null) { setAddNote(explainRefusal('插件操作未生效', 'plugin-install-unavailable')); return }
    if (action === 'check-update') {
      setAddNote(res.state === 'read'
        ? (res.updatable === true ? `发现可用更新（${plugin.displayName}）。` : `已是最新版本（${plugin.displayName}）。`)
        : explainRefusal('检查更新未通过', res.code ?? 'plugin-install-unavailable'))
      return
    }
    if (res.state === 'saved' || res.state === 'accepted') {
      setAddNote(action === 'toggle'
        ? `已${res.enabled === false ? '停用' : '启用'} ${plugin.displayName}，重启后生效。`
        : `已受理${action === 'update' ? '更新' : '卸载'} ${plugin.displayName}，重启后生效。`)
      void controller?.refresh()
      if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus)
      return
    }
    setAddNote(res.message ?? explainRefusal('插件操作未生效', res.code ?? 'plugin-install-unavailable'))
  }
  if (detail !== null) {
    return <section className="extensions-page" aria-label="扩展详情">
      {detail.kind === 'skill'
        ? <PresetSkillDetail skill={detail.skill} onBack={() => setDetail(null)} {...(onUseSkill === undefined ? {} : { onUseSkill })} />
        : detail.kind === 'plugin'
          ? <InstalledPluginDetail plugin={detail.plugin} onBack={() => setDetail(null)}
              onAction={(action, plugin) => { void runPluginLifecycle(action, plugin) }}
              actionBusy={pluginActionBusy} />
        : detail.kind === 'builtin-connector'
          ? <BuiltinConnectorDetail id={detail.id} onBack={() => setDetail(null)}
            onAddConnector={() => { setMcpPrefillName(detail.id.replace(/^mcp:/u, '')); setDetail(null); setAdding(true) }} />
          : detail.kind === 'mcp-server'
            ? <McpServerDetail server={detail.server} onBack={() => setDetail(null)}
              onEdit={(server) => { setDetail(null); setEditingMcpServer(server); setAdding(true) }}
              onProbe={probeDesktopMcpServer}
              onQuickBindKb={handleQuickBindKb}
              onRestartHost={handleRestartMcpHost} />
            : <InstalledEntryDetail entry={detail.entry} removable={detail.removable}
              onBack={() => setDetail(null)} onRemove={(entry) => removeLocalItem(kind, entry.id)} />}
    </section>
  }
  if (market) {
    const skillsCat = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories.skills : null
    const installedSkills = skillsCat?.state === 'read' ? skillsCat.items : localItems.技能
    return <section className="extensions-page" aria-label="扩展市场">
      <ExtensionsMarketView kind={kind} onKind={setMarketKind}
        onBack={() => { setMarket(false); void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) }}
        installedPluginsCount={pluginsCount}
        pluginRuntime={snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.runtime : undefined}
        pluginProjection={pluginProjection}
        installedSkills={installedSkills}
        onMarketInstalled={() => { void controller?.refresh(); if (runtimeAvailable) void readPluginInstallStatus().then(setPluginInstallStatus) }}
        onAddConnector={() => { setMarket(false); setKind('连接器'); setAdding(true) }}
        onInstallExtension={(targetKind, entry, onRecorded) => addLocalItem(targetKind, entry, onRecorded)} />
    </section>
  }
  return <section className="extensions-page" aria-label="扩展管理">
    <PageHeader
      title="扩展管理"
      subtitle="管理本机已安装的插件、技能和连接器。"
      secondaryActions={<div className="page-tools" aria-label="已安装工具">
        <button type="button" className="market-back" aria-label="市场" onClick={() => setMarket(true)}>市场</button>
      </div>}
    />
    <div className="sg-toolbar page-tools extensions-install-row">
      <div className="page-tabs" role="tablist" aria-label="扩展类型" onKeyDown={handleTablistKeyDown}>
        {EXTENSION_KINDS.map((label) => <button key={label} type="button" role="tab" aria-label={label}
          id={`extensions-management-tab-${label}`} aria-controls="extensions-management-panel"
          aria-selected={kind === label} tabIndex={kind === label ? 0 : -1} className={kind === label ? 'active' : ''}
          onClick={() => { setKind(label); setAdding(false); setAddMenuOpen(false); setAddNote(''); setDetail(null) }}>{label}
          <span className="extensions-count">{(() => {
            if (label === '插件' && pluginProjection !== null) return String(pluginProjection.totalCount)
            const cat = snapshot !== null && snapshot.read.kind === 'read' ? snapshot.read.categories[EXTENSION_CATEGORY_KEY[label]] : null
            const locals = localItems[label]
            const preset = label === '技能' ? presetSkillCatalog().total : label === '连接器' ? Object.keys(BUILTIN_MCP_TOOL_SCHEMAS).length : 0
            if (cat?.state === 'read') {
              const extra = locals.filter((l) => !cat.items.some((b) => b.id === l.id)).length
              return String((cat.count ?? cat.items.length) + extra + preset)
            }
            if (locals.length > 0 || preset > 0) return String(locals.length + preset)
            return '—'
          })()}</span></button>)}
      </div>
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
                    if (label === '通过对话创建' && onCreateViaChat !== undefined && (kind === '插件' || kind === '技能')) {
                      onCreateViaChat(kind)
                    } else if (kind === '插件' && label === '从扩展市场安装') {
                      setAddNote('')
                      setMarketKind('插件')
                      setMarket(true)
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
    {localFormOpen && kind !== '插件' && <section className="usage-card" aria-label={`登记本机${kind}`}>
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
    {kind === '技能' ? <PresetSkillGroups query={query} onOpen={(skill) => setDetail({ kind: 'skill', skill })} {...(onUseSkill === undefined ? {} : { onUseSkill })} /> : null}
    {kind === '连接器' && adding
      ? <McpForm onClose={() => { setAdding(false); setEditingMcpServer(null); setMcpPrefillName(undefined) }}
        onSaved={refreshMcpCatalog} onDeleted={refreshMcpCatalog}
        {...(editingMcpServer === null ? {} : { editingServer: editingMcpServer })}
        {...(editingMcpServer === null && mcpPrefillName !== undefined ? { initialName: mcpPrefillName } : {})} />
      : null}
    {kind === '连接器'
      ? <>
        <BuiltinConnectorGrid query={query} onOpen={(id) => setDetail({ kind: 'builtin-connector', id })} />
        <McpServerGrid catalog={mcpCatalog} query={query} onOpen={(server) => setDetail({ kind: 'mcp-server', server })}
          onEdit={(server) => { setEditingMcpServer(server); setAdding(true) }}
          onQuickBindKb={handleQuickBindKb}
          onRestartHost={handleRestartMcpHost} />
      </>
      : null}
    {kind === '插件' && pluginProjection !== null
      ? <>
        {addNote !== '' && <p className="extensions-note" role="status">{addNote}</p>}
        <InstalledPluginsSection
          projection={pluginProjection}
          query={query}
          onOpen={(plugin) => setDetail({ kind: 'plugin', plugin })}
          onOpenMarket={() => setMarket(true)} />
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
  </section>
}

/**
 * ADR-0445 / BUI-II-2: the fourth channel is NAVIGATION, not another data search.
 *
 * `matter` and `session` ask the main process a question; `page` answers from a constant table and
 * jumps. Keeping them in one input is deliberate: ⌘K already opened this page, so a second palette
 * would be a second place to type the same word. What the page channel adds is the thing typing
 * cannot do — reaching a page whose name you cannot remember, by pinyin initials.
 */
export function SearchPage({ navigate, restoreFocus, onOpenMatter, federated, onClose, onReturnToTask }: { readonly navigate: (page: any) => void; readonly restoreFocus?: () => void; readonly onOpenMatter?: (matterRef: string) => void; readonly federated?: FederatedSearchInputs; readonly onClose?: () => void; readonly onReturnToTask?: () => void }): ReactNode {
  const [query, setQuery] = useState('')
  const [outcome, setOutcome] = useState<DesktopSearchOutcome | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [filter, setFilter] = useState<SearchFilter>('all')
  const composing = useRef(false)
  const searchSeqRef = useRef(0)
  const lastQueriedRef = useRef('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queryRef = useRef<HTMLTextAreaElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const readOutcome = outcome?.kind === 'read' ? outcome : null
  const closeSearch = () => {
    if (onClose !== undefined) onClose(); else navigate('新任务')
    restoreFocus?.()
  }
  const matterCount = readOutcome === null ? null : readOutcome.matters.length
  const sessionCount = readOutcome !== null && readOutcome.sessions.state === 'available' ? readOutcome.sessions.items.length : null
  const fedHits = mergeFederatedBackendHits(computeFederatedHits(query, federated ?? {}), readOutcome ?? undefined)
  const [commandRecents] = useState<readonly string[]>(() => readCommandRecents())
  const pageHits = rankCommands(query, COMMAND_CANDIDATES, { recent: commandRecents })
  const countArr = (v: readonly unknown[] | 'unavailable'): number | null => v === 'unavailable' ? null : (query.trim() === '' ? null : v.length)
  const filterCount = (id: SearchFilter): number | null => id === 'page'
    ? pageHits.length
    : id === 'matter' ? matterCount
    : id === 'session' ? sessionCount
    : id === 'knowledge' ? countArr(fedHits.knowledge)
    : id === 'expert' ? countArr(fedHits.experts)
    : id === 'skill' ? countArr(fedHits.skills)
    : id === 'artifact' ? countArr(fedHits.artifacts)
    : id === 'inbox' ? countArr(fedHits.inbox)
    : matterCount !== null && sessionCount !== null ? matterCount + sessionCount : null
  const isBackendTab = filter === 'all' || filter === 'matter' || filter === 'session'
  const activeFederatedList = filter === 'knowledge' ? (Array.isArray(fedHits.knowledge) ? fedHits.knowledge : [])
    : filter === 'expert' ? fedHits.experts
    : filter === 'skill' ? fedHits.skills
    : filter === 'artifact' ? (Array.isArray(fedHits.artifacts) ? fedHits.artifacts : [])
    : filter === 'inbox' ? (Array.isArray(fedHits.inbox) ? fedHits.inbox : []) : []
  const backendCount = readOutcome === null ? 0
    : (filter === 'session' ? 0 : readOutcome.matters.length)
      + (filter !== 'matter' && readOutcome.sessions.state === 'available' ? readOutcome.sessions.items.length : 0)
  const optionCount = filter === 'page' ? (query.trim() === '' ? 0 : Math.min(pageHits.length, 8))
    : isBackendTab ? backendCount : activeFederatedList.length
  useEffect(() => { queryRef.current?.focus() }, [])
  const runBackendSearch = (rawQuery: string, keepFocus: boolean) => {
    const trimmed = rawQuery.trim()
    if (trimmed === '') return
    if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null }
    lastQueriedRef.current = trimmed
    const seq = ++searchSeqRef.current
    setNotice(''); setBusy(true)
    void searchDesktop(rawQuery).then(result => {
      if (seq !== searchSeqRef.current) return
      setOutcome(result); setActiveIndex(0); setBusy(false)
      if (keepFocus) queryRef.current?.focus()
    })
  }
  useEffect(() => {
    if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null }
    const trimmed = query.trim()
    if (!isBackendTab || trimmed.length < 2 || trimmed === lastQueriedRef.current || composing.current) return undefined
    debounceRef.current = setTimeout(() => { debounceRef.current = null; runBackendSearch(query, false) }, 320)
    return () => { if (debounceRef.current !== null) { clearTimeout(debounceRef.current); debounceRef.current = null } }
  }, [query, isBackendTab])
  const moveSelection = (key: string, fromIndex = activeIndex) => {
    if (optionCount === 0) return
    const nextIndex = key === 'Home' ? 0 : key === 'End' ? optionCount - 1
      : key === 'ArrowDown' ? (fromIndex + 1) % optionCount : (fromIndex - 1 + optionCount) % optionCount
    setActiveIndex(nextIndex)
    resultsRef.current?.querySelector<HTMLElement>(`[data-option-index="${String(nextIndex)}"]`)?.focus()
  }
  const openPage = (candidate: CommandCandidate) => {
    if (candidate.page === undefined) return
    recordCommandPick(candidate.id); navigate(candidate.page); restoreFocus?.()
  }
  const activateFederated = (hit: { readonly id: string; readonly category: string; readonly matterRef?: string | null }) =>
    activateFederatedHit(hit, { navigate, onOpenMatter, federated })
  const loadMoreSessions = () => {
    if (loadingMore || readOutcome === null || readOutcome.sessions.state !== 'available' || readOutcome.sessions.nextCursor === undefined) return
    const cursor = readOutcome.sessions.nextCursor
    setLoadingMore(true)
    void searchDesktop(readOutcome.query, cursor).then(next => {
      setLoadingMore(false)
      if (next.kind !== 'read' || next.sessions.state !== 'available') { setNotice('加载更多未完成，请重试。'); return }
      const nextSessions = next.sessions
      setOutcome(previous => {
        if (previous === undefined || previous.kind !== 'read' || previous.sessions.state !== 'available') return next
        const previousItems = previous.sessions.items
        const seen = new Set(previousItems.map(item => item.sessionId))
        return { ...next, matters: previous.matters, sessions: { ...nextSessions, items: [...previousItems, ...nextSessions.items.filter(item => !seen.has(item.sessionId))] } }
      })
    })
  }
  const submit = () => {
    if (busy) return
    if (query.trim() === '') { setOutcome(undefined); setNotice('请输入查询内容。'); return }
    if (filter === 'page') {
      const picked = pageHits[activeIndex] ?? pageHits[0]
      if (picked === undefined) { setNotice('没有匹配的页面。'); return }
      openPage(picked.candidate); return
    }
    if (!isBackendTab) {
      const picked = activeFederatedList[activeIndex] ?? activeFederatedList[0]
      if (picked !== undefined) activateFederated(picked)
      return
    }
    setOutcome(undefined)
    runBackendSearch(query, true)
  }
  return <section className="welcome-content search-page" aria-label="搜索" onKeyDown={event => {
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSearch()
    }
  }}>
    <PageHeader
      title="搜索"
      subtitle="检索事项、会话、资料、专家与技能，或输入拼音直达页面。"
      secondaryActions={<button type="button" className="text-button" aria-label="关闭搜索" onClick={closeSearch}>返回</button>}
    />
    <div className="search-form">
      <textarea ref={queryRef} aria-label="搜索查询" placeholder="输入查询内容…" rows={2} value={query}
        onChange={event => { setQuery(event.target.value); setActiveIndex(0) }}
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
          if (event.key === 'Tab') {
            event.preventDefault()
            const idx = SEARCH_FILTERS.findIndex((f) => f.id === filter)
            const nextIdx = event.shiftKey ? (idx - 1 + SEARCH_FILTERS.length) % SEARCH_FILTERS.length : (idx + 1) % SEARCH_FILTERS.length
            setFilter(SEARCH_FILTERS[nextIdx]!.id)
            setActiveIndex(0)
            return
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
            if (optionCount === 0) return
            event.preventDefault()
            moveSelection(event.key)
            return
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault(); submit()
          }
        }} />
      <button className="text-button" aria-label="执行搜索" disabled={busy} onClick={submit}>执行搜索</button>
    </div>
    <div className="sg-toolbar">
      <div className="page-tabs" role="tablist" aria-label="搜索分类" onKeyDown={handleTablistKeyDown}>
        {SEARCH_FILTERS.map(entry => {
          const count = filterCount(entry.id)
          return <button key={entry.id} type="button" role="tab" aria-label={entry.label}
            aria-selected={filter === entry.id} tabIndex={filter === entry.id ? 0 : -1} className={filter === entry.id ? 'active' : ''}
            onClick={() => { setFilter(entry.id); setActiveIndex(0) }}>
            {entry.label}{count === null ? null : <span className="partition-row-note">{` ${String(count)}`}</span>}
          </button>
        })}
      </div>
    </div>
    <p className="page-note"><kbd>↑↓</kbd> 选择 · <kbd>Esc</kbd> 返回</p>
    {notice !== '' && <p className="search-note" role="status">{notice}</p>}
    <div ref={resultsRef} onKeyDown={event => {
      if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
        if (optionCount === 0) return
        event.preventDefault()
        const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-option-index]') : null
        const raw = target?.getAttribute('data-option-index')
        const current = raw !== null && raw !== undefined && !Number.isNaN(Number(raw)) ? Number(raw) : activeIndex
        moveSelection(event.key, current)
      }
    }}>
    {filter === 'page' && query.trim() !== '' && <div className="search-pages" aria-label="页面命中">
      {pageHits.length === 0
        ? <p className="search-pages-empty" role="status">没有匹配的页面。可以试拼音首字母，例如 <code>zszx</code> 找「知识中心」。</p>
        : <ul role="listbox" aria-label="页面命中列表">
          {pageHits.slice(0, 8).map((hit, index) => <li key={hit.candidate.id}
            id={`search-page-${String(index)}`} role="option" data-option-index={String(index)} aria-selected={index === activeIndex}
            tabIndex={index === activeIndex ? 0 : -1} className={index === activeIndex ? 'search-page-hit search-result-active' : 'search-page-hit'}
            onFocus={() => setActiveIndex(index)} onClick={() => openPage(hit.candidate)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPage(hit.candidate) } }}>
            {hit.candidate.label}<span className="partition-row-note">{` ${hit.reason}`}</span>
            {hit.candidate.hint === undefined ? null : <kbd className="search-page-kbd">{hit.candidate.hint}</kbd>}
          </li>)}
        </ul>}
    </div>}
    {filter === 'knowledge' && <FederatedSectionView label="资料" hits={fedHits.knowledge} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'expert' && <FederatedSectionView label="专家" hits={fedHits.experts} activeIndex={activeIndex} onSelect={setActiveIndex} onActivate={activateFederated} />}
    {filter === 'skill' && <FederatedSectionView label="技能" hits={fedHits.skills} activeIndex={activeIndex} onSelect={setActiveIndex} onActivate={activateFederated} />}
    {filter === 'artifact' && <FederatedSectionView label="成果" hits={fedHits.artifacts} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'inbox' && <FederatedSectionView label="收件" hits={fedHits.inbox} activeIndex={activeIndex} onSelect={setActiveIndex} onRetry={federated?.onRetrySource} onActivate={activateFederated} />}
    {filter === 'all' && query.trim() !== '' && <SearchFederatedAllView pageHits={pageHits} fedHits={fedHits} onOpenPage={openPage} onActivate={activateFederated} onRetrySource={federated?.onRetrySource} />}
    {isBackendTab && outcome !== undefined && <>
      <SearchResult outcome={outcome} activeIndex={activeIndex} onSelect={setActiveIndex}
        showMatters={filter !== 'session'} showSessions={filter !== 'matter'}
        onRetrySessions={submit}
        {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
        onOpenSession={(sid) => {
          if (onOpenMatter !== undefined && outcome.kind === 'read' && outcome.matters.length === 1) {
            onOpenMatter(outcome.matters[0]!.matterRef); return
          }
          setNotice(`已选中会话命中记录（${shortSessionId(sid)}）。`)
        }} />
      {readOutcome?.sessions.state === 'available' && readOutcome.sessions.nextCursor !== undefined
        ? <button type="button" className="text-button" aria-label="加载更多会话结果" disabled={loadingMore} onClick={loadMoreSessions}>{loadingMore ? '加载中…' : '加载更多会话结果'}</button>
        : null}
    </>}
    </div>
    <button className="text-button" onClick={() => { if (onReturnToTask !== undefined) onReturnToTask(); else { navigate('新任务'); restoreFocus?.() } }}>返回任务输入</button>
  </section>
}

