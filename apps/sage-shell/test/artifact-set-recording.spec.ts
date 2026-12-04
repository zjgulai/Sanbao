import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  REOBSERVATION_FIXTURE_REL_PATH,
  compareArtifactSetDigest,
  compareDescriptorStaticFace,
  compareOverlayAndCapabilityFacts,
  compareShippedMatrixPairs,
  readRecordedArtifactSetDigest,
  readRecordedOverlayAndCapabilityFacts,
} from '../src/profile/artifact-set-recording.js'
import { HOST_CONFIG_FILE } from '../src/profile/layout.js'
import { readActiveProfile, resolveSagePaths } from '../src/profile/paths.js'
import { inspectInstalledArtifactSet, RUNTIME_ARTIFACT_ATTESTATION_FILE } from '../src/profile/runtime-artifact-attestation.js'
import {
  buildCapabilityDescriptors,
  computeConstantFace,
  computeHarnessContractDigest,
  computeLaunchPolicyDigest,
  computeOverlayPolicyDigest,
  computeProtocolContractDigest,
} from '../src/main/runtime/runtime-inventory-provider.js'
import {
  loadSessionPromptCapabilityRegistry,
  loadSessionPromptCompatibilityPublication,
  loadSessionPromptRequirementBundle,
} from '../src/main/runtime/publication-bundle.js'
import { computeTargetSemanticFromRequirement } from '../src/main/runtime/target-requirement-candidate.js'
import { parseCapabilityRegistrySnapshot } from '../src/security/capability-registry.js'
import type { RuntimeDescriptorV2 } from '../src/security/compatibility.js'
import { buildProductionLibrary } from './support/build-production-library.js'

/**
 * The recorded artifact-set digest is what a materialized root is measured against.
 *
 * These cases exist because the pair-pinning failure recurred four times, and each time the only
 * detector was a real send answering `matrix-pair-not-found`. A comparison that silently passes —
 * on a missing recording, on a malformed one, or on any observed value — would be worse than no
 * comparison: it would look like coverage.
 */
const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))

const PNPM_SHIM = `#!/bin/sh
stage=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dir) stage="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[ -n "$stage" ] || exit 2
mkdir -p "$stage/node_modules/probe-artifact"
printf 'export const probe = true\\n' > "$stage/node_modules/probe-artifact/index.js"
[ -n "$SAGE_PNPM_SHIM_SENTINEL" ] && : > "$SAGE_PNPM_SHIM_SENTINEL"
`

