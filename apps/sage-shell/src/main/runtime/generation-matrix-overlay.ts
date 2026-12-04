/** T19 (ADR-0490): the generation-scoped compatibility overlay.
 *
 *  The shipped matrix pairs published target semantics with the CLEAN-ROOT runtime
 *  descriptor. A generation materialized with root-local inputs (the plugin ledger's
 *  `cordis.local.patch.yml` mounts, `plugin-installs.json`) observes a different
 *  descriptor, so the shipped matrix can only answer `matrix-pair-not-found`.
 *
 *  Direction A: the materialize pipeline itself mints one sealed matrix artifact —
 *  the same `sage.compatibility-matrix.v2` forma the shipped publication carries —
 *  inside the generation tree at `compatibility-matrix-overlay.json`. The file is a
 *  receipt row: `readGenerationProfile` verifies its bytes against the sealed manifest
 *  at every inventory read, and the admission-time loader below re-verifies
 *  manifest-sha + row-sha against the observed evidence's `receiptDigest` on each read.
 *  A minted artifact therefore binds exactly three facts: the generation's runtime
 *  descriptor (inside its rules), the receipt seal (its file row), and the shipped
 *  revocation source (the provider it builds).
 *
 *  Binding discipline:
 *  - Mint happens only when the shipped matrix does NOT already cover every declared
 *    pair — a clean root produces no local revision and keeps shipped-only behavior.
 *  - The overlay can only be consulted after the shipped matrix answered
 *    `matrix-pair-not-found`; it can never replace, weaken, or out-vote the shipped
 *    artifact. Revocation entries still apply through the shared revocation source.
 *  - The descriptor is PREDICTED, not observed: the mint recomputes every digest face
 *    from the staged bytes (PMAP rows, presets manifest, capability snapshot, overlay,
 *    root-local patch, artifact-set digest, harness version) and predicts the
 *    `agent-preset-registry` default from the boot-order patch layers. Any input the
 *    static scan cannot prove degrades to a skip — a generation with no overlay —
 *    never a guessed pair.
 *  - Overlay bytes are immutable with the generation; a new generation mints anew.
 */
import { readFileSync } from 'node:fs'
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { overlayPath } from '../../profile/layout.js'
import {
  LOCAL_PATCH_FILE,
  PROFILE_MANIFEST_FILE,
  SETTINGS_PATCH_FILE,
  generationProfileDir,
  isProfileGenerationName,
  type SagePaths,
} from '../../profile/paths.js'
import type { CapabilityRegistrySnapshotV1 } from '../../security/capability-registry.js'
import {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
  computeRuntimeDescriptorDigestV2,
  type CompatibilityMatrixRuleV2,
  type CompatibilityMatrixV2,
  type RuntimeDescriptorV2,
} from '../../security/compatibility.js'
import {
  createBundledCompatibilityMatrixProviderV2,
  parseCompatibilityMatrixBundleV2,
  sealCompatibilityMatrixBundleV2,
  type CompatibilityMatrixProviderV2,
  type CompatibilityMatrixRevocationSourceV2,
} from '../../security/compatibility-matrix-provider.js'
import {
  loadSessionPromptCapabilityRegistry,
  loadSessionPromptCompatibilityPublication,
  loadSessionPromptRequirementBundle,
} from './publication-bundle.js'
import {
  collectPmapEvidence,
  resolveBundlePatchLayers,
  scanAgentPresetRegistryDefault,
  type PmapFsPorts,
  type PmapLayer,
} from './runtime-inventory-pmap.js'
import {
  buildCapabilityDescriptors,
  computeDescriptorBody,
  pmapRowsComplete,
  presetMembers,
  readPresetsManifest,
} from './runtime-inventory-provider.js'
import { sha256Hex } from '../../profile/digest.js'
import { computeTargetSemanticFromRequirement } from './target-requirement-candidate.js'
import { isRecord } from '../../base/record.js'

/** The receipt-listed overlay artifact — one sealed matrix bundle per generation. */
export const GENERATION_MATRIX_OVERLAY_FILE = 'compatibility-matrix-overlay.json'

