#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash, X509Certificate } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import { DMG_VOLUME_ROOT_ENTRIES, DMG_VOLUME_ROOT_ENTRIES_V2, DMG_WINDOW_GUIDE_FILE, DMG_WINDOW_LAYOUT_V2, LEGACY_DMG_VOLUME_ROOT_ENTRIES, inspectDmgWindowLayout } from './dmg-window-layout.mjs'
import { assertNotarizationReceipt } from './notarization-evidence.mjs'
import {
  assertRegularFile,
  loadConfig,
  packagingRoot,
  ownedPackagingRoots,
  resolveEffectivePath,
  safeOutputPath,
  sha256File,
  signingTimestampFor,
  walkTree,
} from './lib.mjs'

const repoRoot = realpathSync(join(packagingRoot, '..'))
const [stagingRoot, releaseRoot] = ownedPackagingRoots(packagingRoot)
const liveCheck = join(repoRoot, 'apps', 'sage-shell', 'test', 'support', 'desktop-live-check.mjs')
const DEFAULT_TIMEOUT_MS = 90_000
let activeLaunch
let interruptedSignal

function usage() {
  return 'usage: node packaging-sage/scripts/accept-dmg.mjs --dmg <release.dmg> --evidence <new staging directory> [--timeout-ms <milliseconds>] [--expect-source-commit <40-char-commit>]'
}

export function parseArgs(argv) {
  const options = { timeoutMs: DEFAULT_TIMEOUT_MS }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--dmg' || argument === '--evidence' || argument === '--timeout-ms' || argument === '--expect-source-commit') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`${argument} requires a value`)
      if (argument === '--dmg') options.dmg = value
      else if (argument === '--evidence') options.evidence = value
      else if (argument === '--expect-source-commit') {
        assert.match(value, /^[a-f0-9]{40}$/u, '--expect-source-commit must be 40 lowercase hex characters')
        options.expectSourceCommit = value
      } else {
        const timeoutMs = Number(value)
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 300_000) {
          throw new Error('--timeout-ms must be an integer from 10000 through 300000')
        }
        options.timeoutMs = timeoutMs
      }
      index += 1
      continue
    }
    if (argument === '-h' || argument === '--help') return { help: true }
    throw new Error(`unknown argument: ${argument}`)
  }
  if (options.dmg === undefined || options.evidence === undefined) throw new Error(usage())
  return options
}

export function readInstalledSourceCommit(installedApp, expectedCommit = execFileSync(
  'git', ['-C', repoRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' },
).trim()) {
  assert.match(expectedCommit, /^[a-f0-9]{40}$/u, 'expected source commit must be 40 lowercase hex characters')
  const metadata = readJson(join(installedApp, 'Contents', 'Resources', 'sage-build.json'))
  const sourceCommit = metadata?.source?.commit
  assert.match(sourceCommit ?? '', /^[a-f0-9]{40}$/u, 'installed source.commit must be 40 lowercase hex characters')
  assert.equal(sourceCommit, expectedCommit, 'source.commit must match the expected source commit')
  return sourceCommit
}

function assertFuturePathInside(root, candidate, label) {
  const resolvedRoot = realpathSync(root)
  const resolvedCandidate = resolveEffectivePath(candidate)
  const distance = relative(resolvedRoot, resolvedCandidate)
  if (distance === '' || distance === '..' || distance.startsWith(`..${sep}`) || isAbsolute(distance)) {
    throw new Error(`${label} must be a strict descendant of ${resolvedRoot}`)
  }
  let ancestor = dirname(resolvedCandidate)
  while (!existsSync(ancestor)) ancestor = dirname(ancestor)
  const entry = lstatSync(ancestor)
  if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error(`${label} has an unsafe existing ancestor`)
  const physicalDistance = relative(resolvedRoot, realpathSync(ancestor))
  if (physicalDistance === '..' || physicalDistance.startsWith(`..${sep}`) || isAbsolute(physicalDistance)) {
    throw new Error(`${label} escapes its owned root through an existing ancestor`)
  }
  return resolvedCandidate
}

export function parseAttachResult(value, expectedMountpoint) {
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), 'hdiutil attach plist must be an object')
  const entities = value['system-entities']
  assert.ok(Array.isArray(entities), 'hdiutil attach plist must contain system-entities')
  const expected = resolve(expectedMountpoint)
  const mounted = entities.filter(entity => entity !== null
    && typeof entity === 'object'
    && typeof entity['mount-point'] === 'string')
  assert.equal(mounted.length, 1, 'DMG must produce exactly one mounted filesystem')
  assert.equal(resolve(mounted[0]['mount-point']), expected, 'DMG mounted at an unexpected path')
  assert.match(mounted[0]['dev-entry'], /^\/dev\/disk[0-9]+(?:s[0-9]+)?$/u, 'mounted device must be an exact disk device')
  return { device: mounted[0]['dev-entry'], mountpoint: expected }
}

export function devicesForImage(value, imagePath) {
  if (value === null || typeof value !== 'object' || !Array.isArray(value.images)) return []
  const expected = resolve(imagePath)
  return value.images.flatMap(image => {
    if (image === null || typeof image !== 'object' || typeof image['image-path'] !== 'string') return []
    if (resolve(image['image-path']) !== expected || !Array.isArray(image['system-entities'])) return []
    return image['system-entities'].flatMap(entity => entity !== null
      && typeof entity === 'object'
      && typeof entity['dev-entry'] === 'string'
      && /^\/dev\/disk[0-9]+(?:s[0-9]+)?$/u.test(entity['dev-entry'])
      ? [entity['dev-entry']]
      : [])
  })
}

function exactKeys(value, expected) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort())
}

