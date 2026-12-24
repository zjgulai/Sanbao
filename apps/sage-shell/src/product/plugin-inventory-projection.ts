/**
 * PM02 (ADR-0531): Canonical Three-Layer Plugin Inventory Projection.
 *
 * Single source of truth folding:
 *   1. Tier 0 Preinstalled Sage plugins (seed + built-in 0.2.2-rc.5 & commerce stdio MCP)
 *   2. Community installed plugins (durable install ledger + live install job + user patch rows)
 *   3. Live Host `pluginManager.listPlugins` mount evidence
 *
 * Truthfulness invariants:
 * - Never claims a staged/unrestarted community plugin is `active`.
 * - Never hides an active install failure behind an empty list.
 * - Filters out reserved system patch ids (`mcp-client-*`, `sandbox-policy`, `worktree`, etc.).
 */
import {
  DSH_EXPERIMENTAL_TRANSLATOR,
  DSH_OFFICE_KIT,
  DSH_SKILL_OFFICE,
  DSH_TOOL_OFFICE,
} from '../domain/dsh-package-identities.js'
import { SAGE_DSH_PEER_VERSION } from '../base/dsh-peer-version.js'
import { PLUGIN_MARKET_REGISTRY } from './plugin-market-registry.generated.js'
import type {
  ExtensionEntryView,
  ExtensionsRuntimeRead,
  PluginInstallStatusRead,
  PluginRuntimeEntryView,
} from './app/desktop/extensions/extensions-controller.js'

export type PluginInventoryTier = 'preinstalled' | 'community'

export type PluginLifecycleState =
  | 'active'
  | 'installed-pending-restart'
  | 'disabled-pending-restart'
  | 'uninstalled-pending-restart'
  | 'uninstalled'
  | 'installing'
  | 'disabled'
  | 'error'
  | 'builtin-ready'
  | 'unobserved'

export function isPendingRestartPluginState(state: PluginLifecycleState): boolean {
  return state === 'installed-pending-restart'
    || state === 'disabled-pending-restart'
    || state === 'uninstalled-pending-restart'
}

export interface InstalledPluginView {
  readonly id: string
  readonly packageName: string
  readonly displayName: string
  readonly tier: PluginInventoryTier
  readonly originLabel: string
  readonly category: string
  readonly version: string
  readonly summary: string
  readonly contributions: string
  readonly permissions: string
  readonly lifecycleState: PluginLifecycleState
  readonly runtimeDetail: string
  readonly readOnly: boolean
  readonly generation: string | null
  readonly errorCode: string | null
  readonly homepage: string | null
  /** T-W7-03 (Stitch A16): declared controlled extension points and capability contributions. */
  readonly extensionPoints: readonly string[]
  readonly declaredSkills: readonly string[]
  readonly declaredConnectors: readonly string[]
  readonly declaredTools: readonly string[]
  readonly capabilityCounts: PluginCapabilityCounts
}

export interface PluginCapabilityCounts {
  /** `null` means the declaration did not carry a list; zero is a declared zero. */
  readonly skills: number | null
  readonly connectors: number | null
  readonly builtinTools: number | null
}

export interface PluginInventoryProjection {
  readonly preinstalled: readonly InstalledPluginView[]
  readonly community: readonly InstalledPluginView[]
  readonly uninstalled?: readonly InstalledPluginView[]
  readonly totalCount: number
  readonly activeCount: number
  readonly pendingRestartCount: number
}

interface PreinstalledSpec {
  readonly id: string
  readonly packageName: string
  readonly displayName: string
  readonly originLabel: string
  readonly category: string
  readonly version: string
  readonly summary: string
  readonly contributions: string
  readonly permissions: string
  readonly readOnly: boolean
  readonly runtimeMatchModules: readonly string[]
  readonly builtinFallbackReady: boolean
  readonly homepage: string | null
  readonly extensionPoints?: readonly string[]
  readonly declaredSkills?: readonly string[]
  readonly declaredConnectors?: readonly string[]
  readonly declaredTools?: readonly string[]
  readonly capabilityCounts?: PluginCapabilityCounts
}

function registryMetaOf(idOrName: string) {
  return PLUGIN_MARKET_REGISTRY.find((entry) => entry.id === idOrName || entry.name === idOrName)
}

