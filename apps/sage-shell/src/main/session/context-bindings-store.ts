/**
 * MKB-08 (ADR-0588 D5): Durable per-matter active expert preset & knowledge-base selections
 * (`sessions/context-bindings.json`, 0600). Keeps `sessions/bindings.json` untouched as the
 * strict matterRef -> sessionId table while surviving restarts and multi-turn plain prompts.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const SESSION_CONTEXT_BINDINGS_SCHEMA = 'sage.session.context-bindings.v1'
const MAX_MATTERS = 256
const MAX_SELECTED_BASES = 4
const MAX_EXCLUDED_BASES = 16
const MAX_MATTER_CHARS = 256
const MAX_PRESET_CHARS = 64
const SAFE_BASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

export interface SessionContextBindingEntry {
  readonly activePresetId: string | null
  readonly selectedBaseIds: readonly string[]
  readonly excludedBaseIds: readonly string[]
  readonly updatedAt: string
}

export type SessionContextBindingsRead =
  | { readonly state: 'read'; readonly bindings: Readonly<Record<string, SessionContextBindingEntry>> }
  | { readonly state: 'unavailable'; readonly code: 'session-context-bindings-unreadable' }

export type SessionContextBindingWriteOutcome =
  | { readonly state: 'saved'; readonly entry: SessionContextBindingEntry }
  | { readonly state: 'refused'; readonly code: string }

export interface SessionContextBindingsStore {
  readonly readAll: () => SessionContextBindingsRead
  readonly get: (matterRef: string) => SessionContextBindingEntry | null
  readonly setActivePreset: (matterRef: string, activePresetId: string | null) => SessionContextBindingWriteOutcome
  readonly backfillActivePreset: (matterRef: string, activePresetId: string) => SessionContextBindingWriteOutcome
  readonly selectKnowledgeBase: (matterRef: string, baseId: string) => SessionContextBindingWriteOutcome
  readonly deselectKnowledgeBase: (
    matterRef: string,
    baseId: string,
    options?: { readonly excludeDefault?: boolean },
  ) => SessionContextBindingWriteOutcome
  readonly clearKnowledgeBases: (matterRef: string) => SessionContextBindingWriteOutcome
  /** T-W2-05: one atomic replacement of the selected/excluded KB lists for a send intent. */
  readonly replaceKnowledgeBases: (
    matterRef: string,
    selectedBaseIds: readonly string[],
    excludedBaseIds: readonly string[],
  ) => SessionContextBindingWriteOutcome
}

export function sessionContextBindingsPath(root: string): string {
  return join(root, DATA_FILES.sessionsContextBindings)
}

function validMatterRef(matterRef: string): string | null {
  const clean = matterRef.trim()
  if (clean === '' || clean.length > MAX_MATTER_CHARS || clean.includes('\0')) return null
  return clean
}

function validBaseId(baseId: string): string | null {
  const clean = baseId.trim()
  return SAFE_BASE_ID.test(clean) ? clean : null
}

function validPresetId(presetId: unknown): string | null | undefined {
  if (presetId === null) return null
  if (typeof presetId !== 'string') return undefined
  const clean = presetId.trim()
  if (clean === '' || clean.length > MAX_PRESET_CHARS || clean.includes('\0')) return undefined
  return clean
}

function parseBaseIdList(value: unknown, limit: number): readonly string[] | null {
  if (!Array.isArray(value)) return null
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') return null
    const id = validBaseId(item)
    if (id === null) return null
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out.slice(0, limit)
}

function parseEntry(value: unknown): SessionContextBindingEntry | null {
  if (!isRecord(value)) return null
  const activePresetId = validPresetId(value.activePresetId)
  if (activePresetId === undefined) return null
  const selectedBaseIds = parseBaseIdList(value.selectedBaseIds, MAX_SELECTED_BASES)
  const excludedBaseIds = parseBaseIdList(value.excludedBaseIds, MAX_EXCLUDED_BASES)
  if (selectedBaseIds === null || excludedBaseIds === null) return null
  if (typeof value.updatedAt !== 'string' || Number.isNaN(Date.parse(value.updatedAt))) return null
  return {
    activePresetId,
    selectedBaseIds,
    excludedBaseIds,
    updatedAt: value.updatedAt,
  }
}

