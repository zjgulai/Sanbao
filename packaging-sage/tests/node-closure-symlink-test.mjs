import assert from 'node:assert/strict'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { ownedPackagingRoots, packagingRoot, safeOutputPath } from '../scripts/lib.mjs'
import { pruneInstalledDependencyClosure, validateNodeDependencyClosure } from '../scripts/node-closure.mjs'

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

function buildIsolatedPnpmFixture(runtimeRoot) {
  writeJson(join(runtimeRoot, 'package.json'), {
    name: 'sage-runtime-fixture',
    version: '0.0.0',
    dependencies: { 'pkg-a': '1.0.0' },
  })
  const nodeModules = join(runtimeRoot, 'node_modules')
  const pkgADir = join(nodeModules, '.pnpm', 'pkg-a@1.0.0', 'node_modules', 'pkg-a')
  const pkgBDir = join(nodeModules, '.pnpm', 'pkg-b@1.0.0', 'node_modules', 'pkg-b')
  const unusedDir = join(nodeModules, '.pnpm', 'unused@1.0.0', 'node_modules', 'unused')

  writeJson(join(pkgADir, 'package.json'), {
    name: 'pkg-a',
    version: '1.0.0',
    dependencies: { 'pkg-b': '1.0.0' },
  })
  writeJson(join(pkgBDir, 'package.json'), {
    name: 'pkg-b',
    version: '1.0.0',
  })
  writeJson(join(unusedDir, 'package.json'), {
    name: 'unused',
    version: '1.0.0',
  })

  symlinkSync('.pnpm/pkg-a@1.0.0/node_modules/pkg-a', join(nodeModules, 'pkg-a'))
  symlinkSync('../../pkg-b@1.0.0/node_modules/pkg-b', join(nodeModules, '.pnpm', 'pkg-a@1.0.0', 'node_modules', 'pkg-b'))
  symlinkSync('.pnpm/unused@1.0.0/node_modules/unused', join(nodeModules, 'unused'))

  return { nodeModules, pkgADir, pkgBDir, unusedDir }
}

