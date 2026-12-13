import { SAGE_DSH_PEER_VERSION } from '../../../../base/dsh-peer-version.js'
import type {
  PluginMarketEntry,
  PluginPeerStatus,
} from '../../../plugin-market-registry.generated.js'
import type { ExtensionsRuntimeRead, PluginInstallStatusRead } from './extensions-controller.js'

export const PEER_STATUS_LABEL: Readonly<Record<PluginPeerStatus, string>> = {
  ok: `兼容 ${SAGE_DSH_PEER_VERSION}`,
  incompatible: `与 ${SAGE_DSH_PEER_VERSION} 不兼容`,
  unknown: '兼容性待验证',
}

export function peerStatusTone(status: PluginPeerStatus): string {
  return status === 'ok' ? 'ok' : status === 'incompatible' ? 'bad' : 'unknown'
}

/** Match a registry entry to one live Loader row: `moduleName` is the exact specifier the
 *  Loader imported — accept the bare package name or a path tail carrying it. */
export function runtimeEntryFor(entry: PluginMarketEntry, runtime: ExtensionsRuntimeRead | undefined) {
  if (runtime?.state !== 'read') return undefined
  return runtime.entries.find((row) => row.moduleName === entry.name || row.moduleName.endsWith(`/${entry.name}`))
}

export function runtimeFactLine(entry: PluginMarketEntry, runtime: ExtensionsRuntimeRead | undefined): string {
  if (runtime === undefined) return '运行时未观测'
  if (runtime.state === 'unavailable') return '运行时目录暂时读不出来'
  const row = runtimeEntryFor(entry, runtime)
  if (row === undefined) return '运行时未装载'
  const phase = row.fiberPhase === null ? '' : `，${row.fiberPhase}`
  return row.enabled ? `运行时在位${phase}` : `在位但已停用${phase}`
}

/** The install state one card can be in, folded from the status read plus the live job.
 *  `installed`/`staged` come from the durable ledger, never from the runtime fold — a
 *  staged spec is intent, not presence. */
export type CardInstallState =
  | { readonly kind: 'none' }
  | { readonly kind: 'running' }
  | { readonly kind: 'installed', readonly generation: string | null }
  | { readonly kind: 'staged' }
  | { readonly kind: 'failed', readonly code: string }

export function cardInstallState(
  entry: PluginMarketEntry,
  install: PluginInstallStatusRead | undefined,
  pending: boolean,
): CardInstallState {
  if (pending) return { kind: 'running' }
  const job = install?.kind === 'read' ? install.job : null
  if (job !== null && job !== undefined && (job.mountId === entry.id || job.name === entry.name)) {
    if (job.phase === 'running') return { kind: 'running' }
    if (job.phase === 'installed') return { kind: 'installed', generation: job.generation }
    return { kind: 'failed', code: job.code ?? 'materialize-failed' }
  }
  const row = install?.kind === 'read'
    ? install.installs.find((item) => item.mountId === entry.id || item.name === entry.name)
    : undefined
  if (row === undefined) return { kind: 'none' }
  return row.state === 'installed' ? { kind: 'installed', generation: null } : { kind: 'staged' }
}

export const INSTALL_STATE_LABEL: Readonly<Record<CardInstallState['kind'], string>> = {
  none: '',
  running: '物化中（新世代安装）',
  installed: '已安装 · 将于重载后生效',
  staged: '已登记 · 将于下次物化生效',
  failed: '安装失败',
}
