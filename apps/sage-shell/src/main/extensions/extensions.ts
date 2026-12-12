/** P04 wave (2026-10-21): the local extensions store read.
 *
 * Wave 1 reads exactly one home — the instance-local patch layer
 * `<Sage root>/cordis.local.patch.yml` (ADR-0162 D3). The materialized generation's own
 * `cordis.patch.yml` is seed-copied and receipt-sealed: one written byte drifts its per-file
 * hashes, so user declarations can never live there. The three other categories
 * (skills / connectors / agents) have no home yet and answer their own named unavailable —
 * never a fabricated empty. This module never creates files or directories.
 *
 * Semantics (empty is a fact, unavailable must be a fact):
 * - layer missing / comments-only / `[]` -> read with zero items;
 * - content that parses into the documented declaration shape (ADR-0162 D4: `{id, …}` entries,
 *   optionally `insert:`-wrapped) -> read with those items;
 * - anything else fails closed under a code that names the exact shape it did not understand.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

import type { ExtensionEntry, ExtensionsCategoryState, ExtensionsStoreStatus } from '../../appservice/contracts.js'

import { LOCAL_PATCH_FILE, type SagePaths } from '../../profile/paths.js'
import { isRecord } from '../../base/record.js'
import { validateExtensionPointDeclarations } from './plugin-extension-points.js'

const CATEGORY_EMPTY: ExtensionsCategoryState = { state: 'read', items: [] }
const PLUGINS_EMPTY: ExtensionsCategoryState = { state: 'read', items: [] }

/** PM01 (ADR-0531): System capability & MCP rows that share `cordis.local.patch.yml` with
 *  user plugins must never leak into the user-installed plugins list or be overwritten by it. */
const RESERVED_SYSTEM_PATCH_IDS = new Set([
  'sandbox-policy',
  'tool-agent-team',
  'session-query-sqlite',
  'worktree',
  'tool-worktree',
])

export function isReservedSystemPatchId(id: string): boolean {
  return id.startsWith('mcp-client-') || RESERVED_SYSTEM_PATCH_IDS.has(id)
}

/** Extract the declared plugins of one patch element: a bare `{id, …}` entry, or the
 *  `insert:`-wrapped list ADR-0162 D4 requires (a wrapper-less entry is treated as an override
 *  by the host and silently dropped, so the declared shape is exactly these two). Returns
 *  undefined when the element does not carry readable declarations at all. */
type DeclaredEntries =
  | { readonly kind: 'read'; readonly items: readonly ExtensionEntry[] }
  | { readonly kind: 'unavailable'; readonly code: string }

/** Declared capability arrays are bounded string lists; a malformed list fails the layer closed. */
function declaredList(value: unknown): readonly string[] | undefined | 'invalid' {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 32) return 'invalid'
  if (value.some((item) => typeof item !== 'string' || item.trim() === '' || item.length > 120)) return 'invalid'
  return value
}

function declaredEntries(element: unknown): DeclaredEntries | undefined {
  if (!isRecord(element)) return undefined
  const candidates = Object.hasOwn(element, 'insert') ? element.insert : [element]
  if (!Array.isArray(candidates)) return undefined
  const items: ExtensionEntry[] = []
  for (const candidate of candidates) {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || candidate.id === '') return undefined
    // WP10 (T-W2-01): a declaration naming a point outside the five registered seams makes the
    // whole layer untrustworthy — refuse it here, before the item can reach any surface.
    const points = validateExtensionPointDeclarations(candidate.extensionPoints)
    if (!points.ok) return { kind: 'unavailable', code: points.code }
    const declaredSkills = declaredList(candidate.skills)
    const declaredConnectors = declaredList(candidate.connectors)
    const declaredTools = declaredList(candidate.tools)
    if (declaredSkills === 'invalid' || declaredConnectors === 'invalid' || declaredTools === 'invalid') {
      return { kind: 'unavailable', code: 'extensions-plugins-unsupported-shape' }
    }
    items.push({
      id: candidate.id,
      displayName: typeof candidate.name === 'string' && candidate.name !== '' ? candidate.name : candidate.id,
      version: typeof candidate.version === 'string' ? candidate.version : '',
      origin: 'user',
      ...(candidate.extensionPoints === undefined ? {} : { extensionPoints: points.points }),
      ...(declaredSkills === undefined ? {} : { declaredSkills }),
      ...(declaredConnectors === undefined ? {} : { declaredConnectors }),
      ...(declaredTools === undefined ? {} : { declaredTools }),
    })
  }
  return { kind: 'read', items }
}

