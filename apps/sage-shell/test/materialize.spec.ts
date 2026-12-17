import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMPOSED_DIR_NAME,
  COMPOSED_PACKAGES,
  EXPERT_PRESETS_FILE,
  HOST_CONFIG_FILE,
  HOST_DIR_NAME,
  HOST_LIB_FILES,
  SEED_FILES,
  composeProfileManifest,
} from '../src/profile/layout.js'
import { normalizeInstalledProfile, projectKnownPlatformNativePayloads } from '../src/profile/installed-profile-normalization.js'
import { evictDefaultInstallCacheEntry, materializeProfile } from '../src/profile/materialize.js'
import { PROFILE_MANIFEST_FILE, assertActiveProfile, generationProfileDir, readActiveProfile, resolveSagePaths } from '../src/profile/paths.js'
import { RUNTIME_ARTIFACT_ATTESTATION_FILE, inspectInstalledArtifactSet } from '../src/profile/runtime-artifact-attestation.js'

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }))

vi.mock('node:child_process', async (importOriginal) => ({ ...await importOriginal<typeof import('node:child_process')>(), spawn }))

const realShellRoot = join(import.meta.dirname, '..')
const seedDir = join(realShellRoot, 'seed')
const created: string[] = []

function temporary(label: string): string {
  const path = join(tmpdir(), `sage-materialize-${label}-${String(created.length)}-${String(Date.now())}`)
  created.push(path)
  return path
}

