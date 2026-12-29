/**
 * TODO-A03: the home surface's model-readiness facts, owned in one hook so page.tsx stays under
 * the desktop line budget. Two consumers share the same catalog read:
 *
 *  - `catalogDefault`: the composer model label (P7-O4) — read once per signed-in session.
 *  - `credentialGuide`: the API-key guide card — rendered only when ALL THREE legs are confirmed:
 *    the catalog default is the built-in DeepSeek route (or unset, which the same built-in
 *    serves), the credential describe says unconfigured, and no dismissal was saved. Any unread
 *    leg stays silent: unavailable is named unavailable, never asserted as "missing".
 *
 * ADR-0448 D4 narrowed, not repealed: no credential chip returns; this card is the single
 * actionable exception and it disappears the moment the key exists or the user declines.
 */
import { useEffect, useRef, useState } from 'react'
import type { InstanceCredentialController, InstanceCredentialRead, InstanceCredentialSaveOutcome } from './instance-credential.js'
import { DEEPSEEK_OFFICIAL_PROVIDER, MODEL_DEFAULT_CHANGED_EVENT, type ModelCatalogOutcome, type ModelRouteTestOutcome, type ModelRoutesController } from './model-routes.js'
import { selectionLabel } from '../composer/model-selector.js'
import type { SettingsController } from './settings-controller.js'

export interface HomeCredentialGuide {
  readonly onConfigure: () => void
  readonly onDismiss: () => void
  /** Saves the instance key from the home card itself (2026-11-15 overhaul): a saved outcome
   *  re-reads the credential, so the card retires through the same confirmed read that showed it. */
  readonly onSave: (value: string) => Promise<InstanceCredentialSaveOutcome>
  readonly onTest?: () => Promise<ModelRouteTestOutcome>
  readonly onVerified?: () => Promise<void> | void
}

export interface HomeGuideFacts {
  readonly catalogDefault: string | undefined
  readonly credentialGuide: HomeCredentialGuide | undefined
  readonly onboardingProfile: {
    readonly markets: readonly string[]
    readonly channels: readonly string[]
    readonly categories: readonly string[]
  } | undefined
  /** Re-reads the catalog; navigate('新任务') calls it so a changed default is seen at once. */
  readonly refreshCatalog: () => void
}