function readPluginsLayer(root: string): ExtensionsCategoryState {
  const file = join(root, LOCAL_PATCH_FILE)
  if (!existsSync(file)) return PLUGINS_EMPTY
  let content: string
  try {
    const bytes = readFileSync(file)
    content = bytes.toString('utf8')
    if (!Buffer.from(content, 'utf8').equals(bytes)) {
      return { state: 'unavailable', code: 'extensions-plugins-unreadable' }
    }
  } catch {
    return { state: 'unavailable', code: 'extensions-plugins-unreadable' }
  }
  const stripped = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .join('')
  if (stripped === '' || stripped === '[]') return PLUGINS_EMPTY
  let parsed: unknown
  try {
    parsed = JSON.parse(stripped)
  } catch {
    // Main has no YAML parser; the concrete file serialization is the writer's to define. It
    // reads only once its shape is understood — never as a guessed empty and never as fake items.
    return { state: 'unavailable', code: 'extensions-plugins-unparseable' }
  }
  if (!Array.isArray(parsed)) return { state: 'unavailable', code: 'extensions-plugins-unsupported-shape' }
  const items: ExtensionEntry[] = []
  for (const element of parsed) {
    const declared = declaredEntries(element)
    if (declared === undefined) return { state: 'unavailable', code: 'extensions-plugins-unsupported-shape' }
    if (declared.kind === 'unavailable') return { state: 'unavailable', code: declared.code }
    for (const entry of declared.items) {
      if (!isReservedSystemPatchId(entry.id)) items.push(entry)
    }
  }
  return { state: 'read', items }
}

const CATEGORY_DATA_FILE = {
  skills: DATA_FILES.extensionsSkills,
  connectors: DATA_FILES.extensionsConnectors,
  agents: DATA_FILES.extensionsAgents,
} as const

function readOptionalCategoryLayer(root: string, category: 'skills' | 'connectors' | 'agents'): ExtensionsCategoryState {
  const file = join(root, CATEGORY_DATA_FILE[category])
  if (!existsSync(file)) return CATEGORY_EMPTY
  try {
    const bytes = readFileSync(file)
    const content = bytes.toString('utf8')
    if (!Buffer.from(content, 'utf8').equals(bytes)) {
      return { state: 'unavailable', code: `extensions-${category}-unreadable` }
    }
    const parsed: unknown = JSON.parse(content)
    if (!Array.isArray(parsed)) return { state: 'unavailable', code: `extensions-${category}-unsupported-shape` }
    const items: ExtensionEntry[] = []
    for (const element of parsed) {
      const declared = declaredEntries(element)
      if (declared === undefined) return { state: 'unavailable', code: `extensions-${category}-unsupported-shape` }
      if (declared.kind === 'unavailable') return { state: 'unavailable', code: declared.code }
      items.push(...declared.items)
    }
    return { state: 'read', items }
  } catch {
    return { state: 'unavailable', code: `extensions-${category}-unparseable` }
  }
}

export function readExtensionsUserLayer(paths: SagePaths): ExtensionsStoreStatus {
  return {
    capturedAt: new Date().toISOString(),
    entries: {
      plugins: readPluginsLayer(paths.root),
      skills: readOptionalCategoryLayer(paths.root, 'skills'),
      connectors: readOptionalCategoryLayer(paths.root, 'connectors'),
      agents: readOptionalCategoryLayer(paths.root, 'agents'),
    },
  }
}

export function writeExtensionsCategoryLayer(
  paths: SagePaths,
  category: 'plugins' | 'skills' | 'connectors' | 'agents',
  items: readonly { readonly id: string; readonly name?: string; readonly version?: string }[],
): boolean {
  if (items.length === 0 || items.some((item) => typeof item.id !== 'string' || item.id.trim() === '' || item.id.trim().length > 128)) {
    return false
  }
  if (category === 'plugins' && items.some((item) => isReservedSystemPatchId(item.id.trim()))) {
    return false
  }
  const target = category === 'plugins'
    ? join(paths.root, LOCAL_PATCH_FILE)
    : join(paths.root, CATEGORY_DATA_FILE[category])
  try {
    const incomingIds = new Set(items.map((item) => item.id.trim()))
    let preserved: unknown[] = []
    if (existsSync(target)) {
      const raw = readFileSync(target, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('#'))
        .join('')
      if (raw !== '' && raw !== '[]') {
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) return false
        preserved = parsed.filter((el) => {
          const dec = declaredEntries(el)
          return dec === undefined || dec.kind === 'unavailable' || !dec.items.some((d) => incomingIds.has(d.id))
        })
      }
    }
    const payload = [
      ...preserved,
      ...items.map((item) => ({
        insert: [{
          id: item.id.trim(),
          ...(item.name !== undefined && item.name.trim() !== '' ? { name: item.name.trim() } : {}),
          ...(item.version !== undefined ? { version: item.version } : {}),
        }],
      })),
    ]
    return writeAtomicJson0600(target, payload).ok
  } catch {
    return false
  }
}

export function removeExtensionsCategoryEntry(
  paths: SagePaths,
  category: 'skills' | 'connectors' | 'agents',
  id: string,
): boolean {
  const trimmed = id.trim()
  if (trimmed === '' || trimmed.length > 128) return false
  const target = join(paths.root, CATEGORY_DATA_FILE[category])
  if (!existsSync(target)) return true
  try {
    const raw = readFileSync(target, 'utf8').trim()
    if (raw === '' || raw === '[]') return true
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return false
    const remaining = parsed.filter((el) => {
      const dec = declaredEntries(el)
      return dec === undefined || dec.kind === 'unavailable' || !dec.items.some((d) => d.id === trimmed)
    })
    return writeAtomicJson0600(target, remaining).ok
  } catch {
    return false
  }
}
