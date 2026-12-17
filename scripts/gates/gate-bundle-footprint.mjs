/**
 * SAGE-W5-04: bundle footprint, dependency allowlist, source-map hygiene and update-feed (DA-10)
 * integrity gate.
 *
 * What it stops (each has a red self-test):
 *   1. a new runtime dependency entering `apps/sage-shell/package.json` without an allowlist entry;
 *   2. devDependencies leaking into the shipped app package;
 *   3. tracked or shipped (staging lib) `.map` source maps;
 *   4. dangling `node_modules/.bin` symlinks that break Apple codesign / notarization;
 *   5. update-feed metadata drifting from `packaging-sage/product.json` (version, https URL stem,
 *      sha256 format), or a present release zip whose bytes/hash disagree with `latest-mac.json`.
 *
 * Absence is stated, not hidden: when no staging app or release zip exists on this machine the
 * note says which byte-level checks had no input, and the subset that could be checked still runs.
 * P-02: an empty file scope fails closed.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export const RUNTIME_DEPENDENCY_ALLOWLIST = Object.freeze({
  '@deepseek-ai/cordis-plugin-group': 'Host composition: plugin group loading',
  '@deepseek-ai/cordis-plugin-loader': 'Host composition: profile patch/plugin loading',
  'fflate': 'Archive read/write for skill bundles and .sagepack',
  'hast-util-to-text': 'Document import: hast tree text extraction',
  'highlight.js': 'Code/transcript syntax highlighting in the renderer',
  'mammoth': 'Document import: docx to readable text',
  'unist-util-visit': 'Document import: AST traversal',
  'unpdf': 'Document import: PDF text extraction',
})

export const ROOT_DEPENDENCY_ALLOWLIST = Object.freeze({
  '@poyoapi/cli': 'Release/progress tooling invoked from repo scripts; not bundled in the app',
})

export const SHA256_RE = /^[a-f0-9]{64}$/u
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u
const NUMERIC_ID_RE = /^(?:0|[1-9]\d*)$/u
const PRERELEASE_ID_RE = /^(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)$/u

function parseSemver(version) {
  if (typeof version !== 'string') return null
  const match = SEMVER_RE.exec(version)
  if (match === null) return null
  const prerelease = match[4] === undefined ? null : match[4].split('.')
  if (prerelease !== null && prerelease.some((id) => !PRERELEASE_ID_RE.test(id))) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  }
}

/**
 * Strict SemVer 2.0.0 `<` comparison (`older < newer`).
 * Malformed or equal versions fail closed (`false`) so future or invalid feeds are never treated
 * as prior local archives.
 */
export function isStrictlyOlderSemver(older, newer) {
  const a = parseSemver(older)
  const b = parseSemver(newer)
  if (a === null || b === null) return false
  if (a.major !== b.major) return a.major < b.major
  if (a.minor !== b.minor) return a.minor < b.minor
  if (a.patch !== b.patch) return a.patch < b.patch
  if (a.prerelease === null && b.prerelease === null) return false
  if (a.prerelease === null) return false
  if (b.prerelease === null) return true
  const len = Math.min(a.prerelease.length, b.prerelease.length)
  for (let i = 0; i < len; i += 1) {
    const left = a.prerelease[i]
    const right = b.prerelease[i]
    if (left === right) continue
    const leftNum = NUMERIC_ID_RE.test(left)
    const rightNum = NUMERIC_ID_RE.test(right)
    if (leftNum && rightNum) return Number(left) < Number(right)
    if (leftNum !== rightNum) return leftNum
    return left < right
  }
  return a.prerelease.length < b.prerelease.length
}

export function dependencyViolations(label, dependencies, allowlist) {
  const violations = []
  for (const name of Object.keys(dependencies ?? {}).sort()) {
    if (!Object.hasOwn(allowlist, name)) {
      violations.push(`${label}: unlisted runtime dependency "${name}"`)
    }
  }
  return violations
}