export function readSessionContextBindings(root: string): SessionContextBindingsRead {
  const file = sessionContextBindingsPath(root)
  let stat
  try {
    stat = lstatSync(file)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'read', bindings: {} }
      : { state: 'unavailable', code: 'session-context-bindings-unreadable' }
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
  }
  try {
    const fd = openSync(file, O_RDONLY | O_NOFOLLOW)
    let raw = ''
    try {
      const bytes = readFileSync(fd)
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) {
        return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
      }
      raw = decoded
    } finally {
      closeSync(fd)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== SESSION_CONTEXT_BINDINGS_SCHEMA || !isRecord(parsed.matters)) {
      return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
    }
    const bindings: Record<string, SessionContextBindingEntry> = {}
    for (const [rawKey, rawEntry] of Object.entries(parsed.matters)) {
      const key = validMatterRef(rawKey)
      if (key === null) return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
      const entry = parseEntry(rawEntry)
      if (entry === null) return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
      bindings[key] = entry
    }
    return { state: 'read', bindings }
  } catch {
    return { state: 'unavailable', code: 'session-context-bindings-unreadable' }
  }
}

export function getSessionContextBinding(root: string, matterRef: string): SessionContextBindingEntry | null {
  const key = validMatterRef(matterRef)
  if (key === null) return null
  const loaded = readSessionContextBindings(root)
  if (loaded.state !== 'read') return null
  return loaded.bindings[key] ?? null
}

function evictOldestMatters(
  matters: Readonly<Record<string, SessionContextBindingEntry>>,
): Record<string, SessionContextBindingEntry> {
  const pairs = Object.entries(matters)
  if (pairs.length <= MAX_MATTERS) return { ...matters }
  pairs.sort((a, b) => a[1].updatedAt.localeCompare(b[1].updatedAt, 'en'))
  return Object.fromEntries(pairs.slice(-MAX_MATTERS))
}

function emptyEntry(now: string): SessionContextBindingEntry {
  return { activePresetId: null, selectedBaseIds: [], excludedBaseIds: [], updatedAt: now }
}

function updateMatterEntry(
  root: string,
  matterRef: string,
  now: () => string,
  mutate: (current: SessionContextBindingEntry, stamp: string) =>
    | { readonly kind: 'save'; readonly entry: SessionContextBindingEntry; readonly write?: boolean }
    | { readonly kind: 'refuse'; readonly code: string },
): SessionContextBindingWriteOutcome {
  const key = validMatterRef(matterRef)
  if (key === null) return { state: 'refused', code: 'session-context-matter-invalid' }
  const loaded = readSessionContextBindings(root)
  if (loaded.state !== 'read') return { state: 'refused', code: 'persistence-unavailable' }
  const stamp = now()
  const current = loaded.bindings[key] ?? emptyEntry(stamp)
  const decision = mutate(current, stamp)
  if (decision.kind === 'refuse') return { state: 'refused', code: decision.code }
  if (decision.write === false) return { state: 'saved', entry: decision.entry }
  const nextMatters = evictOldestMatters({ ...loaded.bindings, [key]: decision.entry })
  const res = writeAtomicJson0600(sessionContextBindingsPath(root), {
    schemaVersion: SESSION_CONTEXT_BINDINGS_SCHEMA,
    updatedAt: stamp,
    matters: nextMatters,
  })
  return res.ok ? { state: 'saved', entry: decision.entry } : { state: 'refused', code: 'persistence-unavailable' }
}

export function setSessionActivePreset(
  root: string,
  matterRef: string,
  activePresetId: string | null,
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  const cleanPreset = validPresetId(activePresetId)
  if (cleanPreset === undefined) return { state: 'refused', code: 'session-preset-invalid' }
  return updateMatterEntry(root, matterRef, now, (current, stamp) => {
    if (current.activePresetId === cleanPreset && current.updatedAt !== '') {
      const next: SessionContextBindingEntry = { ...current, activePresetId: cleanPreset, updatedAt: stamp }
      return { kind: 'save', entry: next, write: loadedHasPreset(current, cleanPreset) }
    }
    return {
      kind: 'save',
      entry: { ...current, activePresetId: cleanPreset, updatedAt: stamp },
    }
  })
}

function loadedHasPreset(current: SessionContextBindingEntry, cleanPreset: string | null): boolean {
  return current.activePresetId !== cleanPreset
}

export function backfillSessionActivePreset(
  root: string,
  matterRef: string,
  activePresetId: string,
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  const cleanPreset = validPresetId(activePresetId)
  if (cleanPreset === undefined || cleanPreset === null) {
    return { state: 'refused', code: 'session-preset-invalid' }
  }
  return updateMatterEntry(root, matterRef, now, (current, stamp) => {
    if (current.activePresetId !== null && current.activePresetId !== '') {
      return { kind: 'save', entry: current, write: false }
    }
    return { kind: 'save', entry: { ...current, activePresetId: cleanPreset, updatedAt: stamp } }
  })
}

