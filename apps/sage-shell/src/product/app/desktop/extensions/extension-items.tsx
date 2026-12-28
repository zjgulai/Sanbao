/** ADR-0491 D12: the installed-extension matrix cards and full-page details shared by the
 *  扩展管理 技能/连接器 tabs. Cards reuse the market card anatomy (market-snapshot-card /
 *  market-card-head / market-badge / market-card-facts); every field rendered comes from the
 *  real catalogue, the MCP catalog read, or the extensions-store wire — nothing is invented. */
import { useState, type ReactNode } from 'react'

import type { McpProbeResultView } from '../../../../appservice/contracts.js'
import { inferConnectorSystemCategory as domainInferConnectorCategory, type ConnectorSystemCategory } from '../../../../domain/evo-contracts.js'
import type { ExtensionEntryView } from './extensions-controller.js'
import { BUILTIN_MCP_TOOL_SCHEMAS, type McpConnectorToolSpec } from '../../../commerce/overseas-commerce-engine.js'
import { connectorStateFacts } from './connector-drawer.js'
import type { DesktopMcpCatalog, DesktopMcpServer } from '../lifecycle-actions.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { formatPluginVersion, normalizeExtensionDisplayName, sanitizeCapabilityTerm } from './extensions-failure-surfaces.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy } from '../ui/i18n.js'

export const CONNECTOR_SYSTEM_CATEGORIES: readonly { readonly id: 'all' | ConnectorSystemCategory; readonly label: string }[] = [
  { id: 'all', label: '全部类型' },
  { id: 'ecommerce', label: '电商平台' },
  { id: 'ads_marketing', label: '广告营销' },
  { id: 'data_search', label: '数据与检索' },
  { id: 'social_im', label: '社媒与消息' },
  { id: 'docs_collab', label: '文档与协作' },
  { id: 'erp_logistics', label: 'ERP 与物流' },
]

export function inferConnectorSystemCategory(input: {
  readonly systemCategory?: ConnectorSystemCategory
  readonly connectorType?: string
  readonly serverName?: string
  readonly id?: string
}): ConnectorSystemCategory {
  return input.systemCategory ?? domainInferConnectorCategory(input)
}

export type InstalledExtensionDetail =
  | { readonly kind: 'builtin-connector'; readonly id: string }
  | { readonly kind: 'mcp-server'; readonly server: DesktopMcpServer }
  | { readonly kind: 'entry'; readonly entry: ExtensionEntryView; readonly removable: boolean }

/** Display names for the four built-in MCP schema ids — presentation only; the wire id stays
 *  the card's data-extension-id and detail key. */
export const BUILTIN_CONNECTOR_NAMES: Readonly<Record<string, string>> = {
  'mcp:github': 'GitHub',
  'mcp:shopify_admin': 'Shopify Admin',
  'mcp:amazon_sp_api': 'Amazon SP-API',
  'mcp:exa_search': 'Exa Search',
}

export function builtinConnectorName(id: string): string {
  return BUILTIN_CONNECTOR_NAMES[id] ?? id
}

export function originLabel(origin: ExtensionEntryView['origin']): string {
  return origin === 'user' ? '本机声明' : '本地上传'
}

export function mcpServerStateLabel(state: DesktopMcpServer['state'], copy: DesktopCopyCatalog = DESKTOP_COPY): string {
  switch (state) {
    case 'mounted': return copy.mcp.stateMounted
    case 'saved-no-tools': return copy.mcp.stateNoTools
    default: return copy.mcp.stateSaved
  }
}

export function mcpTransportLabel(transport: DesktopMcpServer['transport']): string {
  return transport === 'stdio' ? 'stdio（本机进程）' : 'streamable-http（远程服务）'
}

interface CardBadge { readonly label: string; readonly badge: 'origin' | 'state' | 'info' | 'verified' }

/** The one matrix card for every installed-extension row. The 查看详情 button is the single
 *  keyboard-reachable activation, matching the market cards; extra actions (移除) ride in the
 *  same actions row. */
