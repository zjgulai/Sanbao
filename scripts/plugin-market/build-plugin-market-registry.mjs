#!/usr/bin/env node
// T16 (ADR-0477): build the Sage plugin-market registry as a read-only projection of
// assets/plugin-market/plugin-market-registry.json. The registry is the single source of
// truth for market cards; the renderer only projects it. Install stays honest: entries
// carry an installSpec but no install route is wired yet.
// Usage: node scripts/plugin-market/build-plugin-market-registry.mjs --write|--check
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { BASE_DSH_VERSION } from '../base-version.mjs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const defaultAssetsRoot = join(repoRoot, 'assets/plugin-market')
const defaultProjection = join(repoRoot, 'apps/sage-shell/src/product/plugin-market-registry.generated.ts')

export const CATALOG_INDEX_URL = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'
const CATALOG_FORMAT = 1
const TIERS = Object.freeze(['preinstalled', 'recommended'])
const ORIGINS = Object.freeze(['official', 'community'])
const TRUSTS = Object.freeze(['official', 'verified', 'unverified'])
const PEER_STATUSES = Object.freeze(['ok', 'incompatible', 'unknown'])
const CATEGORIES = Object.freeze(['电商运营', '数据分析', '自动化', '社媒与客服', '内容创作', '效率工具'])
const NPM_SPEC = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const GITHUB_SPEC = /^github:[a-z0-9-]+\/[a-z0-9._-]+(?:#path:\/[a-z0-9._/-]+)?$/i
const OFFICIAL_EXPERIMENTAL_SPEC = /^github:deepseek-ai\/deepseek-harness#path:\/packages\/experimental\/[a-z0-9._-]+$/
const HTTPS_URL = /^https:\/\/[^\s]+$/

function requireRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isText(value, max = 2000) {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max
}

function validateSpec(spec) {
  return typeof spec === 'string' && (NPM_SPEC.test(spec) || GITHUB_SPEC.test(spec))
}

/** Structural validation of the curated registry. Returns violation strings (gate-friendly). */
export function validatePluginMarketRegistry(registry) {
  const violations = []
  if (!requireRecord(registry)) return ['registry must be an object']
  if (registry.schema !== 'sage.plugin-market/v1') violations.push('schema must be sage.plugin-market/v1')
  if (registry.harnessPeerVersion !== BASE_DSH_VERSION) {
    violations.push(`harnessPeerVersion must equal the base version ${BASE_DSH_VERSION} (single source: apps/sage-shell/package.json dsh pins, ADR-0571)`)
  }
  const catalog = registry.catalogSource
  if (!requireRecord(catalog)) {
    violations.push('catalogSource must be an object')
  } else {
    if (catalog.id !== 'dsh-plugin-catalog') violations.push('catalogSource.id must be dsh-plugin-catalog')
    if (catalog.indexUrl !== CATALOG_INDEX_URL) violations.push('catalogSource.indexUrl must be the pinned CDN index')
    if (catalog.license !== 'CC0') violations.push('catalogSource.license must be CC0')
    if (catalog.format !== CATALOG_FORMAT) violations.push('catalogSource.format must be 1')
    if (!isText(catalog.note)) violations.push('catalogSource.note must be non-empty text')
  }
  const entries = registry.entries
  if (!Array.isArray(entries) || entries.length < 2) {
    violations.push('entries must be an array with at least 2 items')
    return violations
  }
  const seenIds = new Set()
  const seenNames = new Set()
  let preinstalled = 0
  let recommended = 0
  for (const [index, raw] of entries.entries()) {
    const label = requireRecord(raw) && isText(raw.id) ? raw.id : `entries[${index}]`
    if (!requireRecord(raw)) {
      violations.push(`${label}: entry must be an object`)
      continue
    }
    if (!isText(raw.id) || seenIds.has(raw.id)) violations.push(`${label}: missing or duplicate id`)
    seenIds.add(raw.id)
    if (!isText(raw.name) || seenNames.has(raw.name)) violations.push(`${label}: missing or duplicate name`)
    seenNames.add(raw.name)
    if (!isText(raw.displayName)) violations.push(`${label}.displayName must be non-empty`)
    if (!TIERS.includes(raw.tier)) violations.push(`${label}.tier must be one of ${TIERS.join('|')}`)
    if (!ORIGINS.includes(raw.origin)) violations.push(`${label}.origin must be one of ${ORIGINS.join('|')}`)
    if (!TRUSTS.includes(raw.trust)) violations.push(`${label}.trust must be one of ${TRUSTS.join('|')}`)
    if (raw.origin === 'official' && raw.trust !== 'official') {
      violations.push(`${label}: official origin requires official trust`)
    }
    if (raw.origin !== 'official' && raw.trust === 'official') {
      violations.push(`${label}: official trust requires official origin`)
    }
    if (!validateSpec(raw.installSpec)) {
      violations.push(`${label}.installSpec must be an npm name or github:owner/repo[#path:/...]`)
    }
    if (raw.origin === 'official') {
      if (!OFFICIAL_EXPERIMENTAL_SPEC.test(raw.installSpec ?? '')) {
        violations.push(`${label}: official entries must install via github:deepseek-ai/deepseek-harness#path:/packages/experimental/<name>`)
      }
    } else if (OFFICIAL_EXPERIMENTAL_SPEC.test(raw.installSpec ?? '')) {
      violations.push(`${label}: deepseek-harness experimental spec is reserved for official entries`)
    }
    if (!isText(raw.summary)) violations.push(`${label}.summary must be non-empty`)
    if (!isText(raw.ecomReason)) violations.push(`${label}.ecomReason must be non-empty`)
    if (!CATEGORIES.includes(raw.category)) violations.push(`${label}.category must be one of ${CATEGORIES.join('|')}`)
    if (raw.peerRange !== null && typeof raw.peerRange !== 'string') {
      violations.push(`${label}.peerRange must be a range string or null`)
    }
    if (!PEER_STATUSES.includes(raw.peerOk)) violations.push(`${label}.peerOk must be one of ${PEER_STATUSES.join('|')}`)
    if ((raw.peerOk === 'incompatible' || raw.peerOk === 'unknown') && !isText(raw.peerNote)) {
      violations.push(`${label}.peerNote must name the reason when peerOk is ${raw.peerOk}`)
    }
    if (!Array.isArray(raw.credentials) || raw.credentials.some((c) => !isText(c))) {
      violations.push(`${label}.credentials must be an array of text (empty array allowed)`)
    }
    if (!isText(raw.permissions)) violations.push(`${label}.permissions must be non-empty`)
    if (raw.homepage !== undefined && raw.homepage !== null && !HTTPS_URL.test(raw.homepage)) {
      violations.push(`${label}.homepage must be an https URL when present`)
    }
    if (raw.tier === 'preinstalled') preinstalled += 1
    if (raw.tier === 'recommended') recommended += 1
  }
  if (preinstalled < 1) violations.push('registry must carry at least 1 preinstalled entry')
  if (recommended < 1) violations.push('registry must carry at least 1 recommended entry')
  return violations
}

function readAsset(root, path, maximumBytes) {
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    if (lstatSync(current).isSymbolicLink()) throw new Error(`Symlink in plugin-market asset: ${path}`)
  }
  const stat = lstatSync(current)
  if (!stat.isFile() || stat.size === 0 || stat.size > maximumBytes) throw new Error(`Invalid plugin-market asset: ${path}`)
  return readFileSync(current)
}