export function assertDmgReceipt(value, config, artifact) {
  assert.ok(exactKeys(value, [
    'schemaVersion', 'phase', 'product', 'bundleId', 'version', 'build',
    'architecture', 'distribution', 'artifact', 'app', 'signing', 'volume',
  ]), 'DMG receipt keys')
  // v3 (B5) adds the first-open guide file; v2 (ADR-0492) carries the Finder window layout;
  // v1 is the two-entry volume every image had before it. Older shapes stay acceptable so an
  // already-built image can still be accepted without a rebuild.
  const layoutShape = value.schemaVersion === 'sage.dmg-receipt.v3' ? 'guide'
    : value.schemaVersion === 'sage.dmg-receipt.v2' ? 'layout' : null
  assert.ok(layoutShape !== null || value.schemaVersion === 'sage.dmg-receipt.v1', 'DMG receipt schemaVersion')
  assert.equal(value.phase, 'dmg', 'DMG receipt phase')
  assert.equal(value.product, config.productName, 'DMG receipt product')
  assert.equal(value.bundleId, config.bundleId, 'DMG receipt bundleId')
  assert.equal(value.version, config.version, 'DMG receipt version')
  assert.equal(value.build, config.build, 'DMG receipt build')
  assert.equal(value.architecture, config.arch, 'DMG receipt architecture')
  assert.equal(value.distribution, config.distribution, 'DMG receipt distribution')
  assert.ok(exactKeys(value.artifact, ['type', 'name', 'bytes', 'sha256']), 'DMG receipt artifact keys')
  assert.equal(value.artifact.type, 'file', 'DMG receipt artifact type')
  assert.equal(value.artifact.name, artifact.name, 'DMG receipt artifact name')
  assert.equal(value.artifact.bytes, artifact.bytes, 'DMG receipt artifact bytes')
  assert.equal(value.artifact.sha256, artifact.sha256, 'DMG receipt artifact sha256')
  assert.ok(exactKeys(value.app, ['name', 'treeSha256']), 'DMG receipt app keys')
  assert.equal(value.app.name, 'Sage.app', 'DMG receipt app name')
  assert.match(value.app.treeSha256, /^[a-f0-9]{64}$/u, 'DMG receipt app tree digest')
  assert.ok(exactKeys(value.signing, [
    'mode', 'identityCommonName', 'certificateSha256', 'certificateSha1', 'timestamp',
    'hardenedRuntime', 'appSandbox', 'notarized',
  ]), 'DMG receipt signing keys')
  assert.equal(value.signing.mode, config.signing.mode, 'DMG receipt signing mode')
  assert.equal(value.signing.identityCommonName, config.signing.identityCommonName, 'DMG receipt signing identity')
  assert.match(value.signing.certificateSha256, /^[a-f0-9]{64}$/u, 'DMG receipt signing certificate SHA-256')
  assert.match(value.signing.certificateSha1, /^[a-f0-9]{40}$/u, 'DMG receipt signing certificate SHA-1')
  assert.equal(value.signing.timestamp, signingTimestampFor(config.signing.mode), 'DMG receipt signing timestamp')
  assert.equal(value.signing.hardenedRuntime, config.signing.hardenedRuntime, 'DMG receipt hardened runtime')
  assert.equal(value.signing.appSandbox, config.signing.appSandbox, 'DMG receipt app sandbox')
  assert.equal(value.signing.notarized, config.signing.notarized, 'DMG receipt notarization')
  assert.ok(exactKeys(value.volume, ['format', 'name', 'readOnly', 'entries', 'treeSha256']), 'DMG receipt volume keys')
  assert.equal(value.volume.format, config.dmg.format, 'DMG receipt volume format')
  assert.equal(value.volume.name, config.dmg.volumeName, 'DMG receipt volume name')
  assert.equal(value.volume.readOnly, true, 'DMG receipt volume must be read-only')
  assert.ok(Array.isArray(value.volume.entries), 'DMG receipt volume entries')
  assert.equal(value.volume.entries.length, layoutShape === 'guide' ? 5 : layoutShape === 'layout' ? 4 : 2, 'DMG receipt volume entry count')
  if (layoutShape !== null) {
    const [store, background, guide] = value.volume.entries
    assert.ok(exactKeys(store, ['path', 'type', 'mode', 'bytes', 'sha256']), 'DMG receipt .DS_Store entry keys')
    assert.equal(store.path, '.DS_Store')
    assert.equal(store.type, 'file')
    assert.match(store.mode, /^[0-7]{3}$/u)
    assert.ok(Number.isSafeInteger(store.bytes) && store.bytes > 0, 'DMG receipt .DS_Store size')
    assert.match(store.sha256, /^[a-f0-9]{64}$/u)
    assert.ok(exactKeys(background, ['path', 'type', 'mode', 'treeSha256']), 'DMG receipt .background entry keys')
    assert.equal(background.path, '.background')
    assert.equal(background.type, 'directory')
    assert.match(background.mode, /^[0-7]{3}$/u)
    assert.match(background.treeSha256, /^[a-f0-9]{64}$/u)
    if (layoutShape === 'guide') {
      assert.ok(exactKeys(guide, ['path', 'type', 'mode', 'bytes', 'sha256']), 'DMG receipt guide entry keys')
      assert.equal(guide.path, DMG_WINDOW_GUIDE_FILE)
      assert.equal(guide.type, 'file')
      assert.match(guide.mode, /^[0-7]{3}$/u)
      assert.ok(Number.isSafeInteger(guide.bytes) && guide.bytes > 0, 'DMG receipt guide size')
      assert.match(guide.sha256, /^[a-f0-9]{64}$/u)
    }
  }
  const [applications, app] = value.volume.entries.slice(-2)
  assert.ok(exactKeys(applications, ['path', 'type', 'mode', 'target']), 'DMG receipt Applications entry keys')
  assert.equal(applications.path, 'Applications')
  assert.equal(applications.type, 'symlink')
  assert.match(applications.mode, /^[0-7]{3}$/u)
  assert.equal(applications.target, '/Applications')
  assert.ok(exactKeys(app, ['path', 'type', 'mode', 'treeSha256']), 'DMG receipt Sage.app entry keys')
  assert.equal(app.path, 'Sage.app')
  assert.equal(app.type, 'directory')
  assert.match(app.mode, /^[0-7]{3}$/u)
  assert.match(app.treeSha256, /^[a-f0-9]{64}$/u)
  assert.equal(app.treeSha256, value.app.treeSha256, 'DMG receipt app and volume tree digests')
  assert.equal(value.volume.treeSha256, createHash('sha256').update(JSON.stringify(value.volume.entries)).digest('hex'), 'DMG receipt volume tree digest')
  return value
}

export function parseProcessRows(output, pgid) {
  return output.split('\n').flatMap(line => {
    // Four columns: pid, pgid, stat, command. `stat` is the kernel's own process state, and its
    // first character is the one that matters here: 'Z' = zombie.
    //
    // Reading the state is the fix. The first version matched the *rendered command* for
    // '<defunct>', and macOS renders an exited-but-unreaped process as either `<defunct>` OR
    // `(Sage)` depending on how much of the argv it kept — so a zombie that printed as `(Sage)`
    // read as a live orphan and failed an otherwise complete acceptance run (measured
    // 2026-10-24, the second such failure in one afternoon). Command text is a rendering detail;
    // the state character is a fact.
    const match = /^\s*([0-9]+)\s+([0-9]+)\s+(\S+)\s*(.*)$/u.exec(line)
    if (match === null || Number(match[2]) !== pgid) return []
    const state = match[3]
    return [{
      pid: Number(match[1]),
      pgid: Number(match[2]),
      command: match[4].trim(),
      state,
      // A zombie has already exited and is only waiting to be reaped. It holds no port, runs no
      // code, and cannot be signalled — so it is not an orphan. The row is still kept: the
      // evidence should show it was there.
      defunct: state.startsWith('Z') || state.includes('E'),
    }]
  })
}

/** The rows that still represent a running process. Cleanup asserts on this, not on the raw
 *  list: a zombie left by the launcher's own reaping is not an orphan, and asserting on the raw
 *  rows failed an otherwise complete acceptance run on exactly that row (measured 2026-10-24). */
export function liveProcessRows(rows) {
  return rows.filter(row => row.defunct !== true)
}

export function waitForOwnedProcessGroup(pid, readProcessGroup, pause, attempts = 80) {
  let observed
  let lastError
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      observed = readProcessGroup(pid)
      if (observed === pid) return observed
    } catch (error) {
      lastError = error
    }
    pause()
  }
  const detail = observed === undefined
    ? lastError instanceof Error ? lastError.message : 'not observable'
    : `observed ${observed}`
  throw new Error(`packaged Sage PGID did not settle on its owned leader PID ${pid}: ${detail}`)
}

