import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RELEASE_MANIFEST_PATH, assertInstalledProductMetadata } from '../../packaging-sage/scripts/promote-evidence.mjs'
import { assertDmgReceipt } from '../../packaging-sage/scripts/accept-dmg.mjs'
import { assertNotarizationReceipt } from '../../packaging-sage/scripts/notarization-evidence.mjs'
import { assertDirectory, assertInside, assertRegularFile, loadConfig, sha256Bytes } from '../../packaging-sage/scripts/lib.mjs'

const EVIDENCE_ROOT = dirname(RELEASE_MANIFEST_PATH)
const SHA256 = /^[a-f0-9]{64}$/u
const PHASES = { firstLaunch: 'first-save', restart: 'restart', knowledge: 'knowledge' }
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

function relativePath(path, label) {
  assert.equal(typeof path, 'string', `${label} is required`)
  assert.ok(!isAbsolute(path) && !/[\\\u0000-\u001f]/u.test(path)
    && path.split('/').every(part => part !== '' && part !== '.' && part !== '..'), `${label} must be repository-relative`)
  return path
}

function storedFile(root, ref) {
  relativePath(ref, 'evidence path')
  assert.ok(ref.startsWith(`${EVIDENCE_ROOT}/`), 'evidence path must stay in the evidence directory')
  assertRegularFile(join(root, ref), `release evidence file ${ref}`)
  let path = root
  for (const segment of ref.split('/')) {
    path = join(path, segment)
    assert.equal(lstatSync(path).isSymbolicLink(), false, 'release evidence path must not contain a symlink')
  }
  assertInside(root, path, 'release evidence file')
  return readFileSync(path)
}

