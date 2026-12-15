/** PM10–PM12 (ADR-0534): packaged generation install + plugin lifecycle.
 *
 *  The generation transaction and the packaged clone are injected — no spec spawns
 *  pnpm or touches the network. What is pinned:
 *  - PM10: packaged install rides `materializePackaged` + `packagedInstall` with the
 *    desired-dependency set computed from ACTIVE specs minus pre-op ledger names;
 *    unwired pipeline refuses before any durable write; failure rolls ledger+mount row.
 *  - PM11: toggle flips exactly the mount row through the remint seam; read-only names
 *    refuse; check-update/update gate on npm `latest` (stable, non-deprecated,
 *    dsh-peer-ok); update failure restores the previous ledger spec; uninstall drops
 *    ledger+row and rebuilds; uninstall/update refuse `plugin-readonly` for Tier-0.
 *  - PM12: lifecycle actions share the closed `action,name` grammar (parser covered in
 *    wave-m3-market-routes); failures append bounded diagnostics to plugin-install.log. */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createPluginInstallStore } from '../src/main/extensions/plugin-install.js'
import type { MaterializedProfile, MaterializeProfileInput } from '../src/profile/materialize.js'
import type { PackagedGenerationMaterializeInput } from '../src/profile/packaged-plugin-generation.js'
import { PluginInstallError, readPluginInstallLedger, writePluginInstallLedger } from '../src/profile/plugin-generation-inputs.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { computeDesiredDependencies, updateVerdict, type NpmLatestVerdict } from '../src/main/extensions/plugin-lifecycle.js'

const NOW = '2026-11-23T00:00:00.000Z'

const PROFILE: MaterializedProfile = {
  generation: 'gen-m4-1',
  profileDir: '/nonexistent/gen-m4-1',
  hostEntry: 'x', overlay: 'x', manifestSha256: 'a'.repeat(64),
  artifactSetDigest: 'sha256:' + 'b'.repeat(64),
  artifactAttestationDigest: 'sha256:' + 'c'.repeat(64),
  installed: true,
}

function fixture(options: {
  readonly packaged?: boolean
  readonly activeSpecs?: Record<string, string> | null
  readonly materialize?: (input: MaterializeProfileInput) => Promise<MaterializedProfile>
  readonly materializePackaged?: (input: PackagedGenerationMaterializeInput) => Promise<MaterializedProfile>
  readonly packagedInstall?: (profileDir: string, frozen: boolean) => Promise<void>
  readonly fetchNpmLatest?: (name: string) => Promise<NpmLatestVerdict>
  readonly applyLocalPatchRemint?: (input: {
    readonly paths: ReturnType<typeof resolveSagePaths>
    readonly patchBytes: Buffer | undefined
    readonly writePatch: () => boolean
  }) => Promise<{ readonly kind: string; readonly code?: string; readonly generation?: string | null }>
} = {}) {
  const home = mkdtempSync(join(tmpdir(), 'sage-m4-'))
  const root = join(home, 'sage')
  const paths = resolveSagePaths({ home, root })
  mkdirSync(paths.root, { recursive: true })
  const seedDir = join(home, 'seed')
  mkdirSync(seedDir, { recursive: true })
  writeFileSync(join(seedDir, 'package.json'), JSON.stringify({ name: 'seed', private: true, dependencies: {} }))
  const packaged = options.packaged ?? false
  const store = createPluginInstallStore({
    paths,
    packaged,
    seedDir,
    shellRoot: home,
    now: () => NOW,
    materialize: options.materialize ?? (async () => PROFILE),
    ...(options.materializePackaged === undefined ? {} : { materializePackaged: options.materializePackaged }),
    ...(options.packagedInstall === undefined ? {} : { packagedInstall: options.packagedInstall }),
    ...(options.fetchNpmLatest === undefined ? {} : { fetchNpmLatest: options.fetchNpmLatest }),
    ...(options.applyLocalPatchRemint === undefined ? {} : { applyLocalPatchRemint: options.applyLocalPatchRemint as never }),
    ...(options.activeSpecs === undefined
      ? {}
      : { activeDependencySpecs: async () => options.activeSpecs ?? null }),
  })
  return { store, paths, root, home }
}

