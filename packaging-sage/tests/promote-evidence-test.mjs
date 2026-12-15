import assert from 'node:assert/strict'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { withMutationFixture } from '../../scripts/lib/mutation-fixture.mjs'
import { RELEASE_MANIFEST_PATH, promoteEvidence } from '../scripts/promote-evidence.mjs'
import { loadConfig, sha256File } from '../scripts/lib.mjs'
import { git, withEvidence, writeJson } from './support/release-evidence-fixture.mjs'

const productConfig = loadConfig()
const BATCH_NOTARIZED = productConfig.signing.notarized === true

test('missing evidence fails without writing a release manifest', async () => {
  await withMutationFixture({ prefix: 'sage-promote-missing' }, ({ repo }) => {
    assert.throws(() => promoteEvidence({ repoRoot: repo, dmg: 'missing.dmg', acceptance: 'missing.json' }))
    assert.equal(existsSync(join(repo, RELEASE_MANIFEST_PATH)), false)
  })
})

test('promotes allowlisted JSON summaries and unchanged screenshots without runtime roots', async () => {
  await withEvidence(({ repo, dmg, acceptancePath, commit }) => {
    const manifest = promoteEvidence({ repoRoot: repo, dmg, acceptance: acceptancePath })
    assert.equal(manifest.kind, 'sage.release-manifest.v1')
    assert.equal(manifest.source.commit, commit)
    assert.equal(manifest.artifact.sha256, sha256File(dmg))
    assert.equal(manifest.product.distribution, productConfig.distribution)
    assert.equal(manifest.product.trialBuild, productConfig.trialBuild)
    const promotedMetadata = JSON.parse(readFileSync(join(repo, manifest.metadataRef), 'utf8'))
    if (productConfig.distribution === 'release') {
      assert.equal(promotedMetadata.product.updateFeedUrl, 'https://sagegogo.com/releases/latest-mac.json')
      assert.equal(promotedMetadata.product.cloudCommerceBaseUrl, 'https://sagegogo.com')
      assert.equal(promotedMetadata.product.cloudCommerceWebsiteUrl, 'https://sagegogo.com')
      assert.equal(promotedMetadata.product.cloudStoreMcpUrl, 'https://store.sagegogo.com/mcp/v1')
    }
    if (BATCH_NOTARIZED) {
      assert.equal(manifest.notarizationRef, manifest.receiptRef.replace('dmg-receipt.json', 'dmg-notarization-receipt.json'))
      const notarization = JSON.parse(readFileSync(join(repo, manifest.notarizationRef), 'utf8'))
      assert.equal(notarization.status, 'Accepted')
      assert.equal(notarization.targetKind, 'dmg')
    } else {
      assert.equal(manifest.notarizationRef, undefined)
    }
    assert.equal(manifest.publicReleaseApproved, undefined)
    assert.deepEqual(manifest.evidenceScope, { artifact: 'digest-recorded-at-promotion', screenshots: 'unredacted' })
    assert.equal(existsSync(join(repo, RELEASE_MANIFEST_PATH)), true)
    for (const record of manifest.files) {
      assert.equal(sha256File(join(repo, record.path)), record.sha256)
      if (record.path.endsWith('.json')) {
        assert.doesNotMatch(readFileSync(join(repo, record.path), 'utf8'), /\/Users\/fixture/u)
      }
    }
  })
})

const invalidEvidence = [
  ['DMG hash mismatch', ({ dmg }) => { const bytes = readFileSync(dmg); bytes[0] ^= 1; writeFileSync(dmg, bytes) }, /artifact sha256/u],
  ['acceptance hash mismatch', ({ acceptance }) => { acceptance.artifact.sha256 = 'f'.repeat(64) }, /artifact hash/u],
  ['passed=false', ({ acceptance }) => { acceptance.passed = false }, /passed=true/u],
  ['tree mismatch', ({ acceptance }) => { acceptance.artifact.installedTreeSha256 = 'f'.repeat(64) }, /installed tree/u],
  ['missing phase evidence', ({ root }) => unlinkSync(join(root, 'firstLaunch/result.json')), /ENOENT|missing/u],
  ['missing screenshot', ({ root }) => unlinkSync(join(root, 'restart/viewport-0.png')), /ENOENT|missing/u],
  ['unrecorded expected commit', ({ acceptance }) => { delete acceptance.expectedSourceCommit }, /expected source commit/u],
  ['incomplete cleanup', ({ acceptance }) => { acceptance.cleanup.firstProcessGroupEmpty = false }, /cleanup firstProcessGroupEmpty/u],
  ['failed phase', ({ root }) => writeJson(join(root, 'knowledge/result.json'), { phase: 'knowledge', passed: false }), /phase evidence knowledge must pass/u],
  ['traversing phase reference', ({ acceptance }) => { acceptance.firstLaunch.desktopLiveResult = '../outside.json' }, /reference must be relative/u],
  ...(BATCH_NOTARIZED ? [
    ['missing notarization receipt', ({ dmg }) => unlinkSync(`${dmg}.notarization-receipt.json`), /notarization receipt|ENOENT|regular file/u],
    ['missing gatekeeper record', ({ acceptance }) => { delete acceptance.gatekeeper }, /gatekeeper launch record/u],
    ['gatekeeper launch not via open', ({ acceptance }) => { acceptance.gatekeeper.launchedVia = 'spawn' }, /LaunchServices/u],
  ] : []),
]
for (const [name, corrupt, error] of invalidEvidence) {
  test(`rejects ${name} before writing the current manifest`, async () => {
    await withEvidence((fixture) => {
      corrupt(fixture)
      writeJson(fixture.acceptancePath, fixture.acceptance)
      assert.throws(() => promoteEvidence({ repoRoot: fixture.repo, dmg: fixture.dmg, acceptance: fixture.acceptancePath }), error)
      assert.equal(existsSync(join(fixture.repo, RELEASE_MANIFEST_PATH)), false)
    })
  })
}

test('rejects a source commit outside the current ancestry using real Git history', async () => {
  await withEvidence(({ repo, dmg, acceptancePath }) => {
    git(repo, ['checkout', '--orphan', 'unrelated'])
    git(repo, ['commit', '-qm', 'unrelated fixture root'])
    assert.throws(() => promoteEvidence({ repoRoot: repo, dmg, acceptance: acceptancePath }), /merge-base/u)
    assert.equal(existsSync(join(repo, RELEASE_MANIFEST_PATH)), false)
  })
})

test('replaces the current pointer only with authorization and retains previous evidence', async () => {
  await withEvidence(({ repo, dmg, acceptancePath, acceptance }) => {
    const previous = promoteEvidence({ repoRoot: repo, dmg, acceptance: acceptancePath })
    const path = join(repo, RELEASE_MANIFEST_PATH)
    const before = readFileSync(path)
    acceptance.finishedAt = '2026-11-05T00:02:00.000Z'
    writeJson(acceptancePath, acceptance)
    assert.throws(() => promoteEvidence({ repoRoot: repo, dmg, acceptance: acceptancePath }), /--replace/u)
    assert.ok(readFileSync(path).equals(before))
    const current = promoteEvidence({ repoRoot: repo, dmg, acceptance: acceptancePath, replace: true })
    assert.notEqual(current.acceptanceRef, previous.acceptanceRef)
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), current)
    assert.equal(JSON.parse(readFileSync(join(repo, current.acceptanceRef), 'utf8')).finishedAt, acceptance.finishedAt)
    for (const record of previous.files) assert.equal(sha256File(join(repo, record.path)), record.sha256)
  })
})
