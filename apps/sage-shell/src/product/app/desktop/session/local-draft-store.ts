/**
 * D95-R3-02 (ADR-0733): Local per-matter draft & folded-paste store.
 *
 * Three-layer persistence with zero forbidden browser storage globals:
 *   (a) synchronous module Map (up to 65,536 chars per draft / paste chip) for instant SPA switches;
 *   (b) `window.name` under `sageLocalDraftsV2` for same-window reload survival;
 *   (c) best-effort async IndexedDB (`sage-local-drafts-v1`, object store `drafts`) across restarts.
 */

const WINDOW_SETTINGS_PREFIX = 'sage-settings-session:'
export const HOME_DRAFT_KEY = '__home__'
export const LOCAL_DRAFTS_WINDOW_KEY = 'sageLocalDraftsV2'
export const LOCAL_DRAFTS_IDB_NAME = 'sage-local-drafts-v1'
export const LOCAL_DRAFTS_IDB_STORE = 'drafts'
export const MAX_LOCAL_DRAFT_CHARS = 65_536
export const MAX_LOCAL_DRAFT_ENTRIES = 16
export const MAX_LOCAL_PASTE_CHIPS = 16

export interface FoldedPasteItem {
  readonly id: string
  readonly text: string
  readonly expanded: boolean
}

export interface LocalDraftEntry {
  readonly text: string
  readonly pastes: readonly FoldedPasteItem[]
  readonly updatedAt: number
}

interface StoredIdbDraftRecord extends LocalDraftEntry {
  readonly key: string
}

const localDraftsMap = new Map<string, LocalDraftEntry>()
let windowHydrated = false
let idbPromise: Promise<IDBDatabase | null> | null = null

export function readSessionWindowBag(): Record<string, unknown> {
  try {
    if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name !== '') {
      const raw = window.name.startsWith(WINDOW_SETTINGS_PREFIX)
        ? window.name.slice(WINDOW_SETTINGS_PREFIX.length)
        : window.name
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    }
  } catch {}
  return {}
}

export function writeSessionWindowBag(patch: Record<string, unknown>): void {
  try {
    if (typeof window !== 'undefined') {
      const prev = readSessionWindowBag()
      window.name = WINDOW_SETTINGS_PREFIX + JSON.stringify({ ...prev, ...patch })
    }
  } catch {}
}

export function normalizeDraftMatterKey(matterRef?: string | null): string {
  const trimmed = matterRef?.trim() ?? ''
  return trimmed === '' ? HOME_DRAFT_KEY : trimmed.slice(0, 128)
}

function clampText(text: string): string {
  return text.length > MAX_LOCAL_DRAFT_CHARS ? text.slice(0, MAX_LOCAL_DRAFT_CHARS) : text
}

function sanitizePastes(raw: unknown): readonly FoldedPasteItem[] {
  if (!Array.isArray(raw)) return []
  const cleaned: FoldedPasteItem[] = []
  for (const candidate of raw) {
    if (cleaned.length >= MAX_LOCAL_PASTE_CHIPS) break
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    const rec = candidate as Record<string, unknown>
    if (typeof rec.id !== 'string' || rec.id === '' || typeof rec.text !== 'string' || rec.text === '') continue
    cleaned.push({
      id: rec.id.slice(0, 128),
      text: clampText(rec.text),
      expanded: rec.expanded === true,
    })
  }
  return cleaned
}

function sanitizeEntry(raw: unknown): LocalDraftEntry | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const text = typeof rec.text === 'string' ? clampText(rec.text) : ''
  const pastes = sanitizePastes(rec.pastes)
  if (text === '' && pastes.length === 0) return null
  const updatedAt = typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now()
  return { text, pastes, updatedAt }
}

function hydrateFromWindowName(): void {
  if (windowHydrated) return
  windowHydrated = true
  const raw = readSessionWindowBag()[LOCAL_DRAFTS_WINDOW_KEY]
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) return
  let count = 0
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_LOCAL_DRAFT_ENTRIES) break
    if (key === '' || key.length > 128) continue
    if (localDraftsMap.has(key)) { count += 1; continue }
    const entry = sanitizeEntry(value)
    if (entry !== null) {
      localDraftsMap.set(key, entry)
      count += 1
    }
  }
}

function persistMapToWindowName(): void {
  const serialized: Record<string, LocalDraftEntry> = {}
  const entries = [...localDraftsMap.entries()]
    .filter(([, entry]) => entry.text !== '' || entry.pastes.length > 0)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, MAX_LOCAL_DRAFT_ENTRIES)
  for (const [key, entry] of entries) {
    serialized[key] = entry
  }
  writeSessionWindowBag({
    [LOCAL_DRAFTS_WINDOW_KEY]: entries.length > 0 ? serialized : null,
  })
}

function openDraftIndexedDb(): Promise<IDBDatabase | null> {
  if (idbPromise !== null) return idbPromise
  if (typeof globalThis === 'undefined' || typeof globalThis.indexedDB?.open !== 'function') {
    return Promise.resolve(null)
  }
  idbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = globalThis.indexedDB.open(LOCAL_DRAFTS_IDB_NAME, 1)
      request.onupgradeneeded = () => {
        try {
          const db = request.result
          if (!db.objectStoreNames.contains(LOCAL_DRAFTS_IDB_STORE)) {
            db.createObjectStore(LOCAL_DRAFTS_IDB_STORE, { keyPath: 'key' })
          }
        } catch {}
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        idbPromise = null
        resolve(null)
      }
    } catch {
      idbPromise = null
      resolve(null)
    }
  })
  return idbPromise
}