async function settle(store: ReturnType<typeof createPluginInstallStore>): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await store.status()
    if (status.state === 'read' && (status.job === null || status.job.phase !== 'running')) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('plugin job never settled')
}

async function seedLedger(root: string, entries: readonly { name: string; spec: string; mountId: string }[]): Promise<void> {
  await writePluginInstallLedger(root, entries.map((e) => ({ ...e, requestedAt: NOW })))
  writeFileSync(join(root, 'cordis.local.patch.yml'), JSON.stringify(
    entries.map((e) => ({ insert: [{ id: e.mountId, name: e.name }] })), null, 2))
}

describe('PM10 packaged generation install', () => {
  it('install clones the active generation with the desired dep set and activates it', async () => {
    const installs: Array<readonly [string, boolean]> = []
    let capturedDeps: Record<string, string> | null = null
    const { store, root } = fixture({
      packaged: true,
      activeSpecs: { '@deepseek-ai/dsh': '0.2.2-rc.5', 'preinstalled-dep': '1.0.0' },
      materializePackaged: async (input) => {
        // Stand in for the clone: a real stage dir so applyInputs/install callbacks
        // execute their actual manifest rewrite + frozen verify against injected pnpm.
        const stageDir = mkdtempSync(join(tmpdir(), 'sage-m4-stage-'))
        writeFileSync(join(stageDir, 'package.json'), JSON.stringify({
          name: 'profile', private: true,
          dependencies: { '@deepseek-ai/dsh': '0.2.2-rc.5', 'preinstalled-dep': '1.0.0' },
        }))
        await input.applyInputs?.(stageDir)
        await input.install?.(stageDir)
        capturedDeps = (JSON.parse(readFileSync(join(stageDir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }).dependencies
        return PROFILE
      },
      packagedInstall: async (dir, frozen) => {
        installs.push([dir, frozen])
        // The judge pass reads each ledger package's resolved manifest — materialize it.
        mkdirSync(join(dir, 'node_modules', 'dsh-read-url'), { recursive: true })
        writeFileSync(join(dir, 'node_modules', 'dsh-read-url', 'package.json'), JSON.stringify({ name: 'dsh-read-url', version: '1.2.3' }))
      },
    })
    const outcome = await store.install({ name: 'dsh-read-url', spec: '1.2.3', mountId: 'dsh-read-url' })
    expect(outcome.state).toBe('accepted')
    await settle(store)
    // Desired set = active deps + the new ledger entry; applyInputs install unfrozen,
    // the post-snapshot verify frozen — same ordering the dev transaction keeps.
    expect(capturedDeps).toEqual({
      '@deepseek-ai/dsh': '0.2.2-rc.5',
      'preinstalled-dep': '1.0.0',
      'dsh-read-url': '1.2.3',
    })
    expect(installs.map(([, frozen]) => frozen)).toEqual([false, true])
    const status = await store.status()
    expect(status.state === 'read' && status.job?.phase).toBe('installed')
    const ledger = await readPluginInstallLedger(root)
    expect(ledger.state === 'read' && ledger.entries.map((e) => e.name)).toEqual(['dsh-read-url'])
  })

  it('a name already in the ACTIVE generation deps refuses already-installed (Tier-0 guard)', async () => {
    const { store } = fixture({
      packaged: true,
      activeSpecs: { 'dsh-plugin-seller-protocol': '1.0.0' },
      materializePackaged: async () => PROFILE,
      packagedInstall: async () => {},
    })
    expect(await store.install({ name: 'dsh-plugin-seller-protocol', spec: 'latest', mountId: 'seller-protocol' }))
      .toEqual({ state: 'refused', code: 'already-installed' })
  })

  it('a failed packaged transaction rolls ledger + mount row and keeps the named code', async () => {
    const { store, root } = fixture({
      packaged: true,
      activeSpecs: { 'preinstalled-dep': '1.0.0' },
      materializePackaged: async () => { throw new PluginInstallError('plugin-resolve-failed', 'pnpm exploded') },
      packagedInstall: async () => {},
    })
    await store.install({ name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url' })
    await settle(store)
    const status = await store.status()
    expect(status.state === 'read' && status.job).toMatchObject({ phase: 'failed', code: 'plugin-resolve-failed' })
    expect(status.state === 'read' && status.installs).toEqual([])
    expect(JSON.parse(readFileSync(join(root, 'cordis.local.patch.yml'), 'utf8'))).toEqual([])
    // PM12: the bounded diagnostic log recorded the failure (best-effort write is async).
    const log = join(root, 'logs', 'plugin-install.log')
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (existsSync(log) && readFileSync(log, 'utf8').includes('plugin-resolve-failed')) break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(existsSync(log)).toBe(true)
    expect(readFileSync(log, 'utf8')).toContain('plugin-resolve-failed')
  })
})

describe('PM11 plugin lifecycle', () => {
  it('toggle flips the mount row through the remint seam and reports the new state', async () => {
    const remints: string[] = []
    const { store, root } = fixture({
      applyLocalPatchRemint: async (input) => {
        remints.push(String(input.patchBytes))
        expect(input.writePatch()).toBe(true)
        return { kind: 'applied', generation: 'gen-remint-1' }
      },
    })
    await seedLedger(root, [{ name: 'dsh-read-url', spec: '1.0.0', mountId: 'dsh-read-url' }])
    const off = await store.toggle({ name: 'dsh-read-url' })
    expect(off).toMatchObject({ state: 'saved', enabled: false })
    expect(remints).toHaveLength(1)
    expect(remints[0]).not.toContain('dsh-read-url')
    const on = await store.toggle({ name: 'dsh-read-url' })
    expect(on).toMatchObject({ state: 'saved', enabled: true })
    expect(remints[1]).toContain('dsh-read-url')
  })

  it('toggle refuses read-only Tier-0 packages and unknown names by name', async () => {
    const { store, root } = fixture()
    await seedLedger(root, [{ name: 'dsh-plugin-seller-protocol', spec: '1.0.0', mountId: 'seller-protocol' }])
    expect(await store.toggle({ name: 'dsh-plugin-seller-protocol' }))
      .toEqual({ state: 'refused', code: 'plugin-readonly' })
    expect(await store.toggle({ name: 'ghost-plugin' }))
      .toEqual({ state: 'refused', code: 'plugin-not-installed' })
  })

  it('check-update reports updatable only for a newer stable compatible latest', async () => {
    const { store, root } = fixture({
      fetchNpmLatest: async () => ({ ok: true, version: '1.3.0', dshRange: '>=0.2.0', deprecated: false }),
      activeSpecs: { 'dsh-read-url': '1.2.3' },
    })
    await seedLedger(root, [{ name: 'dsh-read-url', spec: '1.2.3', mountId: 'dsh-read-url' }])
    const res = await store.checkUpdate({ name: 'dsh-read-url' })
    expect(res).toMatchObject({ state: 'read', updatable: true, latestVersion: '1.3.0' })
  })

  it('update rewrites the ledger spec, reruns the transaction, and restores the old spec on failure', async () => {
    let calls = 0
    const { store, root } = fixture({
      fetchNpmLatest: async () => ({ ok: true, version: '1.3.0', dshRange: null, deprecated: false }),
      activeSpecs: { 'dsh-read-url': '1.2.3' },
      materialize: async () => { calls += 1; if (calls === 1) throw new PluginInstallError('materialize-failed', 'boom'); return PROFILE },
    })
    await seedLedger(root, [{ name: 'dsh-read-url', spec: '1.2.3', mountId: 'dsh-read-url' }])
    const outcome = await store.update({ name: 'dsh-read-url' })
    expect(outcome.state).toBe('accepted')
    await settle(store)
    const status = await store.status()
    expect(status.state === 'read' && status.job).toMatchObject({ phase: 'failed' })
    const ledger = await readPluginInstallLedger(root)
    expect(ledger.state === 'read' && ledger.entries[0]?.spec).toBe('1.2.3')
  })

  it('update refuses read-only packages and non-registry specs', async () => {
    const { store, root } = fixture({
      fetchNpmLatest: async () => ({ ok: true, version: '2.0.0', dshRange: null, deprecated: false }),
    })
    await seedLedger(root, [
      { name: 'dsh-plugin-seller-protocol', spec: '1.0.0', mountId: 'seller-protocol' },
      { name: 'git-plugin', spec: 'github:user/repo', mountId: 'git-plugin' },
    ])
    expect(await store.update({ name: 'dsh-plugin-seller-protocol' }))
      .toEqual({ state: 'refused', code: 'plugin-readonly' })
    expect(await store.update({ name: 'git-plugin' }))
      .toEqual({ state: 'refused', code: 'plugin-spec-not-registry' })
  })

  it('uninstall drops ledger + mount row, rebuilds the generation, and restores both on failure', async () => {
    let fail = true
    const { store, root } = fixture({
      activeSpecs: { 'dsh-read-url': '1.2.3', 'keep-me': '1.0.0' },
      materialize: async () => { if (fail) { fail = false; throw new PluginInstallError('materialize-failed', 'boom') } return PROFILE },
    })
    await seedLedger(root, [
      { name: 'dsh-read-url', spec: '1.2.3', mountId: 'dsh-read-url' },
      { name: 'keep-me', spec: '1.0.0', mountId: 'keep-me' },
    ])
    const outcome = await store.uninstall({ name: 'dsh-read-url' })
    expect(outcome.state).toBe('accepted')
    await settle(store)
    const status = await store.status()
    expect(status.state === 'read' && status.job).toMatchObject({ phase: 'failed' })
    // Rollback restored BOTH durable inputs.
    const ledger = await readPluginInstallLedger(root)
    expect(ledger.state === 'read' && ledger.entries.map((e) => e.name).sort()).toEqual(['dsh-read-url', 'keep-me'])
    expect(readFileSync(join(root, 'cordis.local.patch.yml'), 'utf8')).toContain('dsh-read-url')
  })

  it('uninstall refuses read-only packages by name', async () => {
    const { store, root } = fixture()
    await seedLedger(root, [{ name: 'dsh-plugin-seller-protocol', spec: '1.0.0', mountId: 'seller-protocol' }])
    expect(await store.uninstall({ name: 'dsh-plugin-seller-protocol' }))
      .toEqual({ state: 'refused', code: 'plugin-readonly' })
  })
})

describe('PM11/PM12 pure lifecycle rules', () => {
  it('computeDesiredDependencies removes retired ledger names and applies the current ledger', () => {
    const desired = computeDesiredDependencies({
      activeDependencies: { base: '1.0.0', old: '1.0.0', kept: '1.0.0' },
      retiredLedgerNames: new Set(['old']),
      ledgerDependencies: { kept: '1.0.0', fresh: '2.0.0' },
    })
    expect(desired).toEqual({ base: '1.0.0', kept: '1.0.0', fresh: '2.0.0' })
  })

  it('updateVerdict gates deprecated, prerelease, incompatible and current states', () => {
    const base = { spec: '1.0.0', installedVersion: '1.0.0' }
    expect(updateVerdict({ ...base, latest: { ok: true, version: '1.0.0', dshRange: null, deprecated: false } }))
      .toEqual({ state: 'current' })
    expect(updateVerdict({ ...base, latest: { ok: true, version: '1.1.0-rc.1', dshRange: null, deprecated: false } }))
      .toEqual({ state: 'refused', code: 'plugin-version-prerelease' })
    expect(updateVerdict({ ...base, latest: { ok: true, version: '1.1.0', dshRange: null, deprecated: true } }))
      .toEqual({ state: 'refused', code: 'plugin-version-deprecated' })
    expect(updateVerdict({ ...base, spec: 'github:x/y', latest: { ok: true, version: '9.9.9', dshRange: null, deprecated: false } }))
      .toEqual({ state: 'refused', code: 'plugin-spec-not-registry' })
    expect(updateVerdict({ ...base, latest: { ok: true, version: '1.1.0', dshRange: '>=9.9.9', deprecated: false } }))
      .toEqual({ state: 'refused', code: 'incompatible-version' })
    expect(updateVerdict({ ...base, latest: { ok: true, version: '1.1.0', dshRange: '>=0.2.0', deprecated: false } }))
      .toEqual({ state: 'updatable', version: '1.1.0' })
  })
})