export function classifyLaunchLog(output, expectedProfileState) {
  assert.ok(expectedProfileState === 'installed' || expectedProfileState === 'existing', 'expected profile state')
  const profileStates = [...output.matchAll(/sage shell: bundled profile (installed|existing)/gu)].map(match => ({ state: match[1], index: match.index }))
  const expected = profileStates.filter(row => row.state === expectedProfileState)
  const unexpected = profileStates.filter(row => row.state !== expectedProfileState)
  const hostIndexes = [...output.matchAll(/sage shell: host ready, dsh /gu)].map(match => match.index)
  assert.deepEqual(unexpected, [], `packaged launch logged an unexpected bundled profile state`)
  assert.ok(expected.length <= 1, `packaged launch logged bundled profile ${expectedProfileState} more than once`)
  assert.ok(hostIndexes.length <= 1, 'packaged launch logged Host ready more than once')
  if (expected.length === 0 && hostIndexes.length === 0) return { ready: false }
  assert.equal(expected.length, 1, 'Host ready appeared before the bundled profile state')
  if (hostIndexes.length === 0) return { ready: false }
  assert.ok(hostIndexes[0] > expected[0].index, 'Host ready must follow the bundled profile state')
  return { ready: true, profileMarker: `sage shell: bundled profile ${expectedProfileState}`, hostReady: true }
}

export function treeDigest(root) {
  const rows = walkTree(root).map(row => {
    if (row.kind === 'file') {
      return { path: row.relative, type: 'file', mode: row.mode.toString(8), bytes: row.size, sha256: sha256File(row.absolute) }
    }
    if (row.kind === 'symlink') {
      return { path: row.relative, type: 'symlink', mode: row.mode.toString(8), target: row.target }
    }
    return { path: row.relative, type: 'directory', mode: row.mode.toString(8) }
  })
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}

function run(file, args, options = {}) {
  try {
    return execFileSync(file, args, { encoding: 'utf8', ...options })
  } catch (error) {
    const detail = error instanceof Error && 'stderr' in error && error.stderr !== undefined
      ? String(error.stderr).trim()
      : error instanceof Error ? error.message : String(error)
    throw new Error(`${basename(file)} ${args.join(' ')} failed${detail === '' ? '' : `: ${detail}`}`)
  }
}

