/** ADR-0518: the local-patch generation remint — the packaged lineage's only honest answer
 *  to `cordis.local.patch.yml` drift.
 *
 *  The patch file is a descriptor-face generation input, but `/.sage/extensions/mcp` mutates
 *  it outside any generation transaction. Without a remint the next boot observes a drifted
 *  runtime descriptor and every session send refuses `matrix-pair-not-found` — permanently in
 *  packaged lineage, where no seed/pnpm/materialize path exists.
 *
 *  A remint stages a NEW immutable generation: an APFS clone of the active one plus a freshly
 *  minted compatibility overlay (the T19 minter, predicting the post-write descriptor through
 *  an injected `readFileBytes` — no live mutation during prediction) plus a sealed
 *  `remint-context.json` row recording the patch digest the overlay was minted against. Boot
 *  acceptance compares that row against the current file: one sha256 decides sync, no re-mint.
 *
 *  Ordering is fail-closed: stage+seal touches nothing live; the patch write and the pointer
 *  activation are the only mutations, and a crash between them is healed by the next boot's
 *  `inspectGenerationPairing` → `ensureGenerationPairing` pass.
 */
import { randomUUID } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  LOCAL_PATCH_FILE,
  PROFILE_MANIFEST_FILE,
  generationProfileDir,
  isProfileGenerationName,
  readActiveProfile,
  readActiveProfilePointer,
  type ActiveProfile,
  type SagePaths,
} from '../../profile/paths.js'
import { PROFILE_MANIFEST_SCHEMA_VERSION, writeActivePointer } from '../../profile/materialize.js'
import { installBundledProfileTemplate, readTemplateManifest } from '../../profile/bundled-profile.js'
import { RUNTIME_ARTIFACT_ATTESTATION_FILE, writeRuntimeArtifactAttestation } from '../../profile/runtime-artifact-attestation.js'
import {
  REMINT_CONTEXT_FILE,
  readRemintContext,
  type RemintContext,
} from '../../profile/remint-context.js'

import {
  createGenerationMatrixOverlayMinter,
  GENERATION_MATRIX_OVERLAY_FILE,
  type GenerationMatrixOverlayMintRequest,
  type GenerationMatrixOverlayMintResult,
} from './generation-matrix-overlay.js'
import { isRecord } from '../../base/record.js'
import { sha256Hex } from '../../profile/digest.js'

export { REMINT_CONTEXT_FILE, readRemintContext } from '../../profile/remint-context.js'
export type { RemintContext, RemintContextRead } from '../../profile/remint-context.js'


/** The patch digest the descriptor sees: absent file and present-but-empty are NOT the same —
 *  `computeOverlayPolicyDigest` maps undefined → null and any bytes → sha256. */
export function localPatchDigest(patchBytes: Buffer | undefined): string {
  return patchBytes === undefined ? 'absent' : sha256Hex(patchBytes)
}

/** Deterministic per (active generation, patch state): identical requests reuse the name,
 *  different states can never collide. 8 + 40 chars stays well inside the 64-char grammar. */
export function remintGenerationName(activeGeneration: string, patchDigest: string): string {
  return `remint-${sha256Hex(`${activeGeneration}\n${patchDigest}`).slice(0, 40)}`
}

function localPatchPath(paths: SagePaths): string {
  return join(paths.root, LOCAL_PATCH_FILE)
}

function readLocalPatchBytes(paths: SagePaths): Buffer | undefined {
  try {
    return readFileSync(localPatchPath(paths))
  } catch {
    return undefined
  }
}

/* -------------------------------------------------------------------------- */
/*  Receipt reseal: carry the source rows verbatim, replace only the rows this */
/*  transaction owns. A fresh tree walk is WRONG here — generations legitimately */
/*  carry post-seal entries (pnpm `.bin` symlinks) the receipt never listed, and */
/*  listing a symlink would fail activation's assertRegularFile.               */
/* -------------------------------------------------------------------------- */