export function checkSageReleaseEvidence(repoRoot) {
  try {
    assert.ok(typeof repoRoot === 'string' && repoRoot.trim() !== '', 'repository root is required')
    const root = assertDirectory(repoRoot, 'repository root')
    const manifest = JSON.parse(storedFile(root, RELEASE_MANIFEST_PATH))
    assert.equal(manifest.kind, 'sage.release-manifest.v1', 'release manifest kind')
    assert.equal(manifest.schemaVersion, 1, 'release manifest schema')
    assert.deepEqual(manifest.evidenceScope, {
      artifact: 'digest-recorded-at-promotion', screenshots: 'unredacted',
    }, 'release evidence scope')
    const artifact = manifest.artifact
    relativePath(artifact.path, 'DMG locator')
    assert.equal(artifact.name, basename(artifact.path), 'DMG name and locator')
    assert.ok(Number.isSafeInteger(artifact.bytes) && artifact.bytes > 0, 'DMG byte count')
    assert.match(artifact.sha256, SHA256, 'recorded DMG hash')
    assert.match(manifest.source.commit, /^[a-f0-9]{40}$/u, 'source commit')
    assert.equal(manifest.source.relevantTrackedWorktreeClean, true, 'source worktree must have been clean')
    assert.match(manifest.appTreeSha256, SHA256, 'recorded app tree')
    assert.ok(Array.isArray(manifest.files) && manifest.files.length > 0, 'release evidence files are required')

    const files = new Map()
    for (const record of manifest.files) {
      assert.ok(!files.has(record.path), 'duplicate evidence record')
      assert.match(record.sha256, SHA256, 'evidence file hash')
      assert.ok(Number.isSafeInteger(record.bytes) && record.bytes > 0, 'evidence byte count')
      const bytes = storedFile(root, record.path)
      assert.equal(bytes.length, record.bytes, `evidence size: ${record.path}`)
      assert.equal(sha256Bytes(bytes), record.sha256, `evidence hash: ${record.path}`)
      files.set(record.path, bytes)
    }
    const required = new Set()
    const bytesFor = ref => {
      assert.ok(files.has(ref), `missing evidence record: ${ref}`)
      required.add(ref)
      return files.get(ref)
    }
    const jsonFor = ref => JSON.parse(bytesFor(ref))
    const receipt = jsonFor(manifest.receiptRef)
    const acceptance = jsonFor(manifest.acceptanceRef)
    const metadata = jsonFor(manifest.metadataRef)
    assert.equal(acceptance.kind, 'sage.packaged-acceptance.v1', 'acceptance kind')
    assert.equal(acceptance.schemaVersion, 1, 'acceptance schema')
    assert.equal(acceptance.passed, true, 'acceptance must have passed=true')
    assert.match(acceptance.sourceEvidenceSha256, SHA256, 'original acceptance hash')
    const bundle = `${EVIDENCE_ROOT}/${artifact.sha256}-${acceptance.sourceEvidenceSha256.slice(0, 16)}`
    assert.equal(manifest.acceptanceRef, `${bundle}/acceptance-result.json`, 'acceptance evidence path')
    assert.equal(manifest.receiptRef, `${bundle}/dmg-receipt.json`, 'receipt evidence path')
    assert.equal(manifest.metadataRef, `${bundle}/sage-build.json`, 'metadata evidence path')

    const config = loadConfig()
    assert.equal(artifact.path, `packaging-sage/release/${config.dmg.fileName}`, 'configured release DMG locator')
    const product = { name: config.productName, bundleId: config.bundleId, version: config.version,
      build: config.build, architecture: config.arch, distribution: config.distribution, trialBuild: config.trialBuild }
    assertDmgReceipt(receipt, config, { name: artifact.name, bytes: artifact.bytes, sha256: artifact.sha256 })
    assert.equal(acceptance.artifact.sha256, artifact.sha256, 'three-way DMG hash mismatch')
    assert.equal(acceptance.artifact.dmg, artifact.path, 'acceptance DMG locator')
    assert.equal(receipt.app.treeSha256, manifest.appTreeSha256, 'receipt app tree')
    assert.equal(acceptance.artifact.mountedTreeSha256, manifest.appTreeSha256, 'mounted app tree')
    assert.equal(acceptance.artifact.installedTreeSha256, manifest.appTreeSha256, 'installed app tree')
    assert.deepEqual(receipt.signing, manifest.signing, 'recorded signing declaration')
    assert.deepEqual(manifest.product, product, 'recorded product declaration')
    assert.equal(metadata.schemaVersion, 4, 'recorded metadata schema')
    assertInstalledProductMetadata(metadata.product, product, 'metadata product')
    assert.deepEqual(metadata.source, manifest.source, 'metadata source')
    assert.equal(acceptance.expectedSourceCommit, manifest.source.commit, 'expected source commit')
    assert.equal(acceptance.artifact.sourceCommit, manifest.source.commit, 'observed source commit')
    for (const time of [acceptance.startedAt, acceptance.finishedAt]) {
      assert.equal(typeof time, 'string', 'acceptance time is required')
      assert.match(time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u, 'acceptance timestamp')
      assert.ok(Number.isFinite(Date.parse(time)), 'acceptance time must be valid')
    }
    assert.ok(Date.parse(acceptance.finishedAt) >= Date.parse(acceptance.startedAt), 'acceptance time order')
    assert.equal(acceptance.cleanup.dmgDetached, true, 'DMG must have been detached')
    for (const [key, phase] of Object.entries(PHASES)) {
      const prefix = key === 'firstLaunch' ? 'first' : key
      for (const suffix of ['ProcessGroupEmpty', 'CdpPortClosed']) {
        assert.equal(acceptance.cleanup[`${prefix}${suffix}`], true, `cleanup ${prefix}${suffix}`)
      }
      const entry = acceptance[key]
      assert.equal(entry.desktopLiveResult, `${bundle}/${key}/result.json`, 'phase evidence path')
      const result = jsonFor(entry.desktopLiveResult)
      assert.equal(result.phase, phase, 'phase evidence identity')
      assert.equal(result.passed, true, 'phase evidence must have passed=true')
      assert.deepEqual(result.exceptions, [], 'phase exceptions')
      assert.deepEqual(result.consoleErrors, [], 'phase console errors')
      assert.match(result.sourceEvidenceSha256, SHA256, 'original phase hash')
      assert.deepEqual(entry.screenshots, [0, 1, 2].map(index => `${bundle}/${key}/viewport-${index}.png`), 'phase screenshots')
      for (const ref of entry.screenshots) {
        const bytes = bytesFor(ref)
        assert.ok(bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE), 'screenshot must be PNG')
      }
    }
    if (config.signing.notarized) {
      const notarizationRef = manifest.notarizationRef
      assert.equal(notarizationRef, `${bundle}/dmg-notarization-receipt.json`, 'notarization evidence path')
      const notarization = jsonFor(notarizationRef)
      assertNotarizationReceipt(notarization, config, { targetKind: 'dmg', targetName: config.dmg.fileName })
      assert.equal(notarization.targetSha256, artifact.sha256, 'notarization receipt must bind the DMG bytes')
      assert.deepEqual(acceptance.artifact.notarization, {
        submissionId: notarization.submissionId,
        status: notarization.status,
        keychainProfile: notarization.keychainProfile,
      }, 'acceptance notarization summary')
      const gatekeeper = acceptance.artifact.gatekeeper
      assert.ok(gatekeeper !== null && typeof gatekeeper === 'object', 'notarized acceptance requires the gatekeeper launch record')
      assert.equal(gatekeeper.launchedVia, 'open', 'gatekeeper launch must go through LaunchServices')
      assert.equal(gatekeeper.screenshot, `${bundle}/gatekeeper/first-launch.png`, 'gatekeeper screenshot path')
      const shotBytes = bytesFor(gatekeeper.screenshot)
      assert.ok(shotBytes.length >= 24 && shotBytes.subarray(0, 8).equals(PNG_SIGNATURE), 'gatekeeper screenshot must be PNG')
    } else {
      assert.equal(manifest.notarizationRef, undefined, 'non-notarized release must not carry a notarization receipt')
      assert.equal(acceptance.artifact.notarization, undefined, 'non-notarized acceptance must not carry notarization evidence')
    }
    assert.equal(files.size, required.size, 'unexpected evidence records')
    execFileSync('git', ['-C', root, 'ls-files', '--error-unmatch', '--', RELEASE_MANIFEST_PATH, ...required], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    execFileSync('git', ['-C', root, 'diff', '--quiet', '--', RELEASE_MANIFEST_PATH, ...required], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', manifest.source.commit, 'HEAD'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { passed: true, violations: [],
      note: '已核对 Git 跟踪且与 index 一致的证据、三处记录摘要与提交祖先关系；未重新读取 DMG 字节，不证明公开发布资格' }
  } catch (error) {
    return { passed: false, violations: [`release-evidence: ${error.message}`] }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = checkSageReleaseEvidence(fileURLToPath(new URL('../../', import.meta.url)))
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  process.exitCode = result.passed ? 0 : 1
}