function rendererModule(registry) {
  const rows = registry.entries.map((entry) => `    ${JSON.stringify(entry)},`).join('\n')
  return `// Generated by scripts/plugin-market/build-plugin-market-registry.mjs --write. Do not edit.
// Catalogue content only; install actions are intentionally not wired (ADR-0477).
export type PluginMarketTier = 'preinstalled' | 'recommended'
export type PluginMarketOrigin = 'official' | 'community'
export type PluginMarketTrust = 'official' | 'verified' | 'unverified'
export type PluginPeerStatus = 'ok' | 'incompatible' | 'unknown'

export interface PluginMarketEntry {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly tier: PluginMarketTier
  readonly origin: PluginMarketOrigin
  readonly trust: PluginMarketTrust
  readonly installSpec: string
  readonly summary: string
  readonly ecomReason: string
  readonly category: string
  readonly peerRange: string | null
  readonly peerOk: PluginPeerStatus
  readonly peerNote: string | null
  readonly credentials: readonly string[]
  readonly permissions: string
  readonly homepage?: string | null
}

export interface PluginMarketCatalogSource {
  readonly id: string
  readonly indexUrl: string
  readonly license: string
  readonly format: number
  readonly note: string
}

export const PLUGIN_MARKET_CATALOG_SOURCE: PluginMarketCatalogSource = ${JSON.stringify(registry.catalogSource, null, 2).split('\n').join('\n')}

export const PLUGIN_MARKET_REGISTRY: readonly PluginMarketEntry[] = [
${rows}
]
`
}

export function loadPluginMarketRegistry(assetsRoot = defaultAssetsRoot) {
  const rootStat = lstatSync(assetsRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Invalid plugin-market assets root')
  const registry = JSON.parse(readAsset(assetsRoot, 'plugin-market-registry.json', 256 * 1024).toString('utf8'))
  const violations = validatePluginMarketRegistry(registry)
  if (violations.length > 0) throw new Error(`Invalid plugin-market registry: ${violations.join('; ')}`)
  return { registry, moduleSource: rendererModule(registry) }
}

export function assertPluginMarketProjectionCurrent(assetsRoot = defaultAssetsRoot, projection = defaultProjection) {
  const { registry, moduleSource } = loadPluginMarketRegistry(assetsRoot)
  if (readFileSync(projection, 'utf8') !== moduleSource) {
    throw new Error('Plugin-market projection is stale; run node scripts/plugin-market/build-plugin-market-registry.mjs --write')
  }
  return registry
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...extra] = process.argv.slice(2)
  if (!['--write', '--check'].includes(mode) || extra.length > 0) {
    throw new Error('Usage: node scripts/plugin-market/build-plugin-market-registry.mjs --write|--check')
  }
  if (mode === '--write') {
    const { moduleSource } = loadPluginMarketRegistry()
    writeFileSync(defaultProjection, moduleSource)
  } else {
    assertPluginMarketProjectionCurrent()
  }
  console.log(`Plugin-market ${mode.slice(2)}: projection at ${relative(repoRoot, dirname(defaultProjection))}`)
}