export const PREINSTALLED_SAGE_PLUGINS: readonly PreinstalledSpec[] = [
  {
    id: 'seller-protocol',
    packageName: 'dsh-plugin-seller-protocol',
    displayName: 'Seller Protocol',
    originLabel: 'Sage 预装',
    category: '电商运营',
    version: 'seed',
    summary: registryMetaOf('seller-protocol')?.summary ?? '19 位亚马逊专家方法论技能集，覆盖选品、广告、合规与利润核算。',
    contributions: '19 项亚马逊运营技能',
    permissions: registryMetaOf('seller-protocol')?.permissions ?? '随 Sage 基座预装并经清单验签。',
    readOnly: false,
    runtimeMatchModules: ['dsh-plugin-seller-protocol'],
    builtinFallbackReady: false,
    homepage: registryMetaOf('seller-protocol')?.homepage ?? null,
    capabilityCounts: { skills: 19, connectors: 0, builtinTools: 0 },
  },
  {
    id: 'translator',
    packageName: DSH_EXPERIMENTAL_TRANSLATOR,
    displayName: 'Translator',
    originLabel: '官方预装',
    category: '效率工具',
    version: SAGE_DSH_PEER_VERSION,
    summary: registryMetaOf('translator')?.summary ?? '官方跨语种商品标题、五点描述与客服话术翻译插件。',
    contributions: '跨语种商品与客服翻译',
    permissions: registryMetaOf('translator')?.permissions ?? '官方随基座同步发布。',
    readOnly: false,
    runtimeMatchModules: [DSH_EXPERIMENTAL_TRANSLATOR, 'dsh-experimental-translator'],
    builtinFallbackReady: false,
    homepage: registryMetaOf('translator')?.homepage ?? null,
    capabilityCounts: { skills: null, connectors: null, builtinTools: null },
  },
  {
    id: 'office-kit',
    packageName: DSH_OFFICE_KIT,
    displayName: 'Office 套件',
    originLabel: '官方预装',
    category: '效率工具',
    version: SAGE_DSH_PEER_VERSION,
    summary: '基座内置 Word、Excel、PPT 办公文档读写与表格处理能力。',
    contributions: 'Word / Excel / PPT 读写与技能',
    permissions: '官方基座受控工作区读写，无外发权限。',
    readOnly: true,
    runtimeMatchModules: [DSH_OFFICE_KIT, DSH_SKILL_OFFICE, DSH_TOOL_OFFICE],
    builtinFallbackReady: true,
    homepage: null,
    capabilityCounts: { skills: 3, connectors: 0, builtinTools: 3 },
  },
  {
    id: 'sage-commerce-operators',
    packageName: 'sage-commerce-operators',
    displayName: '跨境确定性核算算子',
    originLabel: 'Sage 内置',
    category: '数据分析',
    version: '1.0.0',
    summary: '只读本机算子服务，提供毛利/盈亏平衡 ROAS、材积重头程、1688 MOQ 与美欧日合规检查。',
    contributions: '4 项确定性跨境核算工具',
    permissions: '纯本地只读计算进程，可在「设置 › 安全」按需开关。',
    readOnly: false,
    runtimeMatchModules: ['mcp-client-sage-commerce-operators', 'sage-commerce-operators'],
    builtinFallbackReady: true,
    homepage: null,
    capabilityCounts: { skills: 0, connectors: 0, builtinTools: 4 },
  },
]

const RESERVED_SYSTEM_IDS = new Set([
  'sandbox-policy',
  'tool-agent-team',
  'session-query-sqlite',
  'worktree',
  'tool-worktree',
])

function isSystemPatchId(id: string): boolean {
  return id.startsWith('mcp-client-') || RESERVED_SYSTEM_IDS.has(id)
}

function findRuntimeRow(
  runtime: ExtensionsRuntimeRead | undefined,
  candidates: readonly string[],
): PluginRuntimeEntryView | undefined {
  if (runtime?.state !== 'read') return undefined
  return runtime.entries.find((row) =>
    candidates.some((name) =>
      row.moduleName === name
      || row.moduleName.endsWith(`/${name}`)
      || row.patchId === name
      || row.entryId === name))
}

function formatRuntimeFact(
  row: PluginRuntimeEntryView | undefined,
  runtime: ExtensionsRuntimeRead | undefined,
  builtinFallbackReady: boolean,
): { readonly state: PluginLifecycleState; readonly detail: string } {
  if (row !== undefined) {
    const phase = row.fiberPhase === null ? '' : `（${row.fiberPhase}）`
    return row.enabled
      ? { state: 'active', detail: `运行时已激活${phase}` }
      : { state: 'disabled', detail: `已装载但已停用${phase}` }
  }
  if (builtinFallbackReady) {
    return { state: 'builtin-ready', detail: '随基座内置就绪' }
  }
  if (runtime === undefined) return { state: 'unobserved', detail: '运行时未观测' }
  if (runtime.state === 'unavailable') return { state: 'unobserved', detail: `运行时目录暂不可读（${runtime.code}）` }
  return { state: 'unobserved', detail: '当前世代未装载' }
}

