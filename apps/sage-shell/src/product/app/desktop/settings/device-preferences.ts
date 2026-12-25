import {
  SAGE_DEVICE_PREFERENCES_PATH,
  SAGE_PREFERENCES_PATH } from '../../../contracts.js'
import { resolveEffectiveDensity } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

export interface DevicePreferenceValues {
  readonly theme: 'light' | 'dark' | 'system'
  readonly language: 'zh' | 'en'
  readonly density: 'follow' | 'comfortable' | 'compact'
  readonly fontStyle: 'sans' | 'serif'
  readonly contentWidth: 'standard' | 'wide'
  readonly terminalTheme: 'follow' | 'manual'
  readonly fileIcons: 'product' | 'material'
  readonly iconAppearance: 'system' | 'light' | 'dark'
  /** ADR-0440 / B7-3: the named visual style, mirrored onto `data-sage-style`. */
  readonly style: 'sage' | 'sharp-electric' | 'fashion-editorial' | 'comfortable-legible' | 'minimal-focus' | 'dark'
}

export type DevicePreferenceKey = keyof DevicePreferenceValues
export type DevicePreferencePatch = Partial<DevicePreferenceValues>

import type { DevicePreferencesState } from '../../../../appservice/contracts.js'
import { timeoutSignal } from '../client/client-request.js'
export type { DevicePreferencesState }

export type DevicePreferencesRead =
  | { readonly kind: 'read'; readonly value: DevicePreferencesState }
  | { readonly kind: 'unavailable'; readonly code: 'device-preferences-unavailable' | null }

export interface DevicePreferencesControllerSnapshot {
  readonly read: DevicePreferencesRead
  readonly saving: boolean
  readonly lastSave: 'idle' | 'saved' | 'refused'
}

export interface DevicePreferencesSaveResult {
  readonly outcome: 'saved' | 'refused'
  readonly read: DevicePreferencesRead
}

export interface DevicePreferencesRoot {
  readonly setAttribute: (name: string, value: string) => void
}

export interface DevicePreferencesController {
  readonly snapshot: () => DevicePreferencesControllerSnapshot
  readonly subscribe: (listener: (snapshot: DevicePreferencesControllerSnapshot) => void) => () => void
  readonly refresh: () => Promise<DevicePreferencesRead>
  readonly save: (patch: DevicePreferencePatch) => Promise<DevicePreferencesSaveResult>
}

export const DEVICE_PREFERENCE_KEYS = [
  'theme',
  'language',
  'density',
  'fontStyle',
  'contentWidth',
  'terminalTheme',
  'fileIcons',
  'iconAppearance',
  'style',
] as const satisfies readonly DevicePreferenceKey[]

export const DEVICE_PREFERENCE_OPTIONS = {
  theme: ['light', 'dark', 'system'],
  language: ['zh', 'en'],
  density: ['follow', 'comfortable', 'compact'],
  fontStyle: ['sans', 'serif'],
  contentWidth: ['standard', 'wide'],
  terminalTheme: ['follow', 'manual'],
  fileIcons: ['product', 'material'],
  iconAppearance: ['system', 'light', 'dark'],
  // ADR-0440 / B7-3: the five frames-84..98 styles plus the pinned standard kit.
  style: ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark'] } as const satisfies { readonly [Key in DevicePreferenceKey]: readonly DevicePreferenceValues[Key][] }

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

export function isDevicePreferenceValue<Key extends DevicePreferenceKey>(
  key: Key,
  value: unknown,
): value is DevicePreferenceValues[Key] {
  return typeof value === 'string' && (DEVICE_PREFERENCE_OPTIONS[key] as readonly string[]).includes(value)
}

function parseRequested(value: unknown): DevicePreferenceValues | null {
  if (!isRecord(value) || !hasExactKeys(value, DEVICE_PREFERENCE_KEYS)) return null
  for (const key of DEVICE_PREFERENCE_KEYS) {
    if (!isDevicePreferenceValue(key, value[key])) return null
  }
  return value as unknown as DevicePreferenceValues
}

function isCanonicalIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false
  try {
    return new Date(value).toISOString() === value
  } catch {
    return false
  }
}

/** Parse the closed GET DTO. Extra fields are rejected so an older state envelope cannot be
 *  mistaken for this device-only projection. */
export function classifyDevicePreferences(input: unknown): DevicePreferencesRead {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && input.code === 'device-preferences-unavailable'
    && input.stage === 'local-system'
    && input.retryable === true
    && typeof input.correlation === 'string'
    && input.correlation.length > 0) {
    return { kind: 'unavailable', code: 'device-preferences-unavailable' }
  }
  if (!hasExactKeys(input, ['effectiveTheme', 'requested', 'savedAt'])) {
    return { kind: 'unavailable', code: null }
  }
  const requested = parseRequested(input.requested)
  const savedAt = input.savedAt
  const effectiveTheme = input.effectiveTheme
  if (requested === null
    || (savedAt !== null && !isCanonicalIsoTimestamp(savedAt))
    || (effectiveTheme !== null && effectiveTheme !== 'light' && effectiveTheme !== 'dark')) {
    return { kind: 'unavailable', code: null }
  }
  return { kind: 'read', value: { requested, savedAt, effectiveTheme } }
}

type DevicePreferencesFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export async function readDevicePreferences(
  fetcher: DevicePreferencesFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<DevicePreferencesRead> {
  try {
    const response = await fetcher(SAGE_DEVICE_PREFERENCES_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: createSignal() })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyDevicePreferences(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

export function applyDevicePreferencesToRoot(
  root: DevicePreferencesRoot | null,
  read: DevicePreferencesRead,
): void {
  if (root === null) return
  if (read.kind !== 'read') {
    root.setAttribute('data-sage-theme-requested', 'unknown')
    root.setAttribute('data-sage-theme-effective', 'unknown')
    root.setAttribute('data-sage-density', 'unknown')
    // Default unread/initial style is `fashion-editorial` (时尚 · 编辑) so first paint and
    // preference fallback match the shipped default aesthetic without flashing another palette.
    root.setAttribute('data-sage-style', 'fashion-editorial')
    return
  }
  root.setAttribute('data-sage-theme-requested', read.value.requested.theme)
  root.setAttribute('data-sage-theme-effective', read.value.effectiveTheme ?? 'unknown')
  root.setAttribute('data-sage-density', resolveEffectiveDensity(read.value.requested.density, read.value.requested.style))
  root.setAttribute('data-sage-style', read.value.requested.style)
}

function normalizePatch(patch: DevicePreferencePatch): DevicePreferencePatch | null {
  if (!isRecord(patch)) return null
  const keys = Object.keys(patch)
  if (keys.length === 0 || keys.some(key => !DEVICE_PREFERENCE_KEYS.includes(key as DevicePreferenceKey))) return null
  const normalized: Partial<Record<DevicePreferenceKey, string>> = {}
  for (const key of keys as DevicePreferenceKey[]) {
    const value = patch[key]
    if (!isDevicePreferenceValue(key, value)) return null
    normalized[key] = value
  }
  return normalized as DevicePreferencePatch
}

async function postDevicePreferences(
  patch: DevicePreferencePatch,
  fetcher: DevicePreferencesFetch,
  createSignal: () => AbortSignal,
): Promise<boolean> {
  const normalized = normalizePatch(patch)
  if (normalized === null) return false
  try {
    const response = await fetcher(SAGE_PREFERENCES_PATH, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(normalized),
      signal: createSignal() })
    if (!response.ok) return false
    const receipt: unknown = await response.json()
    return isRecord(receipt) && receipt.state === 'saved'
  } catch {
    return false
  }
}

function defaultRoot(): DevicePreferencesRoot | null {
  return typeof document === 'undefined' ? null : document.documentElement
}

/** One serialized controller for both Settings entries. POST receipts never update the UI: every
 *  save, including a refusal or timeout, finishes with a fresh GET and only that read may project
 *  root theme/density or form values. */
export function createDevicePreferencesController(options: {
  readonly fetcher?: DevicePreferencesFetch
  readonly createSignal?: () => AbortSignal
  readonly root?: DevicePreferencesRoot | null
} = {}): DevicePreferencesController {
  const fetcher = options.fetcher ?? fetch
  const createSignal = options.createSignal ?? timeoutSignal
  const root = options.root === undefined ? defaultRoot() : options.root
  const listeners = new Set<(snapshot: DevicePreferencesControllerSnapshot) => void>()
  let current: DevicePreferencesControllerSnapshot = {
    read: { kind: 'unavailable', code: null },
    saving: false,
    lastSave: 'idle' }
  let tail: Promise<void> = Promise.resolve()
  let saveInFlight: Promise<DevicePreferencesSaveResult> | null = null

  applyDevicePreferencesToRoot(root, current.read)

  const publish = (snapshot: DevicePreferencesControllerSnapshot): void => {
    current = snapshot
    for (const listener of listeners) listener(snapshot)
  }
  const authoritativeRead = async (): Promise<DevicePreferencesRead> => {
    const read = await readDevicePreferences(fetcher, createSignal)
    applyDevicePreferencesToRoot(root, read)
    publish({ ...current, read })
    return read
  }
  const enqueue = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = tail.then(operation, operation)
    tail = result.then(() => undefined, () => undefined)
    return result
  }

  let queuedPatch: DevicePreferencePatch | null = null

  const runSave = (initialPatch: DevicePreferencePatch): Promise<DevicePreferencesSaveResult> => {
    queuedPatch = { ...(queuedPatch ?? {}), ...initialPatch }
    const operation = enqueue(async (): Promise<DevicePreferencesSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      let confirmed = true
      while (queuedPatch !== null) {
        const batch = queuedPatch
        queuedPatch = null
        confirmed = await postDevicePreferences(batch, fetcher, createSignal)
      }
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    })
    saveInFlight = operation
    const clear = (): void => {
      if (saveInFlight === operation) saveInFlight = null
    }
    void operation.then(clear, clear)
    return operation
  }

  return {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh: () => enqueue(authoritativeRead),
    save: (patch) => {
      if (saveInFlight === null) return runSave(patch)
      // BUG-6.1 + coalescing contract: merge overlapping patches into the active single-flight
      // promise so synchronous duplicates coalesce into 1 POST while late mid-flight edits are
      // drained in the loop before settling and never dropped.
      queuedPatch = { ...(queuedPatch ?? {}), ...patch }
      return saveInFlight
    } }
}

/** 原生 select 的中文选项文案——一个家（F-004：侧栏快捷设置曾直接渲染 light/dark/system 原值）。 */
export const DEVICE_PREFERENCE_OPTION_LABELS: Readonly<Record<string, string>> = {
  light: '浅色',
  dark: '深色',
  system: '跟随系统',
  zh: '跟随系统（简体中文）',
  en: 'English',
  comfortable: '舒适',
  compact: '紧凑',
  sans: '无衬线',
  serif: '衬线',
  standard: '标准',
  wide: '宽',
  follow: '跟随应用',
  manual: '手动',
  product: 'Sage',
  material: 'Material' }