test('ownedPackagingRoots and safeOutputPath normalize symlinked /tmp roots while blocking real escapes', () => {
  const base = mkdtempSync(join(tmpdir(), 'sage-symlink-roots-'))
  try {
    const physicalBase = realpathSync(base)
    const physicalStaging = join(physicalBase, 'real-staging')
    const physicalRelease = join(physicalBase, 'real-release')
    mkdirSync(physicalStaging, { recursive: true })
    mkdirSync(physicalRelease, { recursive: true })

    const aliasParent = join(physicalBase, 'alias-parent')
    symlinkSync(physicalBase, aliasParent)

    const symlinkStaging = join(aliasParent, 'real-staging', 'nested-uncreated')
    const symlinkRelease = join(aliasParent, 'real-release', 'nested-uncreated')
    const [normalizedStaging, normalizedRelease] = ownedPackagingRoots(packagingRoot, {
      PACKAGING_STAGING_ROOT: symlinkStaging,
      PACKAGING_RELEASE_ROOT: symlinkRelease,
    })
    assert.equal(normalizedStaging, join(physicalStaging, 'nested-uncreated'))
    assert.equal(normalizedRelease, join(physicalRelease, 'nested-uncreated'))

    const resolvedChild = safeOutputPath(join(symlinkStaging, 'app-tree'), [normalizedStaging])
    assert.equal(resolvedChild, join(physicalStaging, 'nested-uncreated', 'app-tree'))

    // Real escape: a symlink inside the staging tree pointing outside the owned root must fail.
    const outsideTarget = join(physicalBase, 'outside-owned-root')
    mkdirSync(outsideTarget, { recursive: true })
    const escapingLink = join(physicalStaging, 'escape-link')
    symlinkSync(outsideTarget, escapingLink)
    assert.throws(
      () => safeOutputPath(join(escapingLink, 'payload'), [physicalStaging]),
      /must be a strict descendant of an owned packaging root/u,
    )

    // macOS /tmp -> /private/tmp direct verification when /tmp is a symbolic link.
    if (existsSync('/tmp') && lstatSync('/tmp').isSymbolicLink()) {
      const macTmpStaging = `/tmp/sage-packaging-symlink-probe-${String(process.pid)}`
      const [macResolved] = ownedPackagingRoots(packagingRoot, {
        PACKAGING_STAGING_ROOT: macTmpStaging,
      })
      assert.equal(macResolved, join(realpathSync('/tmp'), `sage-packaging-symlink-probe-${String(process.pid)}`))
      assert.equal(
        safeOutputPath(`${macTmpStaging}/bundle`, [macResolved]),
        join(realpathSync('/tmp'), `sage-packaging-symlink-probe-${String(process.pid)}`, 'bundle'),
      )
    }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('pruneInstalledDependencyClosure accepts /tmp symlinked roots and prunes unreachable packages', () => {
  const useSlashTmp = existsSync('/tmp') && lstatSync('/tmp').isSymbolicLink()
  const base = useSlashTmp
    ? mkdtempSync('/tmp/sage-closure-symlink-')
    : mkdtempSync(join(tmpdir(), 'sage-closure-symlink-'))
  try {
    const physicalBase = realpathSync(base)
    const aliasBase = join(physicalBase, 'symlink-alias')
    const realWorkspace = join(physicalBase, 'workspace')
    mkdirSync(realWorkspace, { recursive: true })
    symlinkSync(realWorkspace, aliasBase)

    // Exercise both /tmp/... (when on macOS) and an explicit symlinked ancestor path.
    const symlinkedRuntimeRoot = useSlashTmp
      ? join(base, 'workspace', 'app-runtime')
      : join(aliasBase, 'app-runtime')
    const { nodeModules, pkgADir, pkgBDir, unusedDir } = buildIsolatedPnpmFixture(symlinkedRuntimeRoot)

    const summary = pruneInstalledDependencyClosure(nodeModules, ['pkg-a'])
    assert.deepEqual(summary, { packages: 2, entries: 2 })
    assert.equal(existsSync(pkgADir), true)
    assert.equal(existsSync(pkgBDir), true)
    assert.equal(existsSync(unusedDir), false)
    assert.equal(existsSync(join(nodeModules, 'unused')), false)

    const validated = validateNodeDependencyClosure(symlinkedRuntimeRoot, { 'pkg-a': '1.0.0' })
    assert.equal(validated.packages.length, 2)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('pruneInstalledDependencyClosure and validateNodeDependencyClosure reject real boundary escapes', () => {
  const useSlashTmp = existsSync('/tmp') && lstatSync('/tmp').isSymbolicLink()
  const base = useSlashTmp
    ? mkdtempSync('/tmp/sage-closure-escape-')
    : mkdtempSync(join(tmpdir(), 'sage-closure-escape-'))
  try {
    // Case 1: dependency symlink escapes outside isolated node_modules.
    const outsidePkg = join(base, 'outside-store', 'evil-pkg')
    writeJson(join(outsidePkg, 'package.json'), { name: 'evil-pkg', version: '1.0.0' })

    const runtimeOutside = join(base, 'runtime-outside')
    const { nodeModules: nmOutside } = buildIsolatedPnpmFixture(runtimeOutside)
    symlinkSync('../../outside-store/evil-pkg', join(nmOutside, 'evil-pkg'))

    assert.throws(
      () => pruneInstalledDependencyClosure(nmOutside, ['pkg-a', 'evil-pkg']),
      /dependency resolves outside isolated node_modules: evil-pkg/u,
    )
    assert.throws(
      () => validateNodeDependencyClosure(runtimeOutside, { 'pkg-a': '1.0.0', 'evil-pkg': '1.0.0' }),
      /escapes its root/u,
    )

    // Case 2: dependency resides inside node_modules but outside the .pnpm virtual store.
    const runtimeStoreEscape = join(base, 'runtime-store-escape')
    const { nodeModules: nmStoreEscape } = buildIsolatedPnpmFixture(runtimeStoreEscape)
    writeJson(join(nmStoreEscape, 'rogue-direct', 'package.json'), {
      name: 'rogue-direct',
      version: '1.0.0',
    })
    assert.throws(
      () => pruneInstalledDependencyClosure(nmStoreEscape, ['rogue-direct']),
      /dependency package escapes the pnpm virtual store: rogue-direct/u,
    )
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