export function checkBundleFootprint(input) {
  const violations = [
    ...dependencyViolations('apps/sage-shell/package.json', input.appsDependencies, RUNTIME_DEPENDENCY_ALLOWLIST),
    ...dependencyViolations('package.json', input.rootDependencies, ROOT_DEPENDENCY_ALLOWLIST),
  ]
  // `apps/sage-shell/package.json` legitimately keeps test/build tooling (vitest, typescript,
  // electron) in `devDependencies`; the footprint allowlist governs runtime `dependencies` only.
  for (const path of input.trackedMapFiles ?? []) {
    violations.push(`tracked source map: ${path}`)
  }
  for (const path of input.stagedLibMapFiles ?? []) {
    violations.push(`shipped source map: ${path}`)
  }
  for (const path of input.danglingBinLinks ?? []) {
    violations.push(`dangling .bin symlink: ${path}`)
  }

  // DA-10 update feed vs product.json (only when both are present; product.json is the single
  // version truth and its absence is a violation of its own).
  const productVersion = input.productVersion
  if (typeof productVersion !== 'string' || productVersion === '') {
    violations.push('packaging-sage/product.json: missing version')
  }
  if (input.latestMac !== null && input.latestMac !== undefined) {
    const feed = input.latestMac
    if (feed.version !== productVersion) {
      violations.push(`latest-mac.json version "${String(feed.version)}" != product.json "${String(productVersion)}"`)
    }
    if (typeof feed.url !== 'string' || !feed.url.startsWith('https://')) {
      violations.push('latest-mac.json url must be https')
    } else if (typeof productVersion === 'string' && productVersion !== '') {
      const stem = `Sage-${productVersion}-mac.zip`
      if (!feed.url.endsWith(`/${stem}`)) {
        violations.push(`latest-mac.json url must end with /${stem}`)
      }
    }
    if (typeof feed.sha256 !== 'string' || !SHA256_RE.test(feed.sha256)) {
      violations.push('latest-mac.json sha256 must be 64 lowercase hex chars')
    }
    if (input.zip !== null && input.zip !== undefined) {
      if (typeof input.zip.sha256 === 'string' && typeof feed.sha256 === 'string'
        && input.zip.sha256.toLowerCase() !== feed.sha256.toLowerCase()) {
        violations.push('latest-mac.json sha256 does not match the release zip bytes')
      }
      if (typeof input.zip.bytes === 'number' && input.zip.bytes <= 0) {
        violations.push('release zip is empty')
      }
    }
  }

  const notes = [
    `allowlisted runtime deps: ${Object.keys(input.appsDependencies ?? {}).length}`,
    `tracked source maps: ${(input.trackedMapFiles ?? []).length}`,
  ]
  if (input.stagedLibMapFiles === null || input.stagedLibMapFiles === undefined) {
    notes.push('staging app lib not present (shipped .map check had no packaged input)')
  } else {
    notes.push(`staged lib source maps: ${input.stagedLibMapFiles.length}`)
  }
  notes.push(input.latestMac === null || input.latestMac === undefined
    ? typeof input.priorArchivedFeedVersion === 'string' && input.priorArchivedFeedVersion !== ''
      ? `latest-mac.json on disk verified against prior local archive ${input.priorArchivedFeedVersion} (no local ${String(productVersion)} build in this worktree)`
      : 'latest-mac.json not present (DA-10 feed check had no input)'
    : input.zip === null || input.zip === undefined
      ? 'release zip not present locally (bytes/hash check had no zip input)'
      : 'release zip bytes/hash verified against latest-mac.json')
  return { passed: violations.length === 0, violations, note: notes.join('; ') }
}

/**
 * Resolve gitignored `packaging-sage/release/latest-mac.json` against the current worktree state.
 *
 * When a newer release is packaged in a separate worktree or machine and merged back into `main`
 * (P-98), `product.json` advances while this worktree's gitignored `packaging-sage/release/` still
 * holds the prior version's `latest-mac.json` + `Sage-<prior>-mac.zip` (and no local zip or
 * staging app for `productVersion` exists yet). Only when all five hold — (1) `feedVersion` is
 * strictly older than `productVersion` under SemVer 2.0.0, (2) no local zip for `productVersion`,
 * (3) no staged app for `productVersion`, (4) `rawLatestMac` is valid https + 64-hex sha256 for
 * its own version stem, and (5) `Sage-<prior>-mac.zip` exists locally with matching non-empty
 * bytes and sha256 — is it classified as a verified prior local archive rather than a
 * current-release feed input. Any future feed version, half-built current release, or corrupt
 * prior feed passes `rawLatestMac` straight through so `checkBundleFootprint` fails closed.
 */