// spctl writes its assessment to stderr, so the combined stream is the evidence.
function runCombined(file, args, options = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', ...options })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
    throw new Error(`${basename(file)} ${args.join(' ')} failed${detail === '' ? '' : `: ${detail}`}`)
  }
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`
}

function plistToJson(bytes) {
  return JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', '-'], { input: bytes }))
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function processRows(pgid) {
  return parseProcessRows(run('/bin/ps', ['-axo', 'pid=,pgid=,stat=,command=']), pgid)
}

function processGroupForPid(pid) {
  const value = run('/bin/ps', ['-o', 'pgid=', '-p', String(pid)]).trim()
  if (!/^[0-9]+$/u.test(value)) throw new Error(`cannot determine process group for PID ${pid}`)
  return Number(value)
}

export function buildLaunchEnvironment(source, sageRoot) {
  const environment = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', SAGE_ROOT: sageRoot }
  for (const key of ['HOME', 'TMPDIR', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', '__CF_USER_TEXT_ENCODING']) {
    if (typeof source[key] === 'string' && source[key] !== '') environment[key] = source[key]
  }
  return environment
}

/** Three-state process-group probes. `ESRCH` means gone; a successful call means alive;
 *  **`EPERM` means we are not allowed to ask** — the group was already reaped (and possibly
 *  reused) or the sandbox refused the call. That is neither "alive" nor "gone".
 *
 *  Both helpers used to rethrow `EPERM`, which escaped the cleanup path and turned a run whose
 *  acceptance work had already completed into a failure (measured 2026-10-24, twice: once here
 *  and once in `packaged-first-run-probe.mjs`). "Could not determine" must be its own answer,
 *  never silently folded into either boolean. */
function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0)
    return 'alive'
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ESRCH') return 'gone'
    return 'unknown'
  }
}

/** Returns 'sent' | 'gone' | 'unknown'. Callers wait only on 'alive'; 'unknown' is recorded. */
function signalGroup(pgid, signal) {
  try {
    process.kill(-pgid, signal)
    return 'sent'
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ESRCH') return 'gone'
    return 'unknown'
  }
}

async function waitFor(predicate, timeoutMs, label, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await predicate()
    if (value) return value
    await new Promise(resolvePromise => setTimeout(resolvePromise, intervalMs))
  }
  throw new Error(`${label} timed out`)
}

async function allocatePort() {
  const server = createServer()
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolvePromise)
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object', 'ephemeral port allocation failed')
  await new Promise((resolvePromise, reject) => server.close(error => error === undefined ? resolvePromise() : reject(error)))
  return address.port
}

async function cdpPages(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) })
  if (!response.ok) throw new Error(`CDP returned ${response.status}`)
  return response.json()
}

async function assertPortClosed(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) })
  } catch {
    return
  }
  throw new Error(`owned CDP port ${port} remained open after process-group cleanup`)
}

async function startPackagedApp(app, sageRoot, phaseRoot, port) {
  mkdirSync(phaseRoot, { recursive: true, mode: 0o700 })
  const stdoutPath = join(phaseRoot, 'stdout.log')
  const stderrPath = join(phaseRoot, 'stderr.log')
  const stdout = openSync(stdoutPath, 'wx', 0o600)
  const stderr = openSync(stderrPath, 'wx', 0o600)
  const executable = join(app, 'Contents', 'MacOS', 'Sage')
  assertRegularFile(executable, 'packaged Sage executable')
  const env = buildLaunchEnvironment(process.env, sageRoot)
  let child
  try {
    child = spawn(executable, [`--remote-debugging-port=${port}`], {
      cwd: dirname(executable),
      detached: true,
      env,
      stdio: ['ignore', stdout, stderr],
    })
  } finally {
    closeSync(stdout)
    closeSync(stderr)
  }
  const launch = {
    child,
    pgid: child.pid,
    groupVerified: false,
    port,
    stdoutPath,
    stderrPath,
    spawnError: undefined,
  }
  launch.closed = new Promise(resolvePromise => {
    child.once('close', (code, signal) => resolvePromise({ code, signal }))
  })
  child.once('error', error => { launch.spawnError = error })
  activeLaunch = launch
  try {
    assert.ok(Number.isSafeInteger(child.pid), 'packaged Sage did not receive a PID')
    const sleeper = new Int32Array(new SharedArrayBuffer(4))
    waitForOwnedProcessGroup(child.pid, processGroupForPid, () => { Atomics.wait(sleeper, 0, 0, 25) })
    launch.groupVerified = true
    return launch
  } catch (error) {
    let cleanupError
    try {
      await cleanupLaunch(launch)
    } catch (observed) {
      cleanupError = observed
    }
    activeLaunch = undefined
    if (cleanupError !== undefined) throw new AggregateError([error, cleanupError], 'packaged Sage ownership verification and cleanup both failed')
    throw error
  }
}

async function waitForPackagedReady(launch, expectedProfileState, timeoutMs) {
  return waitFor(async () => {
    if (launch.spawnError !== undefined) throw launch.spawnError
    // Only 'gone' proves the packaged app exited. 'unknown' (EPERM) says nothing about it, and
    // treating it as death would report "exited before readiness" for a healthy run.
    if (groupAlive(launch.pgid) === 'gone') {
      const stderr = existsSync(launch.stderrPath) ? readFileSync(launch.stderrPath, 'utf8').trim() : ''
      throw new Error(`packaged Sage exited before readiness${stderr === '' ? '' : `: ${stderr}`}`)
    }
    const stdout = readFileSync(launch.stdoutPath, 'utf8')
    const log = classifyLaunchLog(stdout, expectedProfileState)
    if (!log.ready) return false
    let pages
    try {
      pages = await cdpPages(launch.port)
    } catch {
      return false
    }
    const products = pages.filter(page => page.type === 'page' && !page.url.startsWith('devtools:'))
    if (products.length !== 1 || products[0].url !== 'dsh-app://app/index.html') return false
    return { profileMarker: log.profileMarker, hostReady: true, productUrl: products[0].url }
  }, timeoutMs, `${expectedProfileState} packaged Sage readiness`, 200)
}

async function cleanupLaunch(launch) {
  if (launch.cleanupPromise !== undefined) return launch.cleanupPromise
  launch.cleanupPromise = (async () => {
    if (!launch.groupVerified) {
      const termSent = launch.child.kill('SIGTERM')
      let closed = await Promise.race([
        launch.closed,
        new Promise(resolvePromise => setTimeout(() => resolvePromise(null), 2_000)),
      ])
      if (closed === null) {
        launch.child.kill('SIGKILL')
        closed = await Promise.race([
          launch.closed,
          new Promise(resolvePromise => setTimeout(() => resolvePromise(null), 2_000)),
        ])
      }
      assert.notEqual(closed, null, `unverified process leader ${launch.pgid} did not close`)
      await assertPortClosed(launch.port)
      return { pgid: launch.pgid, groupVerified: false, termSent, before: [], after: [], leaderClose: closed, cdpPortClosed: true }
    }
    const before = processRows(launch.pgid)
    // Wait only while the group is positively alive. 'unknown' (EPERM) is not a reason to wait
    // or to escalate: the group is beyond our reach either way, and escalating on it used to
    // throw out of this cleanup path and fail an otherwise complete acceptance run.
    const termSent = signalGroup(launch.pgid, 'SIGTERM') === 'sent'
    if (termSent) {
      try {
        await waitFor(() => groupAlive(launch.pgid) !== 'alive', 10_000, `SIGTERM cleanup for PGID ${launch.pgid}`)
      } catch {
        if (groupAlive(launch.pgid) === 'alive') signalGroup(launch.pgid, 'SIGKILL')
        await waitFor(() => groupAlive(launch.pgid) !== 'alive', 5_000, `SIGKILL cleanup for PGID ${launch.pgid}`)
      }
    }
    const after = processRows(launch.pgid)
    // Assert on the live rows. A `<defunct>` row is a zombie the launcher has not reaped yet —
    // already exited, holding no port, impossible to signal. Counting it as an orphan failed a
    // complete acceptance run (measured 2026-10-24). `after` keeps the raw rows in the evidence
    // so the zombie is still visible; `afterLive` is what the claim is about.
    assert.deepEqual(liveProcessRows(after), [], `owned process group ${launch.pgid} is not empty`)
    const closed = await Promise.race([
      launch.closed,
      new Promise(resolvePromise => setTimeout(() => resolvePromise(null), 2_000)),
    ])
    assert.notEqual(closed, null, `owned process leader ${launch.pgid} did not close`)
    await assertPortClosed(launch.port)
    return { pgid: launch.pgid, groupVerified: true, termSent, before, after, leaderClose: closed, cdpPortClosed: true }
  })()
  return launch.cleanupPromise
}

function hdiutilInfo() {
  return plistToJson(execFileSync('/usr/bin/hdiutil', ['info', '-plist']))
}

// 卷先被系统卸载、设备仍附着时，hdiutil 对分区设备 detach 报
// `Inappropriate ioctl for device`，只有整盘 detach 能释放设备（2026-12-04 DMG 验收实测）。
export function detachTargets(device) {
  const family = /^\/dev\/disk[0-9]+/u.exec(device)?.[0]
  return [...new Set([device, family].filter(Boolean))]
}

function detachOwnedDevice(device) {
  let lastError
  for (const target of detachTargets(device)) {
    for (const args of [['detach', target], ['detach', target, '-force']]) {
      try {
        run('/usr/bin/hdiutil', args)
        return
      } catch (error) {
        lastError = error
      }
    }
  }
  throw lastError
}

function detachImageIfMounted(image) {
  const devices = [...new Set(devicesForImage(hdiutilInfo(), image))]
  const families = [...new Set(devices.map(device => /^\/dev\/disk[0-9]+/u.exec(device)?.[0]).filter(Boolean))]
  if (families.length === 0) return
  assert.equal(families.length, 1, 'DMG attachment ownership became ambiguous; no device was detached')
  detachOwnedDevice(families[0])
}

function profileFingerprint(sageRoot) {
  const pointerPath = join(sageRoot, 'profile-current.json')
  assertRegularFile(pointerPath, 'active profile pointer')
  const pointer = readJson(pointerPath)
  assert.equal(pointer.schemaVersion, 1, 'active profile pointer schemaVersion')
  assert.match(pointer.generation, /^[a-z0-9][a-z0-9-]{0,63}$/u, 'active profile generation')
  assert.match(pointer.manifestSha256, /^[a-f0-9]{64}$/u, 'active profile manifest digest')
  assert.equal(new Date(pointer.activatedAt).toISOString(), pointer.activatedAt, 'active profile activation time')
  const manifestPath = join(sageRoot, 'harness', 'profiles', '.sage-generations', pointer.generation, 'profile-manifest.json')
  assertRegularFile(manifestPath, 'active profile manifest')
  assert.equal(sha256File(manifestPath), pointer.manifestSha256, 'active profile pointer must seal its manifest')
  return {
    generation: pointer.generation,
    manifestSha256: pointer.manifestSha256,
    activatedAt: pointer.activatedAt,
    pointerSha256: sha256File(pointerPath),
  }
}

function preferencesFingerprint(sageRoot) {
  const preferences = join(sageRoot, 'preferences', 'display.prefs')
  assertRegularFile(preferences, 'persisted device preferences')
  return { path: relative(sageRoot, preferences), sha256: sha256File(preferences) }
}

function runLiveCheck(phase, phaseRoot, port, expectedPath) {
  const args = [liveCheck, phaseRoot, String(port), '--phase', phase]
  if (expectedPath !== undefined) args.push('--expected', expectedPath)
  const stdout = run(process.execPath, args)
  writeFileSync(join(phaseRoot, 'desktop-live-stdout.json'), stdout, { mode: 0o600 })
  const resultPath = join(phaseRoot, 'desktop-live-result.json')
  const result = readJson(resultPath)
  assert.equal(result.passed, true, `${phase} desktop live check did not pass`)
  assert.equal(result.phase, phase, `${phase} desktop live check reported a different phase`)
  return { result, resultPath }
}

/** The live check writes screenshots into its phase root; the acceptance result lives one level
 *  up. Prefix the VA screenshot paths so every reading in the summary resolves from the evidence
 *  directory, including the first-save before/after pair. */
function prefixVisualScreenshots(visual, prefix) {
  if (visual === null || typeof visual !== 'object') return visual
  if (visual.beforeSave !== undefined || visual.afterSave !== undefined) {
    return {
      ...visual,
      ...(visual.beforeSave === undefined ? {} : { beforeSave: prefixVisualScreenshots(visual.beforeSave, prefix) }),
      ...(visual.afterSave === undefined ? {} : { afterSave: prefixVisualScreenshots(visual.afterSave, prefix) }),
    }
  }
  if (!Array.isArray(visual.screenshots)) return visual
  return {
    ...visual,
    screenshots: visual.screenshots.map(shot => ({ ...shot, file: `${prefix}/${shot.file}` })),
  }
}

let cdpCommandId = 0
function cdpCommand(socket, method, params = {}, timeoutMs = 15_000) {
  const id = (cdpCommandId += 1)
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP ${method} timed out`)), timeoutMs)
    const handler = event => {
      let message
      try {
        message = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (message.id !== id) return
      clearTimeout(timer)
      socket.removeEventListener('message', handler)
      if (message.error !== undefined) reject(new Error(`CDP ${method} failed: ${message.error.message}`))
      else resolvePromise(message.result)
    }
    socket.addEventListener('message', handler)
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function cdpOpen(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl)
  await new Promise((resolvePromise, reject) => {
    socket.addEventListener('open', resolvePromise, { once: true })
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket failed to open')), { once: true })
  })
  return socket
}