function capabilityView(source: {
  readonly extensionPoints?: readonly string[]
  readonly declaredSkills?: readonly string[]
  readonly declaredConnectors?: readonly string[]
  readonly declaredTools?: readonly string[]
  readonly capabilityCounts?: PluginCapabilityCounts
}): Pick<InstalledPluginView, 'extensionPoints' | 'declaredSkills' | 'declaredConnectors' | 'declaredTools' | 'capabilityCounts'> {
  const skills = source.declaredSkills
  const connectors = source.declaredConnectors
  const tools = source.declaredTools
  return {
    extensionPoints: source.extensionPoints ?? [],
    declaredSkills: skills ?? [],
    declaredConnectors: connectors ?? [],
    declaredTools: tools ?? [],
    capabilityCounts: source.capabilityCounts ?? {
      skills: skills === undefined ? null : skills.length,
      connectors: connectors === undefined ? null : connectors.length,
      builtinTools: tools === undefined ? null : tools.length,
    },
  }
}

export function buildPluginInventoryProjection(input: {
  readonly runtime?: ExtensionsRuntimeRead | undefined
  readonly declaredPlugins?: readonly ExtensionEntryView[] | undefined
  readonly installStatus?: PluginInstallStatusRead | undefined
}): PluginInventoryProjection {
  const preinstalled: InstalledPluginView[] = PREINSTALLED_SAGE_PLUGINS.map((spec) => {
    const row = findRuntimeRow(input.runtime, spec.runtimeMatchModules)
    const fact = formatRuntimeFact(row, input.runtime, spec.builtinFallbackReady)
    return {
      id: spec.id,
      packageName: spec.packageName,
      displayName: spec.displayName,
      tier: 'preinstalled',
      originLabel: spec.originLabel,
      category: spec.category,
      version: spec.version,
      summary: spec.summary,
      contributions: spec.contributions,
      permissions: spec.permissions,
      lifecycleState: fact.state,
      runtimeDetail: fact.detail,
      readOnly: spec.readOnly,
      generation: null,
      errorCode: null,
      homepage: spec.homepage,
      ...capabilityView(spec),
    }
  })

  const preinstalledKeys = new Set<string>(
    PREINSTALLED_SAGE_PLUGINS.flatMap((spec) => [spec.id, spec.packageName, ...spec.runtimeMatchModules]),
  )

  const communityById = new Map<string, InstalledPluginView>()
  const uninstalledById = new Map<string, InstalledPluginView>()

  // 1. Durable community installs from `<root>/plugin-installs.json`
  if (input.installStatus?.kind === 'read') {
    for (const item of input.installStatus.installs) {
      if (preinstalledKeys.has(item.mountId) || preinstalledKeys.has(item.name) || isSystemPatchId(item.mountId)) continue
      const meta = registryMetaOf(item.mountId) ?? registryMetaOf(item.name)
      const liveRow = findRuntimeRow(input.runtime, [item.name, item.mountId])
      let lifecycleState: PluginLifecycleState
      let runtimeDetail: string
      if (liveRow !== undefined) {
        if (liveRow.enabled && item.mountDeclared) {
          lifecycleState = 'active'
          runtimeDetail = '运行时已激活'
        } else if (liveRow.enabled && !item.mountDeclared) {
          lifecycleState = 'disabled-pending-restart'
          runtimeDetail = '已停用挂载 · 待重启生效'
        } else if (!liveRow.enabled && item.mountDeclared) {
          lifecycleState = 'installed-pending-restart'
          runtimeDetail = '已启用挂载 · 待重启生效'
        } else {
          lifecycleState = 'disabled'
          runtimeDetail = '已装载但已停用'
        }
      } else if (!item.mountDeclared) {
        lifecycleState = 'disabled'
        runtimeDetail = '已安装，当前未启用挂载'
      } else {
        lifecycleState = 'installed-pending-restart'
        runtimeDetail = item.state === 'installed' ? '已安装至新版本批次，待重启生效' : '已登记，待重启生效'
      }
      communityById.set(item.mountId, {
        id: item.mountId,
        packageName: item.name,
        displayName: meta?.displayName ?? item.name,
        tier: 'community',
        originLabel: '扩展市场',
        category: meta?.category ?? '扩展包',
        version: item.spec,
        summary: meta?.summary ?? `通过扩展市场安装的扩展包（${meta?.displayName ?? '扩展能力'}）。`,
        contributions: meta?.ecomReason ?? '由插件自身注册的工具与技能',
        permissions: meta?.permissions ?? '第三方包以当前用户权限运行。',
        lifecycleState,
        runtimeDetail,
        readOnly: false,
        generation: null,
        errorCode: null,
        homepage: meta?.homepage ?? null,
        ...capabilityView({}),
      })
    }

    // 2. Overlay live in-flight, failed, or uninstall job truthfully!
    const job = input.installStatus.job
    if (job !== null && !preinstalledKeys.has(job.mountId) && !isSystemPatchId(job.mountId)) {
      const existing = communityById.get(job.mountId)
      const meta = registryMetaOf(job.mountId) ?? registryMetaOf(job.name)
      const liveRow = findRuntimeRow(input.runtime, [job.name, job.mountId])
      const inLedger = input.installStatus.installs.some((row) => row.mountId === job.mountId || row.name === job.name)
      const inDeclared = (input.declaredPlugins ?? []).some((row) => row.id === job.mountId || row.displayName === job.name)
      const isUninstallJob = job.detail === 'uninstalled'
        || job.detail === 'uninstalling'
        || (job.phase === 'installed' && !inLedger && !inDeclared)

      if (isUninstallJob) {
        const uninstallState: PluginLifecycleState = job.phase === 'failed'
          ? 'error'
          : (job.phase === 'running' || liveRow !== undefined)
            ? 'uninstalled-pending-restart'
            : 'uninstalled'
        const uninstallDetail = job.phase === 'running'
          ? '正在卸载，待重启生效…'
          : job.phase === 'failed'
            ? `卸载失败（${job.code ?? 'materialize-failed'}）`
            : liveRow !== undefined
              ? '已卸载 · 待重启生效'
              : '已卸载'
        const uninstallView: InstalledPluginView = {
          id: job.mountId,
          packageName: job.name,
          displayName: existing?.displayName ?? meta?.displayName ?? job.name,
          tier: 'community',
          originLabel: '扩展市场',
          category: existing?.category ?? meta?.category ?? '扩展包',
          version: job.spec,
          summary: existing?.summary ?? meta?.summary ?? `通过扩展市场安装的扩展包（${meta?.displayName ?? '扩展能力'}）。`,
          contributions: existing?.contributions ?? meta?.ecomReason ?? '由插件自身注册的工具与技能',
          permissions: existing?.permissions ?? meta?.permissions ?? '第三方包以当前用户权限运行。',
          lifecycleState: uninstallState,
          runtimeDetail: uninstallDetail,
          readOnly: false,
          generation: job.generation,
          errorCode: job.code,
          homepage: existing?.homepage ?? meta?.homepage ?? null,
          ...capabilityView(existing ?? {}),
        }
        if (uninstallState === 'uninstalled') {
          communityById.delete(job.mountId)
          uninstalledById.set(job.mountId, uninstallView)
        } else {
          communityById.set(job.mountId, uninstallView)
        }
      } else {
        const ledgerItem = input.installStatus.installs.find((row) => row.mountId === job.mountId || row.name === job.name)
        const mountDeclared = ledgerItem?.mountDeclared ?? true
        const lifecycleState: PluginLifecycleState = job.phase === 'running'
          ? 'installing'
          : job.phase === 'failed'
            ? 'error'
            : liveRow?.enabled === true
              ? (mountDeclared ? 'active' : 'disabled-pending-restart')
              : (mountDeclared ? 'installed-pending-restart' : 'disabled')
        const runtimeDetail = job.phase === 'running'
          ? '正在构建新版本批次并校验依赖…'
          : job.phase === 'failed'
            ? `安装失败（${job.code ?? 'materialize-failed'}）`
            : lifecycleState === 'active'
              ? '运行时已激活'
              : lifecycleState === 'disabled-pending-restart'
                ? '已停用挂载 · 待重启生效'
                : lifecycleState === 'disabled'
                  ? '已安装，当前未启用挂载'
                  : '已安装至新版本批次，待重启生效'
        communityById.set(job.mountId, {
          id: job.mountId,
          packageName: job.name,
          displayName: existing?.displayName ?? meta?.displayName ?? job.name,
          tier: 'community',
          originLabel: '扩展市场',
          category: existing?.category ?? meta?.category ?? '扩展包',
          version: job.spec,
          summary: existing?.summary ?? meta?.summary ?? `通过扩展市场安装的扩展包（${meta?.displayName ?? '扩展能力'}）。`,
          contributions: existing?.contributions ?? meta?.ecomReason ?? '由插件自身注册的工具与技能',
          permissions: existing?.permissions ?? meta?.permissions ?? '第三方包以当前用户权限运行。',
          lifecycleState,
          runtimeDetail,
          readOnly: false,
          generation: job.generation,
          errorCode: job.code,
          homepage: existing?.homepage ?? meta?.homepage ?? null,
          ...capabilityView(existing ?? {}),
        })
      }
    }
  }

  // 3. Remaining user-declared plugins in `cordis.local.patch.yml` (filtered against system rows)
  for (const row of input.declaredPlugins ?? []) {
    if (isSystemPatchId(row.id) || preinstalledKeys.has(row.id) || preinstalledKeys.has(row.displayName)) continue
    if (communityById.has(row.id)) continue
    const meta = registryMetaOf(row.id) ?? registryMetaOf(row.displayName)
    const liveRow = findRuntimeRow(input.runtime, [row.displayName, row.id])
    const lifecycleState: PluginLifecycleState = liveRow !== undefined
      ? (liveRow.enabled ? 'active' : 'disabled')
      : 'installed-pending-restart'
    communityById.set(row.id, {
      id: row.id,
      packageName: row.displayName,
      displayName: meta?.displayName ?? row.displayName,
      tier: 'community',
      originLabel: row.origin === 'local-upload' ? '本地上传' : '本机声明',
      category: meta?.category ?? '本机插件',
      version: row.version || 'local',
      summary: meta?.summary ?? `本机声明挂载的插件（${row.id}）。`,
      contributions: meta?.ecomReason ?? '本机补丁挂载的扩展能力',
      permissions: meta?.permissions ?? '本机声明插件以当前用户权限运行。',
      lifecycleState,
      runtimeDetail: liveRow !== undefined ? (liveRow.enabled ? '运行时已激活' : '已装载但已停用') : '已声明，重启应用后生效',
      readOnly: false,
      generation: null,
      errorCode: null,
      homepage: meta?.homepage ?? null,
      ...capabilityView(row),
    })
  }

  // 4. Live runtime rows whose durable install & local patch declaration were both removed
  // during the current boot: still loaded in the old process until restart (`待重启生效`).
  if (input.runtime?.state === 'read' && input.installStatus?.kind === 'read' && input.declaredPlugins !== undefined) {
    const coveredKeys = new Set<string>([
      ...preinstalledKeys,
      ...[...communityById.values()].flatMap((p) => [p.id, p.packageName]),
      ...[...uninstalledById.values()].flatMap((p) => [p.id, p.packageName]),
    ])
    for (const live of input.runtime.entries) {
      const candidateId = live.patchId ?? live.entryId ?? live.moduleName
      if (
        isSystemPatchId(candidateId)
        || isSystemPatchId(live.moduleName)
        || coveredKeys.has(candidateId)
        || coveredKeys.has(live.moduleName)
        || [...preinstalledKeys].some((k) => live.moduleName.endsWith(`/${k}`))
      ) {
        continue
      }
      const meta = registryMetaOf(candidateId) ?? registryMetaOf(live.moduleName)
      communityById.set(candidateId, {
        id: candidateId,
        packageName: live.moduleName,
        displayName: meta?.displayName ?? live.moduleName,
        tier: 'community',
        originLabel: '扩展市场',
        category: meta?.category ?? '扩展包',
        version: 'local',
        summary: meta?.summary ?? '已标记卸载的扩展包，将在重启应用后完全移除。',
        contributions: meta?.ecomReason ?? '待重启释放的已装载能力',
        permissions: meta?.permissions ?? '将在重启应用后完全卸载。',
        lifecycleState: 'uninstalled-pending-restart',
        runtimeDetail: '已卸载 · 待重启生效',
        readOnly: false,
        generation: null,
        errorCode: null,
        homepage: meta?.homepage ?? null,
        ...capabilityView({}),
      })
    }
  }

  const community = [...communityById.values()]
  const uninstalled = [...uninstalledById.values()]
  const all = [...preinstalled, ...community]
  const activeCount = all.filter((p) => p.lifecycleState === 'active' || p.lifecycleState === 'builtin-ready').length
  const pendingRestartCount = community.filter((p) => isPendingRestartPluginState(p.lifecycleState)).length

  return {
    preinstalled,
    community,
    uninstalled,
    totalCount: all.length,
    activeCount,
    pendingRestartCount,
  }
}