export function ExtensionCard({ id, title, badges, description, note, facts, metaExtra, onOpen, children }: {
  readonly id: string
  readonly title: string
  readonly badges: readonly CardBadge[]
  readonly description?: string | null
  readonly note?: string | null
  readonly facts?: readonly { readonly label: string; readonly value: string }[]
  readonly metaExtra?: ReactNode
  readonly onOpen: () => void
  readonly children?: ReactNode
}): ReactNode {
  const cleanDescription = description !== undefined && description !== null && description !== ''
    ? sanitizeCapabilityTerm(description)
    : null
  const cleanNote = note !== undefined && note !== null && note !== ''
    ? sanitizeCapabilityTerm(note)
    : null
  return <article className="market-snapshot-card extension-card" data-extension-id={id}>
    <header className="market-card-head">
      <strong title={title}>{title}</strong>
      <span className="market-card-badges">
        {badges.map((badge) => <span key={badge.label} className="market-badge" data-badge={badge.badge}>{badge.label}</span>)}
      </span>
    </header>
    {cleanDescription !== null
      ? <p className="extension-card-desc" title={cleanDescription}>{cleanDescription}</p>
      : null}
    {cleanNote !== null ? <span className="page-note extension-card-meta">{cleanNote}</span> : null}
    {metaExtra}
    {facts !== undefined && facts.length > 0
      ? <dl className="market-card-facts">
        {facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{sanitizeCapabilityTerm(fact.value)}</dd></div>)}
      </dl>
      : null}
    <div className="market-card-actions">
      <button type="button" className="text-button" aria-label={`查看 ${title} 详情`} onClick={onOpen}>查看详情</button>
      {children}
    </div>
  </article>
}

/** Shared full-page detail shell — same breadcrumb + header anatomy as the market detail. */
export function ExtensionDetailShell({ backLabel, title, meta, ariaLabel, onBack, children }: {
  readonly backLabel: string
  readonly title: string
  readonly meta: string
  readonly ariaLabel: string
  readonly onBack: () => void
  readonly children: ReactNode
}): ReactNode {
  return <section className="extension-detail" aria-label={ariaLabel}>
    <nav className="extension-detail-breadcrumb" aria-label="扩展详情导航">
      <button type="button" className="text-button" aria-label={`返回${backLabel}`} onClick={onBack}>{backLabel}</button>
      <span> / </span><span aria-current="page">{title}</span>
    </nav>
    <header className="extension-detail-header">
      <div>
        <h1>{title}</h1>
        <p className="page-note">{meta}</p>
      </div>
    </header>
    {children}
  </section>
}

function McpToolRows({ tools }: { readonly tools: readonly McpConnectorToolSpec[] }): ReactNode {
  return <ul className="extension-tool-list" aria-label="连接工具列表">
    {tools.map((tool) => <li key={tool.name} className="extension-tool-row" data-tool-name={tool.name}>
      <strong>{tool.name}</strong>
      <span className="page-note">{sanitizeCapabilityTerm(tool.description)}</span>
      <code className="extension-tool-args">{tool.sampleArgs}</code>
    </li>)}
  </ul>
}

/** The four built-in MCP schema contracts as matrix cards. They are tool contracts shipped with
 *  the product — 「未配置」 means no saved server record exists yet, never a fake connection. */
export function BuiltinConnectorGrid({ query, category = 'all', onOpen }: {
  readonly query: string
  readonly category?: 'all' | ConnectorSystemCategory
  readonly onOpen: (id: string) => void
}): ReactNode {
  const q = query.trim().toLowerCase()
  const entries = Object.entries(BUILTIN_MCP_TOOL_SCHEMAS)
    .map(([id, tools]) => ({ id, tools, name: builtinConnectorName(id) }))
    .filter((entry) => (category === 'all' || inferConnectorSystemCategory({ id: entry.id }) === category)
      && (q === '' || entry.name.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q)
        || entry.tools.some((tool) => tool.name.toLowerCase().includes(q) || tool.description.toLowerCase().includes(q))))
  if (entries.length === 0) return null
  return <section className="preset-skills" aria-label="内置连接器">
    <p className="page-note extensions-section-label">内置连接器 · {String(entries.length)} 项 · 均未配置</p>
    <div className="market-snapshot-grid" role="region" aria-label="内置连接器列表">
      {entries.map((entry) => {
        const cat = inferConnectorSystemCategory({ id: entry.id })
        const catLabel = CONNECTOR_SYSTEM_CATEGORIES.find((c) => c.id === cat)?.label ?? '官方内置'
        return <ExtensionCard key={entry.id} id={entry.id} title={entry.name}
          badges={[{ label: '内置', badge: 'origin' }, { label: '未配置', badge: 'state' }]}
          description={entry.tools.map((t) => t.description).join('；')}
          note={`${catLabel} · 官方内置连接器`}
          facts={[{ label: '工具', value: `${String(entry.tools.length)} 个` }]}
          onOpen={() => onOpen(entry.id)} />
      })}
    </div>
  </section>
}

