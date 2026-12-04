/** T19 (ADR-0490): the generation-local compatibility overlay — mint determinism,
 *  descriptor-prediction equality with the real inventory provider, the receipt-bound
 *  load, seal-break refusal, old-generation absence, and the registry-default scan.
 *
 *  The decisive check is not "a file exists" but equality: the descriptor the mint
 *  predicts from staged bytes MUST equal the one `createRuntimeInventoryProvider`
 *  observes on the same tree — otherwise the minted pair is dead weight. */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import {
  GENERATION_MATRIX_OVERLAY_FILE,
  createGenerationMatrixOverlayMinter,
  loadGenerationMatrixOverlay,
} from '../src/main/runtime/generation-matrix-overlay.js'
import {
  SESSION_PROMPT_CAPABILITY_REGISTRY_REL_PATH,
  SESSION_PROMPT_MATRIX_BUNDLE_REL_PATH,
  SESSION_PROMPT_MATRIX_REVOCATION_REL_PATH,
  SESSION_PROMPT_REQUIREMENT_BUNDLE_REL_PATH,
  loadSessionPromptCompatibilityPublication,
  loadSessionPromptRequirementBundle,
} from '../src/main/runtime/publication-bundle.js'
import { createHostLiveInventoryProjectionProvider } from '../src/main/runtime/runtime-inventory.js'
import { createRuntimeInventoryProvider } from '../src/main/runtime/runtime-inventory-provider.js'
import { scanAgentPresetRegistryDefault } from '../src/main/runtime/runtime-inventory-pmap.js'
import { computeTargetSemanticFromRequirement } from '../src/main/runtime/target-requirement-candidate.js'
import {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
} from '../src/security/compatibility.js'
import { sealCompatibilityMatrixBundleV2 } from '../src/security/compatibility-matrix-provider.js'
import {
  PROFILE_MANIFEST_FILE,
  ensureSageDirectories,
  generationProfileDir,
  resolveSagePaths,
  type SagePaths,
} from '../src/profile/paths.js'
import {
  RUNTIME_ARTIFACT_ATTESTATION_FILE,
  createRuntimeArtifactAttestation,
} from '../src/profile/runtime-artifact-attestation.js'
import {
  BOOT_ID,
  HARNESS_VERSION,
  OBSERVED_AT,
  OWNED_PROFILE_DIGEST,
  RUNTIME_GENERATION,
  WEB_APP_BUNDLE,
  cleanupTemporaryRoots,
  materializeGeneration,
  realPorts,
  sealedEmptyRegistry,
  sha256Hex,
  temporary,
  writePointer,
} from './support/runtime-inventory-fixture.js'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))

afterEach(() => {
  cleanupTemporaryRoots()
})

/** A publications directory with the shipped requirement/matrix/revocation bytes and an
 *  EMPTY sealed registry — the same capability set the fixture provider observes, so the
 *  minted descriptor and the boot descriptor compare field-for-field. */
async function writePublications(container: string): Promise<string> {
  const baseDir = join(container, 'publications-root')
  await mkdir(join(baseDir, 'publications'), { recursive: true })
  for (const rel of [
    SESSION_PROMPT_REQUIREMENT_BUNDLE_REL_PATH,
    SESSION_PROMPT_MATRIX_BUNDLE_REL_PATH,
    SESSION_PROMPT_MATRIX_REVOCATION_REL_PATH,
  ]) {
    await writeFile(join(baseDir, rel), readFileSync(join(APP_ROOT, rel)), 'utf8')
  }
  await writeFile(
    join(baseDir, SESSION_PROMPT_CAPABILITY_REGISTRY_REL_PATH),
    JSON.stringify(sealedEmptyRegistry()),
    'utf8',
  )
  return baseDir
}

