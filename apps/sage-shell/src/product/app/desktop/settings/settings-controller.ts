/** The renderer-side controller for `/.sage/settings`.
 *
 * Same serialized discipline as the device-preferences controller: POST receipts never update
 * the UI — every save, including a refusal or a timeout, finishes with a fresh GET and only
 * that read may publish. ADR-0474 下线了 voice / general 两族的写路径；现存写路径为
 * shortcuts、usage、onboarding 与 notifications 各自的封闭 patch。A14 删除了 voice 族本身。
 */
import {
  parseGeneralSettingsPatch,
  parseNotificationPatch,
  parseOnboardingPatch,
  parseShortcutSettingsPatch,
  parseTokenLimitPatch,
  parseUsageThresholdPatch,
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUsageThresholdValues,
  type GeneralSettingsValues,
  type LocalTokenLimitValues,
  type NotificationSettingsValues,
  type OnboardingSettingsValues,
  type SettingsFamily,
  type ShortcutSettingsValues,
  type UsageThresholdValues } from '../../../../appservice/contracts.js'
import { SAGE_SETTINGS_PATH } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { timeoutSignal } from '../client/client-request.js'

export interface SettingsState {
  readonly general: GeneralSettingsValues
  /** R6: read back so the pane renders saved bindings, never a window-local guess. */
  readonly shortcuts: ShortcutSettingsValues
  /** ADR-0446: the saved alert thresholds. `null` per key means "no alert set". */
  readonly usage: UsageThresholdValues
  /** S002: the first-run guide state — completed flag, step, and profile picks. */
  readonly onboarding: OnboardingSettingsValues
  /** S069: the notification matrix, DND window and dock badge preferences. */
  readonly notifications: NotificationSettingsValues
}

export type SettingsRead =
  | { readonly kind: 'read'; readonly value: SettingsState; readonly savedAt: string | null }
  | { readonly kind: 'unavailable'; readonly code: 'settings-unavailable' | null }

export interface SettingsControllerSnapshot {
  readonly read: SettingsRead
  readonly saving: boolean
  readonly lastSave: 'idle' | 'saved' | 'refused'
}

export interface SettingsSaveResult {
  readonly outcome: 'saved' | 'refused'
  readonly read: SettingsRead
}

export interface SettingsController {
  readonly snapshot: () => SettingsControllerSnapshot
  readonly subscribe: (listener: (snapshot: SettingsControllerSnapshot) => void) => () => void
  readonly refresh: () => Promise<SettingsRead>
  /** CUX-14: closed general-family patch (e.g. `promptSuggestions`). */
  readonly saveGeneral?: (patch: Partial<GeneralSettingsValues>) => Promise<SettingsSaveResult>
  /** R6: same seam. The shortcuts pane only claims device persistence when this exists. */
  readonly saveShortcuts?: (bindings: ShortcutSettingsValues['bindings']) => Promise<SettingsSaveResult>
  /** ADR-0446: same seam. The usage page only claims persistence when this exists. */
  readonly saveUsageThresholds?: (patch: Partial<UsageThresholdValues>) => Promise<SettingsSaveResult>
  /** S002: same seam. The first-run guide only claims persistence when this exists. */
  readonly saveOnboarding?: (patch: Partial<OnboardingSettingsValues>) => Promise<SettingsSaveResult>
  /** S069: same seam. The notification pane only claims persistence when this exists. */
  readonly saveNotifications?: (patch: Partial<NotificationSettingsValues>) => Promise<SettingsSaveResult>
  /** NA-03: same settings POST seam for local device token limits. */
  readonly saveLocalTokenLimits?: (patch: Partial<LocalTokenLimitValues>) => Promise<SettingsSaveResult>
}

type SettingsFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

/** Parse the closed GET DTO. Each family is read through its own shared reader, so a payload
 *  from before a family existed falls back to that family's defaults instead of failing the
 *  whole read. The families record itself must be present. */
