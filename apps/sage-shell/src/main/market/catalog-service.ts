/**
 * PM05 (ADR-0532): Unified Multi-Source Catalog Engine (Plugins 4 sources + Skills 3 sources).
 *
 * Security & architecture invariants (aligned with dsh-community-market + Ref 1 sovereignty gate):
 * - Remote provider command strings are NEVER forwarded or executed; 1024Store v2 adapter ONLY
 *   extracts a bare npm package name matching strict `dsh plugin [--profile <p>] add <npm-pkg>`.
 * - Sovereignty-violating plugins (DSH-better-sidebar, dsh-cordis-mcp, oh-my-deepseekharness,
 *   dsh-answer-reviewer, dsh-advisor, dsh-meow-memory) are explicitly blacklisted and non-installable.
 * - Single-owner domain plugins (dsh-dcp, dsh-mnemon, dsh-memoir) carry explicit exclusivity warnings.
 * - Observed normalized entries are cached in Main so `install-preview-service` resolves
 *   `(sourceId, itemId)` strictly from Main's own observation, never trusting renderer-submitted specs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { SAGE_DSH_PEER_VERSION } from '../../base/dsh-peer-version.js'
import { dshPeerOk, type DshPeerStatus } from '../../profile/dsh-peer-compat.js'
import { PLUGIN_MARKET_REGISTRY } from '../../product/plugin-market-registry.generated.js'
import { CURATED_MARKET_SKILLS } from './curated-skills.js'
import {
  readMarketSources,
  type MarketAssetKind,
  type MarketSourceRecord,
} from './market-sources-store.js'
import { safeFetchJson, validateMarketHttpsUrl, type MarketFetchImpl } from './safe-fetch.js'
import { isRecord } from '../../base/record.js'

const VALID_NPM_PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,213}$/u
const STRICT_1024_ADD_CMD = /^dsh\s+plugin(?:\s+--profile\s+[A-Za-z0-9._-]+)?\s+add\s+((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,213})$/u

/** Ref 1 (SAGE-DSH-PLUGIN-ADVERSARIAL-RECOMMENDATION.md): plugins permanently blocked by Sage's product sovereignty gate. */
export const SAGE_PLUGIN_BLACKLIST: Readonly<Record<string, string>> = Object.freeze({
  'dsh-better-sidebar': '违背 Sage 自有产品壳边界（曾引发双右栏 UI 冲突，ADR-0159）。',
  'DSH-better-sidebar': '违背 Sage 自有产品壳边界（曾引发双右栏 UI 冲突，ADR-0159）。',
  'dsh-cordis-mcp': '绕过 Sage Capability Adapter 暴露底层 Cordis 权限桥，存在越权风险。',
  'oh-my-deepseekharness': '内置独立循环编排器，与 Sage Playbook / Agent Team 产生多循环竞争。',
  'dsh-answer-reviewer': '每轮隐式触发独立审校循环，与 Sage Verifier 冲突且成本失控。',
  'dsh-advisor': '隐式旁路审校模型，与 Sage Verifier 产生重复循环。',
  'dsh-meow-memory': '依赖私有 React __reactFiber$ 且默认后台自动写入记忆。',
})

/** Ref 1 Section 17: plugins competing for single-owner compaction or memory slots require explicit user warning. */
export const SINGLE_OWNER_WARNINGS: Readonly<Record<string, string>> = Object.freeze({
  'dsh-dcp': '单一 Compaction Owner 提示：同一上下文只允许一个压缩策略生效，启用后须与官方 dsh-compaction 互斥评估。',
  'dsh-mnemon': '单一长期记忆 Owner 提示：启用外部记忆后端时请关闭自动捕获，避免与 Sage 原生记忆并发写同一事实域。',
  'dsh-memoir': '单一长期记忆 Owner 提示：启用外部记忆后端时请关闭自动捕获，避免与 Sage 原生记忆并发写同一事实域。',
})

export interface MarketCatalogItem {
  readonly id: string
  readonly kind: MarketAssetKind
  readonly sourceId: string
  readonly name: string
  readonly displayName: string
  readonly summary: string
  readonly category: string
  readonly author: string | null
  readonly version: string | null
  readonly trust: 'official' | 'verified' | 'community'
  readonly peerStatus: DshPeerStatus
  readonly installable: boolean
  readonly installSpec: string | null
  readonly nonInstallableReason: string | null
  readonly blacklistedReason: string | null
  readonly exclusiveOwnerWarning: string | null
  readonly permissions: string
  readonly homepage: string | null
  readonly manualHint: string | null
  readonly skillFiles?: readonly { readonly path: string; readonly content: string }[]
  readonly skillMdUrl?: string | null
}

