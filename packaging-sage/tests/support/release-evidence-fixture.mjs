import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { withMutationFixture } from '../../../scripts/lib/mutation-fixture.mjs'
import { loadConfig, sha256File, signingTimestampFor } from '../../scripts/lib.mjs'
import { treeDigest } from '../../scripts/accept-dmg.mjs'

export function git(repo, args) {
  return execFileSync('git', [
    '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
    '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args,
  ], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value)}\n`)
}

export async function withEvidence(callback) {
  await withMutationFixture({ prefix: 'sage-promote-evidence' }, ({ repo }) => {
    const config = loadConfig()
    git(repo, ['init', '-q', '--initial-branch=main'])
    writeJson(join(repo, 'package.json'), { name: 'fixture' })
    git(repo, ['add', '--', 'package.json'])
    git(repo, ['commit', '-qm', 'fixture baseline'])
    const commit = git(repo, ['rev-parse', 'HEAD'])
    const dmg = join(repo, 'packaging-sage/release', config.dmg.fileName)
    mkdirSync(dirname(dmg), { recursive: true })
    writeFileSync(dmg, 'synthetic DMG fixture, not installable')
    const root = join(repo, 'packaging-sage/staging/accepted')
    const installedApp = join(root, 'installed/Sage.app')
    writeJson(join(installedApp, 'Contents/Resources/sage-build.json'), {
      schemaVersion: 4,
      product: { name: config.productName, bundleId: config.bundleId, version: config.version,
        build: config.build, architecture: config.arch, distribution: config.distribution, trialBuild: config.trialBuild,
        ...(config.distribution === 'release' ? {
          updateFeedUrl: 'https://sagegogo.com/releases/latest-mac.json',
          cloudCommerceBaseUrl: 'https://sagegogo.com',
          cloudCommerceWebsiteUrl: 'https://sagegogo.com',
          cloudStoreMcpUrl: 'https://store.sagegogo.com/mcp/v1',
        } : {}) },
      source: { commit, relevantTrackedWorktreeClean: true },
    })
    const tree = treeDigest(installedApp)
    const entries = [
      { path: 'Applications', type: 'symlink', mode: '755', target: '/Applications' },
      { path: 'Sage.app', type: 'directory', mode: '755', treeSha256: tree },
    ]
    const receipt = {
      schemaVersion: 'sage.dmg-receipt.v1', phase: 'dmg', product: config.productName,
      bundleId: config.bundleId, version: config.version, build: config.build,
      architecture: config.arch, distribution: config.distribution,
      artifact: { type: 'file', name: config.dmg.fileName, bytes: readFileSync(dmg).length, sha256: sha256File(dmg) },
      app: { name: 'Sage.app', treeSha256: tree },
      signing: { ...config.signing, certificateSha256: 'a'.repeat(64), certificateSha1: 'b'.repeat(40), timestamp: signingTimestampFor(config.signing.mode) },
      volume: { format: config.dmg.format, name: config.dmg.volumeName, readOnly: true, entries,
        treeSha256: createHash('sha256').update(JSON.stringify(entries)).digest('hex') },
    }
    writeJson(`${dmg}.manifest.json`, receipt)
    let notarization = null
    if (config.signing.notarized) {
      notarization = {
        schemaVersion: 'sage.notarization-receipt.v1',
        product: config.productName, bundleId: config.bundleId,
        version: config.version, build: config.build,
        targetKind: 'dmg', targetName: config.dmg.fileName,
        targetSha256: sha256File(dmg),
        submissionId: '12345678-1234-4234-8234-123456789abc',
        status: 'Accepted',
        keychainProfile: config.notarization.keychainProfile,
        stapledAt: '2026-11-24T00:00:00.000Z',
      }
      writeJson(`${dmg}.notarization-receipt.json`, notarization)
    }
    const acceptance = {
      schemaVersion: 1, kind: 'sage.packaged-acceptance.v1', passed: true,
      expectedSourceCommit: commit, startedAt: '2026-11-05T00:00:00.000Z', finishedAt: '2026-11-05T00:01:00.000Z',
      artifact: { dmg: `packaging-sage/release/${config.dmg.fileName}`, sha256: receipt.artifact.sha256,
        sourceCommit: commit, installedApp: 'installed/Sage.app', mountedTreeSha256: tree,
        installedTreeSha256: tree, volume: receipt.volume, signing: {
          certificateSha256: receipt.signing.certificateSha256,
          certificateSha1: receipt.signing.certificateSha1,
          identityCommonName: receipt.signing.identityCommonName,
        }, dmgDetached: true, codesignVerified: true, bundleVerified: true, relocatable: true, architecture: config.arch },
      ...(notarization === null ? {} : {
        gatekeeper: {
          launchedVia: 'open',
          cdpPort: 51234,
          ready: { cdpPort: 51234, productUrl: 'dsh-app://app/index.html' },
          screenshot: 'gatekeeper/first-launch.png',
          quit: { termSent: true, sigkillSent: false, processesGone: true, cdpPortClosed: true },
        },
      }),
      root: { path: '/Users/fixture/private-root', freshBeforeFirstLaunch: true, sameRootUsedForRestart: true },
      cleanup: { dmgDetached: true },
    }
    const phases = { firstLaunch: 'first-save', restart: 'restart', knowledge: 'knowledge' }
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex')
    if (notarization !== null) {
      mkdirSync(join(root, 'gatekeeper'), { recursive: true })
      writeFileSync(join(root, 'gatekeeper/first-launch.png'), png)
    }
    for (const [key, phase] of Object.entries(phases)) {
      const result = `${key}/result.json`
      writeJson(join(root, result), { phase, passed: true, exceptions: [], consoleErrors: [], privatePath: '/Users/fixture/private-data' })
      const screenshots = [0, 1, 2].map(index => `${key}/viewport-${index}.png`)
      for (const shot of screenshots) writeFileSync(join(root, shot), png)
      acceptance[key] = { desktopLiveResult: result, screenshots }
      const prefix = key === 'firstLaunch' ? 'first' : key
      acceptance.cleanup[`${prefix}ProcessGroupEmpty`] = true
      acceptance.cleanup[`${prefix}CdpPortClosed`] = true
    }
    const acceptancePath = join(root, 'acceptance-result.json')
    writeJson(acceptancePath, acceptance)
    return callback({ repo, root, dmg, acceptancePath, receipt, acceptance, commit, installedApp })
  })
}
