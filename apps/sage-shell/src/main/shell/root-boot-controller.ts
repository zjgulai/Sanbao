/**
 * BR-78 (RG16): startup root activation gate, OS safeStorage owner cipher & clean-root restart coordinator.
 *
 * Composes `classifyDataRoot`, `isPristineSageDataRootSync`, `readRootOwner`, `verifyRootOwnerSeal`,
 * `planRootActivation`, `readMappingDeletionLock`, and `ensureRootOwnerAtBoot` without duplicating policy
 * or adding temporary bypass switches.
 */
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  ROOT_LOCK_FILE,
  isPristineSageDataRootSync,
  parseRootLockHolder,
} from '../../profile/bundled-profile.js'
import type { SagePaths } from '../../profile/paths.js'
import { canonicalRootOf, classifyDataRoot, isUnderRoot } from '../../profile/root-identity.js'
import { readTrialRootMarker } from '../../profile/trial-root-marker.js'
import { readRootOwner, verifyRootOwnerSeal } from '../authority/root-owner.js'
import type { SafeStorageCipherPort } from '../authority/token-vault-persistence.js'
import { planRootActivation } from './root-activation.js'
import { readMappingDeletionLock } from './root-migration.js'
import { ensureRootOwnerAtBoot, type OwnerBootDecision } from './root-owner-bootstrap.js'
import type { StopBranch, StopCoordinator } from './root-stop-coordinator.js'

export interface OwnerCipherPort {
  readonly isAvailable: () => boolean
  readonly sealIdentity: (plaintext: string) => string
  readonly unsealIdentity: (sealed: string) => string
}

const STRICT_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/u

export function createSafeStorageOwnerCipher(cipher: SafeStorageCipherPort | null): OwnerCipherPort {
  const isAvailable = (): boolean => {
    if (cipher === null) return false
    try {
      return cipher.isEncryptionAvailable() === true
    } catch {
      return false
    }
  }
  return {
    isAvailable,
    sealIdentity: (plaintext: string): string => {
      if (!isAvailable() || cipher === null) throw new Error('owner-seal-unavailable')
      const encrypted = cipher.encryptString(plaintext)
      if (!Buffer.isBuffer(encrypted) || encrypted.byteLength === 0) {
        throw new Error('owner-seal-empty')
      }
      // BR-58: verify decrypt round-trip immediately rather than trusting encryption availability alone.
      const roundTrip = cipher.decryptString(encrypted)
      if (roundTrip !== plaintext) throw new Error('owner-seal-roundtrip-mismatch')
      return encrypted.toString('base64')
    },
    unsealIdentity: (sealed: string): string => {
      if (!isAvailable() || cipher === null) throw new Error('owner-seal-unavailable')
      if (typeof sealed !== 'string' || sealed === '' || sealed.length % 4 !== 0 || !STRICT_BASE64.test(sealed)) {
        throw new Error('owner-ciphertext-malformed')
      }
      const bytes = Buffer.from(sealed, 'base64')
      if (bytes.byteLength === 0) throw new Error('owner-ciphertext-empty')
      return cipher.decryptString(bytes)
    },
  }
}

function isFullSagePaths(paths: SagePaths | Pick<SagePaths, 'root'>): paths is SagePaths {
  return 'electronDir' in paths && 'harnessHome' in paths && 'draftsDir' in paths
}

function isBareDirectoryPristine(canonicalRoot: string, activeLockPid: number): boolean {
  try {
    for (const entry of readdirSync(canonicalRoot)) {
      if (entry === '.DS_Store') continue
      if (entry === ROOT_LOCK_FILE) {
        const lockPath = join(canonicalRoot, ROOT_LOCK_FILE)
        const st = lstatSync(lockPath)
        if (!st.isSymbolicLink() && st.isFile()) {
          const holder = parseRootLockHolder(readFileSync(lockPath, 'utf8'))
          if (holder !== null && holder.pid === activeLockPid) continue
        }
      }
      return false
    }
    return true
  } catch {
    return false
  }
}

export type StartupRootActivationOutcome =
  | { readonly state: 'ready'; readonly canonicalRoot: string; readonly ownerDecision: OwnerBootDecision }
  | {
    readonly state: 'refused'
    readonly code:
      | 'root-migration-required'
      | 'root-mixed-state'
      | 'root-owner-invalid'
      | 'owner-seal-unavailable'
      | 'owner-write-failed'
    readonly reason: string
  }