/** The harness home patch layer's fixed name (upstream `join(context.home, 'cordis.patch.yml')`). */
const HOME_PATCH_FILE = 'cordis.patch.yml'


/* -------------------------------------------------------------------------- */
/*  Admission-side: receipt-bound overlay load                                 */
/* -------------------------------------------------------------------------- */

export interface GenerationMatrixOverlay {
  readonly provider: CompatibilityMatrixProviderV2
  readonly matrixId: string
  readonly bundleId: string
}

export type GenerationMatrixOverlayLoad =
  | {
      /** `overlay` is undefined for generations materialized before T19 — the receipt
       *  has no overlay row, which is a legal old generation, not a seal failure. */
      readonly ok: true
      readonly overlay: GenerationMatrixOverlay | undefined
    }
  | {
      /** The receipt advertises the row but the bytes disagree, or the manifest no
       *  longer matches the observed seal. Fail closed — never resolve an overlay
       *  the generation's own seal cannot vouch for. */
      readonly ok: false
      readonly code: 'generation-overlay-seal-broken' | 'generation-overlay-invalid'
      readonly reason: string
    }

/** Read the generation-local overlay bound to the observed receipt seal.
 *
 *  `manifestSha256` must come from the trusted observation (`evidence.receiptDigest`)
 *  — it is the anchor this read verifies against. The check is deliberately the same
 *  two-level seal `readGenerationProfile` applies, narrowed to this file: manifest
 *  bytes re-hash to the observed digest, then the overlay file re-hashes to its
 *  receipt row. A post-observation edit to either breaks the seal and fails closed. */
export function loadGenerationMatrixOverlay(input: {
  readonly paths: SagePaths
  readonly generation: string
  readonly manifestSha256: string
  readonly revocationSource: CompatibilityMatrixRevocationSourceV2
  readonly readFileBytes?: (absolutePath: string) => Buffer
}): GenerationMatrixOverlayLoad {
  const readFileBytes = input.readFileBytes ?? ((absolutePath: string) => readFileSync(absolutePath))
  if (!isProfileGenerationName(input.generation) || !/^[a-f0-9]{64}$/u.test(input.manifestSha256)) {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'invalid generation identity' }
  }
  const profileDir = generationProfileDir(input.paths, input.generation)
  let manifestBytes: Buffer
  try {
    manifestBytes = readFileBytes(join(profileDir, PROFILE_MANIFEST_FILE))
  } catch {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'generation receipt is unreadable' }
  }
  if (sha256Hex(manifestBytes) !== input.manifestSha256) {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'generation receipt no longer matches the observed seal' }
  }
  let receipt: unknown
  try {
    receipt = JSON.parse(manifestBytes.toString('utf8'))
  } catch {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'generation receipt is unparseable' }
  }
  const files = isRecord(receipt) && isRecord(receipt) ? receipt.files : undefined
  if (!Array.isArray(files)) {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'generation receipt carries no file list' }
  }
  const row = files.find((item) => isRecord(item) && item.path === GENERATION_MATRIX_OVERLAY_FILE)
  if (row === undefined) return { ok: true, overlay: undefined }
  if (!isRecord(row) || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(row.sha256)) {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'overlay receipt row is malformed' }
  }
  let overlayBytes: Buffer
  try {
    overlayBytes = readFileBytes(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE))
  } catch {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'receipt lists the overlay but the file is unreadable' }
  }
  if (sha256Hex(overlayBytes) !== row.sha256) {
    return { ok: false, code: 'generation-overlay-seal-broken', reason: 'overlay bytes no longer match the receipt seal' }
  }
  let value: unknown
  try {
    value = JSON.parse(overlayBytes.toString('utf8'))
  } catch {
    return { ok: false, code: 'generation-overlay-invalid', reason: 'overlay is not valid JSON' }
  }
  const bundle = parseCompatibilityMatrixBundleV2(value)
  if (!bundle.ok) {
    return { ok: false, code: 'generation-overlay-invalid', reason: `${bundle.code}: ${bundle.reason}` }
  }
  if (bundle.value.artifacts.length !== 1) {
    return { ok: false, code: 'generation-overlay-invalid', reason: 'overlay must carry exactly one matrix artifact' }
  }
  return {
    ok: true,
    overlay: {
      provider: createBundledCompatibilityMatrixProviderV2(bundle.value, input.revocationSource),
      matrixId: bundle.value.artifacts[0]!.matrixId,
      bundleId: bundle.value.bundleId,
    },
  }
}

