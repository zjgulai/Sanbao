import { createHash } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  readlinkSync,
  realpathSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertProductVersion } from './version-policy.mjs'

export { PRODUCT_VERSION_SEMVER, assertProductVersion } from './version-policy.mjs'

export const packagingRoot = fileURLToPath(new URL('../', import.meta.url))
export const configPath = join(packagingRoot, 'product.json')

const DEVELOPMENT_DIRECTORY_NAMES = new Set([
  '.changeset',
  '.circleci',
  '.github',
  '.gitlab',
  '__tests__',
  'benchmark',
  'benchmarks',
  'coverage',
  'doc',
  'docs',
  'example',
  'examples',
  'script',
  'scripts',
  'src',
  'test',
  'tests',
])

/** Production dependency inputs are executable bytes and runtime assets, not source, tests,
 *  repository automation, declarations, source maps, or package prose. Licences and notices are
 *  deliberately retained. */
export function isDevelopmentArtifactPath(relativePath, kind = 'file') {
  const parts = relativePath.split('/')
  if (parts.some(part => DEVELOPMENT_DIRECTORY_NAMES.has(part.toLowerCase()))) return true
  if (kind !== 'file') return false
  const name = parts.at(-1) ?? ''
  if (/^(?:licen[cs]e|notice|copying)(?:\.|$)/iu.test(name)) return false
  return /\.(?:[cm]?ts|tsx|map|md|markdown)$/iu.test(name)
    || /^(?:readme|changelog|history|contributing|security)(?:\.|$)/iu.test(name)
}

/** Product-owned payloads must stay release-only, while a retained third-party package keeps the
 * complete content published by that package. Package authors may legitimately use `src/`,
 * `scripts/`, TypeScript, source maps, or prose as runtime inputs; a generic directory-name prune
 * cannot distinguish those from development leftovers. */
export function isProductDevelopmentArtifactPath(relativePath, kind = 'file') {
  if (relativePath.split('/').includes('node_modules')) return false
  return isDevelopmentArtifactPath(relativePath, kind)
}

