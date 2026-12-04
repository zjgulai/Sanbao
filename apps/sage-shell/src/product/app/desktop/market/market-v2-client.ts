/**
 * PM07–PM09 (ADR-0533): Renderer client for the unified v2 multi-source market API
 * (`GET /.sage/extensions/catalog?v=2...` & `POST /.sage/extensions/install { action }`).
 */
import { SAGE_EXTENSIONS_CATALOG_PATH, SAGE_EXTENSIONS_INSTALL_PATH, SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

export type MarketV2AssetKind = 'plugin' | 'skill'
export type MarketV2View = 'discover' | 'installable' | 'installed' | 'sources'

export interface MarketV2Source {
  readonly id: string
  readonly kind: MarketV2AssetKind
  readonly name: string
  readonly adapter: string
  readonly url: string | null
  readonly builtin: boolean
  readonly description: string
}

export interface MarketV2SourcesConfig {
  readonly activePluginSourceId: string
  readonly activeSkillSourceId: string
  readonly sources: readonly MarketV2Source[]
}

export interface MarketV2Item {
  readonly id: string
  readonly kind: MarketV2AssetKind
  readonly sourceId: string
  readonly name: string
  readonly displayName: string
  readonly summary: string
  readonly category: string
  readonly author: string | null
  readonly version: string | null
  readonly trust: 'official' | 'verified' | 'community'
  readonly peerStatus: 'ok' | 'incompatible' | 'unknown'
  readonly installable: boolean
  readonly nonInstallableReason: string | null
  readonly blacklistedReason: string | null
  readonly exclusiveOwnerWarning: string | null
  readonly permissions: string
  readonly homepage: string | null
  readonly manualHint: string | null
}

export interface MarketV2Preview {
  readonly previewId: string
  readonly kind: MarketV2AssetKind
  readonly sourceId: string
  readonly itemId: string
  readonly packageName: string
  readonly displayName: string
  readonly resolvedVersion: string
  readonly mountId: string
  readonly bundlePatchPath: string | null
  readonly peerStatus: 'ok' | 'incompatible' | 'unknown'
  readonly peerRange: string | null
  readonly exclusiveOwnerWarning: string | null
  readonly permissions: string
  readonly expiresAt: string
}

export type MarketV2PageRead =
  | {
      readonly state: 'read'
      readonly kind: MarketV2AssetKind
      readonly source: MarketV2Source
      readonly items: readonly MarketV2Item[]
      readonly total: number
      readonly categories: readonly string[]
      readonly nextOffset: number | null
    }
  | { readonly state: 'unavailable'; readonly code: string; readonly message: string }

export type MarketV2SourcesRead =
  | { readonly state: 'read'; readonly config: MarketV2SourcesConfig }
  | { readonly state: 'unavailable'; readonly code: string }

export async function fetchMarketV2Page(params: {
  readonly kind: MarketV2AssetKind
  readonly view: 'discover' | 'installable'
  readonly query: string
  readonly category?: string
  readonly sourceId?: string
  readonly offset?: number
}): Promise<MarketV2PageRead> {
  const qs = new URLSearchParams({
    v: '2',
    mode: 'page',
    kind: params.kind,
    view: params.view,
    q: params.query,
    limit: '24',
  })
  if (params.category && params.category !== '全部') qs.set('category', params.category)
  if (params.sourceId) qs.set('sourceId', params.sourceId)
  if (params.offset && params.offset > 0) qs.set('offset', String(params.offset))
  try {
    const res = await fetch(`${SAGE_EXTENSIONS_CATALOG_PATH}?${qs.toString()}`, {
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body = await res.json() as Record<string, unknown>
    if (
      body.state === 'read'
      && Array.isArray(body.items)
      && Array.isArray(body.categories)
      && typeof body.source === 'object'
      && body.source !== null
      && typeof (body.source as { name?: unknown }).name === 'string'
    ) {
      return body as unknown as MarketV2PageRead
    }
    return {
      state: 'unavailable',
      code: typeof body.code === 'string' ? body.code : 'plugin-catalog-unavailable',
      message: typeof body.message === 'string' ? body.message : '市场目录服务暂时不可用。',
    }
  } catch {
    return { state: 'unavailable', code: 'plugin-catalog-unavailable', message: '市场目录读取失败，请稍后重试。' }
  }
}

export async function fetchMarketV2Sources(): Promise<MarketV2SourcesRead> {
  try {
    const res = await fetch(`${SAGE_EXTENSIONS_CATALOG_PATH}?v=2&mode=sources`, {
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body = await res.json() as Record<string, unknown>
    if (body.state === 'read' && typeof body.config === 'object' && body.config !== null) {
      return body as unknown as MarketV2SourcesRead
    }
    return { state: 'unavailable', code: typeof body.code === 'string' ? body.code : 'market-sources-unavailable' }
  } catch {
    return { state: 'unavailable', code: 'market-sources-unavailable' }
  }
}

export async function postMarketV2Action<T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T | null> {
  try {
    const res = await fetch(SAGE_EXTENSIONS_INSTALL_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    return await res.json() as T
  } catch {
    return null
  }
}
