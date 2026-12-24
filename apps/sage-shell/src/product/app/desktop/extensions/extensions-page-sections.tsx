import type { ReactNode } from 'react'

import type { ConnectorInstanceDTO, ConnectorSystemCategory, OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import type { ExtensionEntryView, ExtensionsCategoryRead } from './extensions-controller.js'
import { InstalledPluginDetail, InstalledPluginsSection, type PluginLifecycleAction } from './installed-plugins-section.js'
import { ExtensionsReadFailedPanel, ExtensionsRefreshFailedBanner } from './extensions-failure-surfaces.js'
import type { InstalledPluginView, PluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import type { InstalledExtensionDetail } from './extension-items.js'
import {
  BuiltinConnectorGrid,
  CONNECTOR_SYSTEM_CATEGORIES,
  InstalledEntriesGrid,
  McpServerGrid,
} from './extension-items.js'
import { ConnectorDrawer } from './connector-drawer.js'
import { McpForm } from './mcp-form.js'
import { PresetSkillDetail, PresetSkillGroups } from './preset-skills-view.js'
import { buildPresetSkillDependencies } from './preset-skill-dependencies.js'
import type { PresetSkill } from './preset-skills.js'
import { probeDesktopMcpServer, revokeDesktopMcpOAuth, type DesktopMcpCatalog, type DesktopMcpServer } from '../lifecycle-actions.js'
import { toConnectorInstanceDTO } from './mcp-actions.js'
import type { ExtensionKind, ExtensionTab, LocalSkillPick } from './extensions-page.js'

export const EXTENSION_ADD_MENUS: Partial<Record<ExtensionKind, { readonly trigger: string; readonly items: readonly [readonly [string, string], readonly [string, string]] }>> = {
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
      ['导入本地技能', '选择包含技能说明文件的技能文件夹，仅安装到本机。'],
    ],
  },
}

export const EXTENSION_ADD_NOTE = '可在扩展市场安装连接器与技能包，或直接在代码文件夹管理本地扩展。'

export const EXTENSION_CATEGORY_KEY: Record<ExtensionKind, 'plugins' | 'skills' | 'connectors'> = {
  扩展包: 'plugins', 技能: 'skills', 连接器: 'connectors',
}

const EXTENSIONS_UNAVAILABLE_TEXT: Readonly<Record<string, string>> = {
  'extensions-home-absent': '还没有安装这一类扩展，可以从市场或本地文件夹导入',
  'extensions-plugins-unreadable': '扩展配置文件打不开，请检查文件夹权限后再试',
  'extensions-plugins-unparseable': '扩展配置文件格式有误，请检查修改后再试',
  'extensions-plugins-unsupported-shape': '扩展配置格式不匹配，请对照模板修正后再试',
  'extensions-store-unavailable': '扩展列表暂时没加载出来，请点「刷新」再试',
}

export function extensionsUnavailableText(code: string | null): string {
  if (code !== null && EXTENSIONS_UNAVAILABLE_TEXT[code] !== undefined) return EXTENSIONS_UNAVAILABLE_TEXT[code]!
  return '扩展列表暂时没加载出来，请点「刷新」再试'
}

export function ExtensionsInstallToolbar({
  tabsRow,
  kind,
  query,
  setQuery,
  addMenuOpen,
  setAddMenuOpen,
  onRefresh,
  onCreateViaChat,
  onOpenPluginMarket,
  onOpenLocalSkillForm,
  onFallbackAddNote,
  onOpenAddConnector,
}: {
  readonly tabsRow: ReactNode
  readonly kind: ExtensionKind
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly addMenuOpen: boolean
  readonly setAddMenuOpen: (updater: (prev: boolean) => boolean) => void
  readonly onRefresh: () => void
  readonly onCreateViaChat: ((kind: '扩展包' | '技能') => void) | undefined
  readonly onOpenPluginMarket: () => void
  readonly onOpenLocalSkillForm: (() => void) | undefined
  readonly onFallbackAddNote: () => void
  readonly onOpenAddConnector: () => void
}): ReactNode {
  return <div className="sg-toolbar page-tools extensions-install-row">
    {tabsRow}
    <div className="extensions-install-tools">
      <button type="button" className="text-button" aria-label="刷新已安装项" onClick={onRefresh}>刷新</button>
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
                  setAddMenuOpen(() => false)
                  if (label === '通过对话创建' && onCreateViaChat !== undefined && (kind === '扩展包' || kind === '技能')) {
                    onCreateViaChat(kind)
                  } else if (kind === '扩展包' && label === '从扩展市场安装') {
                    onOpenPluginMarket()
                  } else if (onOpenLocalSkillForm !== undefined) {
                    onOpenLocalSkillForm()
                  } else {
                    onFallbackAddNote()
                  }
                }}>
                <strong>{label}</strong><small>{hint}</small>
              </button>)}
            </div>
            : null}
        </div>
      </div>}
      {kind === '连接器' && <div className="page-tools" aria-label="连接器添加工具">
        <button type="button" className="market-add" aria-label="添加连接" onClick={onOpenAddConnector}>添加连接</button>
      </div>}
    </div>
  </div>
}