function writePackage(profileDir: string, name: string, manifest: Record<string, unknown>): void {
  const dir = join(profileDir, 'node_modules', ...name.split('/'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
}

function writeBundlePatch(profileDir: string, bundle: string, relative: string, content: string): void {
  const path = join(profileDir, 'node_modules', ...bundle.split('/'), relative)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

const REGISTRY_ROW_PATCH = (presetId: string) => [
  '- insert:',
  '    - id: agent-preset-registry',
  "      name: '@deepseek-ai/dsh-agent-preset-registry'",
  '      config:',
  `        default: ${presetId}`,
].join('\n')

/** One generation carrying the registry row the fixture lacks: a second declared patch
 *  file on the web-app bundle, plus the harness package the runtime version reads from. */
async function writeOverlayGeneration(
  paths: SagePaths,
  generation: string,
  options: { readonly registryPatch?: string } = {},
): Promise<{ readonly profileDir: string; readonly artifactSetDigest: string }> {
  const { profileDir } = await materializeGeneration(paths, generation)
  writePackage(profileDir, '@deepseek-ai/dsh', {
    name: '@deepseek-ai/dsh',
    version: HARNESS_VERSION,
    exports: { '.': './lib/index.js' },
  })
  writeBundlePatch(profileDir, WEB_APP_BUNDLE, 'presets/registry.patch.yml', options.registryPatch ?? REGISTRY_ROW_PATCH('zeta'))
  const webappManifestPath = join(profileDir, 'node_modules', ...WEB_APP_BUNDLE.split('/'), 'package.json')
  const webappManifest = JSON.parse(readFileSync(webappManifestPath, 'utf8')) as { dsh: { bundle: { patch: string[] } } }
  webappManifest.dsh.bundle.patch = ['presets/zeta.patch.yml', 'presets/registry.patch.yml']
  writeFileSync(webappManifestPath, JSON.stringify(webappManifest))
  // The artifact set changed (a new patch file and a new installed package) — the
  // attestation the fixture wrote is stale; rewrite it over the final bytes.
  await rm(join(profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), { force: true })
  const attestation = await createRuntimeArtifactAttestation({
    profileDir,
    generation,
    ownedProfileDigest: OWNED_PROFILE_DIGEST,
  })
  return { profileDir, artifactSetDigest: attestation.artifactSetDigest }
}

/** The receipt the transaction would seal — attestation row plus the minted overlay row. */
async function sealReceipt(
  profileDir: string,
  generation: string,
  extraRows: readonly { readonly path: string; readonly sha256: string }[],
): Promise<string> {
  const attestationSha256 = sha256Hex(await readFile(join(profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE)))
  const receipt = `${JSON.stringify({
    schemaVersion: 1,
    generation,
    files: [
      { path: RUNTIME_ARTIFACT_ATTESTATION_FILE, sha256: attestationSha256 },
      ...extraRows,
    ].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0)),
  }, null, 2)}\n`
  await writeFile(join(profileDir, PROFILE_MANIFEST_FILE), receipt, 'utf8')
  return sha256Hex(receipt)
}

const RUNTIME_EFFECTIVE_ZETA = {
  kind: 'observed' as const,
  defaultPresetId: 'zeta',
  presets: [
    { id: 'alpha', isDefault: false },
    { id: 'zeta', isDefault: true },
  ],
}

/** The real inventory provider over the same tree — the mint's prediction must equal
 *  this read's descriptor. */
function realProvider(paths: SagePaths, generation: string, manifestSha256: string) {
  return createRuntimeInventoryProvider({
    paths,
    hostProjection: createHostLiveInventoryProjectionProvider({
      paths,
      host: {
        readSnapshot: () => ({
          kind: 'active' as const,
          bootId: BOOT_ID,
          runtimeGeneration: RUNTIME_GENERATION,
          activeGeneration: generation,
          manifestSha256,
          loaderPhase: 'active' as const,
          hostProtocolVersion: '5' as const,
          harnessVersion: HARNESS_VERSION,
        }),
      },
      clock: { now: () => OBSERVED_AT },
    }),
    pmapFs: realPorts(),
    readFileBytes: (path) => readFileSync(path),
    runtimeEffective: { read: () => RUNTIME_EFFECTIVE_ZETA },
    registry: { read: () => sealedEmptyRegistry() },
  })
}

describe('the generation matrix overlay mint (T19)', () => {
  it('predicts the exact descriptor the runtime inventory observes and seals a revision the shipped pair cannot cover', async () => {
    const home = temporary('mint-home')
    const root = temporary('mint-root')
    const paths = resolveSagePaths({ home, root })
    await ensureSageDirectories(paths)
    const publicationsBaseDir = await writePublications(temporary('mint-pub'))
    const generation = 'minted-generation'
    const { profileDir, artifactSetDigest } = await writeOverlayGeneration(paths, generation)

    const mint = createGenerationMatrixOverlayMinter({
      now: () => OBSERVED_AT,
      publicationsBaseDir,
    })
    const result = await mint({ profileDir, generation, artifactSetDigest, paths })
    if (result.kind !== 'minted') throw new Error(`expected minted, got ${result.kind}:${result.code}:${result.detail ?? ''}`)
    // The receipt seal the transaction would write — the load path must verify against it.
    const manifestSha256 = await sealReceipt(profileDir, generation, result.files)
    writePointer(paths, generation, manifestSha256, OBSERVED_AT)

    // Decisive check: the real provider observes THIS tree and must derive THIS digest.
    const observed = await realProvider(paths, generation, manifestSha256).read()
    expect(observed.kind).toBe('available')
    if (observed.kind !== 'available') throw new Error(`inventory unavailable: ${observed.code}`)
    expect(observed.descriptor.runtimeDescriptorDigest).toBe(result.runtimeDescriptorDigest)

    // The overlay resolves every published requirement pair through the shipped revocation source.
    const publication = loadSessionPromptCompatibilityPublication({ baseDir: publicationsBaseDir })
    if (!publication.ok) throw new Error(publication.reason)
    const requirement = loadSessionPromptRequirementBundle({ baseDir: publicationsBaseDir })
    if (!requirement.ok) throw new Error(requirement.reason)
    const load = loadGenerationMatrixOverlay({
      paths,
      generation,
      manifestSha256,
      revocationSource: publication.revocationSource,
    })
    expect(load.ok).toBe(true)
    if (!load.ok || load.overlay === undefined) throw new Error('overlay must load')
    for (const entry of requirement.snapshot.entries) {
      const semantic = computeTargetSemanticFromRequirement(entry, observed.descriptor)
      const resolved = load.overlay.provider.resolve({
        schemaVersion: 'sage.compatibility-matrix-provider-request.v2',
        targetSemanticDigest: semantic.targetSemanticDigest,
        runtimeDescriptorDigest: observed.descriptor.runtimeDescriptorDigest,
        evaluatedAt: OBSERVED_AT,
        matrixId: load.overlay.matrixId,
      })
      expect(resolved.kind, entry.requirementId).toBe('available')
    }
  })

  it('produces byte-identical artifacts for identical inputs (idempotent remint)', async () => {
    const home = temporary('idem-home')
    const root = temporary('idem-root')
    const paths = resolveSagePaths({ home, root })
    await ensureSageDirectories(paths)
    const publicationsBaseDir = await writePublications(temporary('idem-pub'))
    const { profileDir, artifactSetDigest } = await writeOverlayGeneration(paths, 'idem-generation')
    const mint = createGenerationMatrixOverlayMinter({ now: () => OBSERVED_AT, publicationsBaseDir })
    const first = await mint({ profileDir, generation: 'idem-generation', artifactSetDigest, paths })
    expect(first.kind).toBe('minted')
    const second = await mint({ profileDir, generation: 'idem-generation', artifactSetDigest, paths })
    expect(second.kind).toBe('minted')
    if (first.kind !== 'minted' || second.kind !== 'minted') throw new Error('expected minted')
    expect(second.files).toEqual(first.files)
    expect(second.matrixId).toBe(first.matrixId)
    expect(second.bundleId).toBe(first.bundleId)
    expect(sha256Hex(readFileSync(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE)))).toBe(first.files[0]!.sha256)
  })

  it('skips covered-by-shipped when the published pairs already resolve (clean-root behavior)', async () => {
    const home = temporary('clean-home')
    const root = temporary('clean-root')
    const paths = resolveSagePaths({ home, root })
    await ensureSageDirectories(paths)
    const publicationsBaseDir = await writePublications(temporary('clean-pub'))
    const { profileDir, artifactSetDigest } = await writeOverlayGeneration(paths, 'clean-generation')

    // First mint learns the descriptor; a publications dir whose matrix covers it must then
    // produce a skip, not a second artifact — the clean-root no-op contract.
    const mint = createGenerationMatrixOverlayMinter({ now: () => OBSERVED_AT, publicationsBaseDir })
    const probe = await mint({ profileDir, generation: 'clean-generation', artifactSetDigest, paths })
    expect(probe.kind).toBe('minted')
    if (probe.kind !== 'minted') throw new Error('expected minted')

    // Build a covering shipped matrix verbatim from the minted overlay's own rules — the
    // exact (semantic, descriptor) pairs this generation just published.
    const overlayFile = JSON.parse(readFileSync(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE), 'utf8')) as {
      artifacts: { canonicalMatrix: string }[]
    }
    const overlayMatrix = JSON.parse(overlayFile.artifacts[0]!.canonicalMatrix) as { rules: unknown[] }
    const matrix = {
      schemaVersion: 'sage.compatibility-matrix.v2' as const,
      canonicalizationVersion: 'sage.compatibility-canonical-json.v2' as const,
      semanticVersion: '2.0.0' as const,
      targetContractVersion: 'sage.compatibility-target-semantic.v2' as const,
      runtimeContractVersion: 'sage.runtime-descriptor.v2' as const,
      issuer: { identity: 'authority:sage-compatibility', version: '2.0.0', digest: `sha256:${'a'.repeat(64)}` },
      validFrom: '2026-10-11T00:00:00.000Z',
      expiresAt: '2027-10-11T00:00:00.000Z',
      rules: overlayMatrix.rules,
    }
    const canonicalMatrix = canonicalizeCompatibilityMatrixV2(matrix)
    const sealed = sealCompatibilityMatrixBundleV2({
      schemaVersion: 'sage.compatibility-matrix-bundle.v2',
      canonicalizationVersion: 'sage.compatibility-matrix-bundle-canonical-json.v2',
      providerProvenanceDigest: `sha256:${'b'.repeat(64)}`,
      artifacts: [{ matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix), canonicalMatrix }],
    })
    if (!sealed.ok) throw new Error(sealed.reason)
    await writeFile(join(publicationsBaseDir, SESSION_PROMPT_MATRIX_BUNDLE_REL_PATH), `${JSON.stringify(sealed.value, null, 2)}\n`, 'utf8')
    await rm(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE), { force: true })

    const skipped = await mint({ profileDir, generation: 'clean-generation', artifactSetDigest, paths })
    expect(skipped).toEqual({ kind: 'skipped', code: 'covered-by-shipped' })
  })

  it('skips instead of guessing when the registry default cannot be proven', async () => {
    const home = temporary('unpredictable-home')
    const root = temporary('unpredictable-root')
    const paths = resolveSagePaths({ home, root })
    await ensureSageDirectories(paths)
    const publicationsBaseDir = await writePublications(temporary('unpredictable-pub'))
    const mint = createGenerationMatrixOverlayMinter({ now: () => OBSERVED_AT, publicationsBaseDir })

    // A registry row whose default is a !!js expression — the loader would evaluate it at
    // boot; the static scan must refuse to guess.
    const unresolvable = await writeOverlayGeneration(paths, 'unresolvable-generation', {
      registryPatch: [
        '- insert:',
        '    - id: agent-preset-registry',
        "      name: '@deepseek-ai/dsh-agent-preset-registry'",
        '      config:',
        '        default: !!js (() => "zeta")',
      ].join('\n'),
    })
    expect(await mint({ profileDir: unresolvable.profileDir, generation: 'unresolvable-generation', artifactSetDigest: unresolvable.artifactSetDigest, paths }))
      .toEqual({ kind: 'skipped', code: 'preset-default-unpredictable', detail: expect.stringContaining('unparsable') })

    // No registry row at all — the service cannot exist at boot.
    const unmounted = await writeOverlayGeneration(paths, 'unmounted-generation', {
      registryPatch: '- insert:\n    - id: preset-delta\n      name: \'@deepseek-ai/dsh-agent-preset\'\n      config:\n        id: delta\n        plugins: []\n',
    })
    expect(await mint({ profileDir: unmounted.profileDir, generation: 'unmounted-generation', artifactSetDigest: unmounted.artifactSetDigest, paths }))
      .toEqual({ kind: 'skipped', code: 'preset-registry-unmounted' })
  })
})

