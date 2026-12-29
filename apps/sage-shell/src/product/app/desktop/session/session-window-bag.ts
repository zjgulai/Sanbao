import { SAGE_SETTINGS_PATH } from '../../../contracts.js'
import {
  consumeLocalDraftTextsForRecovery,
  MAX_LOCAL_DRAFT_CHARS,
  readSessionWindowBag,
  resetLocalDraftStoreForTest,
  writeAllLocalDrafts,
  writeSessionWindowBag,
} from './local-draft-store.js'

export { readSessionWindowBag, writeSessionWindowBag }

let observedSessionToggles: Record<string, boolean> = {}
let authoritativeGeneralToggles: Record<string, boolean> = {}
let shortcutSessionCustom: Record<string, string> = {}

const GENERAL_KEY_TO_LABEL: Readonly<Record<string, string>> = {
  qaAutoSkip: '问答面板静默跳过',
  promptSuggestions: '提示建议',
  keepReadingAnchor: '新消息保持在阅读起点',
  showToolCallCount: '显示工具调用次数',
  expandToolCalls: '默认展开工具调用',
  foldReplyProcess: '折叠回复过程',
  notifyPermissionRequest: '权限请求通知',
  notifyWaitingAnswer: '等待回答通知',
  showMenuBarIcon: '显示菜单栏图标',
}

export function hydrateSessionWindowBagFromGeneral(general: object): void {
  for (const [key, val] of Object.entries(general as Record<string, unknown>)) {
    const label = GENERAL_KEY_TO_LABEL[key]
    if (label !== undefined && typeof val === 'boolean') {
      authoritativeGeneralToggles[label] = val
    }
  }
}

function syncFromWindowName(): void {
  const parsed = readSessionWindowBag() as { observed?: Record<string, boolean>; shortcuts?: Record<string, string> }
  if (parsed.observed && typeof parsed.observed === 'object') observedSessionToggles = { ...parsed.observed, ...observedSessionToggles }
  if (parsed.shortcuts && typeof parsed.shortcuts === 'object') shortcutSessionCustom = { ...parsed.shortcuts, ...shortcutSessionCustom }
}

function flushToWindowName(): void {
  writeSessionWindowBag({ observed: observedSessionToggles, shortcuts: shortcutSessionCustom })
}

export function readPreferredSendShortcut(): 'Enter' | '⌘ Enter' {
  syncFromWindowName()
  const preferred = shortcutSessionCustom['发送任务'] ?? shortcutSessionCustom['发送消息']
  return preferred === '⌘ Enter' ? '⌘ Enter' : 'Enter'
}

export const GENERAL_TOGGLE_DEFAULTS: Readonly<Record<string, boolean>> = {
  '提示建议': true,
  '新消息保持在阅读起点': false,
  '显示工具调用次数': false,
  '默认展开工具调用': false,
  '折叠回复过程': true,
}

export function generalToggleValue(label: string): boolean | null {
  if (!Object.prototype.hasOwnProperty.call(GENERAL_TOGGLE_DEFAULTS, label)) return null
  syncFromWindowName()
  for (const [key, val] of Object.entries(observedSessionToggles)) {
    if (key.startsWith('常规:') && key.endsWith(`:${label}`)) return val
  }
  if (typeof authoritativeGeneralToggles[label] === 'boolean') {
    return authoritativeGeneralToggles[label]!
  }
  return GENERAL_TOGGLE_DEFAULTS[label]!
}

export function readGeneralToggle(label: string, defaultValue = true): boolean {
  syncFromWindowName()
  for (const [key, val] of Object.entries(observedSessionToggles)) {
    if (key.startsWith('常规:') && key.endsWith(`:${label}`)) return val
  }
  if (typeof authoritativeGeneralToggles[label] === 'boolean') {
    return authoritativeGeneralToggles[label]!
  }
  if (Object.prototype.hasOwnProperty.call(GENERAL_TOGGLE_DEFAULTS, label) && arguments.length < 2) {
    return GENERAL_TOGGLE_DEFAULTS[label]!
  }
  return defaultValue
}

export function readLocalJsonMap<T>(kind: 'observed' | 'shortcuts'): Record<string, T> {
  syncFromWindowName()
  return (kind === 'observed' ? { ...observedSessionToggles } : { ...shortcutSessionCustom }) as Record<string, T>
}

export function writeLocalJsonMap<T>(kind: 'observed' | 'shortcuts', map: Readonly<Record<string, T>>): void {
  if (kind === 'observed') {
    observedSessionToggles = { ...(map as Readonly<Record<string, boolean>>) }
  } else {
    shortcutSessionCustom = { ...(map as Readonly<Record<string, string>>) }
  }
  flushToWindowName()
}