export function LocalExtensionRegisterSection({
  kind,
  localSkillPick,
  localSkillNote,
  localName,
  setLocalName,
  localId,
  setLocalId,
  onPickSkillFolder,
  onSaveLocalItem,
  onCancel,
}: {
  readonly kind: Exclude<ExtensionKind, '扩展包'>
  readonly localSkillPick: LocalSkillPick | null
  readonly localSkillNote: string
  readonly localName: string
  readonly setLocalName: (name: string) => void
  readonly localId: string
  readonly setLocalId: (id: string) => void
  readonly onPickSkillFolder: () => void
  readonly onSaveLocalItem: () => void
  readonly onCancel: () => void
}): ReactNode {
  return <section className="usage-card" aria-label={`登记本机${kind}`}>
    <h2>{`添加本机${kind}`}</h2>
    {kind === '技能' ? <div className="page-tools">
      <button type="button" className="text-button" aria-label="选择技能文件夹"
        onClick={onPickSkillFolder}>选择技能文件夹</button>
      {localSkillPick !== null ? <span className="page-note">{`已选「${localSkillPick.dirName}」`}</span> : null}
    </div> : null}
    {kind === '技能' && localSkillNote !== '' ? <p className="page-note" role="status">{localSkillNote}</p> : null}
    {kind === '技能' && localSkillPick === null
      ? <p className="page-note">安装技能需要文件夹——请选择包含技能说明文件的目录。</p>
      : null}
    <div className="page-tools">
      <input aria-label={`本机${kind}名称`} placeholder={`${kind}显示名称（如：跨境周报生成器）`} value={localName}
        onChange={(e) => setLocalName(e.currentTarget.value)} />
      <input aria-label={`本机${kind}标识`} placeholder="唯一标识 ID（如：custom-weekly-report）" value={localId}
        onChange={(e) => setLocalId(e.currentTarget.value)} />
      <button type="button" className="primary-button" aria-label="保存到本机"
        disabled={localName.trim() === '' || (kind === '技能' && localSkillPick === null)}
        onClick={onSaveLocalItem}>保存到本机</button>
      <button type="button" className="text-button" onClick={onCancel}>取消</button>
    </div>
  </section>
}