describe('the receipt-bound overlay load (T19)', () => {
  async function mintedGeneration(label: string) {
    const home = temporary(`${label}-home`)
    const root = temporary(`${label}-root`)
    const paths = resolveSagePaths({ home, root })
    await ensureSageDirectories(paths)
    const publicationsBaseDir = await writePublications(temporary(`${label}-pub`))
    const generation = `${label}-generation`
    const { profileDir, artifactSetDigest } = await writeOverlayGeneration(paths, generation)
    const mint = createGenerationMatrixOverlayMinter({ now: () => OBSERVED_AT, publicationsBaseDir })
    const result = await mint({ profileDir, generation, artifactSetDigest, paths })
    if (result.kind !== 'minted') throw new Error(`fixture must mint, got ${result.kind}:${result.code}:${result.detail ?? ''}`)
    const manifestSha256 = await sealReceipt(profileDir, generation, result.files)
    const publication = loadSessionPromptCompatibilityPublication({ baseDir: publicationsBaseDir })
    if (!publication.ok) throw new Error(publication.reason)
    return { paths, profileDir, generation, manifestSha256, publication, overlay: result }
  }

  it('answers absent for a generation whose receipt carries no overlay row', async () => {
    const { paths, generation, publication } = await mintedGeneration('old')
    // Rewrite the receipt WITHOUT the overlay row — the old-generation shape.
    const manifestShaWithout = await sealReceipt(generationProfileDir(paths, generation), generation, [])
    const load = loadGenerationMatrixOverlay({
      paths, generation, manifestSha256: manifestShaWithout,
      revocationSource: publication.revocationSource,
    })
    expect(load).toEqual({ ok: true, overlay: undefined })
  })

  it('fails closed when the overlay bytes drift from the receipt seal', async () => {
    const { paths, profileDir, generation, manifestSha256, publication } = await mintedGeneration('tamper')
    const file = join(profileDir, GENERATION_MATRIX_OVERLAY_FILE)
    await writeFile(file, `${readFileSync(file, 'utf8').replace('equivalent', 'requires-new-revisio')}\n`, 'utf8')
    const load = loadGenerationMatrixOverlay({
      paths, generation, manifestSha256, revocationSource: publication.revocationSource,
    })
    expect(load.ok).toBe(false)
    if (!load.ok) expect(load.code).toBe('generation-overlay-seal-broken')
  })

  it('fails closed when the manifest no longer matches the observed seal', async () => {
    const { paths, generation, publication } = await mintedGeneration('manifest-drift')
    const load = loadGenerationMatrixOverlay({
      paths, generation, manifestSha256: 'f'.repeat(64), revocationSource: publication.revocationSource,
    })
    expect(load.ok).toBe(false)
    if (!load.ok) expect(load.code).toBe('generation-overlay-seal-broken')
  })

  it('rejects a receipt-listed overlay that fails the kernel bundle parse', async () => {
    const { paths, profileDir, generation, publication } = await mintedGeneration('unsealed')
    await writeFile(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE), '{"not":"a bundle"}\n', 'utf8')
    const forged = sha256Hex(readFileSync(join(profileDir, GENERATION_MATRIX_OVERLAY_FILE)))
    const manifestSha256 = await sealReceipt(profileDir, generation, [{ path: GENERATION_MATRIX_OVERLAY_FILE, sha256: forged }])
    const load = loadGenerationMatrixOverlay({
      paths, generation, manifestSha256, revocationSource: publication.revocationSource,
    })
    expect(load.ok).toBe(false)
    if (!load.ok) expect(load.code).toBe('generation-overlay-invalid')
  })
})

