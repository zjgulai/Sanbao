/** PM10 (ADR-0534): the packaged-lineage generation transaction.
 *
 *  The dev lineage rebuilds a generation from `seedDir` + composed packages inside
 *  `materializeProfile`. A packaged `Sage.app` ships neither a seed nor a system pnpm —
 *  it ships the signed bundled template and the ACTIVE generation, which already carries
 *  the full installed tree. The packaged install therefore clones the active generation
 *  (APFS copy-on-write via `copyProfileTreeForStage`, ~2s for the 0.2.2-rc.5 tree),
 *  applies the desired dependency set inside the stage, then re-runs the SAME seal
 *  pipeline the dev transaction uses: owned-file snapshot, frozen install verify,
 *  platform normalization (ADR-0527), runtime artifact attestation, compatibility
 *  overlay mint (ADR-0490), receipt seal, atomic pointer activation.
 *
 *  The clone's old seal artifacts (`profile-manifest.json`, the attestation row and the
 *  generation overlay row) are deleted before mutation and re-minted from the staged
 *  bytes — a packaged generation is never patched in place, exactly like the dev one. */

import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { copyProfileTreeForStage } from './bundled-profile.js'
import { hostEntryPath, overlayPath } from './layout.js'
import {
  PROFILE_MANIFEST_FILE,
  ensureSageDirectories,
  generationProfileDir,
  isProfileGenerationName,
  readActiveProfile,
  type SagePaths,
} from './paths.js'
import {
  RUNTIME_ARTIFACT_ATTESTATION_FILE,
  createRuntimeArtifactAttestation,
  verifyRuntimeArtifactAttestation,
} from './runtime-artifact-attestation.js'
import {
  assertOwnedFilesMatch,
  computeOwnedProfileDigest,
  validateSealedProfileReceipt,
  writeActivePointer,
  writeProfileReceipt,
  type MaterializedProfile,
  type MaterializeProfileInput,
  type ProfileReceiptFile,
} from './materialize.js'
import { normalizeInstalledProfile } from './installed-profile-normalization.js'
import { compareCodeUnits } from '../base/ordering.js'
import { sha256Hex } from './digest.js'


function isLiteralRelativePath(value: string): boolean {
  return value.trim() === value && value !== '' && !value.includes('\\') && !value.includes('\u0000')
    && value.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

function assertRegularFile(path: string): void {
  const entry = lstatSync(path)
  if (entry.isSymbolicLink() || !entry.isFile()) {
    throw new Error(`sage shell: packaged generation stage contains a non-regular file at ${path}`)
  }
}

/** Re-snapshot the receipt-owned paths the source generation sealed, post-mutation.
 *  The path list comes from the SOURCE receipt minus the artifacts this transaction
 *  re-mints — package.json / pnpm-lock.yaml are owned rows whose post-`applyInputs`
 *  bytes are what the new receipt seals (same ordering as the dev transaction). */
async function snapshotOwnedPaths(profileDir: string, paths: readonly string[]): Promise<readonly ProfileReceiptFile[]> {
  return Promise.all(paths.map(async (path) => {
    const absolute = join(profileDir, path)
    assertRegularFile(absolute)
    return { path, sha256: sha256Hex(await readFile(absolute)) }
  }))
}

/** Read the source generation's receipt and return the owned file rows that survive
 *  re-sealing (every row except the artifacts this transaction re-mints). */
async function readOwnedReceiptPaths(profileDir: string, resealed: ReadonlySet<string>): Promise<readonly string[]> {
  const receiptPath = join(profileDir, PROFILE_MANIFEST_FILE)
  assertRegularFile(receiptPath)
  const value: unknown = JSON.parse(await readFile(receiptPath, 'utf8'))
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`sage shell: active profile receipt is not an object: ${receiptPath}`)
  }
  const files = (value as { files?: unknown }).files
  if (!Array.isArray(files)) {
    throw new Error(`sage shell: active profile receipt carries no file list: ${receiptPath}`)
  }
  const paths: string[] = []
  for (const row of files) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    const path = (row as { path?: unknown }).path
    if (typeof path === 'string' && isLiteralRelativePath(path) && !resealed.has(path)) paths.push(path)
  }
  return paths.sort(compareCodeUnits)
}

export interface PackagedGenerationMaterializeInput {
  readonly paths: SagePaths
  /** Generation inputs applied inside the stage after the clone — merges the desired
   *  dependency set into the staged manifest and resolves it (packaged pnpm runner). */
  readonly applyInputs?: (profileDir: string) => Promise<void>
  /** Optional frozen-lockfile verify pass, mirroring the dev transaction's second install. */
  readonly install?: (profileDir: string) => Promise<void>
  readonly mintCompatibilityOverlay?: MaterializeProfileInput['mintCompatibilityOverlay']
  /** Receipt artifact filenames the clone must re-mint; defaults to the attestation row.
   *  The caller adds the generation overlay name — it lives in `main/`, outside this layer. */
  readonly resealedArtifacts?: readonly string[]
  /** Deterministic fixture name only; omitted in production for a UUID generation. */
  readonly generation?: string
}

/** Clone the ACTIVE generation into a staged transaction and activate the result.
 *  Failure removes the stage and leaves the prior pointer untouched — the same
 *  point-of-no-return discipline `materializeProfile` keeps. */
