/**
 * PM04 (ADR-0532): Durable multi-source catalog configuration (`$SAGE_ROOT/extensions/market-sources.json`).
 *
 * Aligned with `dsh-community-market`:
 * - Separate source lists for `plugin` (4 built-ins) and `skill` (3 built-ins)
 * - Exactly one active source selected per kind at a time
 * - Supports adding/removing/reordering custom HTTPS sources; built-in sources cannot be deleted
 * - Atomic `0600` persistence; corrupt files fail closed (`unavailable`) without silent overwrite
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { validateMarketHttpsUrl } from './safe-fetch.js'
import { isRecord } from '../../base/record.js'
import { SAGE_DSH_PEER_VERSION } from '../../base/dsh-peer-version.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export type MarketAssetKind = 'plugin' | 'skill'

export type MarketSourceAdapterKind =
  | 'sage-curated-plugins'
  | 'dsh-1024store'
  | 'dsh-plugin-catalog'
  | 'dshfind'
  | 'generic-plugin-catalog-v1'
  | 'sage-curated-skills'
  | 'installed-plugin-skills'
  | 'generic-skill-catalog-v1'

export interface MarketSourceRecord {
  readonly id: string
  readonly kind: MarketAssetKind
  readonly name: string
  readonly adapter: MarketSourceAdapterKind
  readonly url: string | null
  readonly builtin: boolean
  readonly description: string
}

export interface MarketSourcesConfig {
  readonly schemaVersion: 1
  readonly activePluginSourceId: string
  readonly activeSkillSourceId: string
  readonly sources: readonly MarketSourceRecord[]
  readonly updatedAt: string
}

export type MarketSourcesRead =
  | { readonly state: 'read'; readonly config: MarketSourcesConfig }
  | { readonly state: 'unavailable'; readonly code: 'market-sources-unreadable' | 'market-sources-corrupt' }

export type MarketSourcesWriteOutcome =
  | { readonly ok: true; readonly config: MarketSourcesConfig }
  | { readonly ok: false; readonly code: string; readonly message: string }

export const BUILTIN_MARKET_SOURCES: readonly MarketSourceRecord[] = Object.freeze([
  {
    id: 'sage-curated-plugins',
    kind: 'plugin',
    name: 'Sage 跨境精选',
    adapter: 'sage-curated-plugins',
    url: null,
    builtin: true,
    description: `内置零延迟跨境预装与精选插件目录（含 ${SAGE_DSH_PEER_VERSION} 兼容预审与权限提示）。`,
  },
  {
    id: 'dsh-1024store',
    kind: 'plugin',
    name: 'DSH 1024Store（社区）',
    adapter: 'dsh-1024store',
    url: 'https://1024store.dsh.sh/api/v2/plugins',
    builtin: true,
    description: '开放社区分页插件目录（仅标准化 npm 包身份，不执行远端命令）。',
  },
  {
    id: 'dsh-plugin-catalog',
    kind: 'plugin',
    name: 'DSH Plugin Catalog (CDN)',
    adapter: 'dsh-plugin-catalog',
    url: 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
    builtin: true,
    description: `CC0 社区插件 CDN 索引（按 ${SAGE_DSH_PEER_VERSION} 计算兼容性）。`,
  },
  {
    id: 'dshfind',
    kind: 'plugin',
    name: 'dshfind（社区）',
    adapter: 'dshfind',
    url: 'https://dshfind.com/api/plugins',
    builtin: true,
    description: '结构化社区插件发现源（版本仅作展示，安装以 npm latest 为准）。',
  },
  {
    id: 'sage-curated-skills',
    kind: 'skill',
    name: 'Sage 跨境精选技能',
    adapter: 'sage-curated-skills',
    url: null,
    builtin: true,
    description: '内置精选 SKILL.md 技能包，一键写入运行时技能根，免重启即时生效。',
  },
  {
    id: 'installed-plugin-skills',
    kind: 'skill',
    name: '已装插件贡献技能',
    adapter: 'installed-plugin-skills',
    url: null,
    builtin: true,
    description: '实时发现当前活跃世代已装插件（如 Seller Protocol、Office 套件）贡献的技能。',
  },
  {
    id: 'community-skill-index',
    kind: 'skill',
    name: '社区技能索引（自定义 HTTPS）',
    adapter: 'generic-skill-catalog-v1',
    url: 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/skills.json',
    builtin: true,
    description: '标准化 HTTPS 技能目录源（按 SKILL.md 体积与 UTF-8 校验后安装）。',
  },
])

export function marketSourcesFilePath(root: string): string {
  return join(root, DATA_FILES.extensionsMarketSources)
}

export function defaultMarketSourcesConfig(nowIso = new Date().toISOString()): MarketSourcesConfig {
  return {
    schemaVersion: 1,
    activePluginSourceId: 'sage-curated-plugins',
    activeSkillSourceId: 'sage-curated-skills',
    sources: [...BUILTIN_MARKET_SOURCES],
    updatedAt: nowIso,
  }
}

function mergeWithBuiltins(rawSources: readonly MarketSourceRecord[]): MarketSourceRecord[] {
  const byId = new Map<string, MarketSourceRecord>()
  for (const s of rawSources) byId.set(s.id, s)
  const merged: MarketSourceRecord[] = []
  const seen = new Set<string>()
  for (const s of rawSources) {
    if (!seen.has(s.id)) {
      merged.push(s)
      seen.add(s.id)
    }
  }
  for (const builtin of BUILTIN_MARKET_SOURCES) {
    if (!seen.has(builtin.id)) {
      merged.push(builtin)
      seen.add(builtin.id)
    }
  }
  return merged
}

export function readMarketSources(root: string): MarketSourcesRead {
  const file = marketSourcesFilePath(root)
  if (!existsSync(file)) return { state: 'read', config: defaultMarketSourcesConfig() }
  try {
    const bytes = readFileSync(file)
    const text = bytes.toString('utf8')
    if (!Buffer.from(text, 'utf8').equals(bytes)) {
      return { state: 'unavailable', code: 'market-sources-unreadable' }
    }
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !Array.isArray(parsed.sources)) {
      return { state: 'unavailable', code: 'market-sources-corrupt' }
    }
    const sources: MarketSourceRecord[] = []
    for (const item of parsed.sources) {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string'
        || (item.kind !== 'plugin' && item.kind !== 'skill') || typeof item.adapter !== 'string') {
        return { state: 'unavailable', code: 'market-sources-corrupt' }
      }
      sources.push({
        id: item.id,
        kind: item.kind,
        name: item.name,
        adapter: item.adapter as MarketSourceAdapterKind,
        url: typeof item.url === 'string' ? item.url : null,
        builtin: item.builtin === true,
        description: typeof item.description === 'string' ? item.description : '',
      })
    }
    const merged = mergeWithBuiltins(sources)
    const activePlugin = typeof parsed.activePluginSourceId === 'string'
      && merged.some((s) => s.kind === 'plugin' && s.id === parsed.activePluginSourceId)
      ? parsed.activePluginSourceId
      : 'sage-curated-plugins'
    const activeSkill = typeof parsed.activeSkillSourceId === 'string'
      && merged.some((s) => s.kind === 'skill' && s.id === parsed.activeSkillSourceId)
      ? parsed.activeSkillSourceId
      : 'sage-curated-skills'
    return {
      state: 'read',
      config: {
        schemaVersion: 1,
        activePluginSourceId: activePlugin,
        activeSkillSourceId: activeSkill,
        sources: merged,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      },
    }
  } catch {
    return { state: 'unavailable', code: 'market-sources-corrupt' }
  }
}

function writeMarketSources(root: string, config: MarketSourcesConfig): boolean {
  return writeAtomicJson0600(marketSourcesFilePath(root), config).ok
}

export function selectActiveMarketSource(root: string, kind: MarketAssetKind, sourceId: string): MarketSourcesWriteOutcome {
  const current = readMarketSources(root)
  if (current.state !== 'read') return { ok: false, code: current.code, message: '目录源配置文件不可读。' }
  if (!current.config.sources.some((s) => s.kind === kind && s.id === sourceId)) {
    return { ok: false, code: 'market-source-not-found', message: `未找到目录源：${sourceId}` }
  }
  const next: MarketSourcesConfig = {
    ...current.config,
    ...(kind === 'plugin' ? { activePluginSourceId: sourceId } : { activeSkillSourceId: sourceId }),
    updatedAt: new Date().toISOString(),
  }
  return writeMarketSources(root, next)
    ? { ok: true, config: next }
    : { ok: false, code: 'market-sources-write-failed', message: '写入目录源配置失败。' }
}

export function addCustomMarketSource(
  root: string,
  input: { readonly kind: MarketAssetKind; readonly name: string; readonly url: string; readonly description?: string },
): MarketSourcesWriteOutcome {
  const name = input.name.trim()
  if (name === '' || name.length > 80) {
    return { ok: false, code: 'market-source-name-invalid', message: '目录源名称须为 1–80 个字符。' }
  }
  const urlCheck = validateMarketHttpsUrl(input.url)
  if (!urlCheck.ok) return { ok: false, code: urlCheck.code, message: urlCheck.reason }
  const current = readMarketSources(root)
  if (current.state !== 'read') return { ok: false, code: current.code, message: '目录源配置文件不可读。' }
  if (current.config.sources.some((s) => s.kind === input.kind && s.url === urlCheck.url)) {
    return { ok: false, code: 'market-source-duplicate', message: '该目录源地址已存在。' }
  }
  const record: MarketSourceRecord = {
    id: `custom-${input.kind}-${randomUUID().slice(0, 8)}`,
    kind: input.kind,
    name,
    adapter: input.kind === 'plugin' ? 'generic-plugin-catalog-v1' : 'generic-skill-catalog-v1',
    url: urlCheck.url,
    builtin: false,
    description: (input.description ?? '').trim().slice(0, 200) || '用户自定义 HTTPS 目录源。',
  }
  const next: MarketSourcesConfig = {
    ...current.config,
    sources: [...current.config.sources, record],
    updatedAt: new Date().toISOString(),
  }
  return writeMarketSources(root, next)
    ? { ok: true, config: next }
    : { ok: false, code: 'market-sources-write-failed', message: '写入目录源配置失败。' }
}

export function removeCustomMarketSource(root: string, kind: MarketAssetKind, sourceId: string): MarketSourcesWriteOutcome {
  const current = readMarketSources(root)
  if (current.state !== 'read') return { ok: false, code: current.code, message: '目录源配置文件不可读。' }
  const target = current.config.sources.find((s) => s.kind === kind && s.id === sourceId)
  if (target === undefined) return { ok: false, code: 'market-source-not-found', message: `未找到目录源：${sourceId}` }
  if (target.builtin) return { ok: false, code: 'market-source-builtin-protected', message: '内置目录源不允许删除。' }
  const remaining = current.config.sources.filter((s) => !(s.kind === kind && s.id === sourceId))
  const next: MarketSourcesConfig = {
    ...current.config,
    activePluginSourceId: kind === 'plugin' && current.config.activePluginSourceId === sourceId
      ? 'sage-curated-plugins'
      : current.config.activePluginSourceId,
    activeSkillSourceId: kind === 'skill' && current.config.activeSkillSourceId === sourceId
      ? 'sage-curated-skills'
      : current.config.activeSkillSourceId,
    sources: remaining,
    updatedAt: new Date().toISOString(),
  }
  return writeMarketSources(root, next)
    ? { ok: true, config: next }
    : { ok: false, code: 'market-sources-write-failed', message: '写入目录源配置失败。' }
}

export function reorderMarketSource(
  root: string,
  kind: MarketAssetKind,
  sourceId: string,
  direction: 'up' | 'down',
): MarketSourcesWriteOutcome {
  const current = readMarketSources(root)
  if (current.state !== 'read') return { ok: false, code: current.code, message: '目录源配置文件不可读。' }
  const sameKind = current.config.sources.filter((s) => s.kind === kind)
  const otherKind = current.config.sources.filter((s) => s.kind !== kind)
  const index = sameKind.findIndex((s) => s.id === sourceId)
  if (index === -1) return { ok: false, code: 'market-source-not-found', message: `未找到目录源：${sourceId}` }
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= sameKind.length) return { ok: true, config: current.config }
  const reordered = [...sameKind]
  const [moved] = reordered.splice(index, 1)
  reordered.splice(targetIndex, 0, moved!)
  const next: MarketSourcesConfig = {
    ...current.config,
    sources: kind === 'plugin' ? [...reordered, ...otherKind] : [...otherKind, ...reordered],
    updatedAt: new Date().toISOString(),
  }
  return writeMarketSources(root, next)
    ? { ok: true, config: next }
    : { ok: false, code: 'market-sources-write-failed', message: '写入目录源配置失败。' }
}