function appProcessRows(app) {
  return run('/bin/ps', ['-axo', 'pid=,command='])
    .split('\n')
    .filter(line => line.includes(app))
}

function appProcessPids(app) {
  return appProcessRows(app)
    .map(line => Number(line.trim().split(/\s+/u)[0]))
    .filter(pid => Number.isSafeInteger(pid) && pid > 0)
}

function debugPortPids(port) {
  try {
    return run('/usr/bin/pgrep', ['-f', `remote-debugging-port=${String(port)}`])
      .split('\n')
      .map(value => value.trim())
      .filter(value => /^[0-9]+$/u.test(value))
      .map(Number)
  } catch {
    return []
  }
}

/** D5 (ADR-0539): for a notarized batch, prove the LaunchServices path — `open` performs the
 *  same Gatekeeper assessment a double-click does, so a rejected artifact never reaches CDP.
 *  The launch is not our child: it inherits the real user GUI session (the clean-user-state
 *  check itself) and cleanup signals the main pid found through its unique debug port. */
async function acceptGatekeeperLaunch(app, sageRoot, options) {
  const phaseRoot = join(options.evidence, 'gatekeeper')
  mkdirSync(phaseRoot, { recursive: true, mode: 0o700 })
  const port = await allocatePort()
  const stdoutPath = join(phaseRoot, 'stdout.log')
  const stderrPath = join(phaseRoot, 'stderr.log')
  // `open` propagates the caller's environment to the launched app, so a polluted parent env
  // (e.g. ELECTRON_RUN_AS_NODE=1 from a hosting terminal) makes the GUI binary boot as Node and
  // reject --remote-debugging-port as a "bad option". Scrub the Electron/Node levers; the
  // direct-exec launches above already run under a restricted {PATH, SAGE_ROOT} env.
  run('/usr/bin/env', [
    '-u', 'ELECTRON_RUN_AS_NODE',
    '-u', 'NODE_OPTIONS',
    '/usr/bin/open',
    '-n',
    '--env', `SAGE_ROOT=${sageRoot}`,
    '--stdout', stdoutPath,
    '--stderr', stderrPath,
    app,
    '--args', `--remote-debugging-port=${String(port)}`,
  ])
  let productPage
  const ready = await waitFor(async () => {
    try {
      const pages = await cdpPages(port)
      const products = pages.filter(page => page.type === 'page' && !page.url.startsWith('devtools:'))
      if (products.length !== 1 || products[0].url !== 'dsh-app://app/index.html') return false
      productPage = products[0]
      return { cdpPort: port, productUrl: products[0].url }
    } catch {
      return false
    }
  }, options.timeoutMs, 'gatekeeper LaunchServices readiness', 250)
  const screenshot = 'gatekeeper/first-launch.png'
  const socket = await cdpOpen(productPage.webSocketDebuggerUrl)
  try {
    await cdpCommand(socket, 'Page.enable')
    const shot = await cdpCommand(socket, 'Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(options.evidence, screenshot), Buffer.from(shot.data, 'base64'), { mode: 0o600 })
  } finally {
    socket.close()
  }
  const gone = async () => {
    const portClosed = await assertPortClosed(port).then(() => true, () => false)
    return portClosed && appProcessRows(app).length === 0
  }
  const pids = [...new Set([...debugPortPids(port), ...appProcessPids(app)])]
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // The process may already be gone; the wait below is the verdict.
    }
  }
  let sigkillSent = false
  try {
    await waitFor(gone, 15_000, 'gatekeeper launch cleanup', 250)
  } catch {
    for (const pid of [...new Set([...debugPortPids(port), ...appProcessPids(app)])]) {
      try {
        process.kill(pid, 'SIGKILL')
        sigkillSent = true
      } catch {
        // Already gone.
      }
    }
    await waitFor(gone, 5_000, 'gatekeeper process cleanup after SIGKILL', 250)
  }
  return {
    launchedVia: 'open',
    cdpPort: port,
    ready,
    screenshot,
    quit: { termSent: pids.length > 0, sigkillSent, processesGone: true, cdpPortClosed: true },
  }
}

function verifyDmgInput(path) {
  const config = loadConfig()
  const file = realpathSync(assertRegularFile(path, 'release DMG'))
  assert.equal(dirname(file), realpathSync(releaseRoot), 'acceptance consumes only the final packaging-sage release DMG')
  assert.equal(basename(file), config.dmg.fileName, 'release DMG filename')
  const manifestPath = `${file}.manifest.json`
  assertRegularFile(manifestPath, 'release DMG manifest')
  const manifest = readJson(manifestPath)
  const sha256 = sha256File(file)
  assertDmgReceipt(manifest, config, {
    name: config.dmg.fileName,
    bytes: lstatSync(file).size,
    sha256,
  })
  let notarization
  if (config.signing.notarized) {
    const notarizationPath = `${file}.notarization-receipt.json`
    assertRegularFile(notarizationPath, 'release DMG notarization receipt')
    notarization = readJson(notarizationPath)
    assertNotarizationReceipt(notarization, config, { targetKind: 'dmg', targetName: config.dmg.fileName })
    assert.equal(notarization.targetSha256, sha256, 'DMG notarization receipt must bind the stapled artifact bytes')
  }
  return { config, file, manifestPath, receipt: manifest, sha256, notarization }
}