export async function materializePackagedPluginGeneration(
  input: PackagedGenerationMaterializeInput,
): Promise<MaterializedProfile> {
  const generation = input.generation ?? randomUUID()
  if (!isProfileGenerationName(generation)) {
    throw new Error(`sage shell: invalid profile generation ${JSON.stringify(generation)}`)
  }
  await ensureSageDirectories(input.paths)
  // Fail closed rather than cloning a corrupt or absent activation.
  const active = await readActiveProfile(input.paths)
  if (active === null) {
    throw new Error('sage shell: no active profile generation to clone for a packaged install')
  }
  const destination = generationProfileDir(input.paths, generation)
  if (existsSync(destination)) {
    throw new Error(`sage shell: profile generation already exists: ${generation}`)
  }
  const stage = join(input.paths.stagingDir, `${generation}-${randomUUID()}`)
  const resealed = new Set<string>([
    PROFILE_MANIFEST_FILE,
    RUNTIME_ARTIFACT_ATTESTATION_FILE,
    ...(input.resealedArtifacts ?? []),
  ])
  let moved = false
  try {
    // Read the owned path list BEFORE cloning: the receipt is receipt-verified at boot,
    // and the clone carries the same bytes.
    const ownedPaths = await readOwnedReceiptPaths(active.profileDir, resealed)
    await mkdir(input.paths.stagingDir, { recursive: true, mode: 0o700 })
    await copyProfileTreeForStage(active.profileDir, stage)
    // The profile uses `nodeLinker: hoisted`: pnpm only writes what the lockfile
    // references and never garbage-collects top-level dirs, so a cloned
    // node_modules keeps uninstalled packages as orphans (PM15 residue finding).
    // Dropping it before applyInputs makes the stage's pnpm install rebuild
    // node_modules exactly from the rewritten lockfile — the only honest
    // residue-free uninstall. Store-hardlinked reinstall stays seconds-fast.
    await rm(join(stage, 'node_modules'), { recursive: true, force: true })
    for (const artifact of resealed) {
      if (artifact === PROFILE_MANIFEST_FILE) continue
      await rm(join(stage, artifact), { force: true })
    }
    await rm(join(stage, PROFILE_MANIFEST_FILE), { force: true })

    await input.applyInputs?.(stage)
    const expectedFiles = await snapshotOwnedPaths(stage, ownedPaths)
    await input.install?.(stage)
    // Same placement rule as materializeProfile: normalization runs inside the
    // transaction for EVERY install path, before the attestation observes the tree.
    normalizeInstalledProfile(join(stage, 'node_modules'))
    await assertOwnedFilesMatch(stage, expectedFiles)

    const ownedProfileDigest = computeOwnedProfileDigest(expectedFiles)
    const attestation = await createRuntimeArtifactAttestation({
      profileDir: stage,
      generation,
      ownedProfileDigest,
    })
    const verifiedAttestation = await verifyRuntimeArtifactAttestation({
      profileDir: stage,
      generation,
      ownedProfileDigest,
      expectedArtifactAttestationDigest: attestation.artifactAttestationDigest,
    })
    if (attestation.artifactSetDigest !== verifiedAttestation.artifactSetDigest
      || attestation.artifactAttestationDigest !== verifiedAttestation.artifactAttestationDigest) {
      throw new Error('sage shell: packaged generation artifact attestation changed during validation')
    }
    const attestationPath = join(stage, RUNTIME_ARTIFACT_ATTESTATION_FILE)
    assertRegularFile(attestationPath)
    const overlayFiles = (await input.mintCompatibilityOverlay?.({
      profileDir: stage,
      generation,
      artifactSetDigest: attestation.artifactSetDigest,
      paths: input.paths,
    }) ?? []).map((file) => {
      if (!isLiteralRelativePath(file.path) || file.path === PROFILE_MANIFEST_FILE
        || file.path === RUNTIME_ARTIFACT_ATTESTATION_FILE
        || expectedFiles.some((owned) => owned.path === file.path)) {
        throw new Error(`sage shell: compatibility overlay mint returned a reserved or unsafe receipt path: ${file.path}`)
      }
      const absolute = join(stage, file.path)
      assertRegularFile(absolute)
      return { path: file.path, sha256: sha256Hex(readFileSync(absolute)) }
    })
    const receiptFiles = [
      ...expectedFiles,
      { path: RUNTIME_ARTIFACT_ATTESTATION_FILE, sha256: sha256Hex(await readFile(attestationPath)) },
      ...overlayFiles,
    ].sort((left, right) => compareCodeUnits(left.path, right.path))
    const manifestSha256 = await writeProfileReceipt(stage, generation, receiptFiles)
    const verifiedManifestSha256 = await validateSealedProfileReceipt(stage, generation, receiptFiles)
    if (manifestSha256 !== verifiedManifestSha256) {
      throw new Error('sage shell: packaged generation receipt changed during validation')
    }
    if (existsSync(destination)) {
      throw new Error(`sage shell: profile generation already exists: ${generation}`)
    }
    await rename(stage, destination)
    moved = true
    await writeActivePointer(input.paths, {
      generation,
      manifestSha256,
      activatedAt: new Date().toISOString(),
    })
    return {
      generation,
      profileDir: destination,
      hostEntry: hostEntryPath(destination),
      overlay: overlayPath(destination),
      manifestSha256,
      artifactSetDigest: attestation.artifactSetDigest,
      artifactAttestationDigest: attestation.artifactAttestationDigest,
      installed: true,
    }
  } finally {
    if (!moved) await rm(stage, { recursive: true, force: true })
  }
}