const REMINT_OWNED_PATHS = new Set([GENERATION_MATRIX_OVERLAY_FILE, REMINT_CONTEXT_FILE, PROFILE_MANIFEST_FILE, RUNTIME_ARTIFACT_ATTESTATION_FILE])

function readSourceReceiptRows(profileDir: string): { path: string; sha256: string }[] {
  const receipt: unknown = JSON.parse(readFileSync(join(profileDir, PROFILE_MANIFEST_FILE), 'utf8'))
  const files = isRecord(receipt) ? receipt.files : undefined
  if (!Array.isArray(files)) throw new Error('sage shell: remint source receipt carries no file list')
  return files.map((item) => {
    if (!isRecord(item) || typeof item.path !== 'string' || typeof item.sha256 !== 'string'
      || !/^[a-f0-9]{64}$/u.test(item.sha256)) {
      throw new Error('sage shell: remint source receipt has a malformed file row')
    }
    return { path: item.path, sha256: item.sha256 }
  })
}

async function resealedRows(input: {
  readonly stageDir: string
  readonly sourceRows: readonly { path: string; sha256: string }[]
}): Promise<{ path: string; sha256: string }[]> {
  const rows = input.sourceRows.filter((row) => !REMINT_OWNED_PATHS.has(row.path))
  for (const owned of [GENERATION_MATRIX_OVERLAY_FILE, REMINT_CONTEXT_FILE, RUNTIME_ARTIFACT_ATTESTATION_FILE]) {
    rows.push({ path: owned, sha256: sha256Hex(await readFile(join(input.stageDir, owned))) })
  }
  rows.sort((left, right) => left.path.localeCompare(right.path))
  return rows
}

async function writeResealedManifest(profileDir: string, generation: string, rows: readonly { path: string; sha256: string }[]): Promise<string> {
  const receipt = { schemaVersion: PROFILE_MANIFEST_SCHEMA_VERSION, generation, files: rows }
  const receiptPath = join(profileDir, PROFILE_MANIFEST_FILE)
  await writeFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 })
  return sha256Hex(await readFile(receiptPath))
}

function readSourceAttestation(profileDir: string): {
  readonly artifactSetDigest: string
  readonly installerMetadataDigest: string
  readonly ownedProfileDigest: string
} | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8'))
    if (isRecord(parsed)
      && typeof parsed.artifactSetDigest === 'string' && /^sha256:[0-9a-f]{64}$/u.test(parsed.artifactSetDigest)
      && typeof parsed.installerMetadataDigest === 'string' && /^sha256:[0-9a-f]{64}$/u.test(parsed.installerMetadataDigest)
      && typeof parsed.ownedProfileDigest === 'string' && /^sha256:[0-9a-f]{64}$/u.test(parsed.ownedProfileDigest)) {
      return {
        artifactSetDigest: parsed.artifactSetDigest,
        installerMetadataDigest: parsed.installerMetadataDigest,
        ownedProfileDigest: parsed.ownedProfileDigest,
      }
    }
  } catch { /* unreadable attestation degrades to a named refusal below */ }
  return undefined
}

/** Cheap generation-binding probe: does the attestation file declare THIS generation?
 *  'unknown' covers absent/unreadable — those fail closed downstream on their own. */
async function attestationBinding(profileDir: string, generation: string): Promise<'ok' | 'broken' | 'unknown'> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8'))
    if (isRecord(parsed) && parsed.generation === generation) return 'ok'
    return 'broken'
  } catch {
    return 'unknown'
  }
}

/** Re-seal a generation's artifact attestation for its own generation name, then reseal
 *  the receipt. Caller must already hold provenance (remint-context seal or the active
 *  pointer); the three artifact digests carry over from the existing attestation because
 *  `verifyRuntimeArtifactAttestation` re-observes the tree and fails closed on drift.
 *  Returns the new manifest sha, or undefined when the attestation cannot vouch. */