describe.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('materialize CLI recording warning', () => {
  it('warns without blocking a valid profile when installed artifacts differ from the shipped recording', async () => {
    buildProductionLibrary()
    const parent = realpathSync(tmpdir())
    const root = mkdtempSync(join(parent, 'sage-materialize-warning-root-'))
    const shim = mkdtempSync(join(parent, 'sage-materialize-warning-shim-'))
    chmodSync(root, 0o700)
    chmodSync(shim, 0o700)
    const shimPath = join(shim, 'pnpm')
    const sentinel = join(shim, 'used')
    writeFileSync(shimPath, PNPM_SHIM, { mode: 0o755 })
    try {
      const result = spawnSync(process.execPath, ['scripts/materialize.mjs'], {
        cwd: SHELL_ROOT,
        env: {
          ...process.env,
          SAGE_ROOT: root,
          ELECTRON_RUN_AS_NODE: '1',
          PATH: `${shim}${delimiter}${process.env.PATH ?? ''}`,
          SAGE_PNPM_SHIM_SENTINEL: sentinel,
        },
        encoding: 'utf8',
        timeout: 120_000,
      })
      expect(result.error).toBeUndefined()
      expect(result.status, result.stderr).toBe(0)
      expect(existsSync(sentinel), 'the injected installer must have run').toBe(true)

      const recorded = readRecordedArtifactSetDigest(() => readFileSync(join(REPO_ROOT, REOBSERVATION_FIXTURE_REL_PATH), 'utf8'))
      expect(recorded).toBeDefined()
      const paths = resolveSagePaths({ home: userInfo().homedir, root })
      const active = await readActiveProfile(paths)
      expect(active).not.toBeNull()
      if (active === null || recorded === undefined) throw new Error('the recording and activated profile are required')
      expect(result.stdout).toContain(`sage shell: profile ${active.generation} ready at ${active.profileDir}`)
      expect(existsSync(join(active.profileDir, 'sage-host', 'host', 'index.js'))).toBe(true)
      expect(readdirSync(paths.stagingDir)).toEqual([])

      const installed = await inspectInstalledArtifactSet(active.profileDir)
      const artifact = installed.artifactSet.entries.find(entry => entry.path === 'node_modules/probe-artifact/index.js')
      const expectedBytes = 'export const probe = true\n'
      expect(artifact).toEqual({
        kind: 'file',
        path: 'node_modules/probe-artifact/index.js',
        sha256: 'sha256:f086497c8080d7a4b2ade306ac1e351ed0a77d0a909449c6076a0900341ba6be',
        executable: false,
      })
      expect(readFileSync(join(active.profileDir, 'node_modules/probe-artifact/index.js'), 'utf8')).toBe(expectedBytes)
      const attestation = JSON.parse(readFileSync(join(active.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE), 'utf8')) as { artifactSetDigest: string }
      expect(installed.artifactSetDigest).toBe(attestation.artifactSetDigest)
      expect(installed.artifactSetDigest).not.toBe(recorded.artifactSetDigest)
      expect(result.stdout).toContain('sage shell: WARNING — the materialized artifact set does not match')
      expect(result.stdout).toContain(`  observed: ${installed.artifactSetDigest}`)
      expect(result.stdout).toContain(`  recorded: ${recorded.artifactSetDigest}`)
      expect(result.stdout).toContain(`  recorded in: ${REOBSERVATION_FIXTURE_REL_PATH}`)
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(shim, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('the shipped artifact-set recording', () => {
  const digest = `sha256:${'a'.repeat(64)}`

  it('reads the digest from the recording the matrix was published against', () => {
    const recorded = readRecordedArtifactSetDigest((path) =>
      path === REOBSERVATION_FIXTURE_REL_PATH
        ? JSON.stringify({ descriptor: { host: { artifactDigest: digest } } })
        : null)
    expect(recorded).toEqual({ artifactSetDigest: digest, expectedFrom: REOBSERVATION_FIXTURE_REL_PATH })
  })

  it('answers undefined, never a vacuous pass, when the recording cannot be trusted', () => {
    // Missing, unparseable, wrongly shaped, and wrongly typed digests are all "no expectation".
    expect(readRecordedArtifactSetDigest(() => null)).toBeUndefined()
    expect(readRecordedArtifactSetDigest(() => '')).toBeUndefined()
    expect(readRecordedArtifactSetDigest(() => 'not json')).toBeUndefined()
    expect(readRecordedArtifactSetDigest(() => JSON.stringify({}))).toBeUndefined()
    expect(readRecordedArtifactSetDigest(() => JSON.stringify({ descriptor: {} }))).toBeUndefined()
    expect(readRecordedArtifactSetDigest(() => JSON.stringify({ descriptor: { host: {} } }))).toBeUndefined()
    // A digest that is not the canonical `sha256:<64 hex>` form is not an expectation either.
    expect(readRecordedArtifactSetDigest(() =>
      JSON.stringify({ descriptor: { host: { artifactDigest: 'sha256:short' } } }))).toBeUndefined()
  })

  it('says yes only for an identical digest', () => {
    const recorded = { artifactSetDigest: digest, expectedFrom: 'test' }
    expect(compareArtifactSetDigest(digest, recorded)).toBeNull()
  })

  it('rejects a one-character difference rather than treating digests as近似', () => {
    const recorded = { artifactSetDigest: digest, expectedFrom: 'test' }
    const different = `sha256:${'a'.repeat(63)}b`
    const message = compareArtifactSetDigest(different, recorded)
    expect(message).not.toBeNull()
    expect(message).toContain('does not match')
    expect(message).toContain(different)
    expect(message).toContain(recorded.artifactSetDigest)
  })

  it('rejects the digest a pre-fix developer root actually reported', () => {
    // The historical value is the point: this is the exact byte difference that made
    // `POST /.sage/session/send` answer `matrix-pair-not-found` on every dev machine.
    const packaged = { artifactSetDigest: digest, expectedFrom: 'test' }
    const preFixDevRoot = 'sha256:3520888f787e3ca6bc5dd8b7072cb9d13bcd71e49de5f9432b284613831909b9'
    expect(compareArtifactSetDigest(preFixDevRoot, packaged)).not.toBeNull()
  })

  it('verifies offline overlay policy, capability face, and static contract digests against the shipped recording (P1-T36 / P1-T38)', () => {
    const rawRecording = readFileSync(join(REPO_ROOT, REOBSERVATION_FIXTURE_REL_PATH), 'utf8')
    const parsedRecording = JSON.parse(rawRecording) as {
      descriptor: {
        protocolContractDigest: string
        launchPolicyDigest: string
        overlayPolicyDigest: string
        harness: { contractDigest: string }
        capabilities: unknown[]
      }
    }
    expect(computeProtocolContractDigest()).toBe(parsedRecording.descriptor.protocolContractDigest)
    expect(computeLaunchPolicyDigest()).toBe(parsedRecording.descriptor.launchPolicyDigest)
    expect(computeHarnessContractDigest()).toBe(parsedRecording.descriptor.harness.contractDigest)

    const recorded = readRecordedOverlayAndCapabilityFacts((path) =>
      path === REOBSERVATION_FIXTURE_REL_PATH ? rawRecording : null)
    expect(recorded).toBeDefined()
    if (recorded === undefined) throw new Error('expected valid overlay/capability recording')

    const overlayBytes = readFileSync(join(SHELL_ROOT, HOST_CONFIG_FILE))
    const overlayPolicyDigest = computeOverlayPolicyDigest(overlayBytes, undefined)
    expect(overlayPolicyDigest).toBe(recorded.overlayPolicyDigest)

    const registryLoad = loadSessionPromptCapabilityRegistry()
    expect(registryLoad.ok).toBe(true)
    if (!registryLoad.ok) throw new Error('expected readable capability registry publication')
    const parsedSnapshot = parseCapabilityRegistrySnapshot({
      ...registryLoad.snapshotBody,
      snapshotId: registryLoad.snapshotId,
    })
    expect(parsedSnapshot.ok).toBe(true)
    if (!parsedSnapshot.ok) throw new Error('expected valid capability registry snapshot')
    const capabilities = buildCapabilityDescriptors(parsedSnapshot.value, recorded.observedAt)

    expect(compareOverlayAndCapabilityFacts({ overlayPolicyDigest, capabilities }, recorded)).toBeNull()

    const driftedOverlay = computeOverlayPolicyDigest(Buffer.from('# drifted overlay\n'), undefined)
    const overlayError = compareOverlayAndCapabilityFacts({ overlayPolicyDigest: driftedOverlay, capabilities }, recorded)
    expect(overlayError).toContain('OVERLAY STALE:')

    const capabilityError = compareOverlayAndCapabilityFacts({ overlayPolicyDigest, capabilities: [] }, recorded)
    expect(capabilityError).toContain('CAPABILITY STALE:')

    expect(readRecordedOverlayAndCapabilityFacts(() => null)).toBeUndefined()
    expect(readRecordedOverlayAndCapabilityFacts(() => JSON.stringify({ descriptor: {}, evidence: {} }))).toBeUndefined()
  })

  it('verifies 34/37 offline descriptor fields and shipped target-semantic matrix pairs (ADR-0425)', () => {
    const rawRecording = readFileSync(join(REPO_ROOT, REOBSERVATION_FIXTURE_REL_PATH), 'utf8')
    const parsedRecording = JSON.parse(rawRecording) as { descriptor: RuntimeDescriptorV2 }
    const constantFace = computeConstantFace()
    expect(constantFace).toEqual({
      schemaVersion: parsedRecording.descriptor.schemaVersion,
      canonicalizationVersion: parsedRecording.descriptor.canonicalizationVersion,
      hostIdentity: parsedRecording.descriptor.host.identity,
      hostVersion: parsedRecording.descriptor.host.version,
      hostContractDigest: parsedRecording.descriptor.host.contractDigest,
      hostBehaviorConfigurationDigest: parsedRecording.descriptor.host.behaviorConfigurationDigest,
      harnessIdentity: parsedRecording.descriptor.harness.identity,
      harnessContractDigest: parsedRecording.descriptor.harness.contractDigest,
      presetIdentity: parsedRecording.descriptor.preset.identity,
      protocolContractDigest: parsedRecording.descriptor.protocolContractDigest,
      launchPolicyDigest: parsedRecording.descriptor.launchPolicyDigest,
    })

    const recordedRecord = parsedRecording.descriptor as unknown as Record<string, unknown>
    expect(compareDescriptorStaticFace(recordedRecord, recordedRecord)).toBeNull()

    const runtimeOnlyMoved = {
      ...parsedRecording.descriptor,
      harness: { ...parsedRecording.descriptor.harness, version: '9.9.9-runtime' },
      agent: { ...parsedRecording.descriptor.agent, behaviorConfigurationDigest: `sha256:${'f'.repeat(64)}` },
      preset: { ...parsedRecording.descriptor.preset, behaviorConfigurationDigest: `sha256:${'f'.repeat(64)}` },
    } as unknown as Record<string, unknown>
    expect(compareDescriptorStaticFace(runtimeOnlyMoved, recordedRecord)).toBeNull()

    const constantDrifted = {
      ...parsedRecording.descriptor,
      host: { ...parsedRecording.descriptor.host, version: '99.0.0' },
    } as unknown as Record<string, unknown>
    expect(compareDescriptorStaticFace(constantDrifted, recordedRecord)).toContain('DESCRIPTOR CONSTANTS STALE: host.version=')

    const pmapDrifted = {
      ...parsedRecording.descriptor,
      provider: { ...parsedRecording.descriptor.provider, version: '0.0.1-drifted' },
    } as unknown as Record<string, unknown>
    expect(compareDescriptorStaticFace(pmapDrifted, recordedRecord)).toContain('PMAP STALE: provider.version=')

    const presetManifestDrifted = {
      ...parsedRecording.descriptor,
      preset: { ...parsedRecording.descriptor.preset, version: '0.0.1-drifted' },
    } as unknown as Record<string, unknown>
    expect(compareDescriptorStaticFace(presetManifestDrifted, recordedRecord)).toContain('PRESET MANIFEST STALE: preset.version=')

    const requirementLoad = loadSessionPromptRequirementBundle()
    const matrixLoad = loadSessionPromptCompatibilityPublication()
    expect(requirementLoad.ok).toBe(true)
    expect(matrixLoad.ok).toBe(true)
    if (!requirementLoad.ok || !matrixLoad.ok) throw new Error('expected readable publications')
    const matrixRules = matrixLoad.bundle.artifacts.flatMap((artifact) => {
      const parsedMatrix = JSON.parse(artifact.canonicalMatrix) as { rules?: Array<{
        ruleId: string
        targetSemanticDigest: string
        runtimeDescriptorDigest: string
        outcome: string
      }> }
      return Array.isArray(parsedMatrix.rules) ? parsedMatrix.rules : []
    })
    expect(compareShippedMatrixPairs({
      requirementEntries: requirementLoad.snapshot.entries,
      descriptor: parsedRecording.descriptor,
      matrixRules,
      computeTargetSemantic: computeTargetSemanticFromRequirement,
    })).toBeNull()

    expect(compareShippedMatrixPairs({
      requirementEntries: requirementLoad.snapshot.entries,
      descriptor: { ...parsedRecording.descriptor, runtimeDescriptorDigest: 'urn:sage:runtime-descriptor:sha256:' + '0'.repeat(64) },
      matrixRules,
      computeTargetSemantic: computeTargetSemanticFromRequirement,
    })).toContain('TARGET SEMANTIC STALE:')
  })
})