const DRAFT_RECOVERY_KEY = 'sageDraftRecovery'
const UI_CHROME_RECOVERY_KEY = 'sageUiChromeRecovery'
const QUEUE_SCOPE_RECOVERY_KEY = 'sageQueueScopeRecovery'
const MAX_RECOVERY_DRAFTS = 16
const MAX_RECOVERY_QUEUE_SCOPES = 32
const MAX_QUEUE_SCOPE_CHARS = 400
const MAX_RECOVERY_DRAFT_CHARS = MAX_LOCAL_DRAFT_CHARS
export const MAX_UI_SESSION_DRAFT_ENTRY_BYTES = 900
export const MAX_UI_SESSION_REQUEST_BYTES = 3_400

const utf8Encoder = new TextEncoder()

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength
}

function filterUiSessionDrafts(drafts: Readonly<Record<string, string>>): Record<string, string> {
  const filtered: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(drafts)) {
    if (count >= MAX_RECOVERY_DRAFTS) break
    if (key === '' || key.length > 128 || typeof value !== 'string' || value === '') continue
    if (utf8ByteLength(value) > MAX_UI_SESSION_DRAFT_ENTRY_BYTES) continue
    filtered[key] = value
    count += 1
  }
  return filtered
}

function stripOversizedDraftsForRequest(patch: DurableUiSessionPatch): DurableUiSessionPatch | null {
  const next: {
    draftsByMatter?: Record<string, string>
    commandRecents?: readonly string[]
    sidebarCollapsed?: boolean
    expandedSidebarGroups?: readonly string[]
  } = { ...patch }

  if (patch.draftsByMatter !== undefined) {
    const rawCount = Object.keys(patch.draftsByMatter).length
    const filtered = filterUiSessionDrafts(patch.draftsByMatter)
    if (rawCount > 0 && Object.keys(filtered).length === 0) {
      delete next.draftsByMatter
    } else {
      next.draftsByMatter = filtered
    }
  }

  const encode = () => JSON.stringify({ family: 'uiSession', patch: next })
  if (utf8ByteLength(encode()) > MAX_UI_SESSION_REQUEST_BYTES && next.draftsByMatter !== undefined) {
    const mutable = { ...next.draftsByMatter }
    const keysBySizeDesc = Object.keys(mutable).sort((a, b) => utf8ByteLength(mutable[b]!) - utf8ByteLength(mutable[a]!))
    for (const key of keysBySizeDesc) {
      delete mutable[key]
      if (Object.keys(mutable).length === 0) {
        delete next.draftsByMatter
      } else {
        next.draftsByMatter = mutable
      }
      if (utf8ByteLength(encode()) <= MAX_UI_SESSION_REQUEST_BYTES) break
    }
  }

  return Object.keys(next).length === 0 ? null : next
}

export interface PersistedUiChromeState {
  readonly sidebarCollapsed?: boolean
  readonly rightRailClosed?: boolean
  readonly expandedSidebarGroups?: readonly string[]
}

export interface DurableUiSessionPatch {
  readonly draftsByMatter?: Readonly<Record<string, string>>
  readonly commandRecents?: readonly string[]
  readonly sidebarCollapsed?: boolean
  readonly expandedSidebarGroups?: readonly string[]
}

let bootDraftConsumed = false
const bootChromeConsumed = new Set<string>()
let pendingUiSessionPatch: Record<string, unknown> = {}
let uiSessionFlushTimer: ReturnType<typeof setTimeout> | null = null

function readBootUiSessionFromDom(): DurableUiSessionPatch | null {
  try {
    if (typeof document === 'undefined') return null
    const raw = document.documentElement?.getAttribute('data-sage-ui-session')
    if (raw === null || raw === undefined || raw === '') return null
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as DurableUiSessionPatch
      : null
  } catch {
    return null
  }
}

export function resetBootUiSessionConsumedForTest(): void {
  bootDraftConsumed = false
  bootChromeConsumed.clear()
  if (uiSessionFlushTimer !== null) {
    clearTimeout(uiSessionFlushTimer)
    uiSessionFlushTimer = null
  }
  pendingUiSessionPatch = {}
  resetLocalDraftStoreForTest()
}

export function readBootCommandRecents(): readonly string[] {
  const boot = readBootUiSessionFromDom()
  if (!Array.isArray(boot?.commandRecents)) return []
  return boot.commandRecents.filter((item): item is string => typeof item === 'string' && item !== '' && item.length <= 64).slice(0, 8)
}