function prepareEvidence(path) {
  mkdirSync(stagingRoot, { recursive: true, mode: 0o700 })
  const safe = safeOutputPath(path, [stagingRoot])
  assertFuturePathInside(stagingRoot, safe, 'evidence directory')
  if (existsSync(safe)) throw new Error(`evidence directory must not exist: ${safe}`)
  mkdirSync(safe, { recursive: true, mode: 0o700 })
  return safe
}

async function accept(options, result) {
  if (process.platform !== 'darwin') throw new Error('packaged Sage DMG acceptance requires Darwin')
  const dmg = verifyDmgInput(options.dmg)
  result.artifact = { dmg: relative(repoRoot, dmg.file), sha256: dmg.sha256, manifest: relative(repoRoot, dmg.manifestPath) }
  run('/usr/bin/hdiutil', ['verify', dmg.file])
  assert.deepEqual(devicesForImage(hdiutilInfo(), dmg.file), [], 'release DMG must not already be mounted before acceptance')

  const mountpoint = join(options.evidence, 'mount')
  mkdirSync(mountpoint, { mode: 0o700 })
  let mountedDevice
  try {
    let attachBytes
    try {
      attachBytes = execFileSync('/usr/bin/hdiutil', [
        'attach', dmg.file, '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mountpoint, '-plist',
      ])
    } catch (error) {
      detachImageIfMounted(dmg.file)
      throw error
    }
    const mounted = parseAttachResult(plistToJson(attachBytes), mountpoint)
    mountedDevice = mounted.device
    const disk = plistToJson(execFileSync('/usr/sbin/diskutil', ['info', '-plist', mounted.device]))
    assert.equal(disk.DeviceNode, mounted.device, 'mounted volume device')
    assert.equal(resolve(disk.MountPoint), resolve(mounted.mountpoint), 'mounted volume path')
    assert.equal(disk.VolumeName, dmg.config.dmg.volumeName, 'mounted volume name')
    assert.equal(disk.Writable, false, 'mounted volume must be read-only')
    const rootEntries = readdirSync(mounted.mountpoint).sort()
    const receiptShape = dmg.receipt.schemaVersion === 'sage.dmg-receipt.v3' ? 'guide'
      : dmg.receipt.schemaVersion === 'sage.dmg-receipt.v2' ? 'layout' : null
    assert.deepEqual(rootEntries, [...(receiptShape === 'guide' ? DMG_VOLUME_ROOT_ENTRIES : receiptShape === 'layout' ? DMG_VOLUME_ROOT_ENTRIES_V2 : LEGACY_DMG_VOLUME_ROOT_ENTRIES)], 'DMG root entries')
    const applications = join(mounted.mountpoint, 'Applications')
    assert.ok(lstatSync(applications).isSymbolicLink(), 'DMG Applications entry must be a symlink')
    assert.equal(readlinkSync(applications), '/Applications', 'DMG Applications symlink target')
    const mountedApp = join(mounted.mountpoint, 'Sage.app')
    const installedApp = join(options.evidence, 'installed', 'Sage.app')
    mkdirSync(dirname(installedApp), { recursive: true, mode: 0o700 })
    run('/usr/bin/ditto', [mountedApp, installedApp])
    const mountedTreeSha256 = treeDigest(mountedApp)
    const installedTreeSha256 = treeDigest(installedApp)
    assert.equal(installedTreeSha256, mountedTreeSha256, 'installed app tree digest must match mounted app')
    assert.equal(mountedTreeSha256, dmg.receipt.app.treeSha256, 'mounted app tree digest must match DMG receipt')
    assert.equal(installedTreeSha256, dmg.receipt.app.treeSha256, 'installed app tree digest must match DMG receipt')
    result.artifact.sourceCommit = readInstalledSourceCommit(installedApp, options.expectSourceCommit)
    const actualVolumeEntries = [
      ...(receiptShape === 'guide'
        ? inspectDmgWindowLayout(mounted.mountpoint, dmg.config.dmg.volumeName)
        : receiptShape === 'layout'
          ? inspectDmgWindowLayout(mounted.mountpoint, dmg.config.dmg.volumeName, { layout: DMG_WINDOW_LAYOUT_V2, guide: false })
          : []),
      {
        path: 'Applications',
        type: 'symlink',
        mode: (lstatSync(applications).mode & 0o777).toString(8),
        target: '/Applications',
      },
      {
        path: 'Sage.app',
        type: 'directory',
        mode: (lstatSync(mountedApp).mode & 0o777).toString(8),
        treeSha256: mountedTreeSha256,
      },
    ]
    assert.deepEqual(actualVolumeEntries, dmg.receipt.volume.entries, 'mounted volume entries must match DMG receipt')
    assert.equal(
      createHash('sha256').update(JSON.stringify(actualVolumeEntries)).digest('hex'),
      dmg.receipt.volume.treeSha256,
      'mounted volume tree digest must match DMG receipt',
    )
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', installedApp])
    const certificatePrefix = join(options.evidence, 'installed', 'embedded-certificate-')
    run('/usr/bin/codesign', ['--display', `--extract-certificates=${certificatePrefix}`, installedApp])
    const leafCertificatePath = `${certificatePrefix}0`
    assertRegularFile(leafCertificatePath, 'installed app embedded leaf certificate')
    const leafCertificate = new X509Certificate(readFileSync(leafCertificatePath))
    const certificateSha256 = leafCertificate.fingerprint256.replaceAll(':', '').toLowerCase()
    const certificateSha1 = leafCertificate.fingerprint.replaceAll(':', '').toLowerCase()
    assert.equal(certificateSha256, dmg.receipt.signing.certificateSha256, 'embedded certificate SHA-256 must match DMG receipt')
    assert.equal(certificateSha1, dmg.receipt.signing.certificateSha1, 'embedded certificate SHA-1 must match DMG receipt')
    assert.equal(leafCertificate.toLegacyObject().subject?.CN, dmg.receipt.signing.identityCommonName, 'embedded certificate identity must match DMG receipt')
    let notarizationEvidence
    if (dmg.config.signing.notarized) {
      run('/usr/bin/xcrun', ['stapler', 'validate', installedApp])
      run('/usr/bin/xcrun', ['stapler', 'validate', dmg.file])
      const spctl = runCombined('/usr/sbin/spctl', ['-a', '-vv', installedApp]).trim()
      assert.match(spctl, /accepted/u, 'spctl must accept the notarized app')
      assert.match(spctl, /Notarized Developer ID/u, 'spctl assessment source must be Notarized Developer ID')
      notarizationEvidence = {
        submissionId: dmg.notarization.submissionId,
        status: dmg.notarization.status,
        stapledTargets: ['app', 'dmg'],
        spctl,
      }
    }
    run(process.execPath, [join(packagingRoot, 'scripts', 'verify-bundle.mjs'), installedApp])
    run(process.execPath, [join(packagingRoot, 'scripts', 'assert-relocatable.mjs'), installedApp, '--forbid', repoRoot])
    const arches = run('/usr/bin/lipo', ['-archs', join(installedApp, 'Contents', 'MacOS', 'Sage')]).trim()
    assert.equal(arches, dmg.config.arch, 'installed Sage executable architecture')
    result.artifact = {
      ...result.artifact,
      mountedDevice,
      mountpoint: relative(options.evidence, mounted.mountpoint),
      rootEntries,
      installedApp: relative(options.evidence, installedApp),
      mountedTreeSha256,
      installedTreeSha256,
      volume: { name: disk.VolumeName, readOnly: disk.Writable === false, entries: actualVolumeEntries, treeSha256: dmg.receipt.volume.treeSha256 },
      signing: { certificateSha256, certificateSha1, identityCommonName: dmg.receipt.signing.identityCommonName },
      codesignVerified: true,
      bundleVerified: true,
      relocatable: true,
      architecture: arches,
      ...(notarizationEvidence === undefined ? {} : { notarization: notarizationEvidence }),
    }
    writeJson(join(options.evidence, 'mounted-artifact.json'), result.artifact)
  } finally {
    if (mountedDevice !== undefined) {
      detachOwnedDevice(mountedDevice)
      mountedDevice = undefined
    } else detachImageIfMounted(dmg.file)
  }
  result.artifact.dmgDetached = true
  if (interruptedSignal !== undefined) throw new Error(`acceptance interrupted by ${interruptedSignal}`)

  const installedApp = join(options.evidence, 'installed', 'Sage.app')
  const runtimeRoot = join(options.evidence, 'runtime')
  const sageRoot = join(runtimeRoot, 'sage-root')
  mkdirSync(runtimeRoot, { mode: 0o700 })
  assert.equal(existsSync(sageRoot), false, 'fresh SAGE_ROOT must not exist before first launch')
  result.root = { path: relative(options.evidence, sageRoot), freshBeforeFirstLaunch: true, sameRootUsedForRestart: true }

  const firstRoot = join(options.evidence, 'first-launch')
  const firstPort = await allocatePort()
  const firstLaunch = await startPackagedApp(installedApp, sageRoot, firstRoot, firstPort)
  activeLaunch = firstLaunch
  result.firstLaunch = { cdpPort: firstPort }
  let firstCleanup
  let firstFailure
  try {
    const ready = await waitForPackagedReady(firstLaunch, 'installed', options.timeoutMs)
    const live = runLiveCheck('first-save', firstRoot, firstPort)
    Object.assign(result.firstLaunch, { ready, desktopLiveResult: relative(options.evidence, live.resultPath) })
  } catch (error) {
    firstFailure = error
  } finally {
    try {
      firstCleanup = await cleanupLaunch(firstLaunch)
      result.firstLaunch.cleanup = firstCleanup
    } catch (cleanupError) {
      firstFailure = firstFailure === undefined ? cleanupError : new AggregateError([firstFailure, cleanupError], 'first launch and cleanup both failed')
    }
    activeLaunch = undefined
  }
  if (firstFailure !== undefined) throw firstFailure
  if (interruptedSignal !== undefined) throw new Error(`acceptance interrupted by ${interruptedSignal}`)
  const firstProfile = profileFingerprint(sageRoot)
  const firstPreferences = preferencesFingerprint(sageRoot)
  result.firstLaunch.profile = firstProfile
  result.firstLaunch.preferencesFile = firstPreferences

  const firstResultPath = join(firstRoot, 'desktop-live-result.json')
  const firstResult = readJson(firstResultPath)
  const saved = firstResult.reads?.authoritativeDevicePreferences
  assert.ok(saved !== null && typeof saved === 'object', 'first-save live result must contain authoritative device preferences')
  assert.ok(firstResult.reads?.visual !== undefined, 'first-save live result must contain the VA readings')
  result.firstLaunch.authoritativeDevicePreferences = saved
  result.firstLaunch.visual = prefixVisualScreenshots(firstResult.reads.visual, 'first-launch')
  result.firstLaunch.screenshots = [1440, 660, 320].map(width => `first-launch/desktop-settings-first-save-${width}-dark-compact.png`)

  const restartRoot = join(options.evidence, 'restart')
  let restartPort
  do restartPort = await allocatePort()
  while (restartPort === firstPort)
  const restartLaunch = await startPackagedApp(installedApp, sageRoot, restartRoot, restartPort)
  activeLaunch = restartLaunch
  result.restart = { cdpPort: restartPort }
  let restartCleanup
  let restartFailure
  let restartLiveResult
  try {
    const ready = await waitForPackagedReady(restartLaunch, 'existing', options.timeoutMs)
    const stdout = readFileSync(restartLaunch.stdoutPath, 'utf8')
    assert.equal(stdout.includes('sage shell: bundled profile installed'), false, 'restart must not reinstall the bundled profile')
    const live = runLiveCheck('restart', restartRoot, restartPort, firstResultPath)
    restartLiveResult = live.result
    Object.assign(result.restart, { ready, desktopLiveResult: relative(options.evidence, live.resultPath) })
  } catch (error) {
    restartFailure = error
  } finally {
    try {
      restartCleanup = await cleanupLaunch(restartLaunch)
      result.restart.cleanup = restartCleanup
    } catch (cleanupError) {
      restartFailure = restartFailure === undefined ? cleanupError : new AggregateError([restartFailure, cleanupError], 'restart and cleanup both failed')
    }
    activeLaunch = undefined
  }
  if (restartFailure !== undefined) throw restartFailure
  if (interruptedSignal !== undefined) throw new Error(`acceptance interrupted by ${interruptedSignal}`)
  const restartProfile = profileFingerprint(sageRoot)
  const restartPreferences = preferencesFingerprint(sageRoot)
  const restored = restartLiveResult.reads?.authoritativeDevicePreferences
  assert.deepEqual(restored, saved, 'restart authoritative GET must preserve requested values and savedAt')
  const restartPreferencePosts = restartLiveResult.requests.filter(request => request.method === 'POST' && request.pathname === '/.sage/preferences')
  assert.deepEqual(restartPreferencePosts, [], 'restart must not POST device preferences')
  assert.deepEqual(restartProfile, firstProfile, 'restart must preserve the active bundled profile')
  assert.deepEqual(restartPreferences, firstPreferences, 'restart must not rewrite persisted preferences')
  result.restart.profile = restartProfile
  result.restart.preferencesFile = restartPreferences
  result.restart.authoritativeDevicePreferences = restored
  result.restart.preferencePosts = restartPreferencePosts.length
  result.restart.screenshots = [1440, 660, 320].map(width => `restart/desktop-settings-restart-${width}-dark-compact.png`)
  assert.ok(restartLiveResult.reads?.visual !== undefined, 'restart live result must carry the VA readings')
  result.restart.visual = prefixVisualScreenshots(restartLiveResult.reads.visual, 'restart')
  result.restart.preferencesEqual = true
  result.restart.savedAtEqual = restored.savedAt === saved.savedAt

  // ADR-0474 deleted the voice settings pane, so the voice live-check phase left with it —
  // there is no third launch. The remaining write families (onboarding in first-save, device
  // preferences in restart) still cover the settings.v1 merge contract.

  // Knowledge slice: a third launch on the same root, after the display-preference
  // fingerprints, so the knowledge read cannot disturb what the earlier phases asserted. The
  // phase reads `/.sage/state`; on the signed-out acceptance path that route is identity-gated,
  // so a denial is recorded as a named blocker in result.knowledge rather than masked as an
  // empty store.
  const knowledgeRoot = join(options.evidence, 'knowledge')
  let knowledgePort
  do knowledgePort = await allocatePort()
  while (knowledgePort === firstPort || knowledgePort === restartPort)
  const knowledgeLaunch = await startPackagedApp(installedApp, sageRoot, knowledgeRoot, knowledgePort)
  activeLaunch = knowledgeLaunch
  result.knowledge = { cdpPort: knowledgePort }
  let knowledgeCleanup
  let knowledgeFailure
  try {
    const ready = await waitForPackagedReady(knowledgeLaunch, 'existing', options.timeoutMs)
    const live = runLiveCheck('knowledge', knowledgeRoot, knowledgePort)
    Object.assign(result.knowledge, { ready, desktopLiveResult: relative(options.evidence, live.resultPath) })
    const knowledgeResult = live.result
    assert.ok(knowledgeResult.reads?.knowledgeState !== undefined, 'knowledge phase must carry the state read')
    assert.ok(knowledgeResult.reads?.knowledgePane !== undefined, 'knowledge phase must carry the pane reading')
    assert.ok(knowledgeResult.reads?.knowledgeRows !== undefined, 'knowledge phase must carry the four local row readings')
    for (const row of ['knowledge.create.open', 'knowledge.create.workspace', 'knowledge.create.ready', 'knowledge.workspace-filter.open']) {
      assert.ok(knowledgeResult.reads.knowledgeRows[row] !== undefined, `knowledge phase must carry ${row}`)
    }
    assert.deepEqual(Object.keys(knowledgeResult.reads.knowledgeRows).sort(), [
      'knowledge.create.open', 'knowledge.create.ready', 'knowledge.create.workspace', 'knowledge.workspace-filter.open',
    ].sort(), 'knowledge EA batch must cover exactly the four state-independent rows')
    const knowledgePending = knowledgeResult.reads.knowledgePending
    if (knowledgePending !== undefined) {
      assert.deepEqual(knowledgePending, ['knowledge.entry', 'knowledge.empty'], 'knowledge pending rows must be entry and empty')
      assert.ok(knowledgeResult.reads.knowledgeBlockers?.['knowledge.entry'] !== undefined, 'knowledge.entry must carry its blocker')
      assert.ok(knowledgeResult.reads.knowledgeBlockers?.['knowledge.empty'] !== undefined, 'knowledge.empty must carry its blocker')
    }
    result.knowledge.read = knowledgeResult.reads.knowledgeState
    result.knowledge.pane = knowledgeResult.reads.knowledgePane
    result.knowledge.rows = knowledgeResult.reads.knowledgeRows
    result.knowledge.pending = knowledgePending
    result.knowledge.blockers = knowledgeResult.reads.knowledgeBlockers
    result.knowledge.repoWiki = knowledgeResult.reads.knowledgeRepoWiki
    result.knowledge.geometry = knowledgeResult.reads.knowledgeGeometry
    result.knowledge.screenshots = [1440, 660, 320].map(width => `knowledge/knowledge-${width}.png`)
  } catch (error) {
    // runLiveCheck throws on a red phase before returning its result; keep the blocker visible
    // in acceptance-result.json by lifting the live result that was already written.
    const livePath = join(knowledgeRoot, 'desktop-live-result.json')
    if (existsSync(livePath)) {
      const liveResult = readJson(livePath)
      result.knowledge.live = {
        passed: liveResult.passed,
        error: liveResult.error,
        reads: liveResult.reads,
        requests: liveResult.requests,
      }
    }
    knowledgeFailure = error
  } finally {
    try {
      knowledgeCleanup = await cleanupLaunch(knowledgeLaunch)
      result.knowledge.cleanup = knowledgeCleanup
    } catch (cleanupError) {
      knowledgeFailure = knowledgeFailure === undefined ? cleanupError : new AggregateError([knowledgeFailure, cleanupError], 'knowledge launch and cleanup both failed')
    }
    activeLaunch = undefined
  }
  if (knowledgeFailure !== undefined) throw knowledgeFailure
  if (interruptedSignal !== undefined) throw new Error(`acceptance interrupted by ${interruptedSignal}`)

  // D5 (ADR-0539): the notarized batch must also survive the real double-click path. `open`
  // goes through LaunchServices, so Gatekeeper assesses the stapled artifact exactly as a
  // user launch would; reaching CDP readiness is the proof no assessment blocked it.
  if (dmg.config.signing.notarized) {
    result.gatekeeper = await acceptGatekeeperLaunch(installedApp, sageRoot, options)
    if (interruptedSignal !== undefined) throw new Error(`acceptance interrupted by ${interruptedSignal}`)
  }

  result.cleanup = {
    // Same live-row semantics as cleanupLaunch's assert: a `<defunct>` row is an unreaped zombie,
    // not an orphan, and must not fail the flag (measured 2026-11-12: knowledge phase left one).
    firstProcessGroupEmpty: liveProcessRows(firstCleanup.after).length === 0,
    restartProcessGroupEmpty: liveProcessRows(restartCleanup.after).length === 0,
    knowledgeProcessGroupEmpty: liveProcessRows(knowledgeCleanup.after).length === 0,
    firstCdpPortClosed: firstCleanup.cdpPortClosed,
    restartCdpPortClosed: restartCleanup.cdpPortClosed,
    knowledgeCdpPortClosed: knowledgeCleanup.cdpPortClosed,
    dmgDetached: result.artifact.dmgDetached,
  }
}