/** Saved MCP servers (the real configured connectors) as matrix cards. `null` catalog = the
 *  read has not answered yet; `unavailable` keeps an honest note without a status role so the
 *  store note stays the page's single status. */
export function McpServerGrid({ catalog, query, category = 'all', onOpen, onEdit, onQuickBindKb, onRestartHost }: {
  readonly catalog: DesktopMcpCatalog | null
  readonly query: string
  readonly category?: 'all' | ConnectorSystemCategory
  readonly onOpen: (server: DesktopMcpServer) => void
  readonly onEdit?: (server: DesktopMcpServer) => void
  readonly onQuickBindKb?: (server: DesktopMcpServer) => void
  readonly onRestartHost?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  if (catalog === null || catalog.state === 'unavailable') {
    return catalog === null ? null : <p className="page-note" data-reason={catalog.code}>连接列表暂时不可用。</p>
  }
  const q = query.trim().toLowerCase()
  const servers = catalog.servers.filter((server) =>
    (category === 'all' || inferConnectorSystemCategory(server) === category)
    && (q === ''
      || server.serverName.toLowerCase().includes(q)
      || (server.displayName ?? '').toLowerCase().includes(q)
      || server.id.toLowerCase().includes(q)
      || server.tools.some((tool) => tool.toLowerCase().includes(q))))
  if (servers.length === 0) return null
  return <section className="preset-skills" aria-label="已保存的连接">
    <p className="page-note extensions-section-label">已保存的连接 · {String(servers.length)} 项</p>
    <div className="market-snapshot-grid" role="region" aria-label="已保存的连接列表">
      {servers.map((server) => {
        const title = server.displayName ?? server.serverName
        const facts = connectorStateFacts(server)
        const kbCount = server.boundKnowledgeBaseIds?.length ?? (server.boundKnowledgeBaseId != null ? 1 : 0)
        const stateTone = server.state === 'mounted' ? 'success' : server.state === 'saved-no-tools' ? 'danger' : 'warning'
        const authTone = server.authState === 'authorized' ? 'success' : server.authState === 'reauth_required' ? 'warning' : server.authState === 'revoked' ? 'danger' : 'neutral'
        const runtimeTone = facts.runtime === '运行已验证' ? 'success' : facts.runtime === '当前不可用' ? 'danger' : facts.runtime === '旧配置运行中 · 待重启生效' ? 'warning' : 'neutral'
        const badges: CardBadge[] = [
          ...(kbCount > 0 ? [{ label: kbCount > 1 ? `已绑知识库 · ${String(kbCount)}` : '已绑知识库', badge: 'info' as const }] : []),
        ]
        const cardFacts: { readonly label: string; readonly value: string }[] = [
          ...(server.verifiedAccountSummary !== undefined || server.authState !== undefined
            ? [{ label: '已核验账号', value: server.verifiedAccountSummary ?? '未知' }]
            : []),
          server.tools.length > 0
            ? { label: '工具', value: server.tools.join('、') }
            : { label: '工具', value: '无' },
        ]
        return <ExtensionCard key={server.id} id={server.id} title={title}
          badges={badges}
          note={`${server.serverName} · ${mcpTransportLabel(server.transport)}`}
          metaExtra={(
            <div className="connector-state-dots" aria-label="连接状态">
              <StatusDot tone={stateTone} label={mcpServerStateLabel(server.state, copy)} />
              {server.authState !== undefined ? <StatusDot tone={authTone} label={facts.auth} /> : null}
              <StatusDot tone={runtimeTone} label={facts.runtime} />
              {server.permissionTier !== undefined ? <StatusDot tone="neutral" label={server.permissionTier === 'draft_write' ? '写草稿' : '只读'} /> : null}
            </div>
          )}
          facts={cardFacts}
          onOpen={() => onOpen(server)}>
          {onEdit !== undefined
            ? <button type="button" className="text-button" aria-label={`编辑 ${server.serverName} 配置`}
              onClick={() => onEdit(server)}>{copy.mcp.editButton}</button>
            : null}
          {server.boundKnowledgeBaseId == null && onQuickBindKb !== undefined
            ? <button type="button" className="text-button" aria-label={`一键绑定 ${server.serverName} 知识库`}
              onClick={() => onQuickBindKb(server)}>{copy.mcp.bindKbButton}</button>
            : null}
          {server.state === 'saved' && onRestartHost !== undefined
            ? <button type="button" className="text-button" aria-label={`重启挂载 ${server.serverName}`}
              onClick={() => onRestartHost()}>{copy.mcp.restartButton}</button>
            : null}
        </ExtensionCard>
      })}
    </div>
  </section>
}

/** Local declarations and store-read entries as matrix cards, shared by every installed tab.
 *  `removable` marks the session-window declarations the user can delete here. */
export function InstalledEntriesGrid({ entries, query, kindLabel, onOpen, onRemove }: {
  readonly entries: readonly { readonly entry: ExtensionEntryView; readonly removable: boolean }[]
  readonly query: string
  readonly kindLabel: string
  readonly onOpen: (entry: ExtensionEntryView, removable: boolean) => void
  readonly onRemove: (entry: ExtensionEntryView) => void
}): ReactNode {
  const q = query.trim().toLowerCase()
  const visible = entries.filter(({ entry }) => q === '' || entry.displayName.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q))
  if (visible.length === 0) return null
  return <div className="market-snapshot-grid" role="region" aria-label={`${kindLabel}已安装列表`}>
    {visible.map(({ entry, removable }) => {
      const displayName = normalizeExtensionDisplayName(entry.id, entry.displayName)
      return <ExtensionCard key={entry.id} id={entry.id}
        title={displayName}
        badges={[{ label: originLabel(entry.origin), badge: 'origin' }, { label: '已启用', badge: 'state' }]}
        note={`${entry.id} · ${formatPluginVersion(entry.version)}`}
        onOpen={() => onOpen(entry, removable)}>
        {removable
          ? <button type="button" className="text-button" aria-label={`移除扩展 ${displayName}`}
            onClick={() => onRemove(entry)}>移除</button>
          : null}
      </ExtensionCard>
    })}
  </div>
}

