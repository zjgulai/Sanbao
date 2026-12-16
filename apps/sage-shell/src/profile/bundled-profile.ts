/** Installs the signed, build-time materialized profile on a packaged first run. */

import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs'
import { cp, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { writeActivePointer } from './materialize.js'
import {
  ensureSageDirectories,
  generationProfileDir,
  readActiveProfile,
  type ActiveProfile,
  type SagePaths,
} from './paths.js'
import { verifyRuntimeArtifactAttestation } from './runtime-artifact-attestation.js'
import { readTrialRootMarker, TRIAL_ROOT_MARKER_FILE } from './trial-root-marker.js'
import { sha256Hex } from './digest.js'

export const BUNDLED_PROFILE_TEMPLATE_MANIFEST = 'template-manifest.json'
export const BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR = 'profile'
export const ROOT_LOCK_FILE = 'root-lock.json'
const BOOT_ROOT_OWNER_FILE = 'root-owner.json'
const BOOT_ROOT_OWNER_SCHEMA = 'sage.root-owner.v1'

export interface RootLockHolder {
  readonly token: string
  readonly pid: number
  readonly acquiredAt: string
}

const MAX_ROOT_LOCK_BYTES = 4096

export function parseRootLockHolder(raw: string): RootLockHolder | null {
  try {
    const record = JSON.parse(raw) as Partial<RootLockHolder> | null
    if (record === null || typeof record !== 'object' || Array.isArray(record)) return null
    if (typeof record.token !== 'string' || record.token === '') return null
    if (typeof record.pid !== 'number' || !Number.isSafeInteger(record.pid) || record.pid <= 0) return null
    if (typeof record.acquiredAt !== 'string' || Number.isNaN(Date.parse(record.acquiredAt))) return null
    return { token: record.token, pid: record.pid, acquiredAt: record.acquiredAt }
  } catch {
    return null
  }
}

function isActiveProcessRootLock(lockPath: string, expectedPid: number): boolean {
  let fd: number
  try {
    fd = openSync(lockPath, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch {
    return false
  }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_ROOT_LOCK_BYTES) return false
    const raw = readFileSync(fd, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    if (Object.keys(parsed).length !== 3) return false
    const holder = parseRootLockHolder(raw)
    return holder !== null && holder.pid === expectedPid
  } catch {
    return false
  } finally {
    closeSync(fd)
  }
}

const TEMPLATE_SCHEMA = 'sage.bundled-profile-template.v1'
const GENERATION = /^[a-z0-9][a-z0-9-]{0,63}$/u
const SHA256 = /^[a-f0-9]{64}$/u
const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/u

export interface BundledProfileTemplateManifest {
  readonly schemaVersion: typeof TEMPLATE_SCHEMA
  readonly generation: string
  readonly profileManifestSha256: string
  readonly runtimeArtifactAttestationSha256: string
  readonly ownedProfileDigest: string
  readonly artifactAttestationDigest: string
}

export interface BundledProfileStageFinalizeInput {
  readonly stageDir: string
  readonly templateGeneration: string
  readonly templateManifestSha256: string
  readonly activatedAt: string
}

export interface BundledProfileStageFinalizeResult {
  readonly generation: string
  readonly manifestSha256: string
}

export type BundledProfileStageFinalizer = (
  input: BundledProfileStageFinalizeInput,
) => Promise<BundledProfileStageFinalizeResult>

export type BundledProfileInstallResult =
  | { readonly state: 'existing'; readonly profile: ActiveProfile }
  | { readonly state: 'installed'; readonly profile: ActiveProfile }
  | { readonly state: 'upgraded'; readonly profile: ActiveProfile }


function isInside(root: string, candidate: string): boolean {
  const distance = relative(root, candidate)
  return distance === '' || (distance !== '..' && !distance.startsWith(`..${sep}`) && !isAbsolute(distance))
}

async function assertDirectory(path: string, label: string): Promise<void> {
  const entry = await lstat(path)
  if (entry.isSymbolicLink() || !entry.isDirectory()) {
    throw new Error(`sage shell: ${label} must be a real directory`)
  }
}

export async function readTemplateManifest(templateRoot: string): Promise<BundledProfileTemplateManifest> {
  await assertDirectory(templateRoot, 'bundled profile template root')
  const path = join(templateRoot, BUNDLED_PROFILE_TEMPLATE_MANIFEST)
  const entry = await lstat(path)
  if (entry.isSymbolicLink() || !entry.isFile()) {
    throw new Error('sage shell: bundled profile template manifest must be a regular file')
  }
  let value: unknown
  try {
    value = JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (cause) {
    throw new Error('sage shell: bundled profile template manifest is not valid JSON', { cause })
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('sage shell: bundled profile template manifest must be an object')
  }
  const record = value as Record<string, unknown>
  const expectedKeys = [
    'schemaVersion',
    'generation',
    'profileManifestSha256',
    'runtimeArtifactAttestationSha256',
    'ownedProfileDigest',
    'artifactAttestationDigest',
  ]
  const keys = Object.keys(record).sort()
  if (JSON.stringify(keys) !== JSON.stringify([...expectedKeys].sort())
    || record.schemaVersion !== TEMPLATE_SCHEMA
    || typeof record.generation !== 'string' || !GENERATION.test(record.generation)
    || typeof record.profileManifestSha256 !== 'string' || !SHA256.test(record.profileManifestSha256)
    || typeof record.runtimeArtifactAttestationSha256 !== 'string' || !SHA256.test(record.runtimeArtifactAttestationSha256)
    || typeof record.ownedProfileDigest !== 'string' || !SHA256_DIGEST.test(record.ownedProfileDigest)
    || typeof record.artifactAttestationDigest !== 'string' || !SHA256_DIGEST.test(record.artifactAttestationDigest)) {
    throw new Error('sage shell: bundled profile template manifest has an unsupported shape')
  }
  return record as unknown as BundledProfileTemplateManifest
}

function expectedEmptyDirectories(paths: SagePaths): Set<string> {
  return new Set([
    paths.root,
    paths.electronDir,
    paths.electronUserDataDir,
    paths.sessionDataDir,
    paths.logsDir,
    paths.crashDumpsDir,
    paths.harnessHome,
    paths.profilesDir,
    paths.generationsDir,
    paths.stagingDir,
    paths.draftsDir,
  ].map(path => relative(paths.root, path)).filter(path => path !== ''))
}

/** Finder junk: never Sage state, never evidence of a prior Sage life (ADR-0338). Tolerated at
 *  any depth — browsing the root in Finder is not a product action. */
const TOLERATED_JUNK_NAMES = new Set(['.DS_Store'])

/**
 * RD-6 / ADR-0167 D7 (2026-10-17): macOS desktop services recreate `.DS_Store` inside a tree
 * while it is being removed, which makes a recursive `rm` fail with ENOTEMPTY. `force` only
 * suppresses ENOENT, so the cleanup used to reject a *successful* activation. Retrying is the
 * documented remedy; a cleanup that still fails must never replace the primary outcome.
 */
async function removeDisposableTree(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch (error) {
    // Cleanup never decides whether the activation succeeded.
    process.stderr.write(`sage shell: disposable tree cleanup failed: ${String(error)}
`)
  }
}

/** Root-level files a PRE-ADR-0335 build could leave when the boot order still let Chromium's
 *  default userData be the Sage root (Local State, singleton lock/socket/cookie,
 *  DevToolsActivePort) or its crash reporter (Crashpad). Current builds cannot produce them
 *  (ADR-0335 order), so these names are legacy compatibility: tolerated by NAME at the root
 *  only — elsewhere they stay strict, and none of them is Sage-owned state. */
const TOLERATED_ROOT_NAMES = new Set([
  'Local State',
  'DevToolsActivePort',
  'SingletonLock',
  'SingletonSocket',
  'SingletonCookie',
  'Crashpad',
])

/**
 * A missing pointer is admissible only when the owned root contains no prior Sage state or
 * partial transaction. This check is synchronous and, since ADR-0335, runs AFTER
 * `configureElectronPaths` (the boot-time reconciler precedes both and needs Electron pointed
 * away from the root before its first await). Chromium's own runtime files therefore MAY already
 * exist: the `electron/**` subtree is treated as opaque, and the ADR-0338 name lists above
 * tolerate Finder junk anywhere and the pre-0335 root-level Chromium leftovers. Everything else
 * stays strict: every other unexpected entry, any file inside the owned directories, and any
 * symlink still fails closed, because all Sage-owned state (drafts, preferences, sessions,
 * policy) lives at the root level or under harness/**.
 */
function isAdmissibleBootRootOwner(ownerPath: string, expectedMode: 'formal' | 'trial'): boolean {
  let fd: number
  try {
    fd = openSync(ownerPath, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch {
    return false
  }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_ROOT_LOCK_BYTES) return false
    if ((stat.mode & 0o077) !== 0) return false
    const raw = readFileSync(fd, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    if (Object.keys(parsed).length !== 4) return false
    if (parsed.schemaVersion !== BOOT_ROOT_OWNER_SCHEMA) return false
    if (parsed.mode !== expectedMode) return false
    if (typeof parsed.sealedIdentity !== 'string' || parsed.sealedIdentity === '') return false
    if (typeof parsed.createdAt !== 'string' || Number.isNaN(Date.parse(parsed.createdAt))) return false
    return true
  } catch {
    return false
  } finally {
    closeSync(fd)
  }
}

function scanPristineSageDataRootSync(
  paths: SagePaths,
  activeLockPid: number,
  admitRootOwner: boolean,
): void {
  const expected = expectedEmptyDirectories(paths)
  const opaque = relative(paths.root, paths.electronDir)
  // TRT-4 (#2): trial mode claims the root (`trial-root.json` + `trial-organization-policy.json`)
  // before `installBundledProfileTemplate` runs so an interrupted first-run install still leaves
  // the root marked as trial rather than looking like a production root on the next launch. A
  // production launch with `trial-root.json` was already refused by `decideTrialRoot` before
  // reaching admission.
  const trialClaimed = readTrialRootMarker(paths.root).state === 'trial'
  const expectedOwnerMode: 'formal' | 'trial' = trialClaimed ? 'trial' : 'formal'
  const visit = (directory: string): void => {
    const atRoot = relative(paths.root, directory) === ''
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      const portable = relative(paths.root, path)
      if (portable === opaque) continue
      if (TOLERATED_JUNK_NAMES.has(entry.name)) continue
      if (atRoot && TOLERATED_ROOT_NAMES.has(entry.name)) continue
      if (
        atRoot
        && entry.name === ROOT_LOCK_FILE
        && !entry.isSymbolicLink()
        && entry.isFile()
        && isActiveProcessRootLock(path, activeLockPid)
      ) {
        continue
      }
      if (
        atRoot
        && admitRootOwner
        && entry.name === BOOT_ROOT_OWNER_FILE
        && !entry.isSymbolicLink()
        && entry.isFile()
        && isAdmissibleBootRootOwner(path, expectedOwnerMode)
      ) {
        continue
      }
      if (
        atRoot
        && trialClaimed
        && !entry.isSymbolicLink()
        && entry.isFile()
        && (entry.name === TRIAL_ROOT_MARKER_FILE || path === paths.trialOrganizationPolicyFile)
      ) {
        continue
      }
      if (!isInside(paths.root, path) || entry.isSymbolicLink() || !entry.isDirectory() || !expected.has(portable)) {
        throw new Error('sage shell: refusing bundled profile install because the Sage data root is not pristine')
      }
      visit(path)
    }
  }
  visit(paths.root)
}

export function isPristineSageDataRootSync(
  paths: SagePaths,
  activeLockPid: number = process.pid,
  options?: { readonly admitRootOwner?: boolean },
): boolean {
  try {
    scanPristineSageDataRootSync(paths, activeLockPid, options?.admitRootOwner === true)
    return true
  } catch {
    return false
  }
}

export function assertBundledProfileAdmissibleSync(paths: SagePaths, activeLockPid: number = process.pid): void {
  scanPristineSageDataRootSync(paths, activeLockPid, true)
}

async function writeVerificationPointer(path: string, manifest: BundledProfileTemplateManifest, activatedAt: string): Promise<void> {
  const handle = await open(path, 'wx', 0o600)
  try {
    await handle.writeFile(`${JSON.stringify({
      schemaVersion: 1,
      generation: manifest.generation,
      manifestSha256: manifest.profileManifestSha256,
      activatedAt,
    }, null, 2)}\n`)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/**
 * Install a signed profile template exactly once. Existing valid activations win; a malformed
 * pointer, invalid receipt, or attestation drift fails closed without replacement. Pristine
 * admission of the data root is asserted by the boot path via `assertBundledProfileAdmissibleSync`
 * (after `configureElectronPaths` and the boot reconciler, ADR-0335) — this transaction must not
 * re-check it asynchronously, because Chromium's own session files land under `electron/` while
 * these awaits yield.
 */
export async function installBundledProfileTemplate(input: {
  readonly paths: SagePaths
  readonly templateRoot: string
  readonly now?: () => string
  /** Optional in-transaction stage seal (used by packaged local-patch pairing so the first
   *  install activates an in-sync remint generation without a second full-tree copy). */
  readonly finalizeStage?: BundledProfileStageFinalizer
}): Promise<BundledProfileInstallResult> {
  await ensureSageDirectories(input.paths)
  const manifest = await readTemplateManifest(input.templateRoot)
  const existing = await readActiveProfile(input.paths)
  // The activation is idempotent ONLY against the identical signed template; a differing
  // manifest is a new release of the profile and rides the upgrade path (ADR-0332).
  if (existing !== null
    && existing.generation === manifest.generation
    && existing.manifestSha256 === manifest.profileManifestSha256) {
    return { state: 'existing', profile: existing }
  }
  if (existing !== null) {
    return upgradeBundledProfile(input, manifest, existing)
  }

  const source = join(input.templateRoot, BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR)
  await assertDirectory(source, 'bundled profile template profile')
  const templateDestination = generationProfileDir(input.paths, manifest.generation)
  if (existsSync(templateDestination)) {
    throw new Error('sage shell: refusing bundled profile install because its generation already exists')
  }

  const transaction = join(input.paths.stagingDir, `bundled-${randomUUID()}`)
  const stage = join(transaction, manifest.generation)
  const verificationPointer = join(transaction, 'verify-profile-current.json')
  let moved = false
  let destination: string | null = null
  try {
    const activatedAt = await stageTemplateGeneration(input, manifest, transaction, stage, verificationPointer)
    const finalized = input.finalizeStage === undefined
      ? { generation: manifest.generation, manifestSha256: manifest.profileManifestSha256 }
      : await input.finalizeStage({
        stageDir: stage,
        templateGeneration: manifest.generation,
        templateManifestSha256: manifest.profileManifestSha256,
        activatedAt,
      })
    const finalDestination = generationProfileDir(input.paths, finalized.generation)
    if (finalDestination !== templateDestination && existsSync(finalDestination)) {
      throw new Error('sage shell: refusing bundled profile install because its generation already exists')
    }
    destination = finalDestination
    await rename(stage, destination)
    moved = true
    await writeActivePointer(input.paths, {
      generation: finalized.generation,
      manifestSha256: finalized.manifestSha256,
      activatedAt,
    })
    const installed = await readActiveProfile(input.paths)
    if (installed === null) throw new Error('sage shell: bundled profile activation did not produce an active profile')
    return { state: 'installed', profile: installed }
  } finally {
    // Before the immutable generation moves, the transaction is disposable. After the move,
    // activation failures retain it for diagnosis exactly like materializeProfile does.
    await removeDisposableTree(transaction)
    if (!moved && destination !== null) await removeDisposableTree(destination)
  }
}

const execFileAsync = promisify(execFile)

/**
 * ADR-0530: On macOS APFS, `cp -cR` uses copy-on-write `clonefile(2)` while keeping symlinks
 * verbatim, cutting 0.2.2-rc.5 (~969 MB / 43,526 files) first-launch staging from ~95s to ~2s.
 * Cross-volume or non-APFS destinations clean any partial tree and fall back to `fs/promises.cp`.
 */
export async function copyProfileTreeForStage(source: string, stage: string): Promise<void> {
  if (existsSync(stage)) {
    throw new Error(`sage shell: refusing to overwrite existing staging generation: ${stage}`)
  }
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('/bin/cp', ['-cR', source, stage])
      return
    } catch {
      await rm(stage, { recursive: true, force: true }).catch(() => undefined)
    }
  }
  await cp(source, stage, { recursive: true, errorOnExist: true, verbatimSymlinks: true })
}

/** Stage one template generation, verify it with the real activation validators, and return the
 *  activation instant. Shared by the fresh install and the upgrade swap (ADR-0332). */
async function stageTemplateGeneration(
  input: { readonly paths: SagePaths, readonly templateRoot: string, readonly now?: () => string },
  manifest: BundledProfileTemplateManifest,
  transaction: string,
  stage: string,
  verificationPointer: string,
): Promise<string> {
  const source = join(input.templateRoot, BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR)
  await mkdir(transaction, { recursive: false, mode: 0o700 })
  await copyProfileTreeForStage(source, stage)
  const profileManifest = await readFile(join(stage, 'profile-manifest.json'))
  if (sha256Hex(profileManifest) !== manifest.profileManifestSha256) {
    throw new Error('sage shell: bundled profile receipt does not match its signed template manifest')
  }
  const activatedAt = (input.now ?? (() => new Date().toISOString()))()
  if (Number.isNaN(Date.parse(activatedAt))) {
    throw new Error('sage shell: bundled profile activation clock returned an invalid timestamp')
  }
  await writeVerificationPointer(verificationPointer, manifest, activatedAt)
  const verificationPaths: SagePaths = {
    ...input.paths,
    generationsDir: transaction,
    activeProfileFile: verificationPointer,
  }
  const verifiedProfile = await readActiveProfile(verificationPaths)
  if (verifiedProfile === null
    || verifiedProfile.runtimeArtifactAttestationSha256 !== manifest.runtimeArtifactAttestationSha256) {
    throw new Error('sage shell: bundled profile receipt does not seal the expected runtime attestation')
  }
  await verifyRuntimeArtifactAttestation({
    profileDir: stage,
    generation: manifest.generation,
    ownedProfileDigest: manifest.ownedProfileDigest,
    expectedArtifactAttestationDigest: manifest.artifactAttestationDigest,
  })
  await rm(verificationPointer, { force: true })
  return activatedAt
}

/** ADR-0332: replace the active generation with a freshly verified template generation. The
 *  pointer write is the commit point; before it the old tree is restored on any failure, and a
 *  hard kill between the two renames leaves the old generation under its displaced name — the
 *  boot fails closed (old pointer, missing tree) and the retained copy is the recovery source
 *  the activation note documents. */
async function upgradeBundledProfile(
  input: {
    readonly paths: SagePaths
    readonly templateRoot: string
    readonly now?: () => string
    readonly finalizeStage?: BundledProfileStageFinalizer
  },
  manifest: BundledProfileTemplateManifest,
  existing: ActiveProfile,
): Promise<BundledProfileInstallResult> {
  const source = join(input.templateRoot, BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR)
  await assertDirectory(source, 'bundled profile template profile')

  const transaction = join(input.paths.stagingDir, `bundled-${randomUUID()}`)
  const stage = join(transaction, manifest.generation)
  const verificationPointer = join(transaction, 'verify-profile-current.json')
  const displaced = join(input.paths.stagingDir, `displaced-${randomUUID()}`)
  let swapped = false
  let destination: string | null = null
  let sameId = false
  try {
    const activatedAt = await stageTemplateGeneration(input, manifest, transaction, stage, verificationPointer)
    const finalized = input.finalizeStage === undefined
      ? { generation: manifest.generation, manifestSha256: manifest.profileManifestSha256 }
      : await input.finalizeStage({
        stageDir: stage,
        templateGeneration: manifest.generation,
        templateManifestSha256: manifest.profileManifestSha256,
        activatedAt,
      })
    destination = generationProfileDir(input.paths, finalized.generation)
    sameId = existing.generation === finalized.generation
    if (!sameId && existsSync(destination)) {
      throw new Error('sage shell: refusing bundled profile upgrade because its generation already exists')
    }
    if (sameId) await rename(destination, displaced)
    await rename(stage, destination)
    swapped = true
    await writeActivePointer(input.paths, {
      generation: finalized.generation,
      manifestSha256: finalized.manifestSha256,
      activatedAt,
    })
    const activated = await readActiveProfile(input.paths)
    if (activated === null) throw new Error('sage shell: bundled profile upgrade did not produce an active profile')
    await removeDisposableTree(displaced)
    return { state: 'upgraded', profile: activated }
  } catch (error) {
    // The pointer still names the previous activation; put its tree back exactly.
    if (swapped && destination !== null) {
      try {
        await removeDisposableTree(destination)
        if (sameId) await rename(displaced, destination)
      } catch {
        // The retained displaced copy stays for the documented recovery path.
      }
    }
    throw error
  } finally {
    await removeDisposableTree(transaction)
  }
}
