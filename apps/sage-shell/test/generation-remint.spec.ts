/** ADR-0518: the packaged-lineage generation remint.
 *
 *  Named behaviors pinned here: deterministic naming per (active generation, patch state),
 *  receipt-carry reseal (source rows verbatim + owned rows replaced — never a fresh walk,
 *  because generations legitimately carry post-seal entries like pnpm `.bin` symlinks),
 *  seal-verified context reads, covered/refused passthrough, boot pairing inspect/ensure,
 *  and the write-port ordering (patch bytes land only after the plan is sealed).
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  GENERATION_MATRIX_OVERLAY_FILE,
  type GenerationMatrixOverlayMintRequest,
  type GenerationMatrixOverlayMintResult,
} from '../src/main/runtime/generation-matrix-overlay.js'
import {
  LOCAL_PATCH_FILE,
  PROFILE_MANIFEST_FILE,
  generationProfileDir,
  readActiveProfile,
  readActiveProfilePointer,
  resolveSagePaths,
  type SagePaths,
} from '../src/profile/paths.js'
import { RUNTIME_ARTIFACT_ATTESTATION_FILE } from '../src/profile/runtime-artifact-attestation.js'
import { writeActivePointer } from '../src/profile/materialize.js'
import {
  REMINT_CONTEXT_FILE,
  applyLocalPatchRemint,
  ensureGenerationPairing,
  inspectGenerationPairing,
  localPatchDigest,
  prepareGenerationRemint,
  readRemintContext,
  reconcileGenerationPairingAtBoot,
  remintGenerationName,
} from '../src/main/runtime/generation-remint.js'
import { cleanupTemporaryRoots, createTemplate, testPaths } from './support/profile-fixtures.js'

afterEach(() => {
  cleanupTemporaryRoots()
})

const NOW = '2026-11-21T00:00:00.000Z'
const DIGEST_A = `sha256:${'a'.repeat(64)}`

function sha256Hex(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sage-remint-'))
  const paths = resolveSagePaths({ home: join(tmpdir(), 'sage-spec-home'), platform: 'darwin', root })
  return { root, paths }
}

async function seedGeneration(paths: SagePaths, generation: string, files: Record<string, string>) {
  const dir = generationProfileDir(paths, generation)
  for (const [rel, content] of Object.entries(files)) {
    const target = join(dir, rel)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, content)
  }
  const attestation = JSON.stringify({
    artifactSetDigest: DIGEST_A,
    installerMetadataDigest: `sha256:${'b'.repeat(64)}`,
    ownedProfileDigest: `sha256:${'c'.repeat(64)}`,
  })
  await writeFile(join(dir, RUNTIME_ARTIFACT_ATTESTATION_FILE), attestation)
  const rows = [
    ...Object.entries(files).map(([path, content]) => ({ path, sha256: sha256Hex(content) })),
    { path: RUNTIME_ARTIFACT_ATTESTATION_FILE, sha256: sha256Hex(attestation) },
  ].sort((left, right) => left.path.localeCompare(right.path))
  const manifest = `${JSON.stringify({ schemaVersion: 1, generation, files: rows }, null, 2)}\n`
  await writeFile(join(dir, PROFILE_MANIFEST_FILE), manifest)
  await writeActivePointer(paths, { generation, manifestSha256: sha256Hex(manifest), activatedAt: NOW })
  return dir
}

const PATCH_BYTES = Buffer.from('[{"insert":[{"id":"mcp-client-probe","name":"@deepseek-ai/dsh-mcp-client","config":{"serverName":"probe","transport":"stdio","command":"node"}}]}]', 'utf8')
const patchFile = (paths: SagePaths) => join(paths.root, LOCAL_PATCH_FILE)

function mintOverlay(overlaid: string[] = []) {
  return async (request: GenerationMatrixOverlayMintRequest): Promise<GenerationMatrixOverlayMintResult> => {
    overlaid.push(request.profileDir)
    const bytes = Buffer.from('{"kind":"overlay"}\n', 'utf8')
    await writeFile(join(request.profileDir, GENERATION_MATRIX_OVERLAY_FILE), bytes, { mode: 0o600 })
    return {
      kind: 'minted',
      files: [{ path: GENERATION_MATRIX_OVERLAY_FILE, sha256: sha256Hex(bytes) }],
      matrixId: 'matrix-test',
      bundleId: 'bundle-test',
      runtimeDescriptorDigest: 'b'.repeat(64),
    }
  }
}

const coveredMinter = async (): Promise<GenerationMatrixOverlayMintResult> =>
  ({ kind: 'skipped', code: 'covered-by-shipped' })

const writePatch = (paths: SagePaths, bytes: Buffer | undefined) => () => {
  if (bytes === undefined) return true
  writeFileSync(patchFile(paths), bytes)
  return true
}

describe('generation-remint', () => {
  it('prepare+commit mints a sealed remint generation and activates it', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha', 'nested/beta.txt': 'beta' })
    const outcome = await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    expect(outcome.kind).toBe('applied')
    if (outcome.kind !== 'applied') return
    const expected = remintGenerationName('sage-test-gen-1', localPatchDigest(PATCH_BYTES))
    expect(outcome.generation).toBe(expected)
    const genDir = generationProfileDir(paths, expected)
    expect(existsSync(join(genDir, GENERATION_MATRIX_OVERLAY_FILE))).toBe(true)
    expect(existsSync(join(genDir, REMINT_CONTEXT_FILE))).toBe(true)
    expect(readFileSync(patchFile(paths), 'utf8')).toBe(PATCH_BYTES.toString('utf8'))
    // The new receipt carries source rows verbatim plus the two owned rows.
    const receipt = JSON.parse(readFileSync(join(genDir, PROFILE_MANIFEST_FILE), 'utf8')) as { generation: string, files: { path: string }[] }
    expect(receipt.generation).toBe(expected)
    expect(receipt.files.map((row) => row.path)).toContain('alpha.txt')
    expect(receipt.files.map((row) => row.path)).toContain('nested/beta.txt')
    expect(receipt.files.map((row) => row.path)).toContain(GENERATION_MATRIX_OVERLAY_FILE)
    expect(receipt.files.map((row) => row.path)).toContain(REMINT_CONTEXT_FILE)
    // The attestation is re-sealed for the remint generation, not copied verbatim.
    const attestation = JSON.parse(readFileSync(join(genDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8')) as { generation?: string }
    expect(attestation.generation).toBe(expected)
    // Boot pairing now reads in-sync against the written patch.
    const state = await inspectGenerationPairing({ paths })
    expect(state).toMatchObject({ kind: 'remint', sync: 'in-sync' })
    if (state.kind === 'remint') expect(state.context.baseGeneration).toBe('sage-test-gen-1')
  })

  it('covered-by-shipped writes the patch without minting a generation', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    const outcome = await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: coveredMinter },
    )
    expect(outcome).toEqual({ kind: 'covered' })
    expect(readFileSync(patchFile(paths), 'utf8')).toBe(PATCH_BYTES.toString('utf8'))
    const state = await inspectGenerationPairing({ paths })
    expect(state).toMatchObject({ kind: 'plain', needsRemint: true })
  })

  it('a minter refusal never touches the patch file', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    const outcome = await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: async () => ({ kind: 'skipped', code: 'publication-unavailable', detail: 'matrix: gone' }) },
    )
    expect(outcome).toMatchObject({ kind: 'refused', code: 'remint-publication-unavailable' })
    expect(existsSync(patchFile(paths))).toBe(false)
  })

  it('a writePatch failure discards the staged generation', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    const outcome = await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: () => false },
      { now: () => NOW, minter: mintOverlay() },
    )
    expect(outcome).toEqual({ kind: 'refused', code: 'remint-patch-write-failed' })
    const leftovers = (await import('node:fs')).readdirSync(paths.stagingDir)
    expect(leftovers.filter((name) => name.startsWith('remint-'))).toEqual([])
  })

  it('ensureGenerationPairing heals a plain generation carrying a drifted patch', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    writeFileSync(patchFile(paths), PATCH_BYTES)
    const ensured = await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })
    expect(ensured.kind).toBe('reminted')
    const state = await inspectGenerationPairing({ paths })
    expect(state).toMatchObject({ kind: 'remint', sync: 'in-sync' })
  })

  it('a second patch change remints again and inherits the base generation', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const PATCH_BYTES_2 = Buffer.from('[{"insert":[{"id":"mcp-client-two","name":"@deepseek-ai/dsh-mcp-client","config":{"serverName":"two","transport":"stdio","command":"node"}}]}]', 'utf8')
    const ensured = await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })
    expect(ensured).toEqual({ kind: 'in-sync' })
    writeFileSync(patchFile(paths), PATCH_BYTES_2)
    const reminted = await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })
    expect(reminted.kind).toBe('reminted')
    const state = await inspectGenerationPairing({ paths })
    expect(state).toMatchObject({ kind: 'remint', sync: 'in-sync' })
    if (state.kind === 'remint') expect(state.context.baseGeneration).toBe('sage-test-gen-1')
  })

  it('ensure repairs an active remint whose attestation still binds the source generation', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const { readActiveProfile } = await import('../src/profile/paths.js')
    const reminted = await readActiveProfile(paths)
    if (reminted === null) throw new Error('expected reminted profile')
    // Simulate the pre-fix mint: the copied attestation kept the source generation name.
    writeFileSync(join(reminted.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), `${JSON.stringify({
      schemaVersion: 'sage.runtime-artifact-attestation.v1',
      generation: 'sage-test-gen-1',
      artifactSetDigest: DIGEST_A,
      installerMetadataDigest: `sha256:${'b'.repeat(64)}`,
      ownedProfileDigest: `sha256:${'c'.repeat(64)}`,
    })}\n`)
    const outcome = await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })
    expect(outcome).toEqual({ kind: 'repaired' })
    const attestation = JSON.parse(readFileSync(join(reminted.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8')) as { generation?: string }
    expect(attestation.generation).toBe(reminted.generation)
    // The pointer's manifest seal tracks the resealed receipt.
    const pointer = await readActiveProfilePointer(paths)
    expect(pointer?.manifestSha256).toBe(sha256Hex(readFileSync(join(reminted.profileDir, PROFILE_MANIFEST_FILE))))
    // A second pass is a clean in-sync — repair is idempotent.
    expect(await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })).toEqual({ kind: 'in-sync' })
  })

  it('patch removal after a remint reads in-sync — the clean descriptor is shipped-covered', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const { rmSync } = await import('node:fs')
    rmSync(patchFile(paths))
    expect(await inspectGenerationPairing({ paths })).toMatchObject({ kind: 'remint', sync: 'in-sync' })
  })

  it('a tampered remint context fails closed — pairing reports unreadable, never re-mints', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const { readActiveProfile } = await import('../src/profile/paths.js')
    const active = await readActiveProfile(paths)
    if (active === null) throw new Error('expected active profile')
    // The context row's own seal check fires inside readRemintContext: pairing reports
    // unreadable and ensure refuses to remint over unverifiable bytes.
    writeFileSync(join(active.profileDir, REMINT_CONTEXT_FILE), '{"tampered":true}\n')
    expect(await inspectGenerationPairing({ paths })).toEqual({ kind: 'unreadable' })
    expect(await ensureGenerationPairing({ paths, deps: { now: () => NOW, minter: mintOverlay() } })).toEqual({ kind: 'unreadable' })
  })

  it('readRemintContext itself reports broken when the seal is verified manually', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const { readActiveProfile } = await import('../src/profile/paths.js')
    const active = await readActiveProfile(paths)
    if (active === null) throw new Error('expected active profile')
    writeFileSync(join(active.profileDir, REMINT_CONTEXT_FILE), '{"tampered":true}\n')
    // Constructing the profile by hand (the placedDir replay path does exactly this) bypasses
    // readGenerationProfile's row walk, so the context reader's own seal check is what fires.
    const manifestSha = sha256Hex(readFileSync(join(active.profileDir, PROFILE_MANIFEST_FILE)))
    const manual = { ...active, manifestSha256: manifestSha }
    expect(readRemintContext({ paths, profile: manual }).state).toBe('broken')
  })

  it('prepare refuses without an active profile or attestation', async () => {
    const { paths } = fixture()
    expect(await prepareGenerationRemint({ paths, patchBytes: PATCH_BYTES })).toEqual({ kind: 'refused', code: 'remint-no-active-profile' })
    const dir = generationProfileDir(paths, 'sage-test-gen-1')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'alpha.txt'), 'alpha')
    const rows = [{ path: 'alpha.txt', sha256: sha256Hex('alpha') }]
    const manifest = `${JSON.stringify({ schemaVersion: 1, generation: 'sage-test-gen-1', files: rows }, null, 2)}\n`
    await writeFile(join(dir, PROFILE_MANIFEST_FILE), manifest)
    await writeActivePointer(paths, { generation: 'sage-test-gen-1', manifestSha256: sha256Hex(manifest), activatedAt: NOW })
    expect(await prepareGenerationRemint({ paths, patchBytes: PATCH_BYTES })).toEqual({ kind: 'refused', code: 'remint-attestation-unavailable' })
  })

  it('the deterministic name collides safely — a conflicting occupant refuses', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    const name = remintGenerationName('sage-test-gen-1', localPatchDigest(PATCH_BYTES))
    const squatter = generationProfileDir(paths, name)
    await mkdir(squatter, { recursive: true })
    await writeFile(join(squatter, 'junk.txt'), 'junk')
    const plan = await prepareGenerationRemint({ paths, patchBytes: PATCH_BYTES }, { now: () => NOW, minter: mintOverlay() })
    expect(plan).toEqual({ kind: 'refused', code: 'remint-generation-conflict' })
  })

  it('readRemintContext reports none for a plain generation and read for a reminted one', async () => {
    const { paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    const { readActiveProfile } = await import('../src/profile/paths.js')
    const active = await readActiveProfile(paths)
    if (active === null) throw new Error('expected active profile')
    expect(readRemintContext({ paths, profile: active })).toEqual({ state: 'none' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const reminted = await readActiveProfile(paths)
    if (reminted === null) throw new Error('expected reminted profile')
    const context = readRemintContext({ paths, profile: reminted })
    expect(context.state).toBe('read')
    if (context.state === 'read') {
      expect(context.context.localPatchSha256).toBe(localPatchDigest(PATCH_BYTES))
      expect(context.context.baseGeneration).toBe('sage-test-gen-1')
    }
  })

  it('boot reconcile logs bundled profile existing when an active remint base still matches the template', async () => {
    const { root, paths } = fixture()
    await seedGeneration(paths, 'sage-test-gen-1', { 'alpha.txt': 'alpha' })
    await applyLocalPatchRemint(
      { paths, patchBytes: PATCH_BYTES, writePatch: writePatch(paths, PATCH_BYTES) },
      { now: () => NOW, minter: mintOverlay() },
    )
    const templateRoot = join(root, 'template')
    await mkdir(templateRoot, { recursive: true })
    await writeFile(join(templateRoot, 'template-manifest.json'), `${JSON.stringify({
      schemaVersion: 'sage.bundled-profile-template.v1',
      generation: 'sage-test-gen-1',
      profileManifestSha256: 'a'.repeat(64),
      runtimeArtifactAttestationSha256: 'b'.repeat(64),
      ownedProfileDigest: `sha256:${'c'.repeat(64)}`,
      artifactAttestationDigest: `sha256:${'d'.repeat(64)}`,
    }, null, 2)}\n`)
    const lines: string[] = []
    await reconcileGenerationPairingAtBoot({
      paths,
      templateRoot,
      packaged: true,
      write: (line) => { lines.push(line) },
    })
    expect(lines.join('')).toContain('sage shell: bundled profile existing\n')
    expect(lines.join('')).not.toContain('sage shell: bundled profile installed\n')
  })

  it('packaged first boot with a local patch installs one in-sync remint generation without a second copy', async () => {
    const template = await createTemplate('packaged-remint-fresh')
    const paths = testPaths('packaged-remint-fresh-target')
    mkdirSync(paths.root, { recursive: true })
    writeFileSync(join(paths.root, LOCAL_PATCH_FILE), PATCH_BYTES)
    const expectedGeneration = remintGenerationName(template.generation, localPatchDigest(PATCH_BYTES))
    const lines: string[] = []
    await reconcileGenerationPairingAtBoot({
      paths,
      templateRoot: template.templateRoot,
      packaged: true,
      write: (line) => { lines.push(line) },
      deps: { now: () => NOW, minter: mintOverlay() },
    })
    expect(lines.join('')).toContain('sage shell: bundled profile installed\n')
    expect(lines.join('')).not.toContain('reminted for local patch')
    const active = await readActiveProfile(paths)
    expect(active?.generation).toBe(expectedGeneration)
    // The plain template generation is never materialized beside the active remint generation.
    expect(readdirSync(paths.generationsDir)).toEqual([expectedGeneration])
    expect(active).not.toBeNull()
    const context = readRemintContext({ paths, profile: active! })
    expect(context.state).toBe('read')
    if (context.state === 'read') {
      expect(context.context.baseGeneration).toBe(template.generation)
      expect(context.context.localPatchSha256).toBe(localPatchDigest(PATCH_BYTES))
    }
    const attestation = JSON.parse(readFileSync(join(active!.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8')) as { generation?: string }
    expect(attestation.generation).toBe(expectedGeneration)
    expect(existsSync(join(active!.profileDir, GENERATION_MATRIX_OVERLAY_FILE))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(active!.profileDir, PROFILE_MANIFEST_FILE), 'utf8')) as { files: Array<{ path: string }> }
    expect(manifest.files.some((row) => row.path === GENERATION_MATRIX_OVERLAY_FILE)).toBe(true)

    let mintCalls = 0
    const linesSecond: string[] = []
    await reconcileGenerationPairingAtBoot({
      paths,
      templateRoot: template.templateRoot,
      packaged: true,
      write: (line) => { linesSecond.push(line) },
      deps: {
        now: () => NOW,
        minter: async (request) => {
          mintCalls += 1
          return mintOverlay()(request)
        },
      },
    })
    expect(linesSecond.join('')).toContain('sage shell: bundled profile existing\n')
    expect(mintCalls).toBe(0)
    expect(readdirSync(paths.generationsDir)).toEqual([expectedGeneration])
  }, 30_000)

  it('packaged template upgrade installs the moved template directly as the new remint generation', async () => {
    const first = await createTemplate('packaged-remint-upgrade-a')
    const second = await createTemplate('packaged-remint-upgrade-b')
    const paths = testPaths('packaged-remint-upgrade-target')
    mkdirSync(paths.root, { recursive: true })
    writeFileSync(join(paths.root, LOCAL_PATCH_FILE), PATCH_BYTES)
    await reconcileGenerationPairingAtBoot({
      paths,
      templateRoot: first.templateRoot,
      packaged: true,
      deps: { now: () => NOW, minter: mintOverlay() },
    })
    const oldGeneration = remintGenerationName(first.generation, localPatchDigest(PATCH_BYTES))
    expect((await readActiveProfile(paths))?.generation).toBe(oldGeneration)

    const lines: string[] = []
    await reconcileGenerationPairingAtBoot({
      paths,
      templateRoot: second.templateRoot,
      packaged: true,
      write: (line) => { lines.push(line) },
      deps: { now: () => NOW, minter: mintOverlay() },
    })
    expect(lines.join('')).toContain('sage shell: bundled profile upgraded\n')
    expect(lines.join('')).not.toContain('reminted for local patch')
    const newGeneration = remintGenerationName(second.generation, localPatchDigest(PATCH_BYTES))
    const active = await readActiveProfile(paths)
    expect(active?.generation).toBe(newGeneration)
    const context = readRemintContext({ paths, profile: active! })
    expect(context.state).toBe('read')
    if (context.state === 'read') expect(context.context.baseGeneration).toBe(second.generation)
    const generations = readdirSync(paths.generationsDir).sort()
    expect(generations).toEqual([oldGeneration, newGeneration].sort())
    expect(existsSync(generationProfileDir(paths, second.generation))).toBe(false)
  }, 30_000)
})
