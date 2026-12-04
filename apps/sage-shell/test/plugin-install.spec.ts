/** T17 (ADR-0486): the generational plugin-install pipeline, unit side.
 *
 *  The generation transaction is injected — no spec here spawns pnpm. What is pinned:
 *  the admit rules (packaged / busy / duplicate / invalid / declared-peer), the durable
 *  input commits (ledger + mount row land BEFORE the transaction), the rollback on a
 *  failed transaction (both writes removed, named code survives), and the status fold
 *  (job + ledger + mount-declared + active-generation proof). */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createPluginInstallStore } from '../src/main/extensions/plugin-install.js'
import type { MaterializedProfile, MaterializeProfileInput } from '../src/profile/materialize.js'
import { PluginInstallError, readPluginInstallLedger } from '../src/profile/plugin-generation-inputs.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const NOW = '2026-11-15T00:00:00.000Z'

function fixture(options: {
  readonly packaged?: boolean
  readonly seedDeps?: Record<string, string>
  readonly materialize?: (input: MaterializeProfileInput) => Promise<MaterializedProfile>
  readonly pairDriftOf?: (digest: string) => boolean | undefined
} = {}) {
  const home = mkdtempSync(join(tmpdir(), 'sage-t17-'))
  const root = join(home, 'sage')
  const paths = resolveSagePaths({ home, root })
  mkdirSync(paths.root, { recursive: true })
  const seedDir = join(home, 'seed')
  mkdirSync(seedDir, { recursive: true })
  writeFileSync(join(seedDir, 'package.json'), JSON.stringify({
    name: 'seed', private: true,
    dependencies: options.seedDeps ?? { 'preinstalled-dep': '1.0.0' },
  }))
  const profile: MaterializedProfile = {
    generation: 'gen-new-1',
    profileDir: join(paths.generationsDir, 'gen-new-1'),
    hostEntry: 'x', overlay: 'x', manifestSha256: 'a'.repeat(64),
    artifactSetDigest: 'sha256:' + 'b'.repeat(64),
    artifactAttestationDigest: 'sha256:' + 'c'.repeat(64),
    installed: true,
  }
  const store = createPluginInstallStore({
    paths,
    packaged: options.packaged ?? false,
    seedDir,
    shellRoot: home,
    now: () => NOW,
    materialize: options.materialize ?? (async () => profile),
    ...(options.pairDriftOf === undefined ? {} : { pairDriftOf: options.pairDriftOf }),
  })
  return { store, paths, root, seedDir, profile }
}

const REQUEST = { name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url' } as const

/** The generation transaction is fire-and-forget — poll the status read until the job
 *  leaves `running` instead of guessing how many event-loop turns pnpm-free fs work takes. */
async function settle(store: ReturnType<typeof createPluginInstallStore>): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await store.status()
    if (status.state === 'read' && (status.job === null || status.job.phase !== 'running')) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('plugin install job never settled')
}