/** Built-in connector detail: the real tool contract table plus the honest 未配置 state. */
export function BuiltinConnectorDetail({ id, onBack, onAddConnector }: {
  readonly id: string
  readonly onBack: () => void
  readonly onAddConnector?: () => void
}): ReactNode {
  const tools = BUILTIN_MCP_TOOL_SCHEMAS[id] ?? []
  const name = builtinConnectorName(id)
  const catLabel = CONNECTOR_SYSTEM_CATEGORIES.find((c) => c.id === inferConnectorSystemCategory({ id }))?.label ?? '官方内置'
  return <ExtensionDetailShell backLabel="连接器" title={name}
    meta={`${catLabel} · 内置 · 未配置`}
    ariaLabel={`${name}连接器详情`} onBack={onBack}>
    <section className="extension-detail-section" aria-label="工具列表">
      <h2>包含的工具 <span>{String(tools.length)}</span></h2>
      {tools.length === 0 ? <p className="page-note">这个内置连接器还没附带工具说明。</p> : <McpToolRows tools={tools} />}
    </section>
    <section className="extension-detail-section" aria-label="连接器说明">
      <h2>连接器说明</h2>
      <p className="page-note">填好服务地址和密钥后，对应工具就可以在对话里直接调用。</p>
      {onAddConnector !== undefined
        ? <button type="button" className="market-add" aria-label="配置此连接器" onClick={onAddConnector}>添加连接</button>
        : null}
    </section>
  </ExtensionDetailShell>
}

