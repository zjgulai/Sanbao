/**
 * Wave F1 (ADR-0698): Boot-time authority, safeStorage credential hydration, and gated
 * `root-gate -> hydrateHostOnBoot -> host.start()` serial orchestration.
 *
 * Extracted from `src/main/index.ts` into the registered `main/runtime/` submodule so the
 * entry file stays well below the 1680-line census cap and tests drive the exact production
 * boot sequence without `web-harness` fixtures.
 */
import { randomBytes } from 'node:crypto'
import type { SafeStorageCipherPort } from '../authority/token-vault-persistence.js'
import { createMainAuthorityVault } from '../authority/token-vault-persistence.js'
import { createMainSealedCredentialWiring } from '../authority/sealed-credential-store.js'
import { registerSavedEmbeddingFallback } from '../knowledge/embedding-client.js'
import { resolveSavedEmbeddingRuntimeConfig, setActiveEmbeddingContext } from '../knowledge/embedding-config-store.js'
import {
  ensureCloudDefaultOrganizationPolicy,
  ensureLocalByokOrganizationPolicy,
  reconcileOrganizationPolicyGrants,
} from '../authority/organization-policy-reconcile.js'
import type { TrialScope } from '../authority/trial-mode.js'
import type { BridgeCaller } from './bridge-answer.js'
import type { SagePaths } from '../../profile/paths.js'
import { claimAndProvisionTrialRootSync } from '../shell/sage-boot-state.js'

export function createMainSafeStorageCipher(safeStoragePort: {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}): SafeStorageCipherPort {
  return {
    isEncryptionAvailable: () => safeStoragePort.isEncryptionAvailable(),
    encryptString: (plain: string) => safeStoragePort.encryptString(plain),
    decryptString: (buf: Buffer) => safeStoragePort.decryptString(buf),
  }
}

export function reconcileBootPolicyOrTrial(input: {
  readonly paths: SagePaths
  readonly trialScope: TrialScope
  readonly trialStartedAt: Date
  readonly write?: (line: string) => void
}): string {
  const write = input.write ?? ((line: string) => { process.stdout.write(line) })
  const activePolicyPath = input.trialScope.mode === 'active'
    ? input.paths.trialOrganizationPolicyFile
    : input.paths.organizationPolicyFile
  if (input.trialScope.mode === 'active') {
    claimAndProvisionTrialRootSync(input.paths, input.trialStartedAt)
    return activePolicyPath
  }
  const policyReconcile = reconcileOrganizationPolicyGrants({ policyPath: input.paths.organizationPolicyFile })
  const reconcileDetail = policyReconcile.state === 'reconciled'
    ? `+${policyReconcile.added?.length ?? 0} grants`
    : 'reason' in policyReconcile ? policyReconcile.reason : ''
  write(`sage shell: organization policy reconcile ${policyReconcile.state}${reconcileDetail === '' ? '' : ` (${reconcileDetail})`}\n`)
  return activePolicyPath
}

export function prepareBootAuthorityAndCredentials(input: {
  readonly paths: SagePaths
  readonly isPackaged: boolean
  readonly trialScope: TrialScope
  readonly trialStartedAt: Date
  readonly cipher: SafeStorageCipherPort
  readonly callBridge: BridgeCaller
  readonly stageBootCredentials?: (entries: Readonly<Record<string, string>>) => number
  readonly isHostActive?: () => boolean
}) {
  const { vault, identityRegistry, hydratedFromDisk } = createMainAuthorityVault({
    sageRoot: input.paths.root,
    isPackaged: input.isPackaged,
    trialActive: input.trialScope.mode === 'active',
    ...(input.trialScope.mode === 'active' ? { trialReason: input.trialScope.reason } : {}),
    trialStartedAt: input.trialStartedAt,
    cipher: input.cipher,
    randomBase64Url: () => randomBytes(32).toString('base64url'),
  })
  if (hydratedFromDisk && input.trialScope.mode !== 'active') {
    const s = vault.identitySession()
    if (s !== null && s.issuer === 'urn:sage:local-byok') {
      ensureLocalByokOrganizationPolicy({ policyPath: input.paths.organizationPolicyFile, now: new Date() })
    } else if (s !== null && s.issuer !== 'urn:sage:trial') {
      ensureCloudDefaultOrganizationPolicy(input.paths.organizationPolicyFile)
    }
  }
  const { sealedStore, credentialResolver, hydrateHostOnBoot } = createMainSealedCredentialWiring({
    sageRoot: input.paths.root,
    harnessHome: input.paths.harnessHome,
    cipher: input.cipher,
    callBridge: input.callBridge,
    identitySession: () => vault.identitySession(),
    ...(input.stageBootCredentials === undefined ? {} : { stageBootCredentials: input.stageBootCredentials }),
    ...(input.isHostActive === undefined ? {} : { isHostActive: input.isHostActive }),
  })
  setActiveEmbeddingContext({ sageRoot: input.paths.root, sealedStore })
  registerSavedEmbeddingFallback(resolveSavedEmbeddingRuntimeConfig)
  return { vault, identityRegistry, hydratedFromDisk, sealedStore, credentialResolver, hydrateHostOnBoot }
}

export const BOOT_HYDRATION_FAILURE_CODE = 'boot-hydration-failed'

function hydrationFailureCode(error: unknown): string {
  const code = error !== null && typeof error === 'object' && typeof (error as { readonly code?: unknown }).code === 'string'
    ? (error as { readonly code: string }).code.trim()
    : ''
  return code === '' ? BOOT_HYDRATION_FAILURE_CODE : `${BOOT_HYDRATION_FAILURE_CODE}:${code.slice(0, 64)}`
}

/**
 * B-02 (P0): Enforce strict serial cold-boot order:
 * `01b root-gate admission (including deferred user confirmation) -> hydrateHostOnBoot -> host.start()`.
 * Neither credential hydration nor Host spawning runs while `runRootGate()` is pending or refused.
 */
export async function runGatedBootHydrationAndHostStart<TReady>(input: {
  readonly runRootGate: () => Promise<boolean>
  readonly hydrateHostOnBoot: () => Promise<unknown>
  readonly startHost: () => Promise<TReady>
  readonly isQuitRequested?: () => boolean
  readonly writeDiagnostic?: (code: string) => void
}): Promise<{ readonly state: 'started'; readonly ready: TReady } | { readonly state: 'aborted' }> {
  const admitted = await input.runRootGate()
  if (!admitted || input.isQuitRequested?.() === true) {
    return { state: 'aborted' }
  }
  try {
    await input.hydrateHostOnBoot()
  } catch (error) {
    input.writeDiagnostic?.(hydrationFailureCode(error))
  }
  if (input.isQuitRequested?.() === true) {
    return { state: 'aborted' }
  }
  const ready = await input.startHost()
  if (input.isQuitRequested?.() === true) {
    return { state: 'aborted' }
  }
  return { state: 'started', ready }
}