/** The bootstrap seam: bind the receipt-bound load to the live observation. The evidence
 *  supplies the generation identity and the receipt seal (`receiptDigest` is
 *  `sha256:`-prefixed; the loader re-hashes the manifest against it before trusting any
 *  row). A failed publication means no overlay read ever — shipped-only behavior. */
export function createGenerationMatrixOverlayLoader(input: {
  readonly paths: SagePaths
  readonly publication: {
    readonly ok: boolean
    readonly revocationSource?: CompatibilityMatrixRevocationSourceV2
  }
}): ((observation: {
  readonly evidence: { readonly activeGeneration: string; readonly receiptDigest: string }
}) => GenerationMatrixOverlayLoad) | undefined {
  if (!input.publication.ok || input.publication.revocationSource === undefined) return undefined
  const revocationSource = input.publication.revocationSource
  return (observation) => loadGenerationMatrixOverlay({
    paths: input.paths,
    generation: observation.evidence.activeGeneration,
    manifestSha256: observation.evidence.receiptDigest.slice('sha256:'.length),
    revocationSource,
  })
}

/* -------------------------------------------------------------------------- */
/*  Materialize-side: descriptor prediction + artifact mint                    */
/* -------------------------------------------------------------------------- */

export interface GenerationMatrixOverlayMintRequest {
  /** The staged generation directory (post-install, pre-receipt). */
  readonly profileDir: string
  readonly generation: string
  /** The sealed attestation's artifact-set digest — the descriptor's host/harness
   *  artifact face, identical to what the boot projection will observe. */
  readonly artifactSetDigest: string
  readonly paths: SagePaths
}

export type GenerationMatrixOverlaySkipCode =
  /** Shipped publications could not be loaded or parsed — never mint on guesswork. */
  | 'publication-unavailable'
  /** No `agent-preset-registry` row survives the boot layers — the runtime-effective
   *  observation cannot exist, so no descriptor can be predicted. */
  | 'preset-registry-unmounted'
  /** The registry default cannot be statically predicted (unparsable config, no
   *  declared default, or the predicted default is absent from the static roster). */
  | 'preset-default-unpredictable'
  /** A descriptor input failed (PMAP rows incomplete, presets manifest missing,
   *  harness version unreadable, overlay unreadable, capability invalid). */
  | 'descriptor-uncomputable'
  /** Every published pair already resolves against the shipped artifact — a clean
   *  root must not produce a local revision. */
  | 'covered-by-shipped'

export type GenerationMatrixOverlayMintResult =
  | {
      readonly kind: 'minted'
      /** Receipt rows the caller must seal — exactly the overlay file. */
      readonly files: readonly { readonly path: string; readonly sha256: string }[]
      readonly matrixId: string
      readonly bundleId: string
      readonly runtimeDescriptorDigest: string
    }
  | { readonly kind: 'skipped'; readonly code: GenerationMatrixOverlaySkipCode; readonly detail?: string }

export interface GenerationMatrixOverlayMinterDeps {
  /** Stamps the PMAP evidence rows and selects the effective capability set. The
   *  descriptor itself is instant-independent; capability ENTRY windows that cross
   *  between mint and boot are the one irreducible drift (documented, fail-closed). */
  readonly now: () => string
  /** Test seam: the publications base directory (defaults to the shipped tree). */
  readonly publicationsBaseDir?: string
  readonly fs?: PmapFsPorts
  readonly readFileBytes?: (absolutePath: string) => Buffer
}

function realFs(): PmapFsPorts {
  return {
    readFileBytes: (path) => readFile(path),
    listDirectory: async (path) => (await readdir(path, { withFileTypes: true })).map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
      isSymbolicLink: entry.isSymbolicLink(),
    })),
    realpath: (path) => realpath(path),
  }
}

function readOptional(readFileBytes: (path: string) => Buffer, path: string): Buffer | undefined {
  try {
    return readFileBytes(path)
  } catch {
    return undefined
  }
}