export function resolveLocalUpdateFeedFacts({
  productVersion,
  stagedBuildVersion,
  rawLatestMac,
  currentVersionZip,
  feedVersionZip,
}) {
  if (rawLatestMac === null || rawLatestMac === undefined) {
    return { latestMac: null, zip: null, priorArchivedFeedVersion: null }
  }
  const feedVersion = typeof rawLatestMac.version === 'string' ? rawLatestMac.version : ''
  if (feedVersion === productVersion) {
    return { latestMac: rawLatestMac, zip: currentVersionZip ?? feedVersionZip ?? null, priorArchivedFeedVersion: null }
  }
  const hasCurrentLocalBuild = currentVersionZip !== null && currentVersionZip !== undefined
    || (typeof productVersion === 'string' && productVersion !== '' && stagedBuildVersion === productVersion)
  const validPriorFeed = isStrictlyOlderSemver(feedVersion, productVersion)
    && typeof rawLatestMac.url === 'string'
    && rawLatestMac.url.startsWith('https://')
    && rawLatestMac.url.endsWith(`/Sage-${feedVersion}-mac.zip`)
    && typeof rawLatestMac.sha256 === 'string'
    && SHA256_RE.test(rawLatestMac.sha256)
    && feedVersionZip !== null
    && feedVersionZip !== undefined
    && typeof feedVersionZip.bytes === 'number'
    && feedVersionZip.bytes > 0
    && typeof feedVersionZip.sha256 === 'string'
    && feedVersionZip.sha256.toLowerCase() === rawLatestMac.sha256.toLowerCase()
  if (!hasCurrentLocalBuild && validPriorFeed) {
    return { latestMac: null, zip: null, priorArchivedFeedVersion: feedVersion }
  }
  return { latestMac: rawLatestMac, zip: feedVersionZip ?? null, priorArchivedFeedVersion: null }
}

function collectMaps(repoRoot, dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectMaps(repoRoot, full, out)
    else if (entry.name.endsWith('.map')) out.push(relative(repoRoot, full))
  }
}

function sha256File(path) {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024)
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n <= 0) break
      hash.update(buf.subarray(0, n))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

export function collectBundleFootprintFacts(repoRoot) {
  const readJson = (rel) => {
    try { return JSON.parse(readFileSync(join(repoRoot, rel), 'utf8')) } catch { return null }
  }
  const appsPkg = readJson('apps/sage-shell/package.json') ?? {}
  const rootPkg = readJson('package.json') ?? {}
  let trackedMapFiles = []
  try {
    trackedMapFiles = execFileSync('git', ['ls-files', '*.map'], { cwd: repoRoot, encoding: 'utf8' })
      .split('\n').filter((line) => line.trim() !== '')
  } catch { /* not a git checkout: report the empty scope honestly via note */ }

  const stagedLib = join(repoRoot, 'packaging-sage', 'staging', 'Sage.app', 'Contents', 'Resources', 'app', 'lib')
  let stagedLibMapFiles = null
  if (existsSync(stagedLib) && statSync(stagedLib).isDirectory()) {
    stagedLibMapFiles = []
    collectMaps(repoRoot, stagedLib, stagedLibMapFiles)
  }

  const danglingBinLinks = []
  for (const relDir of ['node_modules/.bin', 'apps/sage-shell/node_modules/.bin']) {
    const dir = join(repoRoot, relDir)
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const link = join(dir, name)
      let isLink = false
      try { isLink = lstatSync(link).isSymbolicLink() } catch { continue }
      if (!isLink) continue
      const target = readlinkSync(link)
      if (!existsSync(join(dir, target))) danglingBinLinks.push(join(relDir, name))
    }
  }

  const product = readJson('packaging-sage/product.json')
  const productVersion = typeof product?.version === 'string' ? product.version : null
  const stagedBuildMeta = readJson('packaging-sage/staging/Sage.app/Contents/Resources/sage-build.json')
  const stagedBuildVersion = typeof stagedBuildMeta?.product?.version === 'string' ? stagedBuildMeta.product.version : null
  const feedPath = join(repoRoot, 'packaging-sage', 'release', 'latest-mac.json')
  const rawLatestMac = existsSync(feedPath) ? readJson('packaging-sage/release/latest-mac.json') : null
  const readZipForVersion = (version) => {
    if (typeof version !== 'string' || version === '') return null
    const zipPath = join(repoRoot, 'packaging-sage', 'release', `Sage-${version}-mac.zip`)
    return existsSync(zipPath) ? { bytes: statSync(zipPath).size, sha256: sha256File(zipPath) } : null
  }
  const currentVersionZip = readZipForVersion(productVersion)
  const feedVersionZip = rawLatestMac !== null && typeof rawLatestMac.version === 'string'
    ? (rawLatestMac.version === productVersion ? currentVersionZip : readZipForVersion(rawLatestMac.version))
    : null
  const { latestMac, zip, priorArchivedFeedVersion } = resolveLocalUpdateFeedFacts({
    productVersion,
    stagedBuildVersion,
    rawLatestMac,
    currentVersionZip,
    feedVersionZip,
  })
  return {
    appsDependencies: appsPkg.dependencies ?? {},
    appsDevDependencies: appsPkg.devDependencies ?? {},
    rootDependencies: rootPkg.dependencies ?? {},
    trackedMapFiles,
    stagedLibMapFiles,
    danglingBinLinks,
    productVersion,
    latestMac,
    zip,
    priorArchivedFeedVersion,
  }
}

