/** W4 commerce registry and intake main producers. Read scope is main-owned; no request may name
 * a matter/path or supply authoritative amounts. The only persistent effects are in the existing
 * vault, clip archive writer and explicit report importer. */
import type { CommerceStoresRequest, CommerceStoresOutcome, CommerceStoreView, MatterIntakeScanOutcome, MatterIntakeWriteOutcome, MatterIntakeWriteRequest } from '../../appservice/contracts.js'
import type { ProjectionReadScope } from '../../appservice/projection-read-admission.js'
import { computeInstantClipperMetrics } from '../../product/commerce/instant-clipper-calc.js'
import { parseCrossBorderClipText } from '../../product/commerce/instant-clipper-parse.js'
import { archiveClipSnapshotToMatterInbox } from '../shell/matter-clipper-window.js'
import { createStorePartitionVault, type StoreSecretVaultPort, type StoreProfileRecord, type StorePlatform, type StoreMarket } from './store-partition-vault.js'
import { createElectronPartitionDriver } from './store-electron-partition.js'
import { createDownloadsIntake } from '../workspace/downloads-intake.js'

const MATTER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u
const stripStore = (store: StoreProfileRecord): CommerceStoreView => ({
  storeId: store.storeId, displayName: store.displayName, platform: store.platform,
  market: store.market, partitionName: store.partitionName,
  proxyConfigured: store.dedicatedProxyRule !== undefined,
})

export function createCommerceWiring(options: {
  readonly sageRoot: string
  readonly downloadsDir: string
  readonly secretVault: StoreSecretVaultPort | null
  readonly secretVaultAvailable: () => boolean
  readonly activeScope: () => { readonly scope: ProjectionReadScope; readonly rootGeneration: number } | null
  readonly activeWorkspaceRoot: () => string | undefined
  readonly isForeground: () => boolean
  readonly now?: () => string
}) {
  const now = options.now ?? (() => new Date().toISOString())
  const vault = createStorePartitionVault({
    sageRoot: options.sageRoot, vault: options.secretVault,
    partitionDriver: createElectronPartitionDriver(), now,
  })
  const downloads = createDownloadsIntake({
    downloadsDir: options.downloadsDir,
    sageRoot: options.sageRoot,
    isForeground: options.isForeground,
    currentScope: options.activeScope,
  })

  const commerceStoresLocal = (request: CommerceStoresRequest): CommerceStoresOutcome => {
    if (!options.secretVaultAvailable() || options.secretVault === null) return { state: 'unavailable', code: 'commerce-vault-unavailable' }
    if (request.action === 'list') return { state: 'listed', stores: vault.listStores().map(stripStore) }
    if (request.action === 'remove') {
      const removed = vault.removeStore(request.storeId)
      return removed.ok ? { state: 'removed', storeId: removed.storeId } : { state: 'refused', code: removed.code }
    }
    const workspace = options.activeWorkspaceRoot()
    if (workspace === undefined) return { state: 'refused', code: 'commerce-workspace-required' }
    const registered = vault.registerStore({
      storeId: request.storeId, displayName: request.displayName,
      platform: request.platform as StorePlatform, market: request.market as StoreMarket,
      allowedWorkspaces: [workspace],
      ...(request.dedicatedProxyUrl === undefined ? {} : { dedicatedProxyUrl: request.dedicatedProxyUrl }),
    })
    return registered.ok ? { state: 'registered', store: stripStore(registered.store) }
      : { state: 'refused', code: registered.code }
  }

  const matterIntakeScanLocal = (): MatterIntakeScanOutcome => {
    const current = options.activeScope()
    return current === null ? { state: 'no-active-matter' }
      : downloads.scan(current.scope, current.rootGeneration)
  }

  const matterIntakePrepare = (request: MatterIntakeWriteRequest, scope: ProjectionReadScope):
    (() => MatterIntakeWriteOutcome) | { readonly state: 'refused'; readonly code: string } => {
    const current = options.activeScope()
    if (current === null || current.scope.sessionRef !== scope.sessionRef
      || current.scope.matterRef !== scope.matterRef || current.scope.contextGeneration !== scope.contextGeneration) {
      return { state: 'refused', code: 'matter-intake-context-stale' }
    }
    if (!MATTER_ID_RE.test(scope.matterRef)) return { state: 'refused', code: 'matter-intake-matter-id-invalid' }
    if (request.action === 'downloads-import') return downloads.prepare(request.token, scope, current.rootGeneration)
    const parsed = parseCrossBorderClipText(request.sourceText)
    const input = parsed.toInput()
    // Do not silently invent VAT, purchase cost, FBA, dimensions or FX. A clipped incomplete
    // sample is a refusal, not a seemingly exact business number.
    const required = ['grossUnitPrice', 'market', 'cogsUnitCny', 'fxUsdToCny', 'referralRate',
      'fbaFulfillmentFeeUsd', 'firstLegRatePerKgUsd', 'returnAllowanceRate', 'adSpendUsd',
      'unitsSold', 'lengthCm', 'widthCm', 'heightCm', 'actualWeightKg']
    if (required.some((key) => parsed.byKey[key] === undefined)) return { state: 'refused', code: 'ERR_CLIPPER_FIELDS_INCOMPLETE' }
    const computed = computeInstantClipperMetrics(input)
    if (!computed.ok) return { state: 'refused', code: computed.code }
    const metrics = computed.metrics
    return () => {
      const snapshot = archiveClipSnapshotToMatterInbox({
        sageRoot: options.sageRoot, matterId: scope.matterRef, now,
        snapshot: {
          sourceText: request.sourceText, market: input.market, grossUnitPrice: input.grossUnitPrice,
          netMarginPct: metrics.netMarginPct, breakEvenRoas: metrics.breakEvenRoas,
          recommendedTargetUnitCostCny: metrics.recommendedTargetUnitCostCny,
          chargeableWeightKg: metrics.chargeableWeightKg, netProfitUnit: metrics.netProfitUnit,
          ...(request.title === undefined ? {} : { title: request.title }),
        },
      })
      return snapshot.ok ? { state: 'archived', relPath: snapshot.relPath }
        : { state: 'refused', code: snapshot.code }
    }
  }
  return {
    vault, commerceVaultAvailable: options.secretVaultAvailable,
    commerceStoresLocal, matterIntakeScanLocal, matterIntakePrepare,
    revoke: downloads.revoke, stop: downloads.stop,
  }
}

