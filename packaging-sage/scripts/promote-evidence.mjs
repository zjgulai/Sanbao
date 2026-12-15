import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { assertDmgReceipt, readInstalledSourceCommit, treeDigest } from './accept-dmg.mjs'
import { assertDirectory, assertInside, assertRegularFile, loadConfig, safeOutputPath, sha256Bytes, sha256File } from './lib.mjs'
import { assertNotarizationReceipt } from './notarization-evidence.mjs'

export const RELEASE_MANIFEST_PATH = 'docs/notes/implemented/packaging/evidence/current-release-manifest.json'
const PHASES = { firstLaunch: 'first-save', restart: 'restart', knowledge: 'knowledge' }
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')
const REQUIRED_PRODUCT_FIELDS = ['name', 'bundleId', 'version', 'build', 'architecture', 'distribution', 'trialBuild']
const OPTIONAL_PRODUCT_FIELDS = ['updateFeedUrl', 'cloudCommerceBaseUrl', 'cloudCommerceWebsiteUrl', 'cloudStoreMcpUrl']

/** Validate installed `sage-build.json` product metadata against packaging config.
 * Optional build-stamp URL fields written by ADR-0663/0665 are admitted only as non-empty
 * strings; unknown fields remain a hard failure. Returns the normalized product object for
 * evidence promotion so release metadata keeps the same optional fields it shipped. */
export function assertInstalledProductMetadata(metadataProduct, expectedProduct, label = 'installed product') {
  assert.ok(metadataProduct !== null && typeof metadataProduct === 'object' && !Array.isArray(metadataProduct),
    `${label} metadata must be an object`)
  for (const key of REQUIRED_PRODUCT_FIELDS) {
    assert.equal(metadataProduct[key], expectedProduct[key], `${label} ${key} must match packaging config`)
  }
  for (const [key, value] of Object.entries(metadataProduct)) {
    if (REQUIRED_PRODUCT_FIELDS.includes(key)) continue
    assert.ok(OPTIONAL_PRODUCT_FIELDS.includes(key), `${label} carries unknown field ${key}`)
    assert.equal(typeof value, 'string', `${label} ${key} must be a string`)
    assert.ok(value.trim() !== '', `${label} ${key} must be non-empty`)
  }
  return Object.fromEntries([
    ...REQUIRED_PRODUCT_FIELDS.map(key => [key, expectedProduct[key]]),
    ...OPTIONAL_PRODUCT_FIELDS.filter(key => Object.hasOwn(metadataProduct, key))
      .map(key => [key, metadataProduct[key]]),
  ])
}

function inputFile(root, path, label) {
  assert.equal(typeof path, 'string', `${label} path is required`)
  assert.ok(path.length > 0, `${label} path is empty`)
  const file = resolve(root, path)
  assertRegularFile(file, label)
  assertInside(root, file, label)
  return file
}

function evidencePath(root, path) {
  assert.equal(typeof path, 'string', 'evidence reference is required')
  assert.ok(!isAbsolute(path) && !/[\\\u0000-\u001f]/u.test(path)
    && path.split('/').every(part => part !== '' && part !== '.' && part !== '..'), 'evidence reference must be relative')
  const resolved = resolve(root, path)
  assertInside(root, resolved, 'evidence reference')
  return resolved
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
}

function writeAtomic(path, bytes) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, bytes, { mode: 0o644, flag: 'wx' })
    renameSync(temporary, path)
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary)
  }
}