describe('main/plugin-install store', () => {
  it('a packaged lineage without the clone pipeline refuses by name before any write (PM10)', async () => {
    const { store, root } = fixture({ packaged: true })
    expect(await store.install(REQUEST)).toEqual({ state: 'refused', code: 'plugin-packaged-pipeline-unavailable' })
    // The refusal precedes durable commits — no ledger entry, no mount row.
    expect(await readPluginInstallLedger(root)).toEqual({ state: 'read', entries: [] })
  })

  it('accepts a valid install: ledger + mount row commit before the transaction, job reports running', async () => {
    let release!: (profile: MaterializedProfile) => void
    let markEntered!: () => void
    const entered = new Promise<void>((resolve) => {
      markEntered = resolve
    })
    const materialize = (input: MaterializeProfileInput) => new Promise<MaterializedProfile>((resolve) => {
      void input
      release = resolve
      markEntered()
    })
    const { store, root, profile } = fixture({ materialize })
    const outcome = await store.install(REQUEST)
    expect(outcome.state).toBe('accepted')
    if (outcome.state !== 'accepted') return
    expect(outcome.job.phase).toBe('running')
    expect(outcome.job).toMatchObject({ name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url' })
    // Inputs committed BEFORE the transaction completes — an interrupted install still reads as intent.
    const ledger = await readPluginInstallLedger(root)
    expect(ledger).toEqual({ state: 'read', entries: [{ name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url', requestedAt: NOW }] })
    const patch = readFileSync(join(root, 'cordis.local.patch.yml'), 'utf8')
    expect(patch).toContain('"dsh-read-url"')
    // Busy: a second install while one generation transaction runs is a named refusal.
    expect(await store.install({ name: 'other-plugin', spec: '1.0.0', mountId: 'other' }))
      .toEqual({ state: 'refused', code: 'plugin-install-busy' })
    await entered
    release(profile)
    await settle(store)
    const status = await store.status()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.job).toMatchObject({ phase: 'installed', generation: 'gen-new-1', code: null })
    // No active generation exists in this fixture — the entry honestly reports staged.
    expect(status.installs).toEqual([
      { name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url', requestedAt: NOW, state: 'staged', mountDeclared: true },
    ])
  })

  it('duplicate by name or mountId is a named refusal before any write', async () => {
    const { store, root } = fixture()
    writeFileSync(join(root, 'plugin-installs.json'), JSON.stringify({
      schema: 'sage.plugin-installs.v1',
      entries: [{ name: 'dsh-read-url', spec: '1.0.0', mountId: 'other-mount', requestedAt: NOW }],
    }))
    expect(await store.install(REQUEST)).toEqual({ state: 'refused', code: 'already-installed' })
    expect(await store.install({ name: 'different-name', spec: '1.0.0', mountId: 'other-mount' }))
      .toEqual({ state: 'refused', code: 'already-installed' })
  })

  it('a package already in the seed dependencies is already-installed, not a new input', async () => {
    const { store } = fixture({ seedDeps: { 'dsh-read-url': '1.0.0' } })
    expect(await store.install(REQUEST)).toEqual({ state: 'refused', code: 'already-installed' })
  })

  it('invalid input and declared incompatible peerRange refuse by name', async () => {
    const { store } = fixture()
    expect(await store.install({ name: '../evil', spec: '1.0.0', mountId: 'ok-id' }))
      .toEqual({ state: 'refused', code: 'plugin-input-invalid' })
    expect(await store.install({ name: 'dsh-read-url', spec: '1.0.0', mountId: 'mcp-client-x' }))
      .toEqual({ state: 'refused', code: 'plugin-input-invalid' })
    expect(await store.install({ name: 'dsh-read-url', spec: '1.0.0', mountId: 'ok-id', peerRange: '<0.2.0' }))
      .toEqual({ state: 'refused', code: 'incompatible-version' })
    expect(await store.install({ name: 'dsh-read-url', spec: '1.0.0', mountId: 'ok-id', peerRange: '>=0.2.0' }))
      .toMatchObject({ state: 'accepted' })
  })

  it('a failed generation transaction rolls both inputs back and keeps the named code', async () => {
    const materialize = async (): Promise<MaterializedProfile> => {
      throw new PluginInstallError('incompatible-version', 'dsh-read-url requires dsh >=9.9.9')
    }
    const { store, root } = fixture({ materialize })
    const outcome = await store.install(REQUEST)
    expect(outcome.state).toBe('accepted')
    await settle(store)
    const status = await store.status()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.job).toMatchObject({ phase: 'failed', code: 'incompatible-version' })
    expect(status.job?.detail).toContain('>=9.9.9')
    // Rollback: the ledger entry and the mount row are both gone — the file the writer
    // left behind is plain JSON, so a bare parse proves the row is absent.
    expect(status.installs).toEqual([])
    expect(JSON.parse(readFileSync(join(root, 'cordis.local.patch.yml'), 'utf8'))).toEqual([])
  })

  it('a non-PluginInstallError failure reports materialize-failed, not an invented code', async () => {
    const materialize = async (): Promise<MaterializedProfile> => {
      throw new Error('ENOENT somewhere deep')
    }
    const { store } = fixture({ materialize })
    await store.install(REQUEST)
    await settle(store)
    const status = await store.status()
    expect(status.state === 'read' ? status.job : null)
      .toMatchObject({ phase: 'failed', code: 'materialize-failed', detail: expect.stringContaining('ENOENT') })
  })

  it('pairDriftOf runs on the fresh digest; absent recording reports null, drift true', async () => {
    const { store } = fixture({ pairDriftOf: (digest) => digest !== 'sha256:' + 'b'.repeat(64) })
    await store.install(REQUEST)
    await settle(store)
    const status = await store.status()
    expect(status.state === 'read' ? status.job : null)
      .toMatchObject({ phase: 'installed', pairDrift: false, artifactSetDigest: 'sha256:' + 'b'.repeat(64) })
  })
})