function scheduleIdbPut(key: string, entry: LocalDraftEntry): void {
  void openDraftIndexedDb().then((db) => {
    if (db === null) return
    try {
      const tx = db.transaction(LOCAL_DRAFTS_IDB_STORE, 'readwrite')
      const record: StoredIdbDraftRecord = { key, ...entry }
      tx.objectStore(LOCAL_DRAFTS_IDB_STORE).put(record)
    } catch {}
  })
}

function scheduleIdbDelete(key: string): void {
  void openDraftIndexedDb().then((db) => {
    if (db === null) return
    try {
      const tx = db.transaction(LOCAL_DRAFTS_IDB_STORE, 'readwrite')
      tx.objectStore(LOCAL_DRAFTS_IDB_STORE).delete(key)
    } catch {}
  })
}

function setEntryInternal(key: string, nextText: string, nextPastes: readonly FoldedPasteItem[]): void {
  const text = clampText(nextText)
  const pastes = sanitizePastes(nextPastes)
  if (text === '' && pastes.length === 0) {
    localDraftsMap.delete(key)
    scheduleIdbDelete(key)
    return
  }
  const entry: LocalDraftEntry = { text, pastes, updatedAt: Date.now() }
  localDraftsMap.set(key, entry)
  scheduleIdbPut(key, entry)
}

export function readLocalDraftText(matterRef?: string | null): string {
  hydrateFromWindowName()
  return localDraftsMap.get(normalizeDraftMatterKey(matterRef))?.text ?? ''
}

export function readLocalFoldedPastes(matterRef?: string | null): readonly FoldedPasteItem[] {
  hydrateFromWindowName()
  return localDraftsMap.get(normalizeDraftMatterKey(matterRef))?.pastes ?? []
}

export function writeLocalDraftText(matterRef: string | null | undefined, text: string): void {
  hydrateFromWindowName()
  const key = normalizeDraftMatterKey(matterRef)
  const prevPastes = localDraftsMap.get(key)?.pastes ?? []
  setEntryInternal(key, text, prevPastes)
  persistMapToWindowName()
}

export function writeAllLocalDrafts(
  drafts: ReadonlyMap<string, string>,
  options?: { readonly persistWindowName?: boolean },
): void {
  hydrateFromWindowName()
  const seen = new Set<string>()
  let count = 0
  for (const [rawKey, text] of drafts.entries()) {
    if (rawKey === '' || rawKey.length > 128) continue
    if (count >= MAX_LOCAL_DRAFT_ENTRIES) break
    seen.add(rawKey)
    const prevPastes = localDraftsMap.get(rawKey)?.pastes ?? []
    setEntryInternal(rawKey, text, prevPastes)
    count += 1
  }
  for (const [existingKey, existing] of [...localDraftsMap.entries()]) {
    if (seen.has(existingKey) || existing.text === '') continue
    setEntryInternal(existingKey, '', existing.pastes)
  }
  if (options?.persistWindowName !== false) persistMapToWindowName()
}

export function writeLocalFoldedPastes(
  matterRef: string | null | undefined,
  items: readonly FoldedPasteItem[],
): void {
  hydrateFromWindowName()
  const key = normalizeDraftMatterKey(matterRef)
  const prevText = localDraftsMap.get(key)?.text ?? ''
  setEntryInternal(key, prevText, items)
  persistMapToWindowName()
}

export function clearLocalFoldedPastes(matterRef?: string | null): void {
  writeLocalFoldedPastes(matterRef, [])
}

export function consumeLocalDraftTextsForRecovery(): Record<string, string> {
  const raw = readSessionWindowBag()[LOCAL_DRAFTS_WINDOW_KEY]
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const restored: Record<string, string> = {}
  const remaining: Record<string, LocalDraftEntry> = {}
  let count = 0
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === '' || key.length > 128) continue
    const entry = sanitizeEntry(value)
    if (entry === null) continue
    if (entry.text !== '' && count < MAX_LOCAL_DRAFT_ENTRIES) {
      restored[key] = clampText(entry.text)
      count += 1
    }
    if (entry.pastes.length > 0) {
      const cleaned: LocalDraftEntry = { ...entry, text: '' }
      remaining[key] = cleaned
      localDraftsMap.set(key, cleaned)
    } else {
      localDraftsMap.delete(key)
    }
  }
  writeSessionWindowBag({
    [LOCAL_DRAFTS_WINDOW_KEY]: Object.keys(remaining).length > 0 ? remaining : null,
  })
  return restored
}

export async function hydrateLocalDraftsFromIndexedDb(): Promise<void> {
  hydrateFromWindowName()
  const db = await openDraftIndexedDb()
  if (db === null) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LOCAL_DRAFTS_IDB_STORE, 'readonly')
      const req = tx.objectStore(LOCAL_DRAFTS_IDB_STORE).getAll()
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : []
        let changed = false
        for (const row of rows) {
          if (row === null || typeof row !== 'object') continue
          const rec = row as Record<string, unknown>
          if (typeof rec.key !== 'string' || rec.key === '' || rec.key.length > 128) continue
          const entry = sanitizeEntry(rec)
          if (entry === null) continue
          const existing = localDraftsMap.get(rec.key)
          if (existing === undefined || existing.updatedAt < entry.updatedAt) {
            localDraftsMap.set(rec.key, entry)
            changed = true
          }
        }
        if (changed) persistMapToWindowName()
        resolve()
      }
      req.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export function resetLocalDraftStoreForTest(): void {
  localDraftsMap.clear()
  windowHydrated = false
  idbPromise = null
}