async function resealGenerationAttestation(input: {
  readonly profileDir: string
  readonly generation: string
}): Promise<string | undefined> {
  const source = readSourceAttestation(input.profileDir)
  if (source === undefined) return undefined
  const stagingDir = join(input.profileDir, `.reseal-${randomUUID()}`)
  try {
    // Stage the replacement attestation in an isolated sibling dir and atomically rename it over
    // the live file so a mid-reseal failure or crash never leaves an active generation unattested.
    await mkdir(stagingDir, { mode: 0o700 })
    await writeRuntimeArtifactAttestation({
      profileDir: stagingDir,
      generation: input.generation,
      ownedProfileDigest: source.ownedProfileDigest,
      artifactSetDigest: source.artifactSetDigest,
      installerMetadataDigest: source.installerMetadataDigest,
    })
    await rename(
      join(stagingDir, RUNTIME_ARTIFACT_ATTESTATION_FILE),
      join(input.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE),
    )
    await rm(stagingDir, { recursive: true, force: true })
    const rows = await resealedRows({
      stageDir: input.profileDir,
      sourceRows: readSourceReceiptRows(input.profileDir),
    })
    return await writeResealedManifest(input.profileDir, input.generation, rows)
  } catch {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => {})
    return undefined
  }
}

/* -------------------------------------------------------------------------- */
/*  Prepare: predict → stage → seal. Touches nothing live.                    */
/* -------------------------------------------------------------------------- */

export type GenerationRemintPlan =
  | { readonly kind: 'covered' }
  | {
      readonly kind: 'staged'
      readonly generation: string
      readonly manifestSha256: string
      /** The staged, receipt-sealed generation directory (under stagingDir). */
      readonly stageDir: string
      /** The disposable transaction directory holding stageDir — removed on commit. */
      readonly transactionDir: string
      /** Present when the generation dir already exists sealed for this state —
       *  commit then only re-activates the pointer, no rename. */
      readonly alreadyPlaced: boolean
    }
  | { readonly kind: 'refused'; readonly code: string; readonly detail?: string }

export interface GenerationRemintDeps {
  readonly now?: () => string
  /** Test seam: replaces the T19 minter (specs never need real publications). */
  readonly minter?: (request: GenerationMatrixOverlayMintRequest) => Promise<GenerationMatrixOverlayMintResult>
}