/** Saved MCP server detail: transport, mount state, credentials, and live tool list. */
export function McpServerDetail({ server, onBack, onEdit, onProbe, onQuickBindKb, onRestartHost }: {
  readonly server: DesktopMcpServer
  readonly onBack: () => void
  readonly onEdit?: (server: DesktopMcpServer) => void
  readonly onProbe?: (server: DesktopMcpServer) => Promise<McpProbeResultView | { readonly ok: false; readonly message: string; readonly durationMs: number }>
  readonly onQuickBindKb?: (server: DesktopMcpServer) => void
  readonly onRestartHost?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [probeBusy, setProbeBusy] = useState(false)
  const [probeResult, setProbeResult] = useState<McpProbeResultView | { readonly ok: false; readonly message: string; readonly durationMs: number } | null>(null)
  const title = server.displayName ?? server.serverName
  return <ExtensionDetailShell backLabel="连接器" title={title}
    meta={`${server.serverName} · ${mcpTransportLabel(server.transport)} · ${mcpServerStateLabel(server.state, copy)}`}
    ariaLabel={`${server.serverName} 连接器详情`} onBack={onBack}>
    <div className="page-tools">
      {onEdit !== undefined
        ? <button type="button" className="text-button" aria-label={`编辑 ${server.serverName} 配置`}
          onClick={() => onEdit(server)}>{copy.mcp.editButton}</button>
        : null}
      {onProbe !== undefined
        ? <button type="button" className="text-button" aria-label={`测试连接 ${server.serverName}`} disabled={probeBusy}
          onClick={() => {
            setProbeBusy(true)
            void onProbe(server).then((res) => { setProbeResult(res); setProbeBusy(false) })
          }}>{probeBusy ? '测试中…' : copy.mcp.probeButton}</button>
        : null}
      {server.boundKnowledgeBaseId == null && onQuickBindKb !== undefined
        ? <button type="button" className="text-button" aria-label={`一键绑定 ${server.serverName} 知识库`}
          onClick={() => onQuickBindKb(server)}>{copy.mcp.bindKbButton}</button>
        : null}
      {server.state === 'saved' && onRestartHost !== undefined
        ? <button type="button" className="primary-button" aria-label={`重启挂载 ${server.serverName}`}
          onClick={() => onRestartHost()}>{copy.mcp.restartButton}</button>
        : null}
    </div>
    {probeResult !== null
      ? <div className="sg-mcp-probe-card" data-ok={String(probeResult.ok)} role="status">
        <span className="sg-mcp-probe-meta">
          {probeResult.ok ? '连接成功' : '连接失败'} · {String(probeResult.durationMs)} ms
        </span>
        {probeResult.message !== undefined ? <p className="page-note">{probeResult.message}</p> : null}
      </div>
      : null}
    <section className="extension-detail-section" aria-label="连接状态">
      <h2>连接状态</h2>
      <dl className="market-card-facts">
        <div><dt>状态</dt><dd>{mcpServerStateLabel(server.state, copy)}</dd></div>
        <div><dt>传输</dt><dd>{server.transport}</dd></div>
        <div><dt>绑定知识库</dt><dd>{server.boundKnowledgeBaseId ?? '未绑定'}</dd></div>
        <div><dt>挂载说明</dt><dd>已保存的服务器在下次启动时挂载；「已挂载」表示当前工具注册表里能看到它的工具。</dd></div>
      </dl>
      {server.credentialRefs !== undefined && server.credentialRefs.length > 0
        ? <div className="sg-mcp-tool-chips" aria-label="凭据引用">
          {server.credentialRefs.map((ref) => <span key={ref} className="sg-mcp-cred-badge">已安全保存到本机</span>)}
        </div>
        : null}
    </section>
    <section className="extension-detail-section" aria-label="连接工具">
      <h2>连接工具 <span>{String(server.tools.length)}</span></h2>
      {server.tools.length === 0
        ? <p className="page-note">当前没有可见工具——服务器可能未启动或同步失败。</p>
        : <ul className="extension-tool-list" aria-label="连接工具列表">
          {server.tools.map((tool) => <li key={tool} className="extension-tool-row" data-tool-name={tool}>
            <strong>{tool}</strong>
          </li>)}
        </ul>}
    </section>
  </ExtensionDetailShell>
}

/** Installed-entry detail (local declaration or store-read row): only the fields the wire
 *  actually carries; removal stays available for session-window declarations. */
export function InstalledEntryDetail({ entry, removable, onBack, onRemove }: {
  readonly entry: ExtensionEntryView
  readonly removable: boolean
  readonly onBack: () => void
  readonly onRemove: (entry: ExtensionEntryView) => void
}): ReactNode {
  return <ExtensionDetailShell backLabel="已安装" title={entry.displayName}
    meta={`${entry.id} · v${entry.version} · ${originLabel(entry.origin)}`}
    ariaLabel={`${entry.displayName}详情`} onBack={onBack}>
    <section className="extension-detail-section" aria-label="扩展声明">
      <h2>扩展声明</h2>
      <dl className="market-card-facts">
        <div><dt>标识</dt><dd>{entry.id}</dd></div>
        <div><dt>版本</dt><dd>{entry.version}</dd></div>
        <div><dt>来源</dt><dd>{originLabel(entry.origin)}</dd></div>
      </dl>
      <p className="page-note">声明只携带标识、版本与来源；更详细的结构由对应扩展类型提供。</p>
      {removable
        ? <button type="button" className="text-button" aria-label={`移除扩展 ${entry.displayName}`}
          onClick={() => { onRemove(entry); onBack() }}>移除</button>
        : null}
    </section>
  </ExtensionDetailShell>
}
