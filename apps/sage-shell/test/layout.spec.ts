import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  COMPOSED_DIR_NAME,
  COMPOSED_PACKAGES,
  HOST_CONFIG_FILE,
  HOST_DIR_NAME,
  HOST_LIB_FILES,
  PROFILE_LABEL,
  SEED_FILES,
  composeProfileLock,
  composeProfileManifest,
  defaultProfileDir,
  hostEntryPath,
  overlayPath,
  planMaterialize,
  repoRootOf,
} from '../src/profile/layout.js'
import { generationProfileDir, resolveSagePaths } from '../src/profile/paths.js'

const shellRoot = '/repo/apps/sage-shell'
const seedDir = `${shellRoot}/seed`
const paths = resolveSagePaths({ home: '/home/lute', root: '/tmp/sage-layout' })
const profileDir = generationProfileDir(paths, 'layout-fixture')

describe('layout', () => {
  it('uses Sage-owned profile and host names', () => {
    expect(PROFILE_LABEL).toBe('sage-shell')
    expect(HOST_DIR_NAME).toBe('sage-host')
    expect(defaultProfileDir('/home/lute')).toBe(resolveSagePaths({ home: '/home/lute' }).profilesDir)
  })

  it('plans every seed file onto the profile root, in order', () => {
    const plan = planMaterialize({ seedDir, shellRoot, repoRoot: shellRoot, profileDir })
    const seedTargets = plan.entries.filter(entry => entry.from.startsWith(seedDir))
    expect(seedTargets.map(entry => entry.from)).toEqual(SEED_FILES.map(name => join(seedDir, name)))
    expect(seedTargets.map(entry => entry.to)).toEqual(SEED_FILES.map(name => join(profileDir, name)))
    expect([...SEED_FILES]).toEqual(['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'cordis.yml', 'cordis.patch.yml'])
  })

  it('plans the runtime into the Sage host directory inside a generation', () => {
    const plan = planMaterialize({ seedDir, shellRoot, repoRoot: shellRoot, profileDir })
    const hostTargets = plan.entries.filter(entry => entry.from.startsWith(join(shellRoot, 'lib')))
    expect(hostTargets.map(entry => entry.from)).toEqual(HOST_LIB_FILES.map(name => join(shellRoot, 'lib', name)))
    expect(hostTargets.map(entry => entry.to)).toEqual(HOST_LIB_FILES.map(name => join(profileDir, HOST_DIR_NAME, name)))
  })

  it('plans the overlay next to the host entry and exposes both paths', () => {
    const plan = planMaterialize({ seedDir, shellRoot, repoRoot: shellRoot, profileDir })
    expect(plan.entries).toContainEqual({
      from: join(shellRoot, HOST_CONFIG_FILE),
      to: join(profileDir, HOST_DIR_NAME, 'shell.cordis.patch.yml'),
      kind: 'host-runtime',
    })
    expect(hostEntryPath(profileDir)).toBe(join(profileDir, HOST_DIR_NAME, 'host', 'index.js'))
    expect(overlayPath(profileDir)).toBe(join(profileDir, HOST_DIR_NAME, 'shell.cordis.patch.yml'))
  })

  it('composes a repository surface package through a repo-relative copy plan', () => {
    const repoRoot = repoRootOf(realShellRoot())
    const plan = planMaterialize({ seedDir, shellRoot, repoRoot, profileDir })
    // The admission list is empty by decision (2026-11-14): the per-package
    // contract checks below stay live for any deliberate re-admission.
    expect(plan.entries.filter(entry => entry.kind === 'composed-package')).toEqual([])
    for (const pkg of COMPOSED_PACKAGES) {
      const from = join(repoRoot, pkg.dir)
      const to = join(profileDir, COMPOSED_DIR_NAME, pkg.name)
      expect(existsSync(from), pkg.dir).toBe(true)
      expect(plan.entries).toContainEqual({
        from: join(from, 'package.json'),
        to: join(to, 'package.json'),
        kind: 'composed-package',
      })
      expect(plan.entries).toContainEqual({
        from: join(from, 'cordis.patch.yml'),
        to: join(to, 'cordis.patch.yml'),
        kind: 'composed-package',
      })
      expect(plan.entries).toContainEqual({
        from: join(from, 'lib'),
        to: join(to, 'lib'),
        kind: 'composed-package',
        recursive: true,
      })
      // The materializer requires every declared `files` entry to exist and be
      // covered by the copy plan; assert it here so a package that cannot
      // materialize cannot enter this list unnoticed.
      const manifest = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')) as {
        files?: readonly string[]
        main?: string
      }
      expect(manifest.files?.length ?? 0).toBeGreaterThan(0)
      for (const file of manifest.files ?? []) {
        const artifact = join(from, file)
        expect(existsSync(artifact), file).toBe(true)
        expect(plan.entries.some(entry => entry.kind === 'composed-package'
          && (entry.from === artifact || (entry.recursive === true && artifact.startsWith(`${entry.from}${sep}`)))), file).toBe(true)
      }
      // Data-root ownership is a separate admission criterion from the artifact
      // contract: Sage runs on an independent root, so the host half must take
      // its data root from DSH_HOME rather than the legacy `~/.dsh`.
      expect(manifest.main, `${pkg.name} main`).toBeTruthy()
      const hostEntry = join(from, manifest.main ?? '')
      expect(existsSync(hostEntry), `${pkg.name} main`).toBe(true)
      expect(readFileSync(hostEntry, 'utf8'), `${pkg.name} data root`).toContain('DSH_HOME')
    }
    const composed = composeProfileManifest({ dependencies: {}, dsh: { profile: { bundles: [] } } })
    for (const pkg of COMPOSED_PACKAGES) {
      expect(composed.dependencies?.[pkg.name]).toBe(`file:./${COMPOSED_DIR_NAME}/${pkg.name}`)
      expect(composed.dsh?.profile?.bundles).toContain(pkg.name)
    }
    expect(HOST_LIB_FILES).toEqual(expect.arrayContaining([
      'profile/paths.js',
      'host/index.js',
      'protocol.js',
    ]))
    expect(HOST_LIB_FILES.some((name) => name.startsWith('product/'))).toBe(false)
    expect(HOST_LIB_FILES).not.toContain('host/assets.js')
    expect(HOST_LIB_FILES.join('\n')).not.toMatch(/composer|streams|adapter|product\/state/u)
    expect(COMPOSED_DIR_NAME).toBe('.composed')
  })

  it('derives the composed lock entries from the seed lock and stays idempotent', () => {
    const seedLock = readFileSync(join(realShellRoot(), 'seed', 'pnpm-lock.yaml'), 'utf8')
    // Empty admission list: the derived profile lock must be the seed lock verbatim.
    expect(COMPOSED_PACKAGES).toEqual([])
    for (const pkg of COMPOSED_PACKAGES) {
      // The seed must stay installable on its own: its lock cannot name a
      // `.composed` directory that only exists after materialization.
      expect(seedLock).not.toContain(`${pkg.name}@file:${COMPOSED_DIR_NAME}/${pkg.name}`)
      expect(seedLock).not.toContain(`'${pkg.name}@file:${COMPOSED_DIR_NAME}/${pkg.name}`)
      expect(seedLock.split('\n')).not.toContain(`      ${pkg.name}:`)
      expect(seedLock.split('\n')).not.toContain(`      '${pkg.name}':`)
    }
    const composed = composeProfileLock(seedLock)
    expect(composed).toBe(seedLock)
    for (const pkg of COMPOSED_PACKAGES) {
      const key = pkg.name.startsWith('@') ? `'${pkg.name}'` : pkg.name
      const rawPackageKey = `${pkg.name}@file:${COMPOSED_DIR_NAME}/${pkg.name}`
      const packageKey = pkg.name.startsWith('@') ? `'${rawPackageKey}'` : rawPackageKey
      expect(composed).toContain([
        `      ${key}:`,
        `        specifier: file:./${COMPOSED_DIR_NAME}/${pkg.name}`,
        `        version: file:${COMPOSED_DIR_NAME}/${pkg.name}`,
      ].join('\n'))
      expect(composed).toContain([
        `  ${packageKey}:`,
        `    resolution: {directory: ${COMPOSED_DIR_NAME}/${pkg.name}, type: directory}`,
      ].join('\n'))
      expect(composed).toContain(`  ${packageKey}: {}`)
    }
    expect(composeProfileLock(composed)).toBe(composed)
  })

  it('registers every built host-scope file from lib output, so materialization cannot drop one', () => {
    const libRoot = join(realShellRoot(), 'lib')
    const builtHostScope = new Set<string>()
    for (const entry of walkJs(libRoot)) builtHostScope.add(entry)
    builtHostScope.add('base/record.js')
    builtHostScope.add('base/probe-log.js')
    builtHostScope.add('base/safe-json.js')
    builtHostScope.add('base/redacting-ring-logger.js')
    builtHostScope.add('base/csv-pii-scrubber.js')
    builtHostScope.add('base/mcp-tool-classifier.js')
    builtHostScope.add('base/mcp-universal-contract.js')
    builtHostScope.add('base/expert-tool-policy-core.js')
    builtHostScope.add('base/expert-connector-bundles.js')
    // T4-1: the host stream backpressure controller lives in base/ and is materialized too.
    builtHostScope.add('base/turn-mux-controller.js')
    builtHostScope.add('profile/paths.js')
    builtHostScope.add('profile/digest.js')
    builtHostScope.add('profile/sage-seatbelt.js')
    // BR-66: the ctx.fs read guard lives in host/ and imports these profile primitives,
    // so the materialized host scope carries them too (architecture-rules enforces it).
    builtHostScope.add('profile/root-identity.js')
    builtHostScope.add('profile/trial-root-marker.js')
    builtHostScope.add('protocol.js')
    const registered = new Set(HOST_LIB_FILES)
    expect([...builtHostScope].filter((name) => !registered.has(name))).toEqual([])
    expect([...registered].filter((name) => !builtHostScope.has(name))).toEqual([])
  })
})

function realShellRoot(): string {
  return join(fileURLToPath(new URL('.', import.meta.url)), '..')
}

function walkJs(libRoot: string): string[] {
  const out: string[] = []
  const visit = (dir: string, skipDirs: ReadonlySet<string> = new Set<string>()): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) visit(full)
      } else if (entry.name.endsWith('.js')) out.push(relative(libRoot, full))
    }
  }
  // WT-02D.1: the Host no longer carries product routes (`adapter/` retired); host-scope output is host/ + product/.
  visit(join(libRoot, 'host'))
  // B5-A2: host-scope output is strictly host/ (+ profile/paths.js, profile/sage-seatbelt.js and protocol.js); legacy product/* files are no longer copied into host profiles.
  return out
}