function readHarnessVersion(readFileBytes: (path: string) => Buffer, profileDir: string): string | undefined {
  try {
    const manifest: unknown = JSON.parse(readFileBytes(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')).toString('utf8'))
    if (isRecord(manifest) && typeof manifest.version === 'string' && manifest.version !== '') return manifest.version
  } catch { /* unreadable manifests degrade below */ }
  return undefined
}

/** The boot-order scan layers: bundle patches, then the settings document, the
 *  harness home patch, the shell overlay, and the root-local patch (upstream
 *  `readProfilePatches` order; the in-generation user layer stays excluded — a
 *  non-empty one is a boot error under ADR-0339, not a predictable input). */
async function bootScanLayers(input: {
  readonly profileDir: string
  readonly paths: SagePaths
  readonly fs: PmapFsPorts
  readonly readFileBytes: (path: string) => Buffer
  readonly overlayBytes: Buffer
  readonly localPatchBytes: Buffer | undefined
}): Promise<{ readonly kind: 'resolved'; readonly layers: readonly Pick<PmapLayer, 'label' | 'bytes'>[] }
  | { readonly kind: 'unresolved'; readonly source: string }> {
  const profileRealRoot = await input.fs.realpath(input.profileDir)
  const bundleLayers = await resolveBundlePatchLayers({ profileDir: input.profileDir, fs: input.fs }, profileRealRoot)
  if (bundleLayers.kind === 'unresolved') return bundleLayers
  const layers: Pick<PmapLayer, 'label' | 'bytes'>[] = [...bundleLayers.layers]
  const settingsBytes = readOptional(input.readFileBytes, join(input.paths.root, SETTINGS_PATCH_FILE))
  if (settingsBytes !== undefined) layers.push({ label: `root:${SETTINGS_PATCH_FILE}`, bytes: settingsBytes })
  const homeBytes = readOptional(input.readFileBytes, join(input.paths.harnessHome, HOME_PATCH_FILE))
  if (homeBytes !== undefined) layers.push({ label: `home:${HOME_PATCH_FILE}`, bytes: homeBytes })
  layers.push({ label: 'profile:sage-host/shell.cordis.patch.yml', bytes: input.overlayBytes })
  if (input.localPatchBytes !== undefined) layers.push({ label: `root:${LOCAL_PATCH_FILE}`, bytes: input.localPatchBytes })
  return { kind: 'resolved', layers }
}

/**
 * Build the materialize-time mint. The returned port is what `materializeProfile`
 * calls between attestation verification and receipt sealing: it predicts the
 * generation's runtime descriptor from the staged bytes, checks whether the shipped
 * matrix already covers every published pair, and — only when a pair is uncovered —
 * writes one sealed matrix bundle pairing each published target semantic with the
 * predicted descriptor, copying the shipped artifact's validity window.
 */
export function createGenerationMatrixOverlayMinter(
  deps: GenerationMatrixOverlayMinterDeps,
): (request: GenerationMatrixOverlayMintRequest) => Promise<GenerationMatrixOverlayMintResult> {
  const fs = deps.fs ?? realFs()
  const readFileBytes = deps.readFileBytes ?? ((absolutePath: string) => readFileSync(absolutePath))
  const publicationOptions = deps.publicationsBaseDir === undefined ? {} : { baseDir: deps.publicationsBaseDir }
  return async (request) => {
    const requirement = loadSessionPromptRequirementBundle(publicationOptions)
    const publication = loadSessionPromptCompatibilityPublication(publicationOptions)
    const registryPublication = loadSessionPromptCapabilityRegistry(publicationOptions)
    if (!requirement.ok) return { kind: 'skipped', code: 'publication-unavailable', detail: `requirement: ${requirement.reason}` }
    if (!publication.ok) return { kind: 'skipped', code: 'publication-unavailable', detail: `matrix: ${publication.reason}` }
    if (!registryPublication.ok) return { kind: 'skipped', code: 'publication-unavailable', detail: `registry: ${registryPublication.reason}` }
    // The loader already kernel-parsed and re-sealed the snapshot — reassemble the
    // sealed shape it proved rather than parsing the body a second time.
    const snapshot: CapabilityRegistrySnapshotV1 = {
      ...registryPublication.snapshotBody,
      snapshotId: registryPublication.snapshotId,
    }

    // Descriptor inputs — the same faces the runtime inventory assembles, read from
    // the staged tree instead of the observed one.
    let rows: Awaited<ReturnType<typeof collectPmapEvidence>>
    try {
      rows = await collectPmapEvidence({ profileDir: request.profileDir, fs, now: deps.now })
    } catch {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'pmap observation failed' }
    }
    if (!pmapRowsComplete(rows)) {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'pmap rows incomplete' }
    }
    const presetsManifest = readPresetsManifest(readFileBytes, request.profileDir)
    if (presetsManifest === undefined) {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'presets manifest unavailable' }
    }
    const harnessVersion = readHarnessVersion(readFileBytes, request.profileDir)
    if (harnessVersion === undefined) {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'harness version unavailable' }
    }
    let overlayBytes: Buffer
    try {
      overlayBytes = readFileBytes(overlayPath(request.profileDir))
    } catch {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'shell overlay unavailable' }
    }
    const localPatchBytes = readOptional(readFileBytes, join(request.paths.root, LOCAL_PATCH_FILE))

    // Predict the registry's boot default from the boot-order layers.
    const scan = await bootScanLayers({
      profileDir: request.profileDir,
      paths: request.paths,
      fs,
      readFileBytes,
      overlayBytes,
      localPatchBytes,
    })
    if (scan.kind === 'unresolved') {
      return { kind: 'skipped', code: 'preset-default-unpredictable', detail: `layer unreadable: ${scan.source}` }
    }
    const registry = scanAgentPresetRegistryDefault(scan.layers)
    if (registry.kind === 'unmounted') return { kind: 'skipped', code: 'preset-registry-unmounted' }
    if (registry.kind === 'unresolvable') {
      return { kind: 'skipped', code: 'preset-default-unpredictable', detail: `unparsable config at ${registry.source}` }
    }
    const defaultPresetId = registry.defaultPresetId
    if (defaultPresetId === undefined) {
      return { kind: 'skipped', code: 'preset-default-unpredictable', detail: 'no default declared' }
    }
    if (!presetMembers(rows).some((member) => member.id === defaultPresetId)) {
      return { kind: 'skipped', code: 'preset-default-unpredictable', detail: 'predicted default is absent from the static roster' }
    }

    let capabilities: ReturnType<typeof buildCapabilityDescriptors>
    try {
      capabilities = buildCapabilityDescriptors(snapshot, deps.now())
    } catch {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'capability set invalid' }
    }
    let descriptorBody: ReturnType<typeof computeDescriptorBody>
    try {
      descriptorBody = computeDescriptorBody({
        rows,
        presetsManifest,
        capabilities,
        overlayBytes,
        localPatchBytes,
        artifactSetDigest: request.artifactSetDigest,
        harnessVersion,
        defaultPresetId,
      })
    } catch {
      return { kind: 'skipped', code: 'descriptor-uncomputable', detail: 'descriptor assembly failed' }
    }
    const runtimeDescriptorDigest = computeRuntimeDescriptorDigestV2(descriptorBody)
    const descriptor: RuntimeDescriptorV2 = { ...descriptorBody, runtimeDescriptorDigest }

    // Shipped coverage: a pair the shipped artifact already answers needs no local
    // revision — this is what keeps a clean root overlay-free.
    const shippedPairs = new Set<string>()
    for (const artifact of publication.bundle.artifacts) {
      const parsed: unknown = JSON.parse(artifact.canonicalMatrix)
      if (!isRecord(parsed) || !Array.isArray(parsed.rules)) continue
      for (const rule of parsed.rules) {
        if (isRecord(rule) && typeof rule.targetSemanticDigest === 'string' && typeof rule.runtimeDescriptorDigest === 'string') {
          shippedPairs.add(`${rule.targetSemanticDigest}${rule.runtimeDescriptorDigest}`)
        }
      }
    }
    const uncovered = requirement.snapshot.entries
      .map((entry) => ({
        entry,
        targetSemanticDigest: computeTargetSemanticFromRequirement(entry, descriptor).targetSemanticDigest,
      }))
      .filter(({ targetSemanticDigest }) =>
        !shippedPairs.has(`${targetSemanticDigest}${runtimeDescriptorDigest}`))
    if (uncovered.length === 0) return { kind: 'skipped', code: 'covered-by-shipped' }

    // The local artifact inherits the shipped matrix's issuer and validity window —
    // a local revision lives and dies with the publication line it extends.
    const shippedArtifact = publication.bundle.artifacts.find((artifact) => artifact.matrixId === publication.matrixId)
    if (shippedArtifact === undefined) {
      return { kind: 'skipped', code: 'publication-unavailable', detail: 'shipped matrix artifact is absent from its own bundle' }
    }
    const shippedMatrix: unknown = JSON.parse(shippedArtifact.canonicalMatrix)
    if (!isRecord(shippedMatrix) || !isRecord(shippedMatrix.issuer)
      || typeof shippedMatrix.issuer.version !== 'string'
      || typeof shippedMatrix.validFrom !== 'string' || typeof shippedMatrix.expiresAt !== 'string') {
      return { kind: 'skipped', code: 'publication-unavailable', detail: 'shipped matrix window is unreadable' }
    }
    const rules: CompatibilityMatrixRuleV2[] = uncovered.map(({ entry, targetSemanticDigest }) => ({
      ruleId: `rule:generation-materialized:${entry.requirementId}`,
      targetSemanticDigest,
      runtimeDescriptorDigest,
      outcome: 'equivalent',
      reasonCode: 'generation-materialized-pair',
      reason: `generation ${request.generation} materialized with root-local runtime inputs; the generation publishes this exact pair at materialize time (T19)`,
    }))
    const matrix: CompatibilityMatrixV2 = {
      schemaVersion: 'sage.compatibility-matrix.v2',
      canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
      semanticVersion: '2.0.0',
      targetContractVersion: 'sage.compatibility-target-semantic.v2',
      runtimeContractVersion: 'sage.runtime-descriptor.v2',
      issuer: {
        identity: 'authority:sage-compatibility',
        version: shippedMatrix.issuer.version,
        // The issuer digest binds this revision to exactly one generation+descriptor —
        // replaying the artifact under any other generation is meaningless and rejected
        // upstream by the receipt seal before it can be resolved.
        digest: `sha256:${sha256Hex(JSON.stringify({
          kind: 'sage.generation-matrix-issuer.v1',
          generation: request.generation,
          runtimeDescriptorDigest,
        }))}`,
      },
      validFrom: shippedMatrix.validFrom,
      expiresAt: shippedMatrix.expiresAt,
      rules,
    }
    const canonicalMatrix = canonicalizeCompatibilityMatrixV2(matrix)
    const matrixId = computeCompatibilityMatrixIdV2(canonicalMatrix)
    const sealed = sealCompatibilityMatrixBundleV2({
      schemaVersion: 'sage.compatibility-matrix-bundle.v2',
      canonicalizationVersion: 'sage.compatibility-matrix-bundle-canonical-json.v2',
      providerProvenanceDigest: `sha256:${sha256Hex(JSON.stringify({
        kind: 'sage.generation-matrix-provider.v1',
        generation: request.generation,
        matrixId,
      }))}`,
      artifacts: [{ matrixId, canonicalMatrix }],
    })
    if (!sealed.ok) {
      // Self-authored bytes failing the kernel's own seal is a defect, not a verdict —
      // it must surface loudly, not become a silently-paired admission.
      throw new Error(`sage shell: generation matrix overlay failed its own seal: ${sealed.code}: ${sealed.reason}`)
    }
    const fileBytes = Buffer.from(`${JSON.stringify(sealed.value, null, 2)}\n`, 'utf8')
    await writeFile(join(request.profileDir, GENERATION_MATRIX_OVERLAY_FILE), fileBytes, { mode: 0o600 })
    return {
      kind: 'minted',
      files: [{ path: GENERATION_MATRIX_OVERLAY_FILE, sha256: sha256Hex(fileBytes) }],
      matrixId,
      bundleId: sealed.value.bundleId,
      runtimeDescriptorDigest,
    }
  }
}