export interface MarketCatalogPageRequest {
  readonly kind: MarketAssetKind
  readonly sourceId?: string | undefined
  readonly view?: 'discover' | 'installable' | undefined
  readonly query?: string | undefined
  readonly category?: string | undefined
  readonly limit?: number | undefined
  readonly offset?: number | undefined
}

export type MarketCatalogPageResult =
  | {
      readonly state: 'read'
      readonly kind: MarketAssetKind
      readonly source: MarketSourceRecord
      readonly items: readonly MarketCatalogItem[]
      readonly total: number
      readonly categories: readonly string[]
      readonly nextOffset: number | null
      readonly fetchedAt: string
    }
  | {
      readonly state: 'unavailable'
      readonly code: string
      readonly message: string
      readonly sourceId: string
    }

function asText(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null
}

/** Strictly extract an npm package name from a benign `dsh plugin [--profile X] add <pkg>` command string. */
export function extractStrict1024NpmPackage(command: unknown): string | null {
  if (typeof command !== 'string') return null
  const trimmed = command.trim()
  // Hard reject shell chaining, pipes, subshells, quotes, or whitespace injection.
  if (/[;&|`$<>\\'"\n\r]/u.test(trimmed)) return null
  const match = STRICT_1024_ADD_CMD.exec(trimmed)
  const candidate = match?.[1]
  if (candidate === undefined || !VALID_NPM_PACKAGE.test(candidate)) return null
  return candidate
}

function lookupBlacklist(pkgOrId: string): string | null {
  return SAGE_PLUGIN_BLACKLIST[pkgOrId] ?? SAGE_PLUGIN_BLACKLIST[pkgOrId.toLowerCase()] ?? null
}

function lookupExclusiveWarning(pkgOrId: string): string | null {
  return SINGLE_OWNER_WARNINGS[pkgOrId] ?? SINGLE_OWNER_WARNINGS[pkgOrId.toLowerCase()] ?? null
}

function normalizeRemotePluginRecord(
  sourceId: string,
  raw: Record<string, unknown>,
  adapter: 'dsh-1024store' | 'dsh-plugin-catalog' | 'dshfind' | 'generic-plugin-catalog-v1',
): MarketCatalogItem | null {
  const rawName = asText(raw.npmPackage ?? raw.npm_package ?? raw.packageName ?? raw.name, 200)
  const fromCmd = adapter === 'dsh-1024store' ? extractStrict1024NpmPackage(raw.installCommand ?? raw.command) : null
  const npmPkg = (rawName !== null && VALID_NPM_PACKAGE.test(rawName)) ? rawName : fromCmd
  const displayName = asText(raw.displayName ?? raw.title ?? raw.name, 160) ?? npmPkg
  if (displayName === null) return null
  const id = asText(raw.id, 120) ?? npmPkg ?? displayName.toLowerCase().replace(/[^a-z0-9-]+/gu, '-').slice(0, 64)

  // Version & engines extraction (format 1 CDN uses versions[] array; 1024Store/dshfind use flat fields)
  let version = asText(raw.version ?? raw.latestVersion, 64)
  let enginesDsh = asText(isRecord(raw.engines) ? raw.engines.dsh : raw.enginesDsh, 120)
  if (Array.isArray(raw.versions) && raw.versions.length > 0) {
    let newest: Record<string, unknown> | null = null
    for (const v of raw.versions) {
      if (!isRecord(v)) continue
      if (newest === null || (typeof v.publishTimestamp === 'number' && typeof newest.publishTimestamp === 'number' && v.publishTimestamp > newest.publishTimestamp)) {
        newest = v
      }
    }
    if (newest !== null) {
      version = asText(newest.version, 64) ?? version
      if (isRecord(newest.engines)) enginesDsh = asText(newest.engines.dsh, 120) ?? enginesDsh
    }
  }

  const descRaw = raw.description ?? raw.summary
  const summary = typeof descRaw === 'string'
    ? asText(descRaw, 300) ?? ''
    : (isRecord(descRaw) ? (asText(descRaw.zh, 300) ?? asText(descRaw['zh-CN'], 300) ?? asText(descRaw.en, 300) ?? '') : '')
  const category = asText(raw.category, 80)
    ?? (Array.isArray(raw.categories) ? asText(raw.categories[0], 80) : null)
    ?? '社区扩展'
  const author = asText(raw.author, 80)
  const homepage = asText(raw.homepage ?? (isRecord(raw.repository) ? (raw.repository.url ?? raw.repository.html_url) : raw.repository), 400)
  const peerStatus = dshPeerOk(enginesDsh)
  const blacklistedReason = (rawName !== null ? lookupBlacklist(rawName) : null)
    ?? (npmPkg !== null ? lookupBlacklist(npmPkg) : null)
    ?? lookupBlacklist(id)
  const exclusiveOwnerWarning = (npmPkg !== null ? lookupExclusiveWarning(npmPkg) : null)
    ?? (rawName !== null ? lookupExclusiveWarning(rawName) : null)

  let installable = true
  let nonInstallableReason: string | null = null
  if (blacklistedReason !== null) {
    installable = false
    nonInstallableReason = blacklistedReason
  } else if (npmPkg === null) {
    installable = false
    nonInstallableReason = '该条目未提供唯一合法 npm 包名（仅 GitHub 仓库或非标准格式），仅支持浏览。'
  } else if (peerStatus === 'incompatible') {
    installable = false
    nonInstallableReason = `声明的引擎范围（${enginesDsh ?? '未知'}）与当前基座 ${SAGE_DSH_PEER_VERSION} 不兼容。`
  }

  return {
    id,
    kind: 'plugin',
    sourceId,
    name: npmPkg ?? id,
    displayName,
    summary: summary || '社区插件条目（点击查看详情与 npm 预检信息）。',
    category,
    author,
    version,
    trust: 'community',
    peerStatus,
    installable,
    installSpec: npmPkg,
    nonInstallableReason,
    blacklistedReason,
    exclusiveOwnerWarning,
    permissions: '第三方社区插件以当前用户权限运行；安装前将实时拉取 npm latest 清单校验。',
    homepage,
    manualHint: npmPkg !== null ? `pnpm add ${npmPkg}` : null,
  }
}

function scanInstalledPluginSkills(activeProfileDir: string | null): MarketCatalogItem[] {
  if (activeProfileDir === null) return []
  const nodeModules = join(activeProfileDir, 'node_modules')
  if (!existsSync(nodeModules)) return []
  const roots: Array<{ readonly pkg: string; readonly label: string; readonly dir: string }> = [
    { pkg: 'dsh-plugin-seller-protocol', label: 'Seller Protocol', dir: join(nodeModules, 'dsh-plugin-seller-protocol') },
    { pkg: '@deepseek-ai/dsh-skill-office', label: 'Office 套件', dir: join(nodeModules, '@deepseek-ai', 'dsh-skill-office') },
  ]
  const found: MarketCatalogItem[] = []
  const walk = (dir: string, pkg: string, label: string, depth: number) => {
    if (depth > 4 || !existsSync(dir) || found.length >= 64) return
    let entries: string[]
    try { entries = readdirSync(dir) } catch { return }
    for (const entry of entries) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue
      const full = join(dir, entry)
      let st
      try { st = statSync(full) } catch { continue }
      if (st.isDirectory()) {
        const skillMd = join(full, 'SKILL.md')
        if (existsSync(skillMd)) {
          try {
            const raw = readFileSync(skillMd, 'utf8').slice(0, 4096)
            const nameMatch = /^name:\s*(.+)$/mu.exec(raw)
            const descMatch = /^description:\s*(.+)$/mu.exec(raw)
            const displayName = (nameMatch?.[1] ?? entry).trim().replace(/^["']|["']$/gu, '')
            const summary = (descMatch?.[1] ?? `由已安装插件「${label}」提供的内置技能。`).trim().replace(/^["']|["']$/gu, '')
            found.push({
              id: `plugin-skill:${pkg}:${entry}`,
              kind: 'skill',
              sourceId: 'installed-plugin-skills',
              name: entry,
              displayName,
              summary: summary.slice(0, 260),
              category: label,
              author: label,
              version: 'plugin-bundled',
              trust: 'verified',
              peerStatus: 'ok',
              installable: false,
              installSpec: null,
              nonInstallableReason: `已随插件「${label}」预装，直接在任务输入框使用。`,
              blacklistedReason: null,
              exclusiveOwnerWarning: null,
              permissions: `随插件 ${pkg} 预装。`,
              homepage: null,
              manualHint: null,
            })
          } catch { /* skip unreadable skill file */ }
        } else {
          walk(full, pkg, label, depth + 1)
        }
      }
    }
  }
  for (const r of roots) walk(r.dir, r.pkg, r.label, 0)
  return found
}

export function createUnifiedMarketCatalogService(deps: {
  readonly root: string
  readonly getActiveProfileDir?: () => string | null
  readonly fetchImpl?: MarketFetchImpl
  readonly ttlMs?: number
}) {
  const ttlMs = deps.ttlMs ?? 5 * 60_000
  const cache = new Map<string, { readonly expiresAt: number; readonly items: readonly MarketCatalogItem[] }>()
  const observedIndex = new Map<string, MarketCatalogItem>()

  const rememberObserved = (items: readonly MarketCatalogItem[]) => {
    for (const item of items) {
      observedIndex.set(`${item.sourceId}::${item.id}`, item)
    }
  }

  const loadSourceItems = async (source: MarketSourceRecord): Promise<{ readonly ok: true; readonly items: readonly MarketCatalogItem[] } | { readonly ok: false; readonly code: string; readonly message: string }> => {
    if (source.adapter === 'sage-curated-plugins') {
      const items: MarketCatalogItem[] = PLUGIN_MARKET_REGISTRY.map((entry) => {
        const blacklistedReason = lookupBlacklist(entry.name)
        return {
          id: entry.id,
          kind: 'plugin',
          sourceId: source.id,
          name: entry.name,
          displayName: entry.displayName,
          summary: `${entry.summary}（${entry.ecomReason}）`,
          category: entry.category,
          author: entry.origin === 'official' ? 'DeepSeek / Sage' : '社区策展',
          version: entry.peerRange,
          trust: entry.trust === 'official' ? 'official' : entry.trust === 'verified' ? 'verified' : 'community',
          peerStatus: entry.peerOk,
          installable: blacklistedReason === null && entry.peerOk !== 'incompatible',
          installSpec: entry.installSpec,
          nonInstallableReason: blacklistedReason ?? (entry.peerOk === 'incompatible' ? `与当前基座 ${SAGE_DSH_PEER_VERSION} 不兼容。` : null),
          blacklistedReason,
          exclusiveOwnerWarning: lookupExclusiveWarning(entry.name),
          permissions: entry.permissions,
          homepage: entry.homepage ?? null,
          manualHint: entry.installSpec.startsWith('github:') ? null : `pnpm add ${entry.name}`,
        }
      })
      rememberObserved(items)
      return { ok: true, items }
    }

    if (source.adapter === 'sage-curated-skills') {
      const items: MarketCatalogItem[] = CURATED_MARKET_SKILLS.map((entry) => ({
        id: entry.id,
        kind: 'skill',
        sourceId: source.id,
        name: entry.id,
        displayName: entry.displayName,
        summary: entry.summary,
        category: entry.category,
        author: entry.author,
        version: entry.version,
        trust: 'verified',
        peerStatus: 'ok',
        installable: entry.files.length > 0,
        installSpec: entry.id,
        nonInstallableReason: null,
        blacklistedReason: null,
        exclusiveOwnerWarning: null,
        permissions: '写入本机运行时技能目录（SKILL.md），免重启生效，无代码执行权限。',
        homepage: null,
        manualHint: null,
        skillFiles: entry.files,
      }))
      rememberObserved(items)
      return { ok: true, items }
    }

    if (source.adapter === 'installed-plugin-skills') {
      const items = scanInstalledPluginSkills(deps.getActiveProfileDir?.() ?? null)
      rememberObserved(items)
      return { ok: true, items }
    }

    if (source.url === null) {
      return { ok: false, code: 'market-source-url-missing', message: '目录源缺少 HTTPS 地址。' }
    }

    const cached = cache.get(source.id)
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return { ok: true, items: cached.items }
    }

    const fetched = await safeFetchJson(source.url, deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl })
    if (!fetched.ok) return fetched

    const payload = fetched.data
    const rawList: unknown[] = Array.isArray(payload)
      ? payload
      : (isRecord(payload)
          ? (Array.isArray(payload.plugins) ? payload.plugins
            : Array.isArray(payload.items) ? payload.items
            : Array.isArray(payload.skills) ? payload.skills
            : Array.isArray(payload.data) ? payload.data : [])
          : [])

    const normalized: MarketCatalogItem[] = []
    for (const raw of rawList.slice(0, 5000)) {
      if (!isRecord(raw)) continue
      if (source.kind === 'plugin') {
        const item = normalizeRemotePluginRecord(
          source.id,
          raw,
          source.adapter as 'dsh-1024store' | 'dsh-plugin-catalog' | 'dshfind' | 'generic-plugin-catalog-v1',
        )
        if (item !== null) normalized.push(item)
      } else {
        const id = asText(raw.id ?? raw.slug, 96)
        const displayName = asText(raw.displayName ?? raw.title ?? raw.name, 160)
        const skillMdUrl = asText(raw.skillMdUrl ?? raw.url, 600)
        if (id === null || displayName === null) continue
        const urlCheck = skillMdUrl !== null ? validateMarketHttpsUrl(skillMdUrl) : { ok: false as const, code: 'missing', reason: '缺少 SKILL.md 地址' }
        normalized.push({
          id,
          kind: 'skill',
          sourceId: source.id,
          name: id,
          displayName,
          summary: asText(raw.summary ?? raw.description, 300) ?? '社区技能条目。',
          category: asText(raw.category, 80) ?? '效率提升',
          author: asText(raw.author, 80),
          version: asText(raw.version, 40) ?? '1.0.0',
          trust: 'community',
          peerStatus: 'ok',
          installable: urlCheck.ok,
          installSpec: id,
          nonInstallableReason: urlCheck.ok ? null : urlCheck.reason,
          blacklistedReason: null,
          exclusiveOwnerWarning: null,
          permissions: '仅写入本机 SKILL.md 文本，最大 256 KB，无代码执行权限。',
          homepage: asText(raw.homepage, 400),
          manualHint: null,
          skillMdUrl: urlCheck.ok ? urlCheck.url : null,
        })
      }
    }

    cache.set(source.id, { expiresAt: Date.now() + ttlMs, items: normalized })
    rememberObserved(normalized)
    return { ok: true, items: normalized }
  }

  return {
    async readPage(request: MarketCatalogPageRequest): Promise<MarketCatalogPageResult> {
      const sourcesRead = readMarketSources(deps.root)
      if (sourcesRead.state !== 'read') {
        return { state: 'unavailable', code: sourcesRead.code, message: '目录源配置不可读。', sourceId: request.sourceId ?? '' }
      }
      const wantedId = request.sourceId
        ?? (request.kind === 'plugin' ? sourcesRead.config.activePluginSourceId : sourcesRead.config.activeSkillSourceId)
      const source = sourcesRead.config.sources.find((s) => s.kind === request.kind && s.id === wantedId)
      if (source === undefined) {
        return { state: 'unavailable', code: 'market-source-not-found', message: `未找到目录源：${wantedId}`, sourceId: wantedId }
      }
      const loaded = await loadSourceItems(source)
      if (!loaded.ok) {
        return { state: 'unavailable', code: loaded.code, message: loaded.message, sourceId: source.id }
      }

      const categories = ['全部', ...new Set(loaded.items.map((i) => i.category).filter(Boolean))]
      const q = (request.query ?? '').trim().toLowerCase()
      const terms = q === '' ? [] : q.split(/\s+/u).filter(Boolean)
      const filtered = loaded.items.filter((item) => {
        if (request.view === 'installable' && !item.installable) return false
        if (request.category !== undefined && request.category !== '' && request.category !== '全部' && item.category !== request.category) {
          return false
        }
        if (terms.length === 0) return true
        const hay = `${item.name} ${item.displayName} ${item.summary} ${item.category} ${item.author ?? ''}`.toLowerCase()
        return terms.every((t) => hay.includes(t))
      })

      const limit = Math.min(Math.max(1, request.limit ?? 24), 100)
      const offset = Math.max(0, request.offset ?? 0)
      const pageItems = filtered.slice(offset, offset + limit)
      const nextOffset = offset + pageItems.length < filtered.length ? offset + pageItems.length : null

      return {
        state: 'read',
        kind: request.kind,
        source,
        items: pageItems,
        total: filtered.length,
        categories,
        nextOffset,
        fetchedAt: new Date().toISOString(),
      }
    },

    lookupObservedItem(sourceId: string, itemId: string): MarketCatalogItem | undefined {
      return observedIndex.get(`${sourceId}::${itemId}`)
    },

    clearCache(): void {
      cache.clear()
    },
  }
}