// A temporary shell root keeps all materialization writes off this shared checkout.
function stubShellRoot(): string {
  const root = temporary('shellroot')
  for (const name of HOST_LIB_FILES) {
    const path = join(root, 'lib', name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `// built ${name}\n`)
  }
  mkdirSync(join(root, dirname(HOST_CONFIG_FILE)), { recursive: true })
  cpSync(join(realShellRoot, HOST_CONFIG_FILE), join(root, HOST_CONFIG_FILE))
  // A09: the generated expert-preset layer is a required materialize input.
  cpSync(join(realShellRoot, EXPERT_PRESETS_FILE), join(root, EXPERT_PRESETS_FILE))
  // The real repo root is not the stub root; mirror each composed package so
  // the plan stays hermetic while still exercising the artifact contract.
  for (const pkg of COMPOSED_PACKAGES) {
    const dir = join(root, pkg.dir)
    mkdirSync(join(dir, 'lib'), { recursive: true })
    writeFileSync(join(dir, 'lib/index.js'), `// built ${pkg.name}\n`)
    writeFileSync(join(dir, 'cordis.patch.yml'), `- insert:\n    - id: ${pkg.name}\n      name: ${pkg.name}\n`)
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: pkg.name, files: ['lib/index.js', 'cordis.patch.yml'] }, null, 2)}\n`)
  }
  return root
}

function testPaths(label: string) {
  return resolveSagePaths({ home: temporary(`${label}-home`), root: temporary(`${label}-root`) })
}

async function installProfileFixture(profileDir: string): Promise<void> {
  const packageDir = join(profileDir, 'node_modules/.pnpm/fixture@1.0.0/node_modules/fixture')
  const executable = join(packageDir, 'bin.js')
  mkdirSync(join(profileDir, 'node_modules/.bin'), { recursive: true })
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(join(packageDir, 'index.js'), 'export const fixture = true\n')
  writeFileSync(executable, '#!/usr/bin/env node\nconsole.log("fixture")\n')
  chmodSync(executable, 0o755)
  symlinkSync('../.pnpm/fixture@1.0.0/node_modules/fixture/bin.js', join(profileDir, 'node_modules/.bin/fixture'))
  writeFileSync(join(profileDir, 'node_modules/.modules.yaml'), 'storeDir: /fixture/pnpm/store\n')
}

function failedPnpmInstall(stderrText: string) {
  const stderr = new EventEmitter() as NodeJS.ReadableStream & { setEncoding: (encoding: BufferEncoding) => void }
  stderr.setEncoding = vi.fn()
  const child = new EventEmitter() as import('node:child_process').ChildProcess
  Object.assign(child, { stderr })
  queueMicrotask(() => {
    stderr.emit('data', stderrText)
    child.emit('close', 1)
  })
  return child
}

afterEach(() => {
  spawn.mockReset()
  while (created.length > 0) rmSync(created.pop() as string, { recursive: true, force: true })
})

describe('post-install normalization results', () => {
  it('reports skipped normalization when node_modules is absent without claiming an install', () => {
    const missing = join(temporary('normalization-missing'), 'node_modules')
    expect(normalizeInstalledProfile(missing, { platform: 'darwin', architecture: 'arm64' })).toEqual({ applied: false })
    expect(existsSync(missing)).toBe(false)
  })

  it('reports flow applied without claiming native payload removal when node-pty is absent', () => {
    const installed = join(temporary('normalization-empty'), 'node_modules')
    mkdirSync(join(installed, 'package'), { recursive: true })
    writeFileSync(join(installed, 'package', 'index.js'), 'export const kept = true\n')
    expect(projectKnownPlatformNativePayloads(installed, { platform: 'darwin', architecture: 'arm64' }))
      .toEqual({ applied: false, removed: [] })
    expect(normalizeInstalledProfile(installed, { platform: 'darwin', architecture: 'arm64' }))
      .toEqual({ applied: true })
    expect(existsSync(join(installed, 'package', 'index.js'))).toBe(true)
  })
})

describe('materializeProfile', () => {
  it('stages a complete profile, validates it, then atomically activates its generation', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('first')
    const install = vi.fn(installProfileFixture)

    const result = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'first-generation',
      install,
    })

    const expectedProfile = generationProfileDir(paths, 'first-generation')
    expect(result).toMatchObject({
      generation: 'first-generation',
      profileDir: expectedProfile,
      hostEntry: join(expectedProfile, HOST_DIR_NAME, 'host', 'index.js'),
      overlay: join(expectedProfile, HOST_DIR_NAME, 'shell.cordis.patch.yml'),
      artifactSetDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/u),
      artifactAttestationDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/u),
      installed: true,
    })
    expect(install).toHaveBeenCalledTimes(1)
    expect(install).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${paths.stagingDir.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}/`)))
    for (const name of SEED_FILES) expect(existsSync(join(expectedProfile, name)), name).toBe(true)
    for (const name of HOST_LIB_FILES) expect(existsSync(join(expectedProfile, HOST_DIR_NAME, name)), name).toBe(true)
    for (const pkg of COMPOSED_PACKAGES) {
      const composedDir = join(expectedProfile, COMPOSED_DIR_NAME, pkg.name)
      for (const name of ['package.json', 'cordis.patch.yml', 'lib/index.js']) {
        expect(existsSync(join(composedDir, name)), `${pkg.name}/${name}`).toBe(true)
      }
    }
    const profileManifest = JSON.parse(readFileSync(join(expectedProfile, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: readonly string[] } }
    }
    const profileLock = readFileSync(join(expectedProfile, 'pnpm-lock.yaml'), 'utf8')
    for (const pkg of COMPOSED_PACKAGES) {
      expect(profileManifest.dependencies[pkg.name]).toBe(`file:./${COMPOSED_DIR_NAME}/${pkg.name}`)
      expect(profileManifest.dsh.profile.bundles).toContain(pkg.name)
      // A frozen install reads this lock against the composed manifest; a
      // missing resolution would reject the whole generation.
      const key = pkg.name.startsWith('@') ? `'${pkg.name}'` : pkg.name
      const rawPackageKey = `${pkg.name}@file:${COMPOSED_DIR_NAME}/${pkg.name}`
      const packageKey = pkg.name.startsWith('@') ? `'${rawPackageKey}'` : rawPackageKey
      expect(profileLock).toContain(`      ${key}:`)
      expect(profileLock).toContain(`  ${packageKey}:`)
    }
    const attestationPath = join(expectedProfile, RUNTIME_ARTIFACT_ATTESTATION_FILE)
    expect(existsSync(attestationPath)).toBe(true)
    expect(statSync(attestationPath).mode & 0o777).toBe(0o600)
    const receipt = JSON.parse(readFileSync(join(expectedProfile, PROFILE_MANIFEST_FILE), 'utf8')) as {
      files: readonly { readonly path: string; readonly sha256: string }[]
    }
    const attestationReceiptRow = receipt.files.find(row => row.path === RUNTIME_ARTIFACT_ATTESTATION_FILE)
    expect(attestationReceiptRow).toEqual({
      path: RUNTIME_ARTIFACT_ATTESTATION_FILE,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    })
    await expect(readActiveProfile(paths)).resolves.toMatchObject({
      generation: 'first-generation',
      profileDir: expectedProfile,
      runtimeArtifactAttestationSha256: attestationReceiptRow?.sha256,
    })
    await expect(assertActiveProfile(paths, expectedProfile)).resolves.toMatchObject({ generation: 'first-generation' })
    await expect(assertActiveProfile(paths, join(paths.generationsDir, 'not-active'))).rejects.toThrow(/must match the active/u)
    expect(readdirSync(paths.stagingDir)).toEqual([])
  })

  it('normalizes an installed profile without node-pty but does not claim a native projection', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('no-node-pty')
    const result = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'no-node-pty-generation', install: installProfileFixture,
    })
    expect(result.installed).toBe(true)
    const installed = join(result.profileDir, 'node_modules')
    expect(existsSync(join(installed, '.bin'))).toBe(false)
    expect(existsSync(join(installed, '.modules.yaml'))).toBe(false)
    expect(existsSync(join(installed, '.pnpm/fixture@1.0.0/node_modules/fixture/index.js'))).toBe(true)
    expect((await inspectInstalledArtifactSet(result.profileDir)).artifactSetDigest).toBe(result.artifactSetDigest)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: result.generation })
  })

  it('projects known node-pty native payloads during materialization while retaining the arm64 artifact', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('native-projection')
    const removedPaths = [
      'prebuilds/darwin-x64', 'prebuilds/linux-arm64', 'prebuilds/linux-x64',
      'prebuilds/win32-arm64', 'prebuilds/win32-x64', 'third_party/conpty',
    ]
    const result = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'native-projection-generation',
      install: async (stage) => {
        await installProfileFixture(stage)
        const nativeRoot = join(stage, 'node_modules/node-pty')
        const retained = join(nativeRoot, 'prebuilds/darwin-arm64/pty.node')
        mkdirSync(dirname(retained), { recursive: true })
        cpSync(join(realShellRoot, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), retained)
        writeFileSync(join(nativeRoot, 'package.json'), JSON.stringify({ name: 'node-pty', version: '1.2.0-beta.15' }))
        for (const relative of removedPaths) {
          const path = join(nativeRoot, relative)
          mkdirSync(path, { recursive: true })
          writeFileSync(join(path, 'payload.bin'), relative)
        }
      },
    })
    const nativeRoot = join(result.profileDir, 'node_modules/node-pty')
    expect(removedPaths.length).toBeGreaterThan(0)
    for (const relative of removedPaths) expect(existsSync(join(nativeRoot, relative)), relative).toBe(false)
    expect(existsSync(join(nativeRoot, 'prebuilds/darwin-arm64/pty.node'))).toBe(true)
    expect(existsSync(join(nativeRoot, 'package.json'))).toBe(true)
    expect(existsSync(join(result.profileDir, 'node_modules/.pnpm/fixture@1.0.0/node_modules/fixture/index.js'))).toBe(true)
    expect((await inspectInstalledArtifactSet(result.profileDir)).artifactSetDigest).toBe(result.artifactSetDigest)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: result.generation })
  })

  it('rejects an install without node_modules as artifact-root-missing without activating it', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('no-installed-root')
    let stage = ''
    await expect(materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'no-installed-root-generation',
      install: async (profileDir) => {
        stage = profileDir
        const owned = join(profileDir, HOST_DIR_NAME, 'host', 'index.js')
        writeFileSync(owned, readFileSync(owned))
      },
    })).rejects.toMatchObject({ code: 'artifact-root-missing' })
    expect(stage).not.toBe('')
    expect(existsSync(stage)).toBe(false)
    expect(existsSync(paths.activeProfileFile)).toBe(false)
    await expect(readActiveProfile(paths)).resolves.toBeNull()
    expect(existsSync(generationProfileDir(paths, 'no-installed-root-generation'))).toBe(false)
  })

  it('keeps the previous immutable generation when a newer one activates', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('preserve')
    const install = vi.fn(installProfileFixture)
    const first = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'first-generation', install,
    })
    const firstCordis = readFileSync(join(first.profileDir, 'cordis.yml'), 'utf8')

    const second = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'second-generation', install,
    })

    expect(readFileSync(join(first.profileDir, 'cordis.yml'), 'utf8')).toBe(firstCordis)
    expect(readFileSync(join(second.profileDir, 'cordis.yml'), 'utf8')).toContain('[]')
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'second-generation', profileDir: second.profileDir })
  })

  it('leaves the previous pointer and generation intact when staging installation fails', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('failure')
    const stable = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'stable-generation', install: installProfileFixture,
    })
    let failingStage = ''

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'failing-generation',
      install: async (stage) => {
        failingStage = stage
        expect(existsSync(join(stage, RUNTIME_ARTIFACT_ATTESTATION_FILE))).toBe(false)
        throw new Error('fixture install failed')
      },
    })).rejects.toThrow(/fixture install failed/u)

    expect(failingStage).not.toBe('')
    expect(existsSync(failingStage)).toBe(false)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'stable-generation', profileDir: stable.profileDir })
    expect(existsSync(generationProfileDir(paths, 'failing-generation'))).toBe(false)
    expect(readdirSync(paths.stagingDir)).toEqual([])
  })

  it('uses frozen pnpm installation and never activates an out-of-date lockfile generation', async () => {
    const shellRoot = stubShellRoot()
    const firstPaths = testPaths('outdated-first')
    spawn.mockImplementationOnce(() => failedPnpmInstall('ERR_PNPM_OUTDATED_LOCKFILE'))

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths: firstPaths,
      generation: 'outdated-first-generation',
    })).rejects.toThrow(/pnpm install failed with 1: ERR_PNPM_OUTDATED_LOCKFILE/u)

    expect(spawn).toHaveBeenCalledTimes(1)
    const [, firstArgs, firstOptions] = spawn.mock.calls[0] as [string, string[], { cwd: string }]
    // `--prod --ignore-scripts` are load-bearing, not cosmetic: they make the developer install
    // produce the same installed bytes as the packaging chain, which is what keeps
    // artifactSetDigest (and therefore the pinned compatibility pair) identical across both roots.
    expect(firstArgs).toEqual(['install', '--dir', firstOptions.cwd, '--prod', '--frozen-lockfile', '--ignore-scripts'])
    expect(firstOptions.cwd).toMatch(new RegExp(`^${firstPaths.stagingDir.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}/`))
    expect(existsSync(firstPaths.activeProfileFile)).toBe(false)
    expect(existsSync(generationProfileDir(firstPaths, 'outdated-first-generation'))).toBe(false)

    const existingPaths = testPaths('outdated-existing')
    const stable = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths: existingPaths, generation: 'stable-generation', install: installProfileFixture,
    })
    const pointerBefore = readFileSync(existingPaths.activeProfileFile, 'utf8')
    spawn.mockReset()
    spawn.mockImplementationOnce(() => failedPnpmInstall('ERR_PNPM_OUTDATED_LOCKFILE'))

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths: existingPaths,
      generation: 'outdated-replacement-generation',
    })).rejects.toThrow(/pnpm install failed with 1: ERR_PNPM_OUTDATED_LOCKFILE/u)

    expect(readFileSync(existingPaths.activeProfileFile, 'utf8')).toBe(pointerBefore)
    await expect(readActiveProfile(existingPaths)).resolves.toMatchObject({ generation: 'stable-generation', profileDir: stable.profileDir })
    expect(existsSync(generationProfileDir(existingPaths, 'outdated-replacement-generation'))).toBe(false)
    expect(readdirSync(existingPaths.stagingDir)).toEqual([])
  })

  it('fails closed before activation when an installer tampers with an owned host file', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('tamper-stage')

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'tampered-generation',
      install: async (stage) => { writeFileSync(join(stage, HOST_DIR_NAME, 'host', 'index.js'), 'tampered\n') },
    })).rejects.toThrow(/changed an owned file during install/u)

    await expect(readActiveProfile(paths)).resolves.toBeNull()
    expect(existsSync(generationProfileDir(paths, 'tampered-generation'))).toBe(false)
  })

  it('rejects reuse of a generation name rather than overwriting an activated profile', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('duplicate')
    const first = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'only-generation', install: installProfileFixture,
    })

    await expect(materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'only-generation', install: async () => {},
    })).rejects.toThrow(/already exists/u)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'only-generation', profileDir: first.profileDir })
  })

  it('rejects post-activation owned-file drift before a host can use the pointer', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('tamper-active')
    const result = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'active-generation', install: installProfileFixture,
    })
    writeFileSync(join(result.profileDir, HOST_DIR_NAME, 'host', 'index.js'), 'drifted\n')

    await expect(readActiveProfile(paths)).rejects.toThrow(/checksum does not match receipt/u)
  })

  it('keeps the previous pointer when installed artifacts fail attestation', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('attestation-failure')
    const stable = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'stable-generation',
      install: installProfileFixture,
    })
    const pointerBefore = readFileSync(paths.activeProfileFile, 'utf8')
    let rejectedStage = ''

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'unsafe-generation',
      install: async (stage) => {
        rejectedStage = stage
        await installProfileFixture(stage)
        symlinkSync('../package.json', join(stage, 'node_modules/unsafe'))
      },
    })).rejects.toThrow(/symlink escapes node_modules/u)

    expect(readFileSync(paths.activeProfileFile, 'utf8')).toBe(pointerBefore)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({
      generation: 'stable-generation',
      profileDir: stable.profileDir,
    })
    expect(existsSync(generationProfileDir(paths, 'unsafe-generation'))).toBe(false)
    expect(existsSync(rejectedStage)).toBe(false)
    expect(readdirSync(paths.stagingDir)).toEqual([])
  })

  it('rolls back after attestation succeeds when the final receipt cannot be written', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('receipt-failure')
    const stable = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'stable-generation',
      install: installProfileFixture,
    })
    const pointerBefore = readFileSync(paths.activeProfileFile, 'utf8')
    let rejectedStage = ''

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'receipt-failure-generation',
      install: async (stage) => {
        rejectedStage = stage
        await installProfileFixture(stage)
        mkdirSync(join(stage, PROFILE_MANIFEST_FILE))
      },
    })).rejects.toThrow(/profile-manifest\.json/u)

    expect(readFileSync(paths.activeProfileFile, 'utf8')).toBe(pointerBefore)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({
      generation: 'stable-generation',
      profileDir: stable.profileDir,
    })
    expect(existsSync(generationProfileDir(paths, 'receipt-failure-generation'))).toBe(false)
    expect(existsSync(rejectedStage)).toBe(false)
    expect(readdirSync(paths.stagingDir)).toEqual([])
  })

  it('adds every composed package to the profile manifest without mutating the seed', () => {
    const seed = {
      name: 'sage-shell-profile',
      dependencies: { '@deepseek-ai/dsh': '0.2.1-rc.5' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }

    const composed = composeProfileManifest(seed)

    // Empty admission list (2026-11-14 decision): the manifest passes through unchanged.
    expect(COMPOSED_PACKAGES).toEqual([])
    expect(composed.dependencies).toEqual(seed.dependencies)
    expect(composed.dsh?.profile?.bundles).toEqual(seed.dsh.profile.bundles)
    for (const pkg of COMPOSED_PACKAGES) {
      expect(composed.dependencies?.[pkg.name]).toBe(`file:./${COMPOSED_DIR_NAME}/${pkg.name}`)
      expect(composed.dsh?.profile?.bundles).toContain(pkg.name)
      expect(seed.dependencies).not.toHaveProperty(pkg.name)
      expect(seed.dsh.profile.bundles).not.toContain(pkg.name)
    }
    expect(composed.dependencies?.['@deepseek-ai/dsh']).toBe('0.2.1-rc.5')
    expect(composed.dsh?.profile?.bundles?.[0]).toBe('@deepseek-ai/dsh-base')
  })

  it('T17: applyInputs runs inside the stage before the owned snapshot — its manifest edits are receipt-sealed, its throw aborts without activating', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('apply-inputs')
    const order: string[] = []

    const result = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'inputs-generation',
      applyInputs: async (stage) => {
        order.push('applyInputs')
        const manifestPath = join(stage, 'package.json')
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies?: Record<string, string> }
        manifest.dependencies = { ...(manifest.dependencies ?? {}), 'staged-plugin': '1.0.0' }
        writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
      },
      install: async (stage) => {
        order.push('install')
        await installProfileFixture(stage)
      },
    })

    expect(order).toEqual(['applyInputs', 'install'])
    // The staged edit is inside the sealed generation — the receipt validates the
    // MODIFIED manifest, proving the snapshot ran after applyInputs.
    const manifest = JSON.parse(readFileSync(join(result.profileDir, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }
    expect(manifest.dependencies?.['staged-plugin']).toBe('1.0.0')
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'inputs-generation' })

    const failurePaths = testPaths('apply-inputs-failure')
    const stable = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths: failurePaths, generation: 'stable-generation', install: installProfileFixture,
    })
    const pointerBefore = readFileSync(failurePaths.activeProfileFile, 'utf8')
    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths: failurePaths,
      generation: 'inputs-failure-generation',
      applyInputs: async () => { throw new Error('peer gate rejected the resolved manifest') },
      install: installProfileFixture,
    })).rejects.toThrow(/peer gate rejected the resolved manifest/u)
    expect(readFileSync(failurePaths.activeProfileFile, 'utf8')).toBe(pointerBefore)
    await expect(readActiveProfile(failurePaths)).resolves.toMatchObject({ generation: 'stable-generation', profileDir: stable.profileDir })
    expect(existsSync(generationProfileDir(failurePaths, 'inputs-failure-generation'))).toBe(false)
    expect(readdirSync(failurePaths.stagingDir)).toEqual([])
  })

  it('T19: the overlay mint sees a sealed attestation inside the stage, and its file joins the receipt and the activated generation', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('overlay-mint')
    const mintCalls: { profileDir: string, generation: string, artifactSetDigest: string }[] = []

    const result = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'overlay-generation',
      install: installProfileFixture,
      mintCompatibilityOverlay: async (request) => {
        // Order contract: the attestation row is final, the receipt is not yet written.
        expect(existsSync(join(request.profileDir, RUNTIME_ARTIFACT_ATTESTATION_FILE))).toBe(true)
        expect(existsSync(join(request.profileDir, PROFILE_MANIFEST_FILE))).toBe(false)
        mintCalls.push({
          profileDir: request.profileDir,
          generation: request.generation,
          artifactSetDigest: request.artifactSetDigest,
        })
        writeFileSync(join(request.profileDir, 'compatibility-matrix-overlay.json'), '{"sealed":true}\n')
        return [{ path: 'compatibility-matrix-overlay.json', sha256: 'ignored-the-sha-is-recomputed' }]
      },
    })

    expect(mintCalls).toHaveLength(1)
    expect(mintCalls[0]?.artifactSetDigest).toBe(result.artifactSetDigest)
    const overlayPath = join(result.profileDir, 'compatibility-matrix-overlay.json')
    expect(existsSync(overlayPath)).toBe(true)
    const receipt = JSON.parse(readFileSync(join(result.profileDir, PROFILE_MANIFEST_FILE), 'utf8')) as {
      files: readonly { readonly path: string; readonly sha256: string }[]
    }
    const row = receipt.files.find(candidate => candidate.path === 'compatibility-matrix-overlay.json')
    expect(row).toEqual({
      path: 'compatibility-matrix-overlay.json',
      // The receipt row carries the recomputed sha of the staged bytes, not the caller's claim.
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    })
    expect(row?.sha256).not.toBe('ignored-the-sha-is-recomputed')
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'overlay-generation' })
  })

  it('T19: an empty mint answer seals no overlay row (the clean-root shape)', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('overlay-clean')
    const result = await materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'clean-generation',
      install: installProfileFixture,
      mintCompatibilityOverlay: async () => [],
    })
    const receipt = JSON.parse(readFileSync(join(result.profileDir, PROFILE_MANIFEST_FILE), 'utf8')) as {
      files: readonly { readonly path: string }[]
    }
    expect(receipt.files.some(row => row.path === 'compatibility-matrix-overlay.json')).toBe(false)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: 'clean-generation' })
  })

  it('T19: a mint throw rolls the stage back and leaves the active pointer untouched', async () => {
    const shellRoot = stubShellRoot()
    const paths = testPaths('overlay-rollback')
    const stable = await materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'stable-generation', install: installProfileFixture,
    })
    const pointerBefore = readFileSync(paths.activeProfileFile, 'utf8')
    let mintStage = ''

    await expect(materializeProfile({
      seedDir,
      shellRoot,
      repoRoot: shellRoot,
      paths,
      generation: 'overlay-failed-generation',
      install: installProfileFixture,
      mintCompatibilityOverlay: async (request) => {
        mintStage = request.profileDir
        throw new Error('overlay mint refused the descriptor')
      },
    })).rejects.toThrow(/overlay mint refused the descriptor/u)

    expect(mintStage).not.toBe('')
    expect(existsSync(mintStage)).toBe(false)
    expect(readFileSync(paths.activeProfileFile, 'utf8')).toBe(pointerBefore)
    await expect(readActiveProfile(paths)).resolves.toMatchObject({
      generation: 'stable-generation',
      profileDir: stable.profileDir,
    })
    expect(existsSync(generationProfileDir(paths, 'overlay-failed-generation'))).toBe(false)
    expect(readdirSync(paths.stagingDir)).toEqual([])
  })

  it('T19: reserved, unsafe, owned, or missing mint rows are all rejected before activation', async () => {
    const shellRoot = stubShellRoot()
    for (const [name, badRow] of [
      ['reserved', PROFILE_MANIFEST_FILE],
      ['attestation', RUNTIME_ARTIFACT_ATTESTATION_FILE],
      ['owned', 'package.json'],
      ['escape', '../outside.json'],
      ['missing', 'never-written.json'],
    ] as const) {
      const paths = testPaths(`overlay-bad-${name}`)
      await expect(materializeProfile({
        seedDir,
        shellRoot,
        repoRoot: shellRoot,
        paths,
        generation: `overlay-bad-${name}-generation`,
        install: installProfileFixture,
        mintCompatibilityOverlay: async () => [{ path: badRow, sha256: '0'.repeat(64) }],
      }), name).rejects.toThrow()
      await expect(readActiveProfile(paths), name).resolves.toBeNull()
      expect(existsSync(generationProfileDir(paths, `overlay-bad-${name}-generation`)), name).toBe(false)
    }
  })

  it('fails before staging a generation when a seed file or built host module is missing', async () => {
    const paths = testPaths('missing')
    const shellRoot = stubShellRoot()
    await expect(materializeProfile({
      seedDir: join(seedDir, 'absent'), shellRoot, repoRoot: shellRoot, paths, generation: 'missing-seed', install: async () => {},
    })).rejects.toThrow(/^sage shell: missing seed file /u)
    expect(existsSync(generationProfileDir(paths, 'missing-seed'))).toBe(false)

    const missing = join(shellRoot, 'lib', HOST_LIB_FILES[0] as string)
    rmSync(missing)
    await expect(materializeProfile({
      seedDir, shellRoot, repoRoot: shellRoot, paths, generation: 'missing-host', install: async () => {},
    })).rejects.toThrow(/^sage shell: built host runtime is missing /u)
    expect(existsSync(generationProfileDir(paths, 'missing-host'))).toBe(false)
  })
})

