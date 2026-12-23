/**
 * Wave F1 (ADR-0698): Preferences, settings wiring, and initial default business workspace
 * provisioning upon completing the `02` first-run onboarding guide.
 *
 * Extracted from `src/main/index.ts` into the registered `main/settings/` submodule to relieve
 * line pressure and keep onboarding persistence single-sourced with `74` Personal Profile.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'

import type { SettingsWriteRequest, WorkspaceAdoptOutcome, WorkspaceListStatus } from '../../appservice/contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { SagePaths } from '../../profile/paths.js'
import type { TokenVault } from '../authority/token-vault.js'
import { ownerIdentityFromVault } from '../commerce/owner-envelope.js'
import { decideTrialWorkspace, overlapsDataRoot } from '../authority/trial-mode.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { createTokenLimitStore, type TokenLimitStore } from '../observability/token-limit-store.js'
import { createDisplayThemeAdapter, type NativeThemePort } from '../shell/display-theme.js'
import { createPreferences, type PreferenceValues } from './preferences.js'
import { createSettings, type SettingsStore } from './settings.js'

type OnboardingNativeThemePort = NativeThemePort & {
  readonly shouldUseDarkColors?: boolean
}

export async function ensureInitialDefaultWorkspace(deps: {
  readonly readWorkspaces: () => Promise<WorkspaceListStatus>
  readonly adoptDefaultWorkspace: () => Promise<WorkspaceAdoptOutcome>
}): Promise<WorkspaceAdoptOutcome | null> {
  const current = await deps.readWorkspaces()
  if (current.state !== 'read' || current.entries.length > 0) return null
  return deps.adoptDefaultWorkspace()
}

export async function adoptInitialDefaultBusinessWorkspace(input: {
  readonly documentsDir: string
  readonly paths: SagePaths
  readonly trialActive: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly protectedRoots: readonly string[]
  readonly callBridge: BridgeCaller
  readonly readWorkspaces: () => Promise<WorkspaceListStatus>
}): Promise<WorkspaceAdoptOutcome> {
  const trialWorkspace = await decideTrialWorkspace({
    trialActive: input.trialActive,
    env: input.env,
    sageRoot: input.paths.root,
    realpath,
  })
  if (trialWorkspace.state === 'refused') return { state: 'refused', code: trialWorkspace.reason }
  const rawDir = trialWorkspace.state === 'accepted'
    ? trialWorkspace.path
    : join(input.documentsDir, 'Sage', '默认工作区')
  try {
    await mkdir(rawDir, { recursive: true })
  } catch {
    return { state: 'refused', code: 'default-workspace-unavailable' }
  }
  let canonical: string
  let physicalProtected: string[]
  try {
    canonical = await realpath(rawDir)
    physicalProtected = await Promise.all(input.protectedRoots.map((root) => realpath(root)))
  } catch {
    return { state: 'refused', code: 'workspace-root-unavailable' }
  }
  if (physicalProtected.some((root) => overlapsDataRoot(canonical, root))) {
    return { state: 'refused', code: 'workspace-overlaps-sage-root' }
  }
  const created = await input.callBridge('workspace/create', [{ path: canonical }]).then(asBridgeAnswer, () => ({
    ok: false as const,
    code: 'bridge-host-not-ready',
  }))
  if (!created.ok) return { state: 'refused', code: created.code }
  const workspace = (created.result as { readonly workspace?: { readonly workspaceId?: unknown; readonly path?: unknown } } | null | undefined)?.workspace
  const workspaceId = typeof workspace?.workspaceId === 'string' && workspace.workspaceId !== '' ? workspace.workspaceId : undefined
  if (workspaceId === undefined || workspace?.path !== canonical) {
    return { state: 'refused', code: 'bridge-answer-unrecognised' }
  }
  const after = await input.readWorkspaces()
  const matched = after.state === 'read' ? after.entries.find((entry) => entry.workspaceId === workspaceId) : undefined
  return { state: 'adopted', workspaceId, path: canonical, title: matched?.title ?? '默认工作区' }
}

export function createMainPreferencesAndSettingsWiring(input: {
  readonly paths: SagePaths
  readonly nativeTheme: OnboardingNativeThemePort
  readonly onRebindQuickLaunch: (shortcut: string | undefined) => void
  readonly onOnboardingCompleted?: () => Promise<unknown>
  /** ADR-0709 (RT-028): live vault identity scopes inbox triage by ownerKey. */
  readonly vault?: Pick<TokenVault, 'identitySession' | 'refreshMaterial'>
}): {
  readonly preferences: ReturnType<typeof createPreferences>
  readonly preferenceWiring: {
    readonly preferences: () => ReturnType<ReturnType<typeof createPreferences>['snapshot']>
    readonly preferencesSave: (request: Partial<PreferenceValues>) => ReturnType<ReturnType<typeof createPreferences>['snapshot']> | undefined
  }
  readonly settings: SettingsStore
  readonly tokenLimits: TokenLimitStore
  readonly settingsWiring: {
    readonly settings: () => ReturnType<SettingsStore['snapshot']>
    readonly settingsSave: (request: SettingsWriteRequest) => Promise<ReturnType<SettingsStore['snapshot']> | undefined>
    readonly onboarding: () =>
      | { readonly state: 'unavailable'; readonly code: string }
      | { readonly state: 'read'; readonly completed: boolean }
  }
} {
  const preferences = createPreferences({
    file: join(input.paths.root, DATA_FILES.preferencesDisplayPrefs),
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  const observedSystemDark = (): boolean | null =>
    input.nativeTheme.shouldUseDarkColors === undefined ? null : input.nativeTheme.shouldUseDarkColors
  const displayTheme = createDisplayThemeAdapter(input.nativeTheme)
  const restoredTheme = displayTheme.apply(preferences.snapshot(observedSystemDark()).requested.theme)
  if (restoredTheme.state !== 'applied') {
    throw new Error(`sage shell: display theme unavailable (${restoredTheme.code})`)
  }
  const preferenceWiring = {
    preferences: () => preferences.snapshot(observedSystemDark()),
    preferencesSave: (request: Partial<PreferenceValues>) => {
      const saved = preferences.save(request, observedSystemDark())
      if (saved === undefined) return undefined
      const applied = displayTheme.apply(saved.requested.theme)
      if (applied.state !== 'applied') return undefined
      return preferences.snapshot(observedSystemDark())
    },
  }

  const tokenLimits = createTokenLimitStore({ root: input.paths.root })
  const vault = input.vault
  const settings = createSettings({
    file: join(input.paths.root, DATA_FILES.preferencesSettings),
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
    ...(vault === undefined ? {} : { resolveOwner: () => ownerIdentityFromVault(vault) }),
  })
  const settingsWiring = {
    settings: () => settings.snapshot(),
    settingsSave: async (request: SettingsWriteRequest) => {
      if (request.family !== 'tokenLimits') {
        const next = settings.save(request)
        if (next === undefined) return undefined
        if (request.family === 'uiSession' && Object.hasOwn(request.patch, 'globalQuickLaunchShortcut')) {
          input.onRebindQuickLaunch(next.families.uiSession.globalQuickLaunchShortcut)
        }
        if (request.family === 'onboarding' && next.families.onboarding.completed === true) {
          await input.onOnboardingCompleted?.().catch(() => undefined)
        }
        return next
      }
      const saved = tokenLimits.saveConfig(request.patch)
      return saved.state === 'saved' ? { ...settings.snapshot(), savedAt: saved.updatedAt } : undefined
    },
    onboarding: () => {
      const snapshot = settings.snapshot()
      return snapshot.readState === 'unreadable'
        ? { state: 'unavailable' as const, code: snapshot.code ?? 'settings-unavailable' }
        : { state: 'read' as const, completed: snapshot.families.onboarding.completed }
    },
  }
  return { preferences, preferenceWiring, settings, tokenLimits, settingsWiring }
}