export function evaluateStartupRootActivation(input: {
  readonly paths: SagePaths | Pick<SagePaths, 'root'>
  readonly formalRoot?: string
  readonly trialMode: boolean
  readonly isPackaged: boolean
  readonly enforcePackagedSeal?: boolean
  readonly activeLockPid?: number
  readonly isCipherAvailable?: () => boolean
  readonly sealIdentity?: (plaintext: string) => string
  readonly unsealIdentity?: (sealed: string) => string
}): StartupRootActivationOutcome {
  const mode = input.trialMode ? 'trial' : 'formal'
  const enforceSeal = input.isPackaged && input.enforcePackagedSeal === true
  const activeLockPid = input.activeLockPid ?? process.pid
  const effectiveFormalRoot = input.formalRoot
    ?? (input.trialMode ? join(dirname(input.paths.root), '__sage_formal_sentinel__') : input.paths.root)
  const identity = classifyDataRoot(input.paths.root, {
    formalRoot: effectiveFormalRoot,
    ...(input.trialMode ? { trialRoot: input.paths.root } : {}),
  })
  const existing = readRootOwner(input.paths.root, (path) => readFileSync(path, 'utf8'))
  const deletionLock = readMappingDeletionLock(input.paths.root)
  if ((deletionLock.state === 'locked' || deletionLock.state === 'invalid') && existing.state !== 'valid') {
    return {
      state: 'refused',
      code: 'root-migration-required',
      reason: deletionLock.state === 'invalid' ? deletionLock.reason : 'mapping-deletion-locked',
    }
  }
  if (!input.trialMode && identity.canonical !== null) {
    const marker = readTrialRootMarker(identity.canonical)
    if (marker.state === 'trial') {
      return { state: 'refused', code: 'root-mixed-state', reason: 'formal-launch-on-trial-root' }
    }
    if (marker.state === 'invalid') {
      return { state: 'refused', code: 'root-migration-required', reason: `marker-${marker.reason}` }
    }
  }

  let effectiveShape = identity.shape
  let legacyReason: string | undefined
  if (!input.trialMode && enforceSeal && identity.shape === 'formal' && existing.state === 'absent') {
    const pristine = isFullSagePaths(input.paths)
      ? isPristineSageDataRootSync(input.paths, activeLockPid)
      : identity.canonical !== null && isBareDirectoryPristine(identity.canonical, activeLockPid)
    if (!pristine) {
      effectiveShape = 'legacy-unbound'
      legacyReason = 'legacy-unbound-root'
    }
  }

  const plan = planRootActivation({ shape: effectiveShape, owner: existing.state })
  if (plan.state === 'refuse') {
    return {
      state: 'refused',
      code: plan.code,
      reason: legacyReason
        ?? identity.reason
        ?? (existing.state === 'invalid' || existing.state === 'mixed' ? existing.reason : plan.code),
    }
  }
  if (existing.state === 'valid' && existing.owner.mode !== mode) {
    return { state: 'refused', code: 'root-mixed-state', reason: `owner-mode-${existing.owner.mode}-expected-${mode}` }
  }
  if (existing.state === 'valid' && enforceSeal) {
    if (input.isCipherAvailable?.() === false) {
      return { state: 'refused', code: 'owner-seal-unavailable', reason: 'owner-seal-unavailable' }
    }
    if (input.unsealIdentity !== undefined) {
      const verified = verifyRootOwnerSeal(existing.owner, input.unsealIdentity)
      if (!verified.ok) {
        return { state: 'refused', code: 'root-owner-invalid', reason: verified.reason }
      }
    }
  }

  const bootOwner = ensureRootOwnerAtBoot({
    canonicalRoot: input.paths.root,
    mode,
    isPackaged: enforceSeal,
    sealIdentity: input.sealIdentity ?? (() => { throw new Error('deferred') }),
  })
  if (bootOwner.state === 'refused') {
    return { state: 'refused', code: bootOwner.code, reason: bootOwner.code }
  }
  return {
    state: 'ready',
    canonicalRoot: identity.canonical ?? input.paths.root,
    ownerDecision: bootOwner,
  }
}

export type CleanRootRestartOutcome =
  | { readonly state: 'relaunching'; readonly targetRoot: string }
  | { readonly state: 'refused'; readonly code: 'target-root-not-empty' }
  | { readonly state: 'refused'; readonly code: 'previous-root-lock-kept'; readonly failures: readonly string[] }

export async function prepareCleanRootRestart(input: {
  readonly stopCoordinator: StopCoordinator
  readonly branch: StopBranch
  readonly targetRoot: string
  readonly currentFormalRoot: string
  readonly relaunch: (targetRoot: string) => void | Promise<void>
}): Promise<CleanRootRestartOutcome> {
  const target = classifyDataRoot(input.targetRoot, { formalRoot: input.currentFormalRoot })
  if (target.shape !== 'ordinary') {
    return { state: 'refused', code: 'target-root-not-empty' }
  }
  const currentCanonical = canonicalRootOf(input.currentFormalRoot)
  if (
    currentCanonical !== null
    && target.canonical !== null
    && (isUnderRoot(target.canonical, currentCanonical) || isUnderRoot(currentCanonical, target.canonical))
  ) {
    return { state: 'refused', code: 'target-root-not-empty' }
  }
  const stopped = await input.stopCoordinator.stop(input.branch)
  if (stopped.state !== 'released') {
    return { state: 'refused', code: 'previous-root-lock-kept', failures: stopped.failures }
  }
  await input.relaunch(input.targetRoot)
  return { state: 'relaunching', targetRoot: input.targetRoot }
}