function canAutoSyncUiSessionToService(): boolean {
  if (typeof fetch !== 'function' || typeof document === 'undefined') return false
  if (typeof (fetch as { readonly mock?: unknown }).mock === 'object') {
    return document.documentElement?.getAttribute('data-sage-ui-session-sync') === 'true'
  }
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return document.documentElement?.getAttribute('data-sage-ui-session-sync') === 'true'
  }
  return true
}

export async function persistUiSessionPatchNow(
  patch: DurableUiSessionPatch,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const safePatch = stripOversizedDraftsForRequest(patch)
  if (safePatch === null) return false
  try {
    const body = JSON.stringify({ family: 'uiSession', patch: safePatch })
    if (utf8ByteLength(body) > MAX_UI_SESSION_REQUEST_BYTES) return false
    const response = await fetcher(SAGE_SETTINGS_PATH, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body,
    })
    if (!response.ok) return false
    const receipt: unknown = await response.json()
    return receipt !== null && typeof receipt === 'object' && (receipt as { readonly state?: unknown }).state === 'saved'
  } catch {
    return false
  }
}

export function schedulePersistUiSessionPatch(patch: DurableUiSessionPatch): void {
  if (!canAutoSyncUiSessionToService()) return
  pendingUiSessionPatch = { ...pendingUiSessionPatch, ...patch }
  if (uiSessionFlushTimer !== null) clearTimeout(uiSessionFlushTimer)
  uiSessionFlushTimer = setTimeout(() => {
    uiSessionFlushTimer = null
    const snapshot = pendingUiSessionPatch as DurableUiSessionPatch
    pendingUiSessionPatch = {}
    void persistUiSessionPatchNow(snapshot)
  }, 600)
}

export function buildBoundedDraftRecord(drafts: ReadonlyMap<string, string>): Record<string, string> {
  const entries: Record<string, string> = {}
  let count = 0
  for (const [key, text] of drafts.entries()) {
    if (key === '' || key.length > 128 || text === '') continue
    if (count >= MAX_RECOVERY_DRAFTS) break
    entries[key] = text.length > MAX_RECOVERY_DRAFT_CHARS ? text.slice(0, MAX_RECOVERY_DRAFT_CHARS) : text
    count += 1
  }
  return entries
}

/**
 * UX-W3-1 + ADR-0642 (SRG-03) + D95-R3-02 (ADR-0733): persist all drafts locally (up to 65,536 chars
 * via `local-draft-store.ts`) and only sync short entries (`<= 900 B` UTF-8) into `/.sage/settings`.
 */
export function writeDraftRecoveryBag(drafts: ReadonlyMap<string, string>): void {
  writeAllLocalDrafts(drafts)
  writeSessionWindowBag({ [DRAFT_RECOVERY_KEY]: null })
}

export function schedulePersistDraftsToUiSession(drafts: ReadonlyMap<string, string>): void {
  writeAllLocalDrafts(drafts, { persistWindowName: false })
  const bounded = filterUiSessionDrafts(buildBoundedDraftRecord(drafts))
  if (Object.keys(bounded).length === 0 && drafts.size > 0) return
  schedulePersistUiSessionPatch({ draftsByMatter: bounded })
}

export function consumeDraftRecoveryBag(): Record<string, string> {
  const localRestored = consumeLocalDraftTextsForRecovery()
  if (Object.keys(localRestored).length > 0) {
    writeSessionWindowBag({ [DRAFT_RECOVERY_KEY]: null })
    bootDraftConsumed = true
    return localRestored
  }
  const bag = readSessionWindowBag()
  const raw = bag[DRAFT_RECOVERY_KEY]
  if (raw !== null && raw !== undefined && typeof raw === 'object' && !Array.isArray(raw)) {
    const restored: Record<string, string> = {}
    let count = 0
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (count >= MAX_RECOVERY_DRAFTS) break
      if (key !== '' && key.length <= 128 && typeof value === 'string' && value !== '') {
        restored[key] = value.length > MAX_RECOVERY_DRAFT_CHARS ? value.slice(0, MAX_RECOVERY_DRAFT_CHARS) : value
        count += 1
      }
    }
    writeSessionWindowBag({ [DRAFT_RECOVERY_KEY]: null })
    bootDraftConsumed = true
    return restored
  }
  if (!bootDraftConsumed) {
    bootDraftConsumed = true
    const boot = readBootUiSessionFromDom()?.draftsByMatter
    if (boot !== undefined && boot !== null && typeof boot === 'object' && !Array.isArray(boot)) {
      const restored: Record<string, string> = {}
      let count = 0
      for (const [key, value] of Object.entries(boot)) {
        if (count >= MAX_RECOVERY_DRAFTS) break
        if (key !== '' && key.length <= 128 && typeof value === 'string' && value !== '') {
          restored[key] = value.length > MAX_RECOVERY_DRAFT_CHARS ? value.slice(0, MAX_RECOVERY_DRAFT_CHARS) : value
          count += 1
        }
      }
      return restored
    }
  }
  return {}
}

