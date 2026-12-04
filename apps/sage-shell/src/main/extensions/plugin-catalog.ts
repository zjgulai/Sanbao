// T16 (ADR-0477): the main-owned reader behind `/.sage/extensions/catalog`. It fetches the
// public dsh-plugin-catalog CDN index (CC0), validates the remote shape, caches the parsed
// snapshot briefly, and answers a bounded, query-filtered projection whose peerStatus is
// computed against the pinned Harness peer. The catalog is a discovery source — never an
// install source — so remote rows never reach the renderer unvalidated.
import type { PluginCatalogItem, PluginCatalogReadValue } from '../../appservice/contracts.js'
import { dshPeerOk } from '../../profile/dsh-peer-compat.js'

export const PLUGIN_CATALOG_INDEX_URL = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'
const MAX_REMOTE_ENTRIES = 20000
const MAX_ITEM_TEXT = 400
const DEFAULT_TTL_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 8000

export type PluginCatalogRead =
  | PluginCatalogReadValue
  | { readonly state: 'unavailable', readonly code: 'plugin-catalog-fetch-failed' | 'plugin-catalog-invalid' }

export interface PluginCatalogReadRequest {
  readonly query: string
  readonly limit: number
}

interface RemoteVersion {
  readonly version?: unknown
  readonly publishTimestamp?: unknown
  readonly engines?: unknown
}

interface RemoteEntry {
  readonly name?: unknown
  readonly title?: unknown
  readonly description?: unknown
  readonly category?: unknown
  readonly categories?: unknown
  readonly keywords?: unknown
  readonly homepage?: unknown
  readonly repository?: unknown
  readonly versions?: unknown
}

interface CatalogEntry {
  readonly item: PluginCatalogItem
  readonly keywords: readonly string[]
  readonly publishedMs: number
}

function asText(value: unknown, max = MAX_ITEM_TEXT): string | null {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max ? value.trim() : null
}

function pickDescription(value: unknown): string | null {
  if (typeof value === 'string') return asText(value)
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    return asText(record.zh) ?? asText(record.en) ?? asText(record['zh-CN']) ?? null
  }
  return null
}

function pickRepository(value: unknown): string | null {
  if (typeof value === 'string') return asText(value)
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    return asText(record.url) ?? asText(record.html_url) ?? null
  }
  return null
}

function normalizeEntry(raw: RemoteEntry): CatalogEntry | null {
  const name = asText(raw.name, 200)
  const title = asText(raw.title, 200) ?? name
  if (name === null || title === null) return null
  const versions = Array.isArray(raw.versions) ? raw.versions : []
  let latest: RemoteVersion | null = null
  for (const version of versions) {
    if (version === null || typeof version !== 'object' || Array.isArray(version)) continue
    const candidate = version as RemoteVersion
    if (latest === null
      || (typeof candidate.publishTimestamp === 'number'
        && typeof latest.publishTimestamp === 'number'
        && candidate.publishTimestamp > latest.publishTimestamp)
      || (typeof candidate.publishTimestamp === 'number' && typeof latest.publishTimestamp !== 'number')) {
      latest = candidate
    }
  }
  const engines = latest !== null && latest.engines !== null && typeof latest.engines === 'object' && !Array.isArray(latest.engines)
    ? asText((latest.engines as Record<string, unknown>).dsh, 200)
    : null
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.map((k) => asText(k, 100)).filter((k): k is string => k !== null) : []
  const publishedMs = latest !== null && typeof latest.publishTimestamp === 'number' ? latest.publishTimestamp : 0
  return {
    item: {
      name,
      title,
      description: pickDescription(raw.description),
      version: latest !== null ? asText(latest.version, 100) : null,
      category: asText(raw.category, 100) ?? (Array.isArray(raw.categories) ? asText(raw.categories[0], 100) : null),
      enginesDsh: engines,
      peerStatus: dshPeerOk(engines),
      publishedAt: publishedMs > 0 ? new Date(publishedMs).toISOString() : null,
      homepage: asText(raw.homepage, 400),
      repository: pickRepository(raw.repository),
    },
    keywords,
    publishedMs,
  }
}

function parseCatalog(payload: unknown): CatalogEntry[] | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
  const root = payload as Record<string, unknown>
  if (root.format !== 1 || !Array.isArray(root.plugins) || root.plugins.length > MAX_REMOTE_ENTRIES) return null
  const entries: CatalogEntry[] = []
  for (const raw of root.plugins) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
    const entry = normalizeEntry(raw as RemoteEntry)
    if (entry !== null) entries.push(entry)
  }
  return entries
}

function scoreEntry(entry: CatalogEntry, terms: readonly string[]): number {
  let score = 0
  const name = entry.item.name.toLowerCase()
  const title = entry.item.title.toLowerCase()
  const description = (entry.item.description ?? '').toLowerCase()
  const category = (entry.item.category ?? '').toLowerCase()
  for (const term of terms) {
    if (name === term) score += 40
    else if (name.startsWith(term)) score += 20
    else if (name.includes(term)) score += 12
    else if (title.includes(term)) score += 8
    else if (description.includes(term) || category.includes(term)
      || entry.keywords.some((keyword) => keyword.toLowerCase().includes(term))) score += 4
    else return 0
  }
  return score
}

/** The provider the catalog route consumes. `fetcher` is injectable for tests; the cache is
 *  process-local with a short TTL so each page view does not re-download the index. */
export function createPluginCatalogReader(options: {
  readonly fetcher?: typeof fetch
  readonly now?: () => number
  readonly ttlMs?: number
  readonly url?: string
} = {}): (request: PluginCatalogReadRequest) => Promise<PluginCatalogRead> {
  const fetcher = options.fetcher ?? fetch
  const now = options.now ?? (() => Date.now())
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const url = options.url ?? PLUGIN_CATALOG_INDEX_URL
  let cache: { readonly fetchedAtMs: number, readonly entries: readonly CatalogEntry[] } | null = null
  let inflight: Promise<readonly CatalogEntry[] | { readonly code: 'plugin-catalog-fetch-failed' | 'plugin-catalog-invalid' }> | null = null

  async function loadEntries() {
    const cached = cache
    if (cached !== null && now() - cached.fetchedAtMs < ttlMs) return cached.entries
    inflight ??= (async () => {
      try {
        const response = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
        if (!response.ok) return { code: 'plugin-catalog-fetch-failed' as const }
        const payload: unknown = await response.json()
        const entries = parseCatalog(payload)
        if (entries === null) return { code: 'plugin-catalog-invalid' as const }
        cache = { fetchedAtMs: now(), entries }
        return entries
      } catch {
        return { code: 'plugin-catalog-fetch-failed' as const }
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  return async (request) => {
    const loaded = await loadEntries()
    // `Array.isArray` cannot narrow a `readonly` union member away; the `in` discriminant does.
    if ('code' in loaded) return { state: 'unavailable', code: loaded.code }
    const query = request.query.trim().toLowerCase()
    const terms = query === '' ? [] : query.split(/\s+/).filter(Boolean).slice(0, 8)
    const matched = terms.length === 0
      ? [...loaded].sort((a, b) => b.publishedMs - a.publishedMs)
      : loaded
        .map((entry) => ({ entry, score: scoreEntry(entry, terms) }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => (b.score - a.score) || (b.entry.publishedMs - a.entry.publishedMs))
        .map(({ entry }) => entry)
    return {
      state: 'read',
      capturedAt: new Date(now()).toISOString(),
      query: request.query,
      total: matched.length,
      items: matched.slice(0, request.limit).map((entry) => entry.item),
    }
  }
}