export async function prepareGenerationRemint(input: {
  readonly paths: SagePaths
  /** The post-write patch bytes; undefined means the file will be absent. */
  readonly patchBytes: Buffer | undefined
}, deps: GenerationRemintDeps = {}): Promise<GenerationRemintPlan> {
  const { paths } = input
  const now = deps.now ?? (() => new Date().toISOString())
  const active = await readActiveProfile(paths)
  if (active === null) return { kind: 'refused', code: 'remint-no-active-profile' }
  const patchDigest = localPatchDigest(input.patchBytes)
  const generation = remintGenerationName(active.generation, patchDigest)
  if (!isProfileGenerationName(generation)) return { kind: 'refused', code: 'remint-name-invalid' }
  const placedDir = generationProfileDir(paths, generation)
  // The chain's base is the first non-remint ancestor: a remint of a remint inherits the
  // recorded base so a shipped-template move is still detectable at boot.
  const activeContext = readRemintContext({ paths, profile: active })
  const baseGeneration = activeContext.state === 'read' ? activeContext.context.baseGeneration : active.generation

  const sourceAttestation = readSourceAttestation(active.profileDir)
  if (sourceAttestation === undefined) return { kind: 'refused', code: 'remint-attestation-unavailable' }

  // Idempotent replay: the deterministic name already sits sealed for this exact state.
  // Anything occupying the name that cannot prove the matching context is a conflict —
  // never a crash and never an overwrite of unverifiable bytes.
  if (existsSync(placedDir)) {
    try {
      const placedManifestSha = sha256Hex(readFileSync(join(placedDir, PROFILE_MANIFEST_FILE)))
      const placedProfile: ActiveProfile = { ...active, generation, profileDir: placedDir, manifestSha256: placedManifestSha }
      const context = readRemintContext({ paths, profile: placedProfile })
      if (context.state === 'read' && context.context.localPatchSha256 === patchDigest) {
        // The context seal proves provenance, but a generation minted before the
        // attestation rebind fix carries the SOURCE generation name — verify would
        // refuse it forever under this deterministic name. Repair in place: the
        // placed dir is never the active one (the name derives from active+digest).
        const binding = await attestationBinding(placedDir, generation)
        if (binding === 'ok') {
          return { kind: 'staged', generation, manifestSha256: placedManifestSha, stageDir: placedDir, transactionDir: dirname(placedDir), alreadyPlaced: true }
        }
        if (binding === 'broken') {
          const repairedSha = await resealGenerationAttestation({ profileDir: placedDir, generation })
          if (repairedSha !== undefined) {
            return { kind: 'staged', generation, manifestSha256: repairedSha, stageDir: placedDir, transactionDir: dirname(placedDir), alreadyPlaced: true }
          }
        }
      }
    } catch { /* unverifiable occupant falls through to the named conflict below */ }
    return { kind: 'refused', code: 'remint-generation-conflict' }
  }

  const transaction = join(paths.stagingDir, `remint-${randomUUID()}`)
  const stageDir = join(transaction, generation)
  const patchPath = localPatchPath(paths)
  const injectedRead = (absolutePath: string): Buffer => {
    if (absolutePath === patchPath) {
      if (input.patchBytes === undefined) throw new Error('sage shell: local patch absent')
      return input.patchBytes
    }
    return readFileSync(absolutePath)
  }
  const minter = deps.minter
    ?? ((request: GenerationMatrixOverlayMintRequest) =>
      createGenerationMatrixOverlayMinter({ now, readFileBytes: injectedRead })(request))

  try {
    await mkdir(transaction, { recursive: true, mode: 0o700 })
    await cp(active.profileDir, stageDir, {
      recursive: true,
      errorOnExist: true,
      verbatimSymlinks: true,
      mode: fsConstants.COPYFILE_FICLONE,
    })
    const mint = await minter({
      profileDir: stageDir,
      generation,
      artifactSetDigest: sourceAttestation.artifactSetDigest,
      paths,
    })
    if (mint.kind === 'skipped') {
      await rm(transaction, { recursive: true, force: true }).catch(() => undefined)
      if (mint.code === 'covered-by-shipped') return { kind: 'covered' }
      return { kind: 'refused', code: `remint-${mint.code}`, ...(mint.detail === undefined ? {} : { detail: mint.detail }) }
    }
    // The clone carried the source attestation bound to the SOURCE generation name —
    // verify would refuse it as generation-binding-mismatch. Re-seal for this
    // generation: the three digests carry over because the tree is a byte-copy the
    // source receipt already sealed, and boot verify re-observes the tree anyway.
    await rm(join(stageDir, RUNTIME_ARTIFACT_ATTESTATION_FILE))
    await writeRuntimeArtifactAttestation({
      profileDir: stageDir,
      generation,
      ownedProfileDigest: sourceAttestation.ownedProfileDigest,
      artifactSetDigest: sourceAttestation.artifactSetDigest,
      installerMetadataDigest: sourceAttestation.installerMetadataDigest,
    })
    const context: RemintContext = { schemaVersion: 1, localPatchSha256: patchDigest, baseGeneration }
    await writeFile(join(stageDir, REMINT_CONTEXT_FILE), `${JSON.stringify(context, null, 2)}\n`, { mode: 0o600 })
    // Reseal: source rows verbatim minus the files this transaction owns, plus fresh rows
    // for the overlay and the context. A missing overlay surfaces as a stage failure.
    const rows = await resealedRows({ stageDir, sourceRows: readSourceReceiptRows(active.profileDir) })
    const manifestSha256 = await writeResealedManifest(stageDir, generation, rows)
    return { kind: 'staged', generation, manifestSha256, stageDir, transactionDir: transaction, alreadyPlaced: false }
  } catch (error) {
    await rm(transaction, { recursive: true, force: true }).catch(() => undefined)
    return {
      kind: 'refused',
      code: 'remint-stage-failed',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Activate a staged plan: rename into the generations dir (unless already placed), then
 *  flip the pointer — the commit point. The running host is untouched; the next boot reads
 *  the new generation. */
export async function commitGenerationRemint(input: {
  readonly paths: SagePaths
  readonly plan: Extract<GenerationRemintPlan, { kind: 'staged' }>
  readonly now?: () => string
}): Promise<ActiveProfile> {
  const { paths, plan } = input
  const now = input.now ?? (() => new Date().toISOString())
  try {
    if (!plan.alreadyPlaced) {
      const destination = generationProfileDir(paths, plan.generation)
      if (existsSync(destination)) throw new Error(`sage shell: remint generation already exists: ${plan.generation}`)
      await rename(plan.stageDir, destination)
      await rm(plan.transactionDir, { recursive: true, force: true })
    }
    await writeActivePointer(paths, {
      generation: plan.generation,
      manifestSha256: plan.manifestSha256,
      activatedAt: now(),
    })
    const active = await readActiveProfile(paths)
    if (active === null || active.generation !== plan.generation) {
      throw new Error('sage shell: remint activation did not produce the expected active profile')
    }
    return active
  } catch (error) {
    if (!plan.alreadyPlaced) await rm(plan.transactionDir, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

/** Discard a staged plan whose live write never happened. */
export async function discardGenerationRemint(plan: Extract<GenerationRemintPlan, { kind: 'staged' }>): Promise<void> {
  if (plan.alreadyPlaced) return
  await rm(plan.transactionDir, { recursive: true, force: true }).catch(() => undefined)
}

/* -------------------------------------------------------------------------- */
/*  Boot-side: pairing inspection + ensure                                     */
/* -------------------------------------------------------------------------- */

export type GenerationPairingState =
  | { readonly kind: 'no-profile' }
  | { readonly kind: 'unreadable' }
  /** Active generation is remint-lineage (context row present and seal-valid). */
  | { readonly kind: 'remint'; readonly sync: 'in-sync' | 'needs-remint'; readonly context: RemintContext }
  /** Active generation carries no context row (template, materialize, or plugin mint). */
  | { readonly kind: 'plain'; readonly needsRemint: boolean }

export async function inspectGenerationPairing(input: {
  readonly paths: SagePaths
}): Promise<GenerationPairingState> {
  // Pairing is a pointer+receipt question, not an activation: readActiveProfilePointer plus
  // the context reader's own manifest-seal check answer it without paying the full
  // 38k-row tree verification every boot. A generation corrupt outside the sealed rows
  // still fails honestly at host launch — pairing never hides that.
  const pointer = await readActiveProfilePointer(input.paths)
  if (pointer === null) return { kind: 'no-profile' }
  const profile: ActiveProfile = {
    generation: pointer.generation,
    profileDir: generationProfileDir(input.paths, pointer.generation),
    manifestSha256: pointer.manifestSha256,
    activatedAt: pointer.activatedAt,
  }
  const patchBytes = readLocalPatchBytes(input.paths)
  const patchDigest = localPatchDigest(patchBytes)
  const context = readRemintContext({ paths: input.paths, profile })
  // A broken seal means the generation's own receipt cannot vouch for its rows — fail closed:
  // no remint over unverifiable bytes, the existing profile stays and sends refuse honestly.
  if (context.state === 'broken') return { kind: 'unreadable' }
  if (context.state === 'read') {
    const sync = context.context.localPatchSha256 === patchDigest || patchBytes === undefined
      // Patch removed after a remint: the descriptor returns to the clean face the shipped
      // matrix covers — the stale overlay is inert, sends pair. Only a PRESENT patch can drift.
      ? 'in-sync' as const
      : 'needs-remint' as const
    return { kind: 'remint', sync, context: context.context }
  }
  return { kind: 'plain', needsRemint: patchBytes !== undefined }
}

export type EnsurePairingOutcome =
  | { readonly kind: 'in-sync' }
  | { readonly kind: 'repaired' }
  | { readonly kind: 'not-needed' }
  | { readonly kind: 'reminted'; readonly generation: string }
  | { readonly kind: 'covered' }
  | { readonly kind: 'refused'; readonly code: string; readonly detail?: string }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'no-profile' }

/** Boot-time heal: re-remint when the active generation cannot vouch for the current patch
 *  bytes. Best-effort — a refusal keeps the existing profile and the named send refusal stays
 *  honest; boot never fails on pairing. */
export async function ensureGenerationPairing(input: {
  readonly paths: SagePaths
  readonly deps?: GenerationRemintDeps
}): Promise<EnsurePairingOutcome> {
  const state = await inspectGenerationPairing({ paths: input.paths })
  switch (state.kind) {
    case 'no-profile': return { kind: 'no-profile' }
    case 'unreadable': return { kind: 'unreadable' }
    case 'remint':
      if (state.sync === 'in-sync') {
        // A remint minted before the attestation rebind fix is in-sync on the patch
        // yet permanently refuses runtime inventory (generation-binding-mismatch).
        // The context seal proves provenance, so re-seal the attestation in place.
        const pointer = await readActiveProfilePointer(input.paths)
        if (pointer !== null
          && await attestationBinding(generationProfileDir(input.paths, pointer.generation), pointer.generation) === 'broken') {
          const repairedSha = await resealGenerationAttestation({
            profileDir: generationProfileDir(input.paths, pointer.generation),
            generation: pointer.generation,
          })
          if (repairedSha === undefined) return { kind: 'refused', code: 'remint-attestation-unavailable' }
          try {
            await writeActivePointer(input.paths, {
              generation: pointer.generation,
              manifestSha256: repairedSha,
              activatedAt: (input.deps?.now ?? (() => new Date().toISOString()))(),
            })
            return { kind: 'repaired' }
          } catch (error) {
            return {
              kind: 'refused',
              code: 'remint-commit-failed',
              detail: error instanceof Error ? error.message : String(error),
            }
          }
        }
        return { kind: 'in-sync' }
      }
      break
    case 'plain':
      if (!state.needsRemint) return { kind: 'not-needed' }
      break
  }
  const patchBytes = readLocalPatchBytes(input.paths)
  const plan = await prepareGenerationRemint({ paths: input.paths, patchBytes }, input.deps)
  if (plan.kind === 'covered') return { kind: 'covered' }
  if (plan.kind === 'refused') return { kind: 'refused', code: plan.code, ...(plan.detail === undefined ? {} : { detail: plan.detail }) }
  try {
    const active = await commitGenerationRemint({ paths: input.paths, plan, ...(input.deps?.now === undefined ? {} : { now: input.deps.now }) })
    return { kind: 'reminted', generation: active.generation }
  } catch (error) {
    return {
      kind: 'refused',
      code: 'remint-commit-failed',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Write-path port: predict → caller writes → commit                          */
/* -------------------------------------------------------------------------- */

export type LocalPatchWriteOutcome =
  | { readonly kind: 'applied'; readonly generation: string | null }
  | { readonly kind: 'covered' }
  | { readonly kind: 'refused'; readonly code: string; readonly detail?: string }

/** The single seam local-patch writers call. `writePatch` performs the actual file mutation
 *  and reports success; it runs only after the remint plan is sealed (or coverage proven),
 *  and the pointer activates immediately after. A writePatch failure discards the stage. */
export async function applyLocalPatchRemint(input: {
  readonly paths: SagePaths
  readonly patchBytes: Buffer | undefined
  readonly writePatch: () => boolean
}, deps: GenerationRemintDeps = {}): Promise<LocalPatchWriteOutcome> {
  const plan = await prepareGenerationRemint({ paths: input.paths, patchBytes: input.patchBytes }, deps)
  if (plan.kind === 'refused') return { kind: 'refused', code: plan.code, ...(plan.detail === undefined ? {} : { detail: plan.detail }) }
  if (plan.kind === 'covered') {
    return input.writePatch() ? { kind: 'covered' } : { kind: 'refused', code: 'remint-patch-write-failed' }
  }
  if (!input.writePatch()) {
    await discardGenerationRemint(plan)
    return { kind: 'refused', code: 'remint-patch-write-failed' }
  }
  try {
    const active = await commitGenerationRemint({
      paths: input.paths,
      plan,
      ...(deps.now === undefined ? {} : { now: deps.now }),
    })
    return { kind: 'applied', generation: active.generation }
  } catch (error) {
    return {
      kind: 'refused',
      code: 'remint-commit-failed',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Boot reconcile: template-install guard + pairing ensure                    */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/*  In-stage template remint seal: one copy on packaged first launch          */
/* -------------------------------------------------------------------------- */

/** Seal an already staged, template-verified generation as the remint generation for the
 *  current local patch bytes. The caller (installBundledProfileTemplate) copies the signed
 *  template once, this function mints the overlay and reseals attestation/context/receipt in
 *  place, and activation publishes the final deterministic remint generation name — avoiding
 *  the second full-tree clone and re-verification that a post-install pairing pass would pay. */
export async function finalizeBundledTemplateStage(input: {
  readonly paths: SagePaths
  readonly stageDir: string
  readonly templateGeneration: string
  readonly templateManifestSha256: string
  readonly patchBytes: Buffer | undefined
}, deps: GenerationRemintDeps = {}): Promise<{ readonly generation: string; readonly manifestSha256: string }> {
  if (input.patchBytes === undefined) {
    return { generation: input.templateGeneration, manifestSha256: input.templateManifestSha256 }
  }
  const patchDigest = localPatchDigest(input.patchBytes)
  const generation = remintGenerationName(input.templateGeneration, patchDigest)
  if (!isProfileGenerationName(generation)) {
    throw new Error('sage shell: remint generation name is invalid')
  }
  const sourceAttestation = readSourceAttestation(input.stageDir)
  if (sourceAttestation === undefined) {
    throw new Error('sage shell: bundled profile attestation is unavailable for remint')
  }
  const now = deps.now ?? (() => new Date().toISOString())
  const patchPath = localPatchPath(input.paths)
  const injectedRead = (absolutePath: string): Buffer => {
    if (absolutePath === patchPath) {
      if (input.patchBytes === undefined) throw new Error('sage shell: local patch absent')
      return input.patchBytes
    }
    return readFileSync(absolutePath)
  }
  const minter = deps.minter
    ?? ((request: GenerationMatrixOverlayMintRequest) =>
      createGenerationMatrixOverlayMinter({ now, readFileBytes: injectedRead })(request))
  const mint = await minter({
    profileDir: input.stageDir,
    generation,
    artifactSetDigest: sourceAttestation.artifactSetDigest,
    paths: input.paths,
  })
  if (mint.kind === 'skipped') {
    // No overlay is minted (covered-by-shipped or unprovable): keep the verified plain template
    // activation and let ensureGenerationPairing answer covered/refused with the normal rules.
    return { generation: input.templateGeneration, manifestSha256: input.templateManifestSha256 }
  }
  await rm(join(input.stageDir, RUNTIME_ARTIFACT_ATTESTATION_FILE))
  await writeRuntimeArtifactAttestation({
    profileDir: input.stageDir,
    generation,
    ownedProfileDigest: sourceAttestation.ownedProfileDigest,
    artifactSetDigest: sourceAttestation.artifactSetDigest,
    installerMetadataDigest: sourceAttestation.installerMetadataDigest,
  })
  const context: RemintContext = { schemaVersion: 1, localPatchSha256: patchDigest, baseGeneration: input.templateGeneration }
  await writeFile(join(input.stageDir, REMINT_CONTEXT_FILE), `${JSON.stringify(context, null, 2)}\n`, { mode: 0o600 })
  const rows = await resealedRows({ stageDir: input.stageDir, sourceRows: readSourceReceiptRows(input.stageDir) })
  const manifestSha256 = await writeResealedManifest(input.stageDir, generation, rows)
  return { generation, manifestSha256 }
}

/** The boot sequence's generation-facing half, kept out of `main/index.ts` for the
 *  line budget: in packaged lineage a remint generation whose base still matches the
 *  shipped template must NOT be "upgraded" back to it (D3); every lineage then gets
 *  one `ensureGenerationPairing` pass to heal residual patch drift. Best-effort —
 *  refusals surface through `write`, boot itself never fails on pairing. */
export async function reconcileGenerationPairingAtBoot(input: {
  readonly paths: SagePaths
  readonly templateRoot: string
  readonly packaged: boolean
  readonly write?: (line: string) => void
  readonly deps?: GenerationRemintDeps
}): Promise<void> {
  const write = input.write ?? (() => undefined)
  if (input.packaged) {
    const pairing = await inspectGenerationPairing({ paths: input.paths })
    const templateMoved = pairing.kind === 'remint'
      && pairing.context.baseGeneration !== (await readTemplateManifest(input.templateRoot)).generation
    if (pairing.kind !== 'remint' || templateMoved) {
      const patchBytes = readLocalPatchBytes(input.paths)
      const profile = await installBundledProfileTemplate({
        paths: input.paths,
        templateRoot: input.templateRoot,
        finalizeStage: (stage) => finalizeBundledTemplateStage({
          paths: input.paths,
          stageDir: stage.stageDir,
          templateGeneration: stage.templateGeneration,
          templateManifestSha256: stage.templateManifestSha256,
          patchBytes,
        }, input.deps),
      })
      write(`sage shell: bundled profile ${profile.state}\n`)
    } else {
      // A reminted generation whose base still matches the shipped template is already
      // installed and must not be upgraded back to it (ADR-0518 D3). Keep the existing
      // launch-readiness marker so packaging acceptance observes the same contract as a
      // plain installed profile.
      write('sage shell: bundled profile existing\n')
    }
  }
  const ensured = await ensureGenerationPairing({
    paths: input.paths,
    ...(input.deps === undefined ? {} : { deps: input.deps }),
  })
  if (ensured.kind === 'reminted') {
    write(`sage shell: generation reminted for local patch (${ensured.generation})\n`)
  } else if (ensured.kind === 'repaired') {
    write('sage shell: generation attestation repaired\n')
  } else if (ensured.kind === 'refused') {
    write(`sage shell: generation pairing refused (${ensured.code})\n`)
  }
}

// BUG-5.3: process-wide per-root mutex shared by all writers of `cordis.local.patch.yml` and
// generation remint (mcp.ts + plugin-install.ts) so concurrent mutations never interleave or drop updates.
const localPatchQueues = new Map<string, Promise<void>>()
export function withLocalPatchMutex<T>(sageRoot: string, run: () => Promise<T>): Promise<T> {
  const prev = localPatchQueues.get(sageRoot) ?? Promise.resolve()
  const next = prev.then(run, run)
  const tail = next.then(() => undefined, () => undefined)
  localPatchQueues.set(sageRoot, tail)
  void tail.finally(() => {
    if (localPatchQueues.get(sageRoot) === tail) localPatchQueues.delete(sageRoot)
  })
  return next
}