/** T-W6-02: the queue item's frozen knowledge-scope summary must survive a reload. The bag is
 *  the same local `window.name` channel the draft recovery uses; a durable UI-session write is not
 *  needed because a queue item is only meaningful while its session surface is mounted. */
export function writeQueueScopeRecoveryBag(scopes: Readonly<Record<string, string>>): void {
  const entries: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(scopes)) {
    if (key === '' || key.length > 128 || value === '') continue
    if (count >= MAX_RECOVERY_QUEUE_SCOPES) break
    entries[key] = value.length > MAX_QUEUE_SCOPE_CHARS ? value.slice(0, MAX_QUEUE_SCOPE_CHARS) : value
    count += 1
  }
  writeSessionWindowBag({ [QUEUE_SCOPE_RECOVERY_KEY]: count > 0 ? entries : null })
}

export function consumeQueueScopeRecoveryBag(): Record<string, string> {
  const bag = readSessionWindowBag()
  const raw = bag[QUEUE_SCOPE_RECOVERY_KEY]
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const restored: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_RECOVERY_QUEUE_SCOPES) break
    if (key === '' || key.length > 128 || typeof value !== 'string' || value === '') continue
    restored[key] = value.length > MAX_QUEUE_SCOPE_CHARS ? value.slice(0, MAX_QUEUE_SCOPE_CHARS) : value
    count += 1
  }
  return restored
}

export function writeUiChromeRecoveryBag(patch: PersistedUiChromeState): void {
  const prevRaw = readSessionWindowBag()[UI_CHROME_RECOVERY_KEY]
  const prev = prevRaw !== null && typeof prevRaw === 'object' && !Array.isArray(prevRaw)
    ? prevRaw as Record<string, unknown>
    : {}
  const next: Record<string, unknown> = { ...prev }
  if (typeof patch.sidebarCollapsed === 'boolean') next.sidebarCollapsed = patch.sidebarCollapsed
  if (typeof patch.rightRailClosed === 'boolean') next.rightRailClosed = patch.rightRailClosed
  if (Array.isArray(patch.expandedSidebarGroups)) {
    next.expandedSidebarGroups = patch.expandedSidebarGroups.filter((id): id is string => typeof id === 'string' && id !== '').slice(0, 24)
  }
  writeSessionWindowBag({ [UI_CHROME_RECOVERY_KEY]: next })
}

export function consumeUiChromeRecoveryField<K extends keyof PersistedUiChromeState>(key: K): PersistedUiChromeState[K] | undefined {
  const bag = readSessionWindowBag()
  const raw = bag[UI_CHROME_RECOVERY_KEY]
  if (raw !== null && raw !== undefined && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>
    const value = record[key]
    if (value !== undefined) {
      const next = { ...record }
      delete next[key]
      writeSessionWindowBag({ [UI_CHROME_RECOVERY_KEY]: Object.keys(next).length > 0 ? next : null })
      bootChromeConsumed.add(key)
      if (key === 'sidebarCollapsed' || key === 'rightRailClosed') {
        return (typeof value === 'boolean' ? value : undefined) as PersistedUiChromeState[K] | undefined
      }
      if (key === 'expandedSidebarGroups' && Array.isArray(value)) {
        return value.filter((id): id is string => typeof id === 'string' && id !== '').slice(0, 24) as unknown as PersistedUiChromeState[K]
      }
    }
  }
  if (!bootChromeConsumed.has(key)) {
    bootChromeConsumed.add(key)
    const boot = readBootUiSessionFromDom()
    if (boot !== null) {
      if (key === 'sidebarCollapsed' && typeof boot.sidebarCollapsed === 'boolean') {
        return boot.sidebarCollapsed as PersistedUiChromeState[K]
      }
      if (key === 'expandedSidebarGroups' && Array.isArray(boot.expandedSidebarGroups)) {
        return boot.expandedSidebarGroups.filter((id): id is string => typeof id === 'string' && id !== '').slice(0, 24) as unknown as PersistedUiChromeState[K]
      }
    }
  }
  return undefined
}