function object(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`)
  }
  return value
}

export function loadConfig(configFilePath = configPath) {
  const value = object(JSON.parse(readFileSync(configFilePath, 'utf8')), 'product config')
  const signing = object(value.signing, 'product config signing')
  const dmg = object(value.dmg, 'product config dmg')
  const requiredStrings = [
    ['productName', value.productName],
    ['bundleId', value.bundleId],
    ['version', value.version],
    ['build', value.build],
    ['arch', value.arch],
    ['distribution', value.distribution],
    ['electronVersion', value.electronVersion],
    ['icon', value.icon],
    ['signing.mode', signing.mode],
    ['signing.identityCommonName', signing.identityCommonName],
    ['dmg.format', dmg.format],
    ['dmg.volumeName', dmg.volumeName],
    ['dmg.fileName', dmg.fileName],
  ]
  for (const [label, item] of requiredStrings) {
    if (typeof item !== 'string' || item.trim() === '' || item !== item.trim()) {
      throw new Error(`${label} must be a nonempty trimmed string`)
    }
  }
  if (value.schemaVersion !== 1) throw new Error('product config schemaVersion must be 1')
  // 显式开关，不由 distribution 推导：若拿它当试用判据推导，每一份产物都会带试用标记——
  // 标记就不再是判据。release 分发的组合约束在下方显式表达。
  if (typeof value.trialBuild !== 'boolean') throw new Error('trialBuild must be a boolean')
  if (value.productName !== 'Sage') throw new Error('productName is fixed to Sage for this packaging namespace')
  if (value.bundleId !== 'com.lute.sage') throw new Error('bundleId is fixed to com.lute.sage')
  assertProductVersion(value.version)
  if (typeof value.build !== 'string' || !/^\d+$/u.test(value.build)) {
    throw new Error('build must be a numeric string')
  }
  if (value.arch !== 'arm64') throw new Error('this batch is arm64 only')
  if (value.distribution !== 'release' && value.distribution !== 'internal') {
    throw new Error('distribution must be release or internal')
  }
  if (signing.mode !== 'developer-id') {
    throw new Error('this batch requires the Developer ID signing mode')
  }
  if (!/^Developer ID Application: .+ \([A-Z0-9]{10}\)$/u.test(signing.identityCommonName)) {
    throw new Error('developer-id identityCommonName must be the Apple-issued Developer ID Application common name')
  }
  if (typeof signing.notarized !== 'boolean') throw new Error('signing.notarized must be a boolean')
  if (signing.hardenedRuntime !== true || signing.appSandbox !== false) {
    throw new Error('developer-id batch keeps app sandbox disabled, hardened runtime enabled')
  }
  if (signing.notarized === true) {
    // notarytool rejects unsigned or non-hardened-runtime Developer ID submissions; the mode
    // pin above already forces developer-id, hardened runtime is asserted here as the
    // notarization prerequisite pair.
    if (signing.mode !== 'developer-id' || signing.hardenedRuntime !== true) {
      throw new Error('notarized signing requires developer-id mode with hardened runtime')
    }
    const notarization = object(value.notarization, 'product config notarization')
    if (typeof notarization.keychainProfile !== 'string' || notarization.keychainProfile.trim() === ''
      || notarization.keychainProfile !== notarization.keychainProfile.trim()) {
      throw new Error('notarization.keychainProfile must be a nonempty trimmed string')
    }
  }
  if (value.distribution === 'release' && (value.trialBuild !== false || signing.notarized !== true)) {
    throw new Error('release distribution requires a non-trial build with notarization configured')
  }
  if (dmg.format !== 'UDZO') throw new Error('DMG format is fixed to UDZO')
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.dmg$/u.test(dmg.fileName) || dmg.fileName.includes('..')) {
    throw new Error('dmg.fileName must be a safe .dmg basename')
  }
  if (/[\/\u0000-\u001f]/u.test(dmg.volumeName)) throw new Error('dmg.volumeName contains an unsafe character')
  if (isAbsolute(value.icon) || value.icon.includes('\\')
    || value.icon.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error('icon must be a safe repository-relative path')
  }
  return Object.freeze(value)
}

export function assertDirectory(path, label) {
  if (!existsSync(path)) throw new Error(`${label} is missing: ${path}`)
  const entry = lstatSync(path)
  if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error(`${label} must be a real directory: ${path}`)
  return realpathSync(path)
}

export function assertRegularFile(path, label) {
  if (!existsSync(path)) throw new Error(`${label} is missing: ${path}`)
  const entry = lstatSync(path)
  if (entry.isSymbolicLink() || !entry.isFile()) throw new Error(`${label} must be a regular file: ${path}`)
  return path
}

export function assertInside(root, target, label = 'path') {
  const canonicalRoot = realpathSync(root)
  const canonicalTarget = realpathSync(target)
  const distance = relative(canonicalRoot, canonicalTarget)
  if (distance === '..' || distance.startsWith(`..${sep}`) || isAbsolute(distance)) {
    throw new Error(`${label} escapes its root: ${target}`)
  }
}

export function walkTree(root) {
  const canonicalRoot = assertDirectory(root, 'tree root')
  const rows = []
  const visit = (path) => {
    for (const name of readdirSync(path).sort()) {
      const absolute = join(path, name)
      const entry = lstatSync(absolute)
      const relativePath = relative(canonicalRoot, absolute).split(sep).join('/')
      if (entry.isSymbolicLink()) {
        const target = readlinkSync(absolute)
        const resolved = realpathSync(absolute)
        assertInside(canonicalRoot, resolved, `symlink ${relativePath}`)
        rows.push({ absolute, relative: relativePath, kind: 'symlink', target, mode: entry.mode & 0o777 })
      } else if (entry.isDirectory()) {
        rows.push({ absolute, relative: relativePath, kind: 'directory', mode: entry.mode & 0o777 })
        visit(absolute)
      } else if (entry.isFile()) {
        rows.push({ absolute, relative: relativePath, kind: 'file', size: entry.size, mode: entry.mode & 0o777 })
      } else {
        throw new Error(`unsupported filesystem entry in packaging input: ${relativePath}`)
      }
    }
  }
  visit(canonicalRoot)
  return rows
}

export function validateSymlinkTree(root) {
  const canonicalRoot = assertDirectory(root, 'tree root')
  const rows = []
  const visit = (path) => {
    for (const name of readdirSync(path).sort()) {
      const absolute = join(path, name)
      const entry = lstatSync(absolute)
      const relativePath = relative(canonicalRoot, absolute).split(sep).join('/')
      if (entry.isSymbolicLink()) {
        const target = readlinkSync(absolute)
        if (isAbsolute(target)) throw new Error(`absolute symlink is forbidden: ${relativePath} -> ${target}`)
        const resolved = realpathSync(absolute)
        assertInside(canonicalRoot, resolved, `symlink ${relativePath}`)
        rows.push({ relative: relativePath, target })
      } else if (entry.isDirectory()) {
        visit(absolute)
      } else if (!entry.isFile()) {
        throw new Error(`unsupported filesystem entry: ${relativePath}`)
      }
    }
  }
  visit(canonicalRoot)
  return rows
}

export function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function sha256File(path) {
  return sha256Bytes(readFileSync(path))
}

const MACH_O_MAGICS = new Set([
  'feedface',
  'cefaedfe',
  'feedfacf',
  'cffaedfe',
  'cafebabe',
  'bebafeca',
  'cafebabf',
  'bfbafeca',
])

export function isNativeCodeCandidate(relativePath, mode) {
  return (mode & 0o111) !== 0 || /\.(?:dll|dylib|exe|node|so)$/iu.test(relativePath)
}

/** Read only the executable magic. The packaging inventory shares this one classifier so
 * pruning, architecture validation, and the signing plan cannot silently disagree. */
export function nativeBinaryKind(path) {
  const bytes = Buffer.alloc(4)
  const descriptor = openSync(path, 'r')
  let length
  try {
    length = readSync(descriptor, bytes, 0, bytes.length, 0)
  } finally {
    closeSync(descriptor)
  }
  if (length >= 4 && MACH_O_MAGICS.has(bytes.toString('hex'))) return 'mach-o'
  if (length >= 4 && bytes.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return 'elf'
  if (length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return 'pe'
  return undefined
}

export async function fileContains(path, needle) {
  const bytes = Buffer.from(needle, 'utf8')
  if (bytes.length === 0) return false
  const stream = createReadStream(path, { highWaterMark: 1024 * 1024 })
  let carry = Buffer.alloc(0)
  for await (const chunk of stream) {
    const combined = carry.length === 0 ? chunk : Buffer.concat([carry, chunk])
    if (combined.indexOf(bytes) !== -1) return true
    carry = combined.subarray(Math.max(0, combined.length - bytes.length + 1))
  }
  return false
}

// One home for the packaging build roots (ADR-0292, ADR-0364 D3/D5): a checkout inside an
// iCloud-managed scope must be able to build outside the sync domain via the same env overrides
// the shell layer documents, while every packaging root and output path is mechanically barred
// from targeting, descending into, or enclosing /Applications (including through symlinks).
export function resolveEffectivePath(target, depth = 0) {
  if (depth > 16) throw new Error(`symlink loop while resolving path: ${target}`)
  const candidate = resolve(target)
  let current = candidate
  const tail = []
  while (true) {
    let stat = null
    try {
      stat = lstatSync(current)
    } catch {
      stat = null
    }
    if (stat !== null) {
      if (stat.isSymbolicLink()) {
        const linkTarget = resolve(dirname(current), readlinkSync(current))
        return resolveEffectivePath(join(linkTarget, ...tail), depth + 1)
      }
      if (existsSync(current)) {
        return resolve(realpathSync(current), ...tail)
      }
    }
    const parent = dirname(current)
    if (parent === current) return candidate
    tail.unshift(basename(current))
    current = parent
  }
}

function forbiddenApplicationsRoots() {
  const roots = ['/Applications', '/System/Applications']
  const home = homedir()
  if (typeof home === 'string' && home.trim() !== '') {
    roots.push(join(home, 'Applications'))
  }
  return roots.map(root => resolveEffectivePath(root))
}

export function assertNotApplicationsPath(target, label = 'output path') {
  const effective = resolveEffectivePath(target)
  for (const forbidden of forbiddenApplicationsRoots()) {
    const toTarget = relative(forbidden, effective)
    const isInsideForbidden = toTarget === '' || (toTarget !== '..' && !toTarget.startsWith(`..${sep}`) && !isAbsolute(toTarget))
    const toForbidden = relative(effective, forbidden)
    const isAncestorOfForbidden = toForbidden === '' || (toForbidden !== '..' && !toForbidden.startsWith(`..${sep}`) && !isAbsolute(toForbidden))
    if (isInsideForbidden || isAncestorOfForbidden) {
      throw new Error(`${label} must not target or overlap /Applications: ${target}`)
    }
  }
  return effective
}

export function ownedPackagingRoots(packagingRoot, env = process.env) {
  const roots = [
    env.PACKAGING_STAGING_ROOT ?? join(packagingRoot, 'staging'),
    env.PACKAGING_RELEASE_ROOT ?? join(packagingRoot, 'release'),
  ]
  // An explicit, opt-in extra root for callers that must build outside the repository tree (a
  // filesystem indexer writes into freshly created directories there). Never implicit: the guard
  // still rejects any path a caller did not name here.
  if (env.PACKAGING_EXTRA_OUTPUT_ROOT !== undefined && env.PACKAGING_EXTRA_OUTPUT_ROOT !== '') {
    roots.push(env.PACKAGING_EXTRA_OUTPUT_ROOT)
  }
  return roots.map(root => assertNotApplicationsPath(root, 'owned packaging root'))
}

export function safeOutputPath(output, allowedRoots) {
  const effectiveCandidate = assertNotApplicationsPath(output, 'output path')
  for (const item of allowedRoots) {
    const effectiveRoot = assertNotApplicationsPath(item, 'owned packaging root')
    const distance = relative(effectiveRoot, effectiveCandidate)
    if (distance !== '' && distance !== '..' && !distance.startsWith(`..${sep}`) && !isAbsolute(distance)) {
      return effectiveCandidate
    }
  }
  throw new Error(`output must be a strict descendant of an owned packaging root: ${output}`)
}

// 签名模式派生事实的唯一出口：receipt schema、timestamp 语义、证书策略都由 mode 决定，
// 各脚本不得各自硬编码，避免 mode 化时多处漂移。
export function signingReceiptSchemaFor(mode) {
  if (mode === 'local-self-signed') return 'sage.local-signing-receipt.v2'
  if (mode === 'developer-id') return 'sage.developer-id-signing-receipt.v1'
  throw new Error(`unsupported signing mode: ${mode}`)
}

export function signingTimestampFor(mode) {
  if (mode === 'local-self-signed') return 'none'
  if (mode === 'developer-id') return 'secure'
  throw new Error(`unsupported signing mode: ${mode}`)
}