export function ExtensionsInstalledTabBody({
  kind,
  query,
  adding,
  editingMcpServer,
  mcpPrefillName,
  onCloseMcpForm,
  onRefreshMcpCatalog,
  connectorCategory,
  setConnectorCategory,
  mcpCatalog,
  onOpenSkill,
  onUseSkill,
  readoutKnowledge,
  onOpenConnectorSetup,
  onOpenMcpServer,
  onEditMcpServer,
  onQuickBindKb,
  onRestartMcpHost,
  onOpenBuiltinConnector,
  pluginProjection,
  addNote,
  onOpenPlugin,
  onOpenMarket,
  activeCategory,
  localItemsForKind,
  unavailableCode,
  initialReadFailed = false,
  refreshFailed = false,
  refreshErrorCode = null,
  onRetryExtensions,
  onOpenDiagnostics,
  onOpenEntry,
  onRemoveLocalEntry,
}: {
  readonly kind: ExtensionKind
  readonly query: string
  readonly adding: boolean
  readonly editingMcpServer: DesktopMcpServer | null
  readonly mcpPrefillName: string | undefined
  readonly onCloseMcpForm: () => void
  readonly onRefreshMcpCatalog: () => void
  readonly connectorCategory: 'all' | ConnectorSystemCategory
  readonly setConnectorCategory: (cat: 'all' | ConnectorSystemCategory) => void
  readonly mcpCatalog: DesktopMcpCatalog | null
  readonly onOpenSkill: (skill: PresetSkill) => void
  readonly onUseSkill: ((skill: PresetSkill) => void) | undefined
  readonly readoutKnowledge: DesktopReadoutKnowledge | undefined
  readonly onOpenConnectorSetup: (() => void) | undefined
  readonly onOpenMcpServer: (server: DesktopMcpServer) => void
  readonly onEditMcpServer: (server: DesktopMcpServer) => void
  readonly onQuickBindKb: (server: DesktopMcpServer) => void
  readonly onRestartMcpHost: () => void
  readonly onOpenBuiltinConnector: (id: string) => void
  readonly pluginProjection: PluginInventoryProjection | null
  readonly addNote: string
  readonly onOpenPlugin: (plugin: InstalledPluginView) => void
  readonly onOpenMarket: () => void
  readonly activeCategory: ExtensionsCategoryRead | null
  readonly localItemsForKind: readonly { readonly id: string; readonly displayName: string; readonly version: string; readonly origin: 'user' }[]
  readonly unavailableCode: string | null
  readonly initialReadFailed?: boolean
  readonly refreshFailed?: boolean
  readonly refreshErrorCode?: string | null
  readonly onRetryExtensions?: () => void
  readonly onOpenDiagnostics?: (() => void) | undefined
  readonly onOpenEntry: (entry: ExtensionEntryView, removable: boolean) => void
  readonly onRemoveLocalEntry: (id: string) => void
}): ReactNode {
  return <>
    {kind === '扩展包' && refreshFailed ? (
      <ExtensionsRefreshFailedBanner reason={refreshErrorCode} onRetry={() => onRetryExtensions?.()} />
    ) : null}
    {kind === '技能'
      ? <PresetSkillGroups
          query={query}
          onOpen={onOpenSkill}
          {...(onUseSkill === undefined ? {} : { onUseSkill })}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
          {...(mcpCatalog?.state === 'read' ? { mcpServers: mcpCatalog.servers, mcpCatalogRead: true } : {})}
          {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })}
        />
      : null}
    {kind === '连接器' && adding
      ? <McpForm onClose={onCloseMcpForm}
        onSaved={onRefreshMcpCatalog} onDeleted={onRefreshMcpCatalog}
        {...(editingMcpServer === null ? {} : { editingServer: editingMcpServer })}
        {...(editingMcpServer === null && mcpPrefillName !== undefined ? { initialName: mcpPrefillName } : {})} />
      : null}
    {kind === '连接器'
      ? <>
        <div className="sg-facet-row" role="group" aria-label="连接器系统类型筛选">
          {CONNECTOR_SYSTEM_CATEGORIES.map((item) => {
            const count = mcpCatalog?.state === 'read' && item.id !== 'all'
              ? mcpCatalog.servers.filter((server) => toConnectorInstanceDTO(server).systemCategory === item.id).length
              : null
            return (
              <button key={item.id} type="button" className="sg-facet-chip"
                aria-pressed={connectorCategory === item.id}
                onClick={() => setConnectorCategory(item.id)}>
                {count !== null && count > 0 ? `${item.label} (${String(count)})` : item.label}
              </button>
            )
          })}
        </div>
        <McpServerGrid catalog={mcpCatalog} query={query} category={connectorCategory} onOpen={onOpenMcpServer}
          onEdit={onEditMcpServer}
          onQuickBindKb={onQuickBindKb}
          onRestartHost={onRestartMcpHost} />
        <BuiltinConnectorGrid query={query} category={connectorCategory} onOpen={onOpenBuiltinConnector} />
      </>
      : null}
    {kind === '扩展包' && initialReadFailed && localItemsForKind.length === 0
      ? <ExtensionsReadFailedPanel
          reason={unavailableCode}
          onRetry={() => onRetryExtensions?.()}
          onOpenDiagnostics={onOpenDiagnostics}
        />
      : kind === '扩展包' && pluginProjection !== null
      ? <>
        {addNote !== '' && <p className="extensions-note" role="status">{addNote}</p>}
        <InstalledPluginsSection
          projection={pluginProjection}
          query={query}
          onOpen={onOpenPlugin}
          onOpenMarket={onOpenMarket} />
      </>
      : <>
        <p className="page-note extensions-section-label">{kind === '技能' || kind === '连接器' ? '本机安装项' : '已安装项'}</p>
        {addNote !== '' && <p className="extensions-note" role="status">{addNote}</p>}
        {activeCategory?.state === 'read' || localItemsForKind.length > 0
          ? (() => {
            const storeAuthoritative = activeCategory?.state === 'read'
            const baseItems = storeAuthoritative ? activeCategory.items : localItemsForKind
            const merged = baseItems.map((entry) => ({
              entry,
              removable: entry.origin === 'user' || entry.origin === 'local-upload',
            }))
            const q = query.trim().toLowerCase()
            const visibleCount = merged.filter(({ entry }) => q === '' || entry.displayName.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q)).length
            return visibleCount === 0
              ? <div className="extensions-empty" role="status"><strong>暂无已安装扩展</strong><small>从市场安装或本地上传的扩展会显示在这里。</small></div>
              : <InstalledEntriesGrid entries={merged} query={query} kindLabel={kind}
                onOpen={onOpenEntry}
                onRemove={(entry) => onRemoveLocalEntry(entry.id)} />
          })()
          : <div className="extensions-empty" role="status" data-reason={unavailableCode ?? 'extensions-store-unavailable'}>{extensionsUnavailableText(unavailableCode)}</div>}
      </>}
  </>
}