export function classifySettingsRead(input: unknown): SettingsRead {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && input.code === 'settings-unavailable'
    && input.stage === 'local-system'
    && input.retryable === true
    && typeof input.correlation === 'string'
    && input.correlation.length > 0) {
    return { kind: 'unavailable', code: 'settings-unavailable' }
  }
  if (!hasExactKeys(input, ['families', 'savedAt', 'state']) || input.state !== 'read') {
    return { kind: 'unavailable', code: null }
  }
  const savedAt = input.savedAt
  if (savedAt !== null && typeof savedAt !== 'string') return { kind: 'unavailable', code: null }
  const families = input.families
  if (!isRecord(families)) return { kind: 'unavailable', code: null }
  return {
    kind: 'read',
    value: {
      general: readGeneralSettingsValues(families.general),
      shortcuts: readShortcutSettingsValues(families.shortcuts),
      usage: readUsageThresholdValues(families.usage),
      onboarding: readOnboardingSettingsValues(families.onboarding),
      notifications: readNotificationSettingsValues(families.notifications) },
    savedAt }
}

export async function readSettings(
  fetcher: SettingsFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<SettingsRead> {
  try {
    const response = await fetcher(SAGE_SETTINGS_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: createSignal() })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifySettingsRead(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

async function postSettingsPatch(
  family: SettingsFamily | 'tokenLimits',
  patch: Partial<GeneralSettingsValues> | Partial<ShortcutSettingsValues> | Partial<UsageThresholdValues> | Partial<OnboardingSettingsValues> | Partial<NotificationSettingsValues> | Partial<LocalTokenLimitValues>,
  fetcher: SettingsFetch,
  createSignal: () => AbortSignal,
): Promise<boolean> {
  try {
    const response = await fetcher(SAGE_SETTINGS_PATH, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ family, patch }),
      signal: createSignal() })
    if (!response.ok) return false
    const receipt: unknown = await response.json()
    return isRecord(receipt) && receipt.state === 'saved'
  } catch {
    return false
  }
}

export function createSettingsController(options: {
  readonly fetcher?: SettingsFetch
  readonly createSignal?: () => AbortSignal
} = {}): SettingsController {
  const fetcher = options.fetcher ?? fetch
  const createSignal = options.createSignal ?? timeoutSignal
  const listeners = new Set<(snapshot: SettingsControllerSnapshot) => void>()
  let current: SettingsControllerSnapshot = {
    read: { kind: 'unavailable', code: null },
    saving: false,
    lastSave: 'idle' }
  let tail: Promise<void> = Promise.resolve()

  const publish = (snapshot: SettingsControllerSnapshot): void => {
    current = snapshot
    for (const listener of listeners) listener(snapshot)
  }
  const authoritativeRead = async (): Promise<SettingsRead> => {
    const read = await readSettings(fetcher, createSignal)
    publish({ ...current, read })
    return read
  }
  const enqueue = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = tail.then(operation, operation)
    tail = result.then(() => undefined, () => undefined)
    return result
  }

  return {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh: () => enqueue(authoritativeRead),
    saveGeneral: (patch) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseGeneralSettingsPatch(patch)
      const confirmed = normalized === undefined
        ? false
        : await postSettingsPatch('general', normalized, fetcher, createSignal)
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }),
    saveShortcuts: (bindings) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseShortcutSettingsPatch({ bindings })
      const confirmed = normalized === undefined
        ? false
        : await postSettingsPatch('shortcuts', normalized, fetcher, createSignal)
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }),
    saveUsageThresholds: (patch) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseUsageThresholdPatch(patch)
      const confirmed = normalized === undefined
        ? false
        : await postSettingsPatch('usage', normalized, fetcher, createSignal)
      // The receipt is not the fact: only a fresh GET may publish, so a refused or timed-out save
      // reverts the field to the stored value instead of leaving the typed number on screen.
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }),
    saveOnboarding: (patch) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseOnboardingPatch(patch)
      const confirmed = normalized === undefined
        ? false
        : await postSettingsPatch('onboarding', normalized, fetcher, createSignal)
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }),
    saveNotifications: (patch) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseNotificationPatch(patch)
      const confirmed = normalized === undefined
        ? false
        : await postSettingsPatch('notifications', normalized, fetcher, createSignal)
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }),
    saveLocalTokenLimits: (patch) => enqueue(async (): Promise<SettingsSaveResult> => {
      publish({ ...current, saving: true, lastSave: 'idle' })
      const normalized = parseTokenLimitPatch(patch)
      const confirmed = normalized === undefined ? false : await postSettingsPatch('tokenLimits', normalized, fetcher, createSignal)
      const read = await authoritativeRead()
      const outcome = confirmed && read.kind === 'read' ? 'saved' as const : 'refused' as const
      publish({ read, saving: false, lastSave: outcome })
      return { outcome, read }
    }) }
}