describe('the preset registry default scan', () => {
  const layer = (label: string, content: string) => ({ label, bytes: Buffer.from(content, 'utf8') })

  it('predicts selectedDefault over default with field-wise last-write-wins', () => {
    const scan = scanAgentPresetRegistryDefault([
      layer('a', '- insert:\n    - id: agent-preset-registry\n      config:\n        default: zeta\n'),
      layer('b', '- insert:\n    - id: agent-preset-registry\n      config:\n        selectedDefault: alpha\n'),
      layer('c', '- insert:\n    - id: agent-preset-registry\n      config:\n        default: beta\n'),
    ])
    expect(scan).toEqual({ kind: 'resolved', defaultPresetId: 'alpha' })
  })

  it('treats a disabled last row and an absent row as unmounted', () => {
    expect(scanAgentPresetRegistryDefault([
      layer('a', '- insert:\n    - id: agent-preset-registry\n      config:\n        default: zeta\n'),
      layer('b', '- insert:\n    - id: agent-preset-registry\n      disabled: true\n'),
    ])).toEqual({ kind: 'unmounted' })
    expect(scanAgentPresetRegistryDefault([
      layer('a', '- insert:\n    - id: something-else\n      config:\n        default: zeta\n'),
    ])).toEqual({ kind: 'unmounted' })
  })

  it('refuses to guess unparsable config', () => {
    expect(scanAgentPresetRegistryDefault([
      layer('a', '- insert:\n    - id: agent-preset-registry\n      config:\n        default: !!js (() => "zeta")\n'),
    ])).toEqual({ kind: 'unresolvable', source: 'a' })
  })

  it('scans JSON insert layers structurally (the local patch format)', () => {
    const scan = scanAgentPresetRegistryDefault([
      layer('local', JSON.stringify([
        { insert: [{ id: 'agent-preset-registry', config: { default: 'delta' } }] },
        { insert: [{ id: 'plugin:fixture' }] },
      ])),
    ])
    expect(scan).toEqual({ kind: 'resolved', defaultPresetId: 'delta' })
  })
})