async function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
    if (options.help === true) {
      process.stdout.write(`${usage()}\n`)
      return
    }
    options.expectSourceCommit ??= execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    options.evidence = prepareEvidence(options.evidence)
  } catch (error) {
    process.stderr.write(`[sage-packaging] ERROR: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
    return
  }

  const result = {
    schemaVersion: 1,
    kind: 'sage.packaged-acceptance.v1',
    expectedSourceCommit: options.expectSourceCommit,
    passed: false,
    startedAt: new Date().toISOString(),
  }
  try {
    await accept(options, result)
    result.passed = true
  } catch (error) {
    result.error = error instanceof Error ? error.stack ?? error.message : String(error)
    if (interruptedSignal === undefined) process.exitCode = 1
  } finally {
    result.finishedAt = new Date().toISOString()
    writeJson(join(options.evidence, 'acceptance-result.json'), result)
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
}

async function interrupt(signal) {
  if (interruptedSignal !== undefined) return
  interruptedSignal = signal
  process.exitCode = signal === 'SIGINT' ? 130 : 143
  try {
    if (activeLaunch !== undefined) await cleanupLaunch(activeLaunch)
  } catch (error) {
    process.stderr.write(`[sage-packaging] ERROR: interrupt cleanup failed: ${error instanceof Error ? error.message : String(error)}\n`)
  }
}

const isMain = process.argv[1] !== undefined
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  process.once('SIGINT', () => { void interrupt('SIGINT') })
  process.once('SIGTERM', () => { void interrupt('SIGTERM') })
  await main()
}