export function useHomeGuideFacts(options: {
  /** `state.kind === 'read'` — the desktop projection is live. */
  readonly ready: boolean
  /** The account read says signed-in; the catalog read never fires before that. */
  readonly signedIn: boolean
  /** The home content (greeting + composer) is the visible surface right now. */
  readonly guideVisible: boolean
  readonly modelRoutes: ModelRoutesController
  readonly credential: InstanceCredentialController
  readonly settings: SettingsController
  readonly onConfigureModels: () => void
}): HomeGuideFacts {
  const { ready, signedIn, guideVisible, modelRoutes, credential, settings, onConfigureModels } = options
  const [catalogDefault, setCatalogDefault] = useState<string | undefined>(undefined)
  const [catalogDefaultProvider, setCatalogDefaultProvider] = useState<string | null | undefined>(undefined)
  const [firstDeepseekModel, setFirstDeepseekModel] = useState<string | null>(null)
  const catalogPreRead = useRef(false)
  const refreshCatalog = (): void => {
    void modelRoutes.catalog().then((outcome: ModelCatalogOutcome) => {
      if (outcome.kind !== 'read') return
      setCatalogDefaultProvider(outcome.catalog.default?.provider ?? null)
      const group = outcome.catalog.groups.find((entry) => entry.id === DEEPSEEK_OFFICIAL_PROVIDER)
      setFirstDeepseekModel(group?.models[0]?.id ?? null)
      setCatalogDefault(outcome.catalog.default !== null ? selectionLabel(outcome.catalog) : undefined)
    })
  }
  useEffect(() => {
    if (catalogPreRead.current || !ready || !signedIn) return
    catalogPreRead.current = true
    refreshCatalog()
    // refreshCatalog is stable for the controller's lifetime; the guard latches anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signedIn, modelRoutes])
  useEffect(() => {
    if (!ready || !signedIn || typeof window === 'undefined') return undefined
    const onChanged = (): void => { refreshCatalog() }
    window.addEventListener(MODEL_DEFAULT_CHANGED_EVENT, onChanged)
    return () => { window.removeEventListener(MODEL_DEFAULT_CHANGED_EVENT, onChanged) }
    // refreshCatalog uses only the stable controller prop and React state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signedIn, modelRoutes])

  const [credentialRead, setCredentialRead] = useState<InstanceCredentialRead | null>(null)
  useEffect(() => {
    if (!guideVisible) { setCredentialRead(null); return }
    if (catalogDefaultProvider === undefined) return
    let active = true
    if (catalogDefaultProvider !== null && catalogDefaultProvider !== DEEPSEEK_OFFICIAL_PROVIDER) {
      void modelRoutes.list().then((listed) => {
        if (!active) return
        if (listed.kind !== 'read') { setCredentialRead(null); return }
        const row = listed.routes.find((entry) => entry.route === catalogDefaultProvider)
        if (row?.credential === null || row?.credential === undefined) { setCredentialRead(null); return }
        setCredentialRead({ kind: 'read', configured: row.credential.configured, source: row.credential.configured ? 'file' : null, writable: true })
      })
      return () => { active = false }
    }
    void credential.read().then((next) => { if (active) setCredentialRead(next) })
    return () => { active = false }
  }, [guideVisible, catalogDefaultProvider, credential, modelRoutes])

  const [settingsSnapshot, setSettingsSnapshot] = useState(() => settings.snapshot())
  useEffect(() => settings.subscribe(setSettingsSnapshot), [settings])
  const credentialMissing = credentialRead?.kind === 'read' && credentialRead.configured === false
  // The settings read is only paid for once the other two legs already prove the guide applies —
  // a configured user never triggers it. A failed read leaves the dismissal unconfirmed.
  useEffect(() => {
    if (!credentialMissing || settingsSnapshot.read.kind === 'read') return
    void settings.refresh()
  }, [credentialMissing, settingsSnapshot.read.kind, settings])
  const credentialGuideDismissed = settingsSnapshot.read.kind === 'read'
    && settingsSnapshot.read.value.onboarding.credentialPromptDismissed === true

  const activeTestRoute = catalogDefaultProvider !== undefined && catalogDefaultProvider !== null && catalogDefaultProvider !== ''
    ? catalogDefaultProvider
    : DEEPSEEK_OFFICIAL_PROVIDER
  const credentialGuide = guideVisible && credentialMissing && !credentialGuideDismissed
    && settings.saveOnboarding !== undefined
    ? {
        onConfigure: onConfigureModels,
        onDismiss: () => { void settings.saveOnboarding?.({ credentialPromptDismissed: true }) },
        onSave: async (value: string) => {
          const outcome = await credential.save(value)
          if (outcome.kind === 'saved') {
            if (catalogDefaultProvider === null && firstDeepseekModel !== null) {
              const set = await modelRoutes.setDefault({ provider: DEEPSEEK_OFFICIAL_PROVIDER, model: firstDeepseekModel })
              if (set.kind === 'set') refreshCatalog()
            }
          }
          return outcome
        },
        onTest: () => modelRoutes.testConnection(activeTestRoute),
        onVerified: async () => {
          setCredentialRead(await credential.read())
        },
      }
    : undefined
  const onboardingProfile = settingsSnapshot.read.kind === 'read'
    ? {
        markets: settingsSnapshot.read.value.onboarding.markets,
        channels: settingsSnapshot.read.value.onboarding.channels,
        categories: settingsSnapshot.read.value.onboarding.categories,
      }
    : undefined
  return { catalogDefault, credentialGuide, onboardingProfile, refreshCatalog }
}