describe('defaultInstall cache eviction (P-94)', () => {
  const ENTRY_FILES = ['.ready', 'node_modules/@deepseek-ai/cordis/package.json', 'node_modules/left-pad/index.js']

  function cacheFixture(label: string): { cacheRoot: string, cacheEntry: string } {
    const cacheRoot = temporary(label)
    const cacheEntry = join(cacheRoot, 'cache-key')
    for (const rel of ENTRY_FILES) {
      mkdirSync(dirname(join(cacheEntry, rel)), { recursive: true })
      writeFileSync(join(cacheEntry, rel), rel)
    }
    return { cacheRoot, cacheEntry }
  }

  it('never exposes a half-deleted entry under the shared name to a concurrent reader', async () => {
    const { cacheRoot, cacheEntry } = cacheFixture('evict-race')
    let resume!: () => void
    const paused = new Promise<void>((resolve) => { resume = resolve })
    let removalStarted!: () => void
    const started = new Promise<void>((resolve) => { removalStarted = resolve })
    // A slow recursive delete: part of the tree is gone, then the deleter is preempted.
    const slowRemove = async (path: string) => {
      rmSync(join(path, 'node_modules/left-pad'), { recursive: true, force: true })
      removalStarted()
      await paused
      rmSync(path, { recursive: true, force: true })
    }
    const eviction = evictDefaultInstallCacheEntry(cacheRoot, cacheEntry, slowRemove)
    await started
    // The reader's view mid-eviction: the shared name is either absent or still complete. A
    // partial tree here still carries `.ready` and cordis, so it would pass the health check.
    const missing = ENTRY_FILES.filter(rel => !existsSync(join(cacheEntry, rel)))
    expect(existsSync(cacheEntry) ? missing : []).toEqual([])
    resume()
    await eviction
    expect(existsSync(cacheEntry)).toBe(false)
    expect(readdirSync(cacheRoot)).toEqual([])
  })

  it('keeps install correct when the cache root is not writable: eviction is a no-op, never a throw', async () => {
    if (process.getuid?.() === 0) return
    const { cacheRoot, cacheEntry } = cacheFixture('evict-readonly')
    chmodSync(cacheRoot, 0o500)
    try {
      await expect(evictDefaultInstallCacheEntry(cacheRoot, cacheEntry)).resolves.toBeUndefined()
      for (const rel of ENTRY_FILES) expect(existsSync(join(cacheEntry, rel)), rel).toBe(true)
    } finally {
      chmodSync(cacheRoot, 0o700)
    }
  })
})