export function ExtensionsDetailOverlay({
  detail,
  onCloseDetail,
  onEditMcpServer,
  onRevokeMcpOAuth,
  onQuickBindKb,
  onRestartMcpHost,
  onRunPluginLifecycle,
  pluginActionBusy,
  pluginReceipts,
  onRetryStep,
  onReconcile,
  pluginReceiptNotice,
  initialArmedUninstall = false,
  readoutKnowledge,
  onUseSkill,
  mcpCatalog,
  onOpenConnectorSetup,
}: {
  readonly detail: { readonly kind: 'skill'; readonly skill: PresetSkill } | { readonly kind: 'plugin'; readonly plugin: InstalledPluginView } | InstalledExtensionDetail | null
  readonly onCloseDetail: () => void
  readonly onEditMcpServer: (server: DesktopMcpServer) => void
  readonly onRevokeMcpOAuth: (server: DesktopMcpServer) => ReturnType<typeof revokeDesktopMcpOAuth>
  readonly onQuickBindKb: (server: DesktopMcpServer) => void
  readonly onRestartMcpHost: () => void
  readonly onRunPluginLifecycle: (action: PluginLifecycleAction, plugin: InstalledPluginView) => void
  readonly pluginActionBusy: boolean
  readonly pluginReceipts: readonly OperationStepReceipt[] | null | undefined
  readonly onRetryStep: (receipt: OperationStepReceipt) => void
  readonly onReconcile: (receipt: OperationStepReceipt) => void
  readonly pluginReceiptNotice: string | null
  readonly initialArmedUninstall?: boolean
  readonly readoutKnowledge: DesktopReadoutKnowledge | undefined
  readonly onUseSkill: ((skill: PresetSkill) => void) | undefined
  readonly mcpCatalog: DesktopMcpCatalog | null
  readonly onOpenConnectorSetup: (() => void) | undefined
}): ReactNode {
  if (detail === null) return null
  if (detail.kind === 'mcp-server') {
    const dto: ConnectorInstanceDTO = toConnectorInstanceDTO(detail.server)
    const normalizedServer: DesktopMcpServer = {
      ...detail.server,
      connectionId: dto.connectionId,
      connectorType: dto.connectorType,
      systemCategory: dto.systemCategory,
      displayName: dto.displayName,
      verifiedAccountSummary: dto.verifiedAccountSummary,
      configState: dto.configState,
      authState: dto.authState,
      ...(detail.server.runtimeState === undefined ? {} : { runtimeState: detail.server.runtimeState }),
      permissionTier: dto.permissionTier,
    }
    return <ConnectorDrawer server={normalizedServer} onClose={onCloseDetail}
      onEdit={onEditMcpServer}
      onProbe={probeDesktopMcpServer}
      onRevoke={onRevokeMcpOAuth}
      onQuickBindKb={onQuickBindKb}
      onRestartHost={onRestartMcpHost} />
  }
  if (detail.kind === 'plugin') {
    return <InstalledPluginDetail plugin={detail.plugin} onBack={onCloseDetail}
      onAction={onRunPluginLifecycle}
      actionBusy={pluginActionBusy} receipts={pluginReceipts}
      onRetryStep={onRetryStep}
      onReconcile={onReconcile}
      receiptNotice={pluginReceiptNotice}
      initialArmedUninstall={initialArmedUninstall}
      {...(readoutKnowledge?.state === 'read'
        ? {
            affectedKnowledgeBases: readoutKnowledge.bases
              .filter((base) => base.kind === 'mcp' && base.mcpBinding !== undefined
                && detail.plugin.declaredConnectors.includes(base.mcpBinding.mcpServerName))
              .map((base) => base.name),
          }
        : {})} />
  }
  if (detail.kind === 'skill') {
    return <PresetSkillDetail skill={detail.skill} onBack={onCloseDetail} {...(onUseSkill === undefined ? {} : { onUseSkill })}
      dependencies={buildPresetSkillDependencies(detail.skill, {
        ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
        ...(mcpCatalog?.state === 'read' ? { mcpServers: mcpCatalog.servers } : {}),
        mcpCatalogRead: mcpCatalog?.state === 'read',
      })}
      {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })} />
  }
  return null
}

export type { ExtensionTab }