export function promoteEvidence({ repoRoot, dmg, acceptance, replace = false }) {
  const root = assertDirectory(repoRoot, 'repository root')
  const acceptanceFile = inputFile(root, acceptance, 'acceptance evidence')
  const evidenceRoot = dirname(acceptanceFile)
  const rawAcceptance = readFileSync(acceptanceFile)
  const result = JSON.parse(rawAcceptance)
  assert.equal(result.kind, 'sage.packaged-acceptance.v1', 'acceptance evidence kind')
  assert.equal(result.schemaVersion, 1, 'acceptance evidence schema')
  assert.equal(result.passed, true, 'acceptance evidence must have passed=true')

  const config = loadConfig()
  const file = inputFile(root, dmg, 'release DMG')
  const artifact = { name: basename(file), bytes: lstatSync(file).size, sha256: sha256File(file) }
  const receiptFile = inputFile(root, `${file}.manifest.json`, 'DMG receipt')
  const receipt = JSON.parse(readFileSync(receiptFile, 'utf8'))
  assertDmgReceipt(receipt, config, artifact)
  assert.equal(resolve(root, result.artifact.dmg), file, 'acceptance DMG path must match')
  assert.equal(result.artifact.sha256, artifact.sha256, 'acceptance artifact hash must match DMG')
  assert.equal(result.artifact.mountedTreeSha256, receipt.app.treeSha256, 'mounted tree must match receipt')
  assert.equal(result.artifact.installedTreeSha256, receipt.app.treeSha256, 'installed tree must match receipt')
  for (const key of ['entries', 'treeSha256', 'readOnly', 'name']) {
    assert.deepEqual(result.artifact.volume[key], receipt.volume[key], `acceptance volume ${key}`)
  }
  for (const key of ['certificateSha256', 'certificateSha1', 'identityCommonName']) {
    assert.equal(result.artifact.signing[key], receipt.signing[key], `acceptance signing ${key}`)
  }
  for (const key of ['dmgDetached', 'codesignVerified', 'bundleVerified', 'relocatable']) {
    assert.equal(result.artifact[key], true, `acceptance artifact ${key}`)
  }
  assert.equal(result.artifact.architecture, config.arch, 'acceptance architecture')

  const installed = assertDirectory(evidencePath(evidenceRoot, result.artifact.installedApp), 'installed app')
  const metadataFile = inputFile(installed, 'Contents/Resources/sage-build.json', 'installed build metadata')
  const metadata = JSON.parse(readFileSync(metadataFile, 'utf8'))
  assert.match(result.expectedSourceCommit ?? '', /^[a-f0-9]{40}$/u, 'expected source commit is required')
  const commit = readInstalledSourceCommit(installed, result.expectedSourceCommit)
  assert.equal(result.artifact.sourceCommit, commit, 'acceptance source commit must match installed metadata')
  assert.equal(metadata.source.relevantTrackedWorktreeClean, true, 'source worktree must be clean')
  const product = {
    name: config.productName, bundleId: config.bundleId, version: config.version, build: config.build,
    architecture: config.arch, distribution: config.distribution, trialBuild: config.trialBuild,
  }
  const metadataProduct = assertInstalledProductMetadata(metadata.product, product)
  assert.equal(treeDigest(installed), receipt.app.treeSha256, 'installed tree changed after acceptance')
  execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', commit, 'HEAD'], { stdio: ['ignore', 'pipe', 'pipe'] })

  const cleanup = { dmgDetached: true }
  assert.equal(result.cleanup?.dmgDetached, true, 'acceptance cleanup dmgDetached')
  for (const key of Object.keys(PHASES)) {
    const prefix = key === 'firstLaunch' ? 'first' : key
    for (const suffix of ['ProcessGroupEmpty', 'CdpPortClosed']) {
      const field = `${prefix}${suffix}`
      assert.equal(result.cleanup[field], true, `acceptance cleanup ${field}`)
      cleanup[field] = true
    }
  }
  assert.equal(result.root?.freshBeforeFirstLaunch, true, 'acceptance must start from a fresh root')
  assert.equal(result.root?.sameRootUsedForRestart, true, 'acceptance must restart the same root')
  for (const time of [result.startedAt, result.finishedAt]) {
    assert.equal(typeof time, 'string', 'acceptance time is required')
    assert.match(time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u, 'acceptance timestamp')
    assert.ok(Number.isFinite(Date.parse(time)), 'acceptance time must be valid')
  }
  assert.ok(Date.parse(result.finishedAt) >= Date.parse(result.startedAt), 'acceptance time order')

  const bundleName = `${artifact.sha256}-${sha256Bytes(rawAcceptance).slice(0, 16)}`
  const bundle = join(dirname(RELEASE_MANIFEST_PATH), bundleName)
  const bytesByRef = new Map()
  const put = (name, bytes) => {
    const ref = `${bundle}/${name}`
    bytesByRef.set(ref, bytes)
    return ref
  }
  const phaseRecords = {}
  const seenScreenshots = new Set()
  for (const [key, phase] of Object.entries(PHASES)) {
    const phaseRecord = result[key]
    const phaseFile = inputFile(evidenceRoot, evidencePath(evidenceRoot, phaseRecord?.desktopLiveResult), 'phase evidence')
    const rawPhase = readFileSync(phaseFile)
    const phaseResult = JSON.parse(rawPhase)
    assert.equal(phaseResult.phase, phase, `phase evidence ${key}`)
    assert.equal(phaseResult.passed, true, `phase evidence ${key} must pass`)
    assert.deepEqual(phaseResult.exceptions, [], `phase evidence ${key} exceptions`)
    assert.deepEqual(phaseResult.consoleErrors, [], `phase evidence ${key} console errors`)
    const desktopLiveResult = put(`${key}/result.json`, jsonBytes({
      phase, passed: true, exceptions: [], consoleErrors: [], sourceEvidenceSha256: sha256Bytes(rawPhase),
    }))
    assert.ok(Array.isArray(phaseRecord.screenshots) && phaseRecord.screenshots.length === 3, `phase ${key} needs three screenshots`)
    const screenshots = phaseRecord.screenshots.map((ref, index) => {
      const shot = inputFile(evidenceRoot, evidencePath(evidenceRoot, ref), 'screenshot evidence')
      assert.ok(!seenScreenshots.has(shot), 'screenshot references must be unique')
      seenScreenshots.add(shot)
      const bytes = readFileSync(shot)
      assert.ok(bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE), 'screenshot must be PNG')
      return put(`${key}/viewport-${index}.png`, bytes)
    })
    phaseRecords[key] = { desktopLiveResult, screenshots }
  }
  const receiptRef = put('dmg-receipt.json', jsonBytes(receipt))
  const metadataRef = put('sage-build.json', jsonBytes({ schemaVersion: metadata.schemaVersion,
    product: metadataProduct, source: { commit, relevantTrackedWorktreeClean: true } }))
  let notarizationRef
  let acceptanceNotarization
  let acceptanceGatekeeper
  if (config.signing.notarized) {
    const notarizationFile = inputFile(root, `${file}.notarization-receipt.json`, 'DMG notarization receipt')
    const notarization = JSON.parse(readFileSync(notarizationFile, 'utf8'))
    assertNotarizationReceipt(notarization, config, { targetKind: 'dmg', targetName: config.dmg.fileName })
    assert.equal(notarization.targetSha256, artifact.sha256, 'notarization receipt must bind the DMG bytes')
    notarizationRef = put('dmg-notarization-receipt.json', readFileSync(notarizationFile))
    acceptanceNotarization = {
      submissionId: notarization.submissionId,
      status: notarization.status,
      keychainProfile: notarization.keychainProfile,
    }
    const gatekeeper = result.gatekeeper
    assert.ok(gatekeeper !== null && typeof gatekeeper === 'object' && !Array.isArray(gatekeeper),
      'notarized acceptance requires the gatekeeper launch record')
    assert.equal(gatekeeper.launchedVia, 'open', 'gatekeeper launch must go through LaunchServices')
    assert.equal(gatekeeper.ready?.productUrl, 'dsh-app://app/index.html', 'gatekeeper launch must reach the product page')
    assert.equal(gatekeeper.quit?.processesGone, true, 'gatekeeper launch must clean up its processes')
    assert.equal(gatekeeper.quit?.cdpPortClosed, true, 'gatekeeper launch must close its CDP port')
    const shotFile = inputFile(evidenceRoot, evidencePath(evidenceRoot, gatekeeper.screenshot), 'gatekeeper screenshot evidence')
    const shotBytes = readFileSync(shotFile)
    assert.ok(shotBytes.length >= 24 && shotBytes.subarray(0, 8).equals(PNG_SIGNATURE), 'gatekeeper screenshot must be PNG')
    acceptanceGatekeeper = { launchedVia: 'open', screenshot: put('gatekeeper/first-launch.png', shotBytes) }
  }
  const acceptanceRef = put('acceptance-result.json', jsonBytes({
    schemaVersion: 1, kind: result.kind, passed: true, expectedSourceCommit: commit,
    startedAt: result.startedAt, finishedAt: result.finishedAt,
    sourceEvidenceSha256: sha256Bytes(rawAcceptance),
    artifact: { dmg: relative(root, file), sha256: artifact.sha256, sourceCommit: commit,
      mountedTreeSha256: receipt.app.treeSha256, installedTreeSha256: receipt.app.treeSha256,
      ...(acceptanceNotarization === undefined
        ? {}
        : { notarization: acceptanceNotarization, gatekeeper: acceptanceGatekeeper }) },
    ...phaseRecords, cleanup,
  }))
  const manifest = {
    schemaVersion: 1, kind: 'sage.release-manifest.v1',
    evidenceScope: { artifact: 'digest-recorded-at-promotion', screenshots: 'unredacted' },
    artifact: { path: relative(root, file), ...artifact },
    source: { commit, relevantTrackedWorktreeClean: true }, product,
    signing: receipt.signing, appTreeSha256: receipt.app.treeSha256,
    receiptRef, acceptanceRef, metadataRef,
    ...(notarizationRef === undefined ? {} : { notarizationRef }),
    files: [...bytesByRef].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256Bytes(bytes) })),
  }
  const manifestPath = safeOutputPath(join(root, RELEASE_MANIFEST_PATH), [root])
  if (existsSync(manifestPath)) {
    assertRegularFile(manifestPath, 'current release manifest')
    assert.ok(replace, 'current release manifest exists; use --replace after retaining previous evidence')
  }
  for (const [ref, bytes] of bytesByRef) {
    const target = safeOutputPath(join(root, ref), [root])
    if (existsSync(target)) {
      assertRegularFile(target, 'promoted evidence')
      assert.ok(readFileSync(target).equals(bytes), 'promoted evidence cannot be overwritten')
    }
  }
  // The pointer changes last; partial copies never become the current release evidence.
  for (const [ref, bytes] of bytesByRef) {
    const target = join(root, ref)
    if (!existsSync(target)) writeAtomic(target, bytes)
  }
  writeAtomic(manifestPath, jsonBytes(manifest))
  return manifest
}

function parseArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--replace') { options.replace = true; continue }
    assert.ok(flag === '--dmg' || flag === '--acceptance', `unknown argument: ${flag}`)
    const value = argv[++index]
    assert.ok(value && !value.startsWith('--'), `${flag} requires a value`)
    options[flag.slice(2)] = value
  }
  assert.ok(options.dmg && options.acceptance, 'usage: node packaging-sage/scripts/promote-evidence.mjs --dmg <file> --acceptance <acceptance-result.json> [--replace]')
  return options
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
    const manifest = promoteEvidence({ repoRoot, ...parseArgs(process.argv.slice(2)) })
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`[sage-packaging] promotion refused: ${error.message}\n`)
    process.exitCode = 1
  }
}
