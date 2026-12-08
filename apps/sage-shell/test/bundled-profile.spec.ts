import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BUNDLED_PROFILE_TEMPLATE_MANIFEST,
  BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR,
  ROOT_LOCK_FILE,
  assertBundledProfileAdmissibleSync,
  copyProfileTreeForStage,
  installBundledProfileTemplate,
  isPristineSageDataRootSync,
} from '../src/profile/bundled-profile.js'
import { ensureSageDirectoriesSync, generationProfileDir, readActiveProfile } from '../src/profile/paths.js'
import { cleanupTemporaryRoots, createTemplate, testPaths } from './support/profile-fixtures.js'

afterEach(() => {
  vi.restoreAllMocks()
  cleanupTemporaryRoots()
})

describe('installBundledProfileTemplate', () => {
  it('installs a verified template into a pristine root and reuses it on the second launch', async () => {
    const template = await createTemplate('first')
    const paths = testPaths('target')

    const first = await installBundledProfileTemplate({
      paths,
      templateRoot: template.templateRoot,
      now: () => '2026-10-05T12:00:00.000Z',
    })
    // ADR-0332: the signed template manifest is read on every boot now — the same release is
    // the idempotent 'existing' answer, and a differing manifest would ride the upgrade swap.
    const second = await installBundledProfileTemplate({
      paths,
      templateRoot: template.templateRoot,
    })

    expect(first).toMatchObject({ state: 'installed', profile: { generation: template.generation } })
    expect(second).toMatchObject({ state: 'existing', profile: { generation: template.generation } })
    await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: template.generation })
    expect(existsSync(generationProfileDir(paths, template.generation))).toBe(true)
  })

  it('rejects a missing-pointer root that contains any prior state at admission time', () => {
    const paths = testPaths('nonpristine-target')
    ensureSageDirectoriesSync(paths)
    expect(() => assertBundledProfileAdmissibleSync(paths)).not.toThrow()
    writeFileSync(join(paths.draftsDir, 'existing.json'), '{}\n')
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
  })

  it('installs after admission even though Chromium writes its session files in between', async () => {
    const template = await createTemplate('session-race')
    const paths = testPaths('session-race-target')
    ensureSageDirectoriesSync(paths)
    assertBundledProfileAdmissibleSync(paths)
    // Exactly the first packaged acceptance race (2026-10-10): the debugging launch writes
    // DevToolsActivePort into the configured session directory while the async install
    // transaction is still awaiting.
    writeFileSync(join(paths.sessionDataDir, 'DevToolsActivePort'), '12345\n')

    const result = await installBundledProfileTemplate({
      paths,
      templateRoot: template.templateRoot,
      now: () => '2026-10-05T12:00:00.000Z',
    })
    expect(result).toMatchObject({ state: 'installed', profile: { generation: template.generation } })
  })

  it('treats electron/** as opaque at admission while every Sage-owned path stays strict (ADR-0335)', () => {
    const paths = testPaths('admission-electron')
    ensureSageDirectoriesSync(paths)
    // Chromium's runtime files under electron/** are tolerated: admission runs after
    // configureElectronPaths now, so they exist by decision time on every first boot.
    writeFileSync(join(paths.sessionDataDir, 'DevToolsActivePort'), '12345\n')
    writeFileSync(join(paths.electronUserDataDir, 'Local State'), '{}\n')
    symlinkSync(paths.draftsDir, join(paths.electronUserDataDir, 'SingletonLock'))
    expect(() => assertBundledProfileAdmissibleSync(paths)).not.toThrow()
    // Sage-owned state at the root level and inside the owned directories still fails closed.
    writeFileSync(join(paths.draftsDir, 'draft.json'), '{}\n')
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
    rmSync(join(paths.draftsDir, 'draft.json'))
    writeFileSync(join(paths.root, 'preferences.json'), '{}\n')
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
  })

  it('tolerates Finder junk anywhere and pre-0335 root-level Chromium leftovers by name (ADR-0338)', () => {
    const paths = testPaths('admission-legacy-junk')
    ensureSageDirectoriesSync(paths)
    // Finder junk is not Sage state at any depth.
    writeFileSync(join(paths.root, '.DS_Store'), 'junk\n')
    writeFileSync(join(paths.harnessHome, '.DS_Store'), 'junk\n')
    // A pre-ADR-0335 boot could leave these AT THE ROOT before Electron was pointed away.
    writeFileSync(join(paths.root, 'Local State'), '{}\n')
    writeFileSync(join(paths.root, 'DevToolsActivePort'), '12345\n')
    symlinkSync('/nonexistent-target', join(paths.root, 'SingletonLock'))
    mkdirSync(join(paths.root, 'Crashpad'), { recursive: true })
    expect(() => assertBundledProfileAdmissibleSync(paths)).not.toThrow()
    // The same names are NOT a magic passport outside the root: a Chromium-named entry under
    // harness/ still fails closed — the tolerance is a curated legacy list, not a blanket skip.
    writeFileSync(join(paths.harnessHome, 'Local State'), '{}\n')
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
  })

  it('rejects tampered template bytes before activating a generation', async () => {
    const template = await createTemplate('tampered')
    const paths = testPaths('tampered-target')
    writeFileSync(join(template.templateRoot, BUNDLED_PROFILE_TEMPLATE_PROFILE_DIR, 'cordis.yml'), 'tampered\n')

    await expect(installBundledProfileTemplate({ paths, templateRoot: template.templateRoot }))
      .rejects.toThrow(/checksum does not match receipt/u)
    expect(existsSync(paths.activeProfileFile)).toBe(false)
    expect(existsSync(generationProfileDir(paths, template.generation))).toBe(false)
  })

  it('rejects a template manifest that is not sealed to the profile receipt', async () => {
    const template = await createTemplate('receipt')
    const paths = testPaths('receipt-target')
    const manifestPath = join(template.templateRoot, BUNDLED_PROFILE_TEMPLATE_MANIFEST)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
    manifest.profileManifestSha256 = createHash('sha256').update('wrong').digest('hex')
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

    await expect(installBundledProfileTemplate({ paths, templateRoot: template.templateRoot }))
      .rejects.toThrow(/does not match its signed template manifest/u)
    expect(existsSync(paths.activeProfileFile)).toBe(false)
  })

  it('upgrades an existing activation in place when the signed template manifest differs (ADR-0332)', async () => {
    const paths = testPaths('upgrade-same-id')
    const first = await createTemplate('upgrade1', { generation: 'upgrade-generation' })
    const second = await createTemplate('upgrade2', { generation: 'upgrade-generation', comment: '// release two\n' })

    expect(await installBundledProfileTemplate({ paths, templateRoot: first.templateRoot }))
      .toMatchObject({ state: 'installed' })
    const upgraded = await installBundledProfileTemplate({ paths, templateRoot: second.templateRoot })
    expect(upgraded).toMatchObject({ state: 'upgraded', profile: { generation: 'upgrade-generation' } })

    const secondManifest = JSON.parse(readFileSync(join(second.templateRoot, BUNDLED_PROFILE_TEMPLATE_MANIFEST), 'utf8')) as { profileManifestSha256: string }
    const active = await readActiveProfile(paths)
    expect(active?.manifestSha256).toBe(secondManifest.profileManifestSha256)

    // Idempotent against the same release; no displaced leftovers.
    expect(await installBundledProfileTemplate({ paths, templateRoot: second.templateRoot }))
      .toMatchObject({ state: 'existing' })
    const leftovers = readdirSync(paths.stagingDir).filter((name) => name.startsWith('displaced-') || name.startsWith('bundled-'))
    expect(leftovers).toEqual([])
  })

  it('upgrades to a differently named generation without touching the old one (ADR-0332)', async () => {
    const paths = testPaths('upgrade-new-id')
    const first = await createTemplate('upgraden1', { generation: 'upgrade-old-generation' })
    const second = await createTemplate('upgraden2', { generation: 'upgrade-new-generation', comment: '// renamed release\n' })

    expect(await installBundledProfileTemplate({ paths, templateRoot: first.templateRoot }))
      .toMatchObject({ state: 'installed' })
    expect(await installBundledProfileTemplate({ paths, templateRoot: second.templateRoot }))
      .toMatchObject({ state: 'upgraded', profile: { generation: 'upgrade-new-generation' } })
    expect((await readActiveProfile(paths))?.generation).toBe('upgrade-new-generation')
    // The previous generation's tree stays addressable for rollback.
    expect(existsSync(generationProfileDir(paths, 'upgrade-old-generation'))).toBe(true)
  })

  it('installs and cleans up staging while ambient .DS_Store files are concurrently written inside the transaction tree (RD-6)', async () => {
    const template = await createTemplate('ambient-concurrent', { wideFileCount: 800 })
    const paths = testPaths('ambient-concurrent-target')
    ensureSageDirectoriesSync(paths)

    let written = 0
    const writer = setInterval(() => {
      try {
        for (const tx of readdirSync(paths.stagingDir)) {
          if (!tx.startsWith('bundled-')) continue
          const txPath = join(paths.stagingDir, tx)
          writeFileSync(join(txPath, '.DS_Store'), 'junk')
          written += 1
          const wideDir = join(txPath, template.generation, 'node_modules/.pnpm/fixture@1.0.0/node_modules/fixture/wide')
          if (existsSync(wideDir)) {
            writeFileSync(join(wideDir, '.DS_Store'), 'junk')
            written += 1
          }
        }
      } catch { /* staging directories appear and vanish during install and cleanup */ }
    }, 1)

    try {
      const result = await installBundledProfileTemplate({
        paths,
        templateRoot: template.templateRoot,
        now: () => '2026-10-29T00:00:00.000Z',
      })
      expect(result).toMatchObject({ state: 'installed', profile: { generation: template.generation } })
      await expect(readActiveProfile(paths)).resolves.toMatchObject({ generation: template.generation })
    } finally {
      clearInterval(writer)
    }
    expect(written).toBeGreaterThan(0)
  }, 30_000)

  it('ADR-0530: copyProfileTreeForStage preserves relative symlinks verbatim and refuses existing destination', async () => {
    const paths = testPaths('cow-stage')
    const src = join(paths.root, 'src-profile')
    const dst = join(paths.root, 'dst-profile')
    mkdirSync(join(src, 'sub'), { recursive: true })
    writeFileSync(join(src, 'sub', 'file.txt'), 'ok\n')
    symlinkSync('sub/file.txt', join(src, 'rel-link'))

    await copyProfileTreeForStage(src, dst)
    expect(readFileSync(join(dst, 'sub', 'file.txt'), 'utf8')).toBe('ok\n')
    expect(readlinkSync(join(dst, 'rel-link'))).toBe('sub/file.txt')
    await expect(copyProfileTreeForStage(src, dst)).rejects.toThrow(/refusing to overwrite existing staging generation/u)
  })

  it('ADR-0643 D5: admits active process root-lock.json on packaged first run while rejecting foreign, malformed, or symlinked root locks', () => {
    const paths = testPaths('admission-root-lock')
    ensureSageDirectoriesSync(paths)
    const lockPath = join(paths.root, ROOT_LOCK_FILE)

    // Current process startup lock acquired before bundled-profile admission is admissible.
    writeFileSync(lockPath, `${JSON.stringify({
      token: '00000000-0000-4000-8000-000000000001',
      pid: process.pid,
      acquiredAt: '2026-12-08T03:00:00.000Z',
    })}\n`)
    expect(() => assertBundledProfileAdmissibleSync(paths)).not.toThrow()

    // Foreign PID residue fails closed.
    expect(() => assertBundledProfileAdmissibleSync(paths, process.pid + 1)).toThrow(/not pristine/u)

    // Extra fields or malformed lock payload fail closed.
    writeFileSync(lockPath, `${JSON.stringify({
      token: '00000000-0000-4000-8000-000000000001',
      pid: process.pid,
      acquiredAt: '2026-12-08T03:00:00.000Z',
      extra: true,
    })}\n`)
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)

    writeFileSync(lockPath, '{not json\n')
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)

    // Symlinked root-lock.json fails closed even if target holds valid holder JSON.
    const outsideTarget = join(paths.electronDir, 'fake-lock.json')
    writeFileSync(outsideTarget, `${JSON.stringify({
      token: '00000000-0000-4000-8000-000000000001',
      pid: process.pid,
      acquiredAt: '2026-12-08T03:00:00.000Z',
    })}\n`)
    rmSync(lockPath)
    symlinkSync(outsideTarget, lockPath)
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
  })

  it('ADR-0645: distinguishes pre-owner pristine root from legacy root and admits 0600 root-owner.json during packaged first-run profile install', () => {
    const paths = testPaths('admission-root-owner')
    ensureSageDirectoriesSync(paths)
    expect(isPristineSageDataRootSync(paths)).toBe(true)

    const ownerPath = join(paths.root, 'root-owner.json')
    writeFileSync(ownerPath, `${JSON.stringify({
      schemaVersion: 'sage.root-owner.v1',
      mode: 'formal',
      sealedIdentity: 'c2VhbGVkLWlkZW50aXR5',
      createdAt: '2026-12-08T06:00:00.000Z',
    })}\n`, { mode: 0o600 })

    // Pre-owner pristine check treats an already-present file as non-pristine unless admitRootOwner is enabled;
    // bundled-profile admission admits a valid 0600 formal root-owner.json sealed earlier in the same first boot.
    expect(isPristineSageDataRootSync(paths)).toBe(false)
    expect(() => assertBundledProfileAdmissibleSync(paths)).not.toThrow()

    // Trial owner inside non-trial formal root or symlinked/world-readable owner fails closed.
    writeFileSync(ownerPath, `${JSON.stringify({
      schemaVersion: 'sage.root-owner.v1',
      mode: 'trial',
      sealedIdentity: 'c2VhbGVkLWlkZW50aXR5',
      createdAt: '2026-12-08T06:00:00.000Z',
    })}\n`, { mode: 0o600 })
    expect(() => assertBundledProfileAdmissibleSync(paths)).toThrow(/not pristine/u)
  })
})
