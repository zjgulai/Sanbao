/**
 * PM04–PM06 (ADR-0532): Unified Main-Owned Market Controller.
 *
 * Composes `market-sources-store`, `catalog-service`, and `install-preview-service` into one
 * governed entry point consumable by `/.sage/extensions/catalog` and `/.sage/extensions/install`
 * without expanding the 91-route authority matrix.
 */
import type { PluginInstallRequest, PluginInstallWriteOutcome } from '../extensions/plugin-install.js'
import {
  createUnifiedMarketCatalogService,
  type MarketCatalogPageRequest,
  type MarketCatalogPageResult,
} from './catalog-service.js'
import {
  createInstallPreviewService,
  type InstallPreviewOutcome,
  type InstallPreviewRecord,
} from './install-preview-service.js'
import {
  addCustomMarketSource,
  readMarketSources,
  removeCustomMarketSource,
  reorderMarketSource,
  selectActiveMarketSource,
  type MarketAssetKind,
  type MarketSourcesRead,
  type MarketSourcesWriteOutcome,
} from './market-sources-store.js'
import type { MarketFetchImpl } from './safe-fetch.js'

export interface SkillInstallBridgeRequest {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly files: readonly { readonly path: string; readonly content: string }[]
}

export type SkillInstallBridgeOutcome =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly code: string }

export type MarketConfirmOutcome =
  | { readonly state: 'accepted'; readonly kind: 'plugin'; readonly preview: InstallPreviewRecord; readonly pluginOutcome: PluginInstallWriteOutcome }
  | { readonly state: 'saved'; readonly kind: 'skill'; readonly preview: InstallPreviewRecord; readonly skillId: string }
  | { readonly state: 'refused' | 'unavailable'; readonly code: string; readonly message: string }

export interface MarketControllerDeps {
  readonly root: string
  readonly getActiveProfileDir: () => string | null
  readonly getActiveGeneration: () => string | null
  readonly installPlugin: (request: PluginInstallRequest) => Promise<PluginInstallWriteOutcome>
  readonly installSkill: (request: SkillInstallBridgeRequest) => Promise<SkillInstallBridgeOutcome> | SkillInstallBridgeOutcome
  /** PM11 (ADR-0534): installed-plugin lifecycle ports — owned by the install store;
   *  absent ports answer `plugin-lifecycle-unavailable` rather than guessing. */
  readonly togglePlugin?: (request: { readonly name: string }) => Promise<Record<string, unknown>>
  readonly checkPluginUpdate?: (request: { readonly name: string }) => Promise<Record<string, unknown>>
  readonly updatePlugin?: (request: { readonly name: string }) => Promise<PluginInstallWriteOutcome>
  readonly uninstallPlugin?: (request: { readonly name: string }) => Promise<PluginInstallWriteOutcome>
  readonly fetchImpl?: MarketFetchImpl
  readonly nowMs?: () => number
}

export function createMarketController(deps: MarketControllerDeps) {
  const catalog = createUnifiedMarketCatalogService({
    root: deps.root,
    getActiveProfileDir: deps.getActiveProfileDir,
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
  })
  const previews = createInstallPreviewService({
    lookupObservedItem: (sourceId, itemId) => catalog.lookupObservedItem(sourceId, itemId),
    getActiveGeneration: deps.getActiveGeneration,
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    ...(deps.nowMs === undefined ? {} : { nowMs: deps.nowMs }),
  })

  return {
    readPage(request: MarketCatalogPageRequest): Promise<MarketCatalogPageResult> {
      return catalog.readPage(request)
    },

    readSources(): MarketSourcesRead {
      return readMarketSources(deps.root)
    },

    selectSource(kind: MarketAssetKind, sourceId: string): MarketSourcesWriteOutcome {
      return selectActiveMarketSource(deps.root, kind, sourceId)
    },

    addSource(input: { readonly kind: MarketAssetKind; readonly name: string; readonly url: string; readonly description?: string }): MarketSourcesWriteOutcome {
      return addCustomMarketSource(deps.root, input)
    },

    removeSource(kind: MarketAssetKind, sourceId: string): MarketSourcesWriteOutcome {
      return removeCustomMarketSource(deps.root, kind, sourceId)
    },

    reorderSource(kind: MarketAssetKind, sourceId: string, direction: 'up' | 'down'): MarketSourcesWriteOutcome {
      return reorderMarketSource(deps.root, kind, sourceId, direction)
    },

    previewInstall(input: { readonly sourceId: string; readonly itemId: string }): Promise<InstallPreviewOutcome> {
      return previews.preview(input)
    },

    async confirmInstall(previewId: string): Promise<MarketConfirmOutcome> {
      const consumed = previews.consume(previewId)
      if (!consumed.ok) {
        return { state: 'refused', code: consumed.code, message: consumed.message }
      }
      const preview = consumed.preview
      if (preview.kind === 'skill') {
        const res = await deps.installSkill({
          id: preview.packageName,
          displayName: preview.displayName,
          version: preview.resolvedVersion,
          files: preview.skillFiles ?? [],
        })
        if (!res.ok) {
          return { state: 'refused', code: res.code, message: `技能安装未生效（${res.code}）。` }
        }
        return { state: 'saved', kind: 'skill', preview, skillId: res.id }
      }
      const pluginOutcome = await deps.installPlugin({
        name: preview.packageName,
        spec: preview.installSpec,
        mountId: preview.mountId,
        peerRange: preview.peerRange,
      })
      if (pluginOutcome.state !== 'accepted') {
        return {
          state: pluginOutcome.state,
          code: pluginOutcome.code,
          message: `插件安装未受理（${pluginOutcome.code}）。`,
        }
      }
      return { state: 'accepted', kind: 'plugin', preview, pluginOutcome }
    },

    /** PM11: lifecycle dispatch — each port is the install store's own method, so the
     *  admitted write kernel still sees one authority-gated call per action. */
    togglePlugin(request: { readonly name: string }): Promise<Record<string, unknown>> {
      return deps.togglePlugin?.(request)
        ?? Promise.resolve({ state: 'unavailable', code: 'plugin-lifecycle-unavailable' })
    },

    checkPluginUpdate(request: { readonly name: string }): Promise<Record<string, unknown>> {
      return deps.checkPluginUpdate?.(request)
        ?? Promise.resolve({ state: 'unavailable', code: 'plugin-lifecycle-unavailable' })
    },

    updatePlugin(request: { readonly name: string }): Promise<PluginInstallWriteOutcome> {
      return deps.updatePlugin?.(request)
        ?? Promise.resolve({ state: 'unavailable', code: 'plugin-lifecycle-unavailable' })
    },

    uninstallPlugin(request: { readonly name: string }): Promise<PluginInstallWriteOutcome> {
      return deps.uninstallPlugin?.(request)
        ?? Promise.resolve({ state: 'unavailable', code: 'plugin-lifecycle-unavailable' })
    },
  }
}