/** Registers exactly one accelerator. Reports `unavailable` when Electron refuses the binding. */
export function registerClipperShortcut(input: {
  readonly register: (accelerator: string, handler: () => void) => boolean
  readonly unregister: (accelerator: string) => void
  readonly open: () => void
  readonly accelerator?: string
  readonly disabled?: () => boolean
}): {
  readonly accelerator: string
  readonly currentAccelerator: () => string
  readonly activate: () => 'registered' | 'unavailable'
  readonly rebind: (nextAccelerator: string) => 'registered' | 'unavailable'
  readonly status: () => 'registered' | 'unavailable'
  readonly dispose: () => void
} {
  let activeAccelerator = input.accelerator ?? 'Alt+Space'
  let owned = false
  const bind = (target: string): 'registered' | 'unavailable' => {
    if (input.disabled?.() === true) return 'unavailable'
    if (owned && activeAccelerator === target) return 'registered'
    if (owned) {
      owned = false
      try { input.unregister(activeAccelerator) } catch { /* best effort on rebind */ }
    }
    activeAccelerator = target
    try {
      owned = input.register(activeAccelerator, () => { input.open() }) === true
    } catch {
      owned = false
    }
    return owned ? 'registered' : 'unavailable'
  }
  return {
    accelerator: activeAccelerator,
    currentAccelerator: () => activeAccelerator,
    activate: () => bind(activeAccelerator),
    rebind: (nextAccelerator: string) => bind(nextAccelerator.trim() === '' ? 'Alt+Space' : nextAccelerator.trim()),
    status: () => (owned ? 'registered' : 'unavailable'),
    dispose: () => {
      if (!owned) return
      owned = false
      try { input.unregister(activeAccelerator) } catch { /* best effort on quit */ }
    },
  }
}