export function selectSessionKnowledgeBase(
  root: string,
  matterRef: string,
  baseId: string,
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  const cleanBaseId = validBaseId(baseId)
  if (cleanBaseId === null) return { state: 'refused', code: 'selection-ref-invalid' }
  return updateMatterEntry(root, matterRef, now, (current, stamp) => {
    const alreadySelected = current.selectedBaseIds.includes(cleanBaseId)
    if (!alreadySelected && current.selectedBaseIds.length >= MAX_SELECTED_BASES) {
      return { kind: 'refuse', code: 'selection-limit-reached' }
    }
    const nextSelected = alreadySelected ? current.selectedBaseIds : [...current.selectedBaseIds, cleanBaseId]
    const nextExcluded = current.excludedBaseIds.filter((id) => id !== cleanBaseId)
    return {
      kind: 'save',
      entry: { ...current, selectedBaseIds: nextSelected, excludedBaseIds: nextExcluded, updatedAt: stamp },
    }
  })
}

export function deselectSessionKnowledgeBase(
  root: string,
  matterRef: string,
  baseId: string,
  options?: { readonly excludeDefault?: boolean },
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  const cleanBaseId = validBaseId(baseId)
  if (cleanBaseId === null) return { state: 'refused', code: 'selection-ref-invalid' }
  return updateMatterEntry(root, matterRef, now, (current, stamp) => {
    const wasSelected = current.selectedBaseIds.includes(cleanBaseId)
    const nextSelected = current.selectedBaseIds.filter((id) => id !== cleanBaseId)
    const shouldExclude = options?.excludeDefault === true || !wasSelected
    const nextExcluded = shouldExclude && !current.excludedBaseIds.includes(cleanBaseId)
      ? [...current.excludedBaseIds, cleanBaseId].slice(-MAX_EXCLUDED_BASES)
      : current.excludedBaseIds
    return {
      kind: 'save',
      entry: { ...current, selectedBaseIds: nextSelected, excludedBaseIds: nextExcluded, updatedAt: stamp },
    }
  })
}

export function clearSessionKnowledgeBases(
  root: string,
  matterRef: string,
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  return updateMatterEntry(root, matterRef, now, (current, stamp) => ({
    kind: 'save',
    entry: { ...current, selectedBaseIds: [], excludedBaseIds: [], updatedAt: stamp },
  }))
}

/**
 * T-W2-05: replace both lists in ONE write. A send intent is applied through this function so a
 * first message cannot observe a half-applied selection; either the whole set lands or the send
 * is refused before dispatch.
 */
export function replaceSessionKnowledgeBases(
  root: string,
  matterRef: string,
  selectedBaseIds: readonly string[],
  excludedBaseIds: readonly string[],
  now: () => string = () => new Date().toISOString(),
): SessionContextBindingWriteOutcome {
  const selected = parseBaseIdList(selectedBaseIds, MAX_SELECTED_BASES)
  const excluded = parseBaseIdList(excludedBaseIds, MAX_EXCLUDED_BASES)
  if (selected === null || excluded === null) return { state: 'refused', code: 'selection-ref-invalid' }
  if (selectedBaseIds.length > MAX_SELECTED_BASES) return { state: 'refused', code: 'selection-limit-reached' }
  return updateMatterEntry(root, matterRef, now, (current, stamp) => ({
    kind: 'save',
    entry: { ...current, selectedBaseIds: selected, excludedBaseIds: excluded, updatedAt: stamp },
  }))
}

export function createSessionContextBindingsStore(deps: {
  readonly root: string
  readonly now?: () => string
}): SessionContextBindingsStore {
  const now = deps.now ?? (() => new Date().toISOString())
  return {
    readAll: () => readSessionContextBindings(deps.root),
    get: (matterRef) => getSessionContextBinding(deps.root, matterRef),
    setActivePreset: (matterRef, activePresetId) => setSessionActivePreset(deps.root, matterRef, activePresetId, now),
    backfillActivePreset: (matterRef, activePresetId) => backfillSessionActivePreset(deps.root, matterRef, activePresetId, now),
    selectKnowledgeBase: (matterRef, baseId) => selectSessionKnowledgeBase(deps.root, matterRef, baseId, now),
    deselectKnowledgeBase: (matterRef, baseId, options) => deselectSessionKnowledgeBase(deps.root, matterRef, baseId, options, now),
    clearKnowledgeBases: (matterRef) => clearSessionKnowledgeBases(deps.root, matterRef, now),
    replaceKnowledgeBases: (matterRef, selectedBaseIds, excludedBaseIds) => replaceSessionKnowledgeBases(deps.root, matterRef, selectedBaseIds, excludedBaseIds, now),
  }
}
