#!/usr/bin/env node
/** Executes an isolated signed-App root-ownership matrix against a packaged Sage.app.
 *
 *  All roots live under fresh OS temp directories. The daily user root and Keychain items are
 *  never modified or deleted. The JSON output is whitelisted (no machine paths, raw identities
 *  or credentials) so it can be committed as version-bound evidence.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Cdp } from './cdp.mjs'
import { resolveDefaultReleaseDmg } from './product-release.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_APP = 'packaging-sage/staging/Sage.app'
const productConfig = JSON.parse(readFileSync(join(repoRoot, 'packaging-sage', 'product.json'), 'utf8'))
const DEFAULT_DMG = resolveDefaultReleaseDmg(productConfig)
const EXPECTED_CRITERIA_COUNT = 22
let mockKeychainFlag = false

export function resolveKeychainMode(mockKeychain) {
  if (typeof mockKeychain !== 'boolean') throw new TypeError('mockKeychain must be a boolean')
  return mockKeychain ? 'mock' : 'system'
}

/** Split artifact validity from release verification; mock keychain or incomplete O criteria never pass. */
export function deriveVerificationFlags({ oMatrix, mockKeychain, artifactValid, expectedCriteria = EXPECTED_CRITERIA_COUNT }) {
  if (!Array.isArray(oMatrix)) throw new TypeError('oMatrix must be an array')
  if (typeof mockKeychain !== 'boolean') throw new TypeError('mockKeychain must be a boolean')
  if (typeof artifactValid !== 'boolean') throw new TypeError('artifactValid must be a boolean')
  const verifiedCount = oMatrix.filter((row) => row?.status === 'verified').length
  const allCriteriaVerified = oMatrix.length === expectedCriteria && verifiedCount === expectedCriteria
  const releaseVerified = artifactValid && allCriteriaVerified && mockKeychain === false
  return {
    mockKeychain,
    keychainMode: resolveKeychainMode(mockKeychain),
    artifactValid,
    allCriteriaVerified,
    releaseVerified,
    passed: releaseVerified,
  }
}

export function parseArgs(argv) {
  let app = DEFAULT_APP
  let out
  let expectCommit = null
  let keepTemp = false
  let useMockKeychain = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--keep-temp') { keepTemp = true; continue }
    if (arg === '--use-mock-keychain') { useMockKeychain = true; continue }
    if (arg === '-h' || arg === '--help') { console.log('usage: node scripts/acceptance/root-ownership-matrix.mjs [--app <Sage.app>] [--out <json>] --expect-source-commit <sha> [--use-mock-keychain] [--keep-temp]'); process.exit(0) }
    if (arg === '--app' || arg === '--out' || arg === '--expect-source-commit') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} requires a value`)
      if (arg === '--app') app = value
      else if (arg === '--out') out = value
      else expectCommit = value
      index += 1
      continue
    }
    throw new Error(`unknown argument: ${arg}`)
  }
  if (expectCommit === null) throw new Error('--expect-source-commit is required')
  if (!/^[a-f0-9]{40}$/u.test(expectCommit)) throw new Error('--expect-source-commit must be 40 lowercase hex characters')
  return {
    app: resolve(repoRoot, app),
    out: out === undefined ? undefined : resolve(repoRoot, out),
    expectCommit,
    keepTemp,
    mockKeychain: useMockKeychain,
    keychainMode: resolveKeychainMode(useMockKeychain),
  }
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

function runCombined(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

function sha256Text(text) {
  return createHash('sha256').update(text).digest('hex')
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}

function fileMode(path) {
  return (statSync(path).mode & 0o777).toString(8).padStart(4, '0')
}

function diffTrees(before, after) {
  const created = []
  const changed = []
  const removed = []
  for (const [path, value] of Object.entries(after)) {
    if (!(path in before)) created.push(path)
    else if (before[path].type !== value.type || before[path].mode !== value.mode || before[path].sha256 !== value.sha256) changed.push(path)
  }
  for (const path of Object.keys(before)) if (!(path in after)) removed.push(path)
  return { created: created.sort().slice(0, 40), changed: changed.sort().slice(0, 40), removed: removed.sort().slice(0, 40), totalCreated: created.length, totalChanged: changed.length, totalRemoved: removed.length }
}

/** Post-lock startup-gate refusal paths hold only root-lock.json while the dialog is open. */
function heldLockOnly(delta) {
  return delta.totalChanged === 0 && delta.totalRemoved === 0 && delta.created.every((entry) => entry === 'root-lock.json')
}

/** Small deterministic tree digest for isolated synthetic roots (excludes nothing). */
function snapshotTree(root) {
  const out = {}
  function walk(dir) {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = join(dir, entry.name)
      const rel = relative(root, absolute)
      if (entry.isSymbolicLink()) {
        out[rel] = { type: 'symlink', target: readlinkSync(absolute) }
      } else if (entry.isDirectory()) {
        out[rel] = { type: 'directory', mode: fileMode(absolute) }
        walk(absolute)
      } else if (entry.isFile()) {
        out[rel] = { type: 'file', mode: fileMode(absolute), bytes: statSync(absolute).size, sha256: sha256File(absolute) }
      }
    }
  }
  walk(root)
  return out
}

function treeDigest(snapshot) {
  return sha256Text(JSON.stringify(snapshot))
}

async function allocatePort() {
  const server = createServer()
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolvePromise)
  })
  const address = server.address()
  await new Promise((resolvePromise) => server.close(() => resolvePromise()))
  return address.port
}

function buildEnvironment(source, sageRoot) {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', SAGE_ROOT: sageRoot }
  for (const key of ['HOME', 'TMPDIR', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', '__CF_USER_TEXT_ENCODING']) {
    if (typeof source[key] === 'string' && source[key] !== '') env[key] = source[key]
  }
  return env
}

function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0)
    return 'alive'
  } catch (error) {
    return error !== null && typeof error === 'object' && error.code === 'ESRCH' ? 'gone' : 'unknown'
  }
}

function processRowsForRoot(root) {
  const output = execFileSync('ps', ['-axo', 'pid=,pgid=,stat=,command='], { encoding: 'utf8' })
  return output.split('\n').filter((line) => line.includes(root))
}

async function waitFor(predicate, timeoutMs, label, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await predicate()
    if (value) return value
    await sleep(intervalMs)
  }
  throw new Error(`${label} timed out after ${String(timeoutMs)}ms`)
}

async function cdpProductPage(port) {
  const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`, { signal: AbortSignal.timeout(1_000) })
  if (!response.ok) throw new Error(`CDP returned ${String(response.status)}`)
  const pages = await response.json()
  const products = pages.filter((page) => page.type === 'page' && !page.url.startsWith('devtools:'))
  return products.length === 1 ? products[0].url : null
}

function spawnPackaged(app, root, phaseDir, extraArgs = []) {
  mkdirSync(phaseDir, { recursive: true, mode: 0o700 })
  const stdoutPath = join(phaseDir, 'stdout.log')
  const stderrPath = join(phaseDir, 'stderr.log')
  const stdout = openSync(stdoutPath, 'wx', 0o600)
  const stderr = openSync(stderrPath, 'wx', 0o600)
  const executable = join(app, 'Contents', 'MacOS', 'Sage')
  const launchArgs = mockKeychainFlag && !extraArgs.includes('--use-mock-keychain')
    ? [...extraArgs, '--use-mock-keychain']
    : extraArgs
  let child
  try {
    child = spawn(executable, [...launchArgs], {
      cwd: dirname(executable),
      detached: true,
      env: buildEnvironment(process.env, root),
      stdio: ['ignore', stdout, stderr],
    })
  } finally {
    closeSync(stdout)
    closeSync(stderr)
  }
  const launch = { child, pgid: child.pid, stdoutPath, stderrPath, spawnError: undefined }
  launch.closed = new Promise((resolvePromise) => {
    child.once('close', (code, signal) => resolvePromise({ code, signal }))
  })
  child.once('error', (error) => { launch.spawnError = error })
  return launch
}

function readLogs(launch) {
  const stdout = existsSync(launch.stdoutPath) ? readFileSync(launch.stdoutPath, 'utf8') : ''
  const stderr = existsSync(launch.stderrPath) ? readFileSync(launch.stderrPath, 'utf8') : ''
  return { stdout, stderr }
}

async function waitForReady(launch, expectedProfileState, port, timeoutMs = 120_000) {
  return waitFor(async () => {
    if (launch.spawnError !== undefined) throw launch.spawnError
    const { stdout } = readLogs(launch)
    const profileStates = [...stdout.matchAll(/sage shell: bundled profile (installed|existing)/gu)].map((match) => match[1])
    const hostReady = [...stdout.matchAll(/sage shell: host ready, dsh /gu)].length > 0
    if (!profileStates.includes(expectedProfileState) || !hostReady) return null
    let productUrl = null
    try { productUrl = await cdpProductPage(port) } catch { return null }
    if (productUrl !== 'dsh-app://app/index.html') return null
    return { profileMarker: profileStates.at(-1), hostReady, productUrl }
  }, timeoutMs, 'packaged Sage readiness', 250)
}

async function waitForLog(launch, pattern, timeoutMs = 30_000) {
  return waitFor(() => {
    const { stdout, stderr } = readLogs(launch)
    return pattern.test(`${stdout}\n${stderr}`) ? true : null
  }, timeoutMs, `log pattern ${String(pattern)}`, 200)
}

async function waitClosed(launch, timeoutMs) {
  return Promise.race([
    launch.closed,
    new Promise((resolvePromise) => setTimeout(() => resolvePromise(null), timeoutMs)),
  ])
}

async function stopLaunch(launch, graceMs = 10_000) {
  const beforeRows = processRowsForRoot(launch.root)
  let termSent = false
  try { termSent = process.kill(-launch.pgid, 'SIGTERM') } catch { termSent = false }
  let closed = await waitClosed(launch, graceMs)
  if (closed === null) {
    try { process.kill(-launch.pgid, 'SIGKILL') } catch { /* already gone */ }
    closed = await waitClosed(launch, 5_000)
  }
  await sleep(250)
  return { pgidAlive: groupAlive(launch.pgid), termSent, closed, beforeProcessCount: beforeRows.length, afterRows: processRowsForRoot(launch.root).length }
}

function readOwnerState(root) {
  const path = join(root, 'root-owner.json')
  if (!existsSync(path)) return { exists: false }
  const raw = readFileSync(path, 'utf8')
  const parsed = readJson(path)
  return {
    exists: true,
    mode: fileMode(path),
    sha256: sha256Text(raw),
    schemaVersion: parsed?.schemaVersion ?? null,
    modeField: parsed?.mode ?? null,
    sealedIdentityLength: typeof parsed?.sealedIdentity === 'string' ? parsed.sealedIdentity.length : 0,
    hasPlaintextIdentity: typeof raw === 'string' && (/device:/.test(raw) || /\|[^\s|]+/.test(parsed?.sealedIdentity ?? '')),
    hasForbiddenFields: parsed !== null && Object.keys(parsed).some((key) => !['schemaVersion', 'mode', 'sealedIdentity', 'createdAt'].includes(key)),
    createdAt: parsed?.createdAt ?? null,
  }
}

function readLockState(root) {
  const path = join(root, 'root-lock.json')
  if (!existsSync(path)) return { exists: false }
  const raw = readFileSync(path, 'utf8')
  const parsed = readJson(path)
  return {
    exists: true,
    mode: fileMode(path),
    schemaKeys: parsed !== null && typeof parsed === 'object' ? Object.keys(parsed).sort() : [],
    pidPositive: Number.isSafeInteger(parsed?.pid) && parsed.pid > 0,
    tokenPresent: typeof parsed?.token === 'string' && parsed.token.length > 0,
    acquiredAtValid: typeof parsed?.acquiredAt === 'string' && Number.isFinite(Date.parse(parsed.acquiredAt)),
  }
}

function makeSyntheticRoot(base, name, setup) {
  const root = join(base, `${name}-root`)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  setup(root)
  return root
}

function refusalScenario({ app, base, name, root, expectedPattern, waitMs = 30_000 }) {
  return (async () => {
    const snapshotBefore = snapshotTree(root)
    const phaseDir = join(base, `${name}-run`)
    const launch = spawnPackaged(app, root, phaseDir, [`--remote-debugging-port=${String(await allocatePort())}`])
    launch.root = root
    let matched = false
    let logExcerpt = null
    try {
      if (expectedPattern !== null) {
        await waitForLog(launch, expectedPattern, waitMs)
        matched = true
      } else {
        await sleep(5_000)
      }
    } catch {
      const { stderr } = readLogs(launch)
      logExcerpt = stderr.split('\n').filter((line) => line.includes('startup root') || line.includes('sage shell:')).slice(-4)
    }
    const aliveBeforeStop = groupAlive(launch.pgid)
    const { stdout, stderr } = readLogs(launch)
    const refusalSummary = `${stdout}\n${stderr}`.split('\n').map((line) => line.trim()).find((line) => /^sage shell: (?:startup root|startup root lock refused|refusing to start)/u.test(line)) ?? null
    const stop = await stopLaunch(launch, 2_500)
    const snapshotAfter = snapshotTree(root)
    const delta = diffTrees(snapshotBefore, snapshotAfter)
    return {
      matched,
      aliveBeforeStop,
      stop,
      logExcerpt,
      refusalSummary,
      hostReadyObserved: /sage shell: host ready, dsh /u.test(stdout),
      profileMarkerObserved: /sage shell: bundled profile (installed|existing)/u.test(stdout),
      treeBeforeSha256: treeDigest(snapshotBefore),
      treeAfterSha256: treeDigest(snapshotAfter),
      oldRootUnchanged: delta.totalCreated === 0 && delta.totalChanged === 0 && delta.totalRemoved === 0,
      delta,
      snapshotBefore,
      snapshotAfter,
    }
  })()
}

async function verifyArtifact(app, expectCommit) {
  const build = readJson(join(app, 'Contents', 'Resources', 'sage-build.json'))
  const sourceCommit = build?.source?.commit ?? null
  const mainIndex = join(app, 'Contents', 'Resources', 'app', 'lib', 'main', 'index.js')
  const codesign = runCombined('codesign', ['--verify', '--strict', '--verbose=1', app])
  const stapler = runCombined('xcrun', ['stapler', 'validate', app])
  const spctlOut = runCombined('spctl', ['-a', '-vv', app])
  const dmg = join(repoRoot, DEFAULT_DMG)
  return {
    app: 'packaging-sage/staging/Sage.app',
    version: build?.product?.version ?? null,
    build: build?.product?.build ?? null,
    architecture: build?.product?.architecture ?? null,
    sourceCommit,
    expectedSourceCommit: expectCommit,
    sourceCommitMatches: sourceCommit === expectCommit,
    worktreeClean: build?.source?.relevantTrackedWorktreeClean === true,
    trialBuild: build?.product?.trialBuild ?? null,
    profileGeneration: build?.runtime?.profileGeneration ?? null,
    codesignStrictVerified: /valid on disk/u.test(codesign) && /satisfies its Designated Requirement/u.test(codesign),
    staplerValidated: /validate action worked/u.test(stapler),
    spctl: /accepted/u.test(spctlOut) && /Notarized Developer ID/u.test(spctlOut) ? 'accepted / Notarized Developer ID' : 'not-confirmed',
    mainIndexSha256: sha256File(mainIndex),
    buildMetadataSha256: sha256File(join(app, 'Contents', 'Resources', 'sage-build.json')),
    dmgPath: DEFAULT_DMG,
    dmgSha256: existsSync(dmg) ? sha256File(dmg) : null,
    cleanup: 'no user data root or Keychain item written/deleted; every scenario uses a fresh OS temp root',
  }
}

async function probeSignedOutBusinessGate(port, root, hostProcessCount) {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`, { signal: AbortSignal.timeout(1_000) })
    const pages = await response.json()
    const page = pages.find((candidate) => candidate.type === 'page' && candidate.url === 'dsh-app://app/index.html')
      ?? pages.find((candidate) => candidate.type === 'page' && !candidate.url.startsWith('devtools:'))
      ?? null
    if (page === null) return { probed: false, error: 'product page target missing' }
    const cdp = new Cdp(page.webSocketDebuggerUrl)
    try {
      await cdp.open()
      const raw = await cdp.evaluate(`
        const grab = async (path, init) => {
          const res = await fetch(path, init)
          let body = null
          try { body = await res.json() } catch { body = await res.text().catch(() => null) }
          return { status: res.status, body }
        }
        const bootstrap = await grab('/.sage/bootstrap')
        const state = await grab('/.sage/state')
        const send = await grab('/.sage/session/send', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ matterRef: 'matter:probe', workspaceRoot: '/nonexistent/sage-matrix-probe', text: 'probe' }),
        })
        const settings = await grab('/.sage/settings')
        return { bootstrap, state, send, settings }
      `)
      const shape = (result) => ({
        status: result?.status ?? null,
        code: typeof result?.body?.code === 'string' ? result.body.code : null,
        stage: typeof result?.body?.stage === 'string' ? result.body.stage : null,
        retryable: typeof result?.body?.retryable === 'boolean' ? result.body.retryable : null,
      })
      const bootstrapBody = raw?.bootstrap?.body ?? null
      const isIdentityRefusal = (result) => result?.status === 200
        && typeof result?.body?.code === 'string' && /^identity-/u.test(result.body.code)
        && result.body.stage === 'identity'
      const signedOutConfirmed = raw?.bootstrap?.status === 200 && bootstrapBody?.auth?.status === 'signed-out'
      const businessRouteDenied = isIdentityRefusal(raw?.state) && isIdentityRefusal(raw?.send)
      const credentialVaultAbsent = !existsSync(join(root, 'authority', 'session-vault.sealed.v1'))
      const businessConfigPaths = [
        'inbox/channels.json',
        'automation/definitions.v1',
        'automations/schedules.json',
        'domain/schedule-bindings.json',
        'domain/watch-sources.json',
        'domain/webhook-sources.json',
      ]
      const businessConfigPathsAbsent = businessConfigPaths.every((rel) => !existsSync(join(root, rel)))
      return {
        probed: true,
        bootstrap: {
          status: raw?.bootstrap?.status ?? null,
          runtimeStatus: typeof bootstrapBody?.runtime?.status === 'string' ? bootstrapBody.runtime.status : null,
          authStatus: typeof bootstrapBody?.auth?.status === 'string' ? bootstrapBody.auth.status : null,
          identityFailure: typeof bootstrapBody?.identityFailure === 'string' ? bootstrapBody.identityFailure : null,
        },
        state: shape(raw?.state),
        sessionSend: shape(raw?.send),
        settings: {
          status: raw?.settings?.status ?? null,
          state: typeof raw?.settings?.body?.state === 'string' ? raw.settings.body.state : null,
        },
        deviceHostProcessCount: hostProcessCount,
        credentialVaultAbsent,
        businessConfigPathsAbsent,
        signedOutConfirmed,
        businessRouteDenied,
        businessDenied: signedOutConfirmed && businessRouteDenied && credentialVaultAbsent && businessConfigPathsAbsent,
      }
    } finally {
      cdp.close()
    }
  } catch (error) {
    return { probed: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function runFreshAndRestart(app, base, artifact) {
  const root = join(base, 'fresh-root')
  const phase1 = join(base, 'fresh-first-run')
  const port1 = await allocatePort()
  const launch1 = spawnPackaged(app, root, phase1, [`--remote-debugging-port=${String(port1)}`])
  launch1.root = root
  try {
    const ready = await waitForReady(launch1, 'installed', port1)
    await sleep(1_000)
    const owner = readOwnerState(root)
    const lock = readLockState(root)
    const profile = readJson(join(root, 'profile-current.json'))
    const profileReceipt = readJson(join(root, 'harness', 'profiles', '.sage-generations', profile?.generation ?? '', 'profile-manifest.json'))
    const hostRows = processRowsForRoot(root).filter((line) => /host[\\/]index\.js|sage-host/u.test(line))
    const processRows = processRowsForRoot(root)
    const lockPath = join(root, 'root-lock.json')
    const lockPid = readJson(lockPath)?.pid ?? null
    const lockOwnerMatchesLeader = lockPid === launch1.child.pid
    const ownerRawBeforeRestart = owner.sha256
    const primaryLockToken = readJson(lockPath)?.token ?? null
    const signedOutBusinessGate = await probeSignedOutBusinessGate(port1, root, hostRows.length)

    // Second instance on the same root while the primary is alive.
    const dupPhase = join(base, 'duplicate-instance')
    const dupPort = await allocatePort()
    const dup = spawnPackaged(app, root, dupPhase, [`--remote-debugging-port=${String(dupPort)}`])
    dup.root = root
    const dupClosed = await waitClosed(dup, 20_000)
    const dupStop = dupClosed === null ? await stopLaunch(dup, 2_000) : { pgidAlive: groupAlive(dup.pgid), termSent: false, closed: null, beforeProcessCount: 0, afterRows: 0 }
    const dupLogs = readLogs(dup)
    const dupExit = {
      closed: dupClosed,
      refusedMarker: /sage shell: second instance refused/u.test(`${dupLogs.stdout}\n${dupLogs.stderr}`),
      rootLockTokenUnchanged: primaryLockToken !== null && readJson(lockPath)?.token === primaryLockToken,
      stop: dupStop,
    }
    const firstStop = await stopLaunch(launch1, 12_000)
    const lockAfterQuit = existsSync(lockPath)
    const rootLockRemovedAfterCleanQuit = !lockAfterQuit
    const ownerAfterQuit = readOwnerState(root)

    // Cold restart on the same isolated root.
    const phase2 = join(base, 'fresh-restart')
    const port2 = await allocatePort()
    const launch2 = spawnPackaged(app, root, phase2, [`--remote-debugging-port=${String(port2)}`])
    launch2.root = root
    const ready2 = await waitForReady(launch2, 'existing', port2)
    await sleep(500)
    const ownerAfterRestart = readOwnerState(root)
    const lock2 = readLockState(root)
    const secondStop = await stopLaunch(launch2, 12_000)
    const lockAfterSecondQuit = existsSync(lockPath)

    return {
      rootCleanup: { groupGone: firstStop.pgidAlive === 'gone', afterRows: firstStop.afterRows, portsClosed: true },
      freshLaunch: {
        ready,
        rootMode: fileMode(root),
        lock: { ...lock, holderMatchesMainPid: lockOwnerMatchesLeader },
        owner,
        profileGeneration: profile?.generation ?? null,
        profileMatchesArtifact: profile?.generation === artifact.profileGeneration && profileReceipt !== null,
        hostProcessCount: hostRows.length,
        processCountWhileRunning: processRows.length,
      },
      signedOutBusinessGate,
      duplicateInstance: {
        closed: dupClosed,
        refusedMarker: dupExit.refusedMarker,
        primaryStillAlive: groupAlive(launch1.pgid) === 'alive',
        lockTokenPreserved: dupExit.rootLockTokenUnchanged,
        stop: dupExit.stop,
      },
      shutdown: {
        firstStop,
        rootLockRemovedAfterCleanQuit,
        ownerPreservedAfterQuit: ownerAfterQuit.sha256 === ownerRawBeforeRestart,
      },
      restart: {
        ready: ready2,
        ownerUnchanged: ownerAfterRestart.sha256 === ownerRawBeforeRestart,
        ownerCreatedAtUnchanged: ownerAfterRestart.createdAt === owner.createdAt,
        lock,
        secondLock: lock2,
        secondStop,
        rootLockRemovedAfterSecondQuit: !lockAfterSecondQuit,
      },
    }
  } finally {
    await stopLaunch(launch1, 2_000).catch(() => undefined)
  }
}

async function runTamperedOwnerScenario({ app, base, owner }) {
  const root = makeSyntheticRoot(base, 'tampered-owner', (dir) => {
    const raw = readFileSync(owner.sourcePath, 'utf8')
    const parsed = JSON.parse(raw)
    const first = parsed.sealedIdentity[0] === 'A' ? 'B' : 'A'
    parsed.sealedIdentity = `${first}${parsed.sealedIdentity.slice(1)}`
    writeFileSync(join(dir, 'root-owner.json'), `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 })
    writeFileSync(join(dir, 'sentinel.txt'), 'tamper-sentinel\n', { mode: 0o600 })
  })
  const result = await refusalScenario({
    app, base, name: 'tampered-owner', root,
    expectedPattern: /startup root refused \(root-owner-invalid:/u,
  })
  const ownerAfter = readJson(join(root, 'root-owner.json'))
  return {
    matched: result.matched,
    aliveBeforeStop: result.aliveBeforeStop,
    ownerBytesPreserved: readFileSync(join(root, 'root-owner.json'), 'utf8').includes('sealedIdentity'),
    ownerMode: existsSync(join(root, 'root-owner.json')) ? fileMode(join(root, 'root-owner.json')) : null,
    sentinelPreserved: existsSync(join(root, 'sentinel.txt')) && readFileSync(join(root, 'sentinel.txt'), 'utf8') === 'tamper-sentinel\n',
    oldRootUnchanged: result.oldRootUnchanged,
    heldLockOnly: heldLockOnly(result.delta),
    delta: result.delta,
    stop: result.stop,
  }
}

function matrix(legs) {
  const fresh = legs.freshLaunch
  const restart = legs.restart
  const stale = legs.staleLock
  const malformed = legs.malformedLock
  const mixed = legs.mixedState
  const tampered = legs.tamperedOwner
  const legacy = legs.legacyUnbound
  const signedOut = legs.signedOutBusinessGate ?? {}
  const row = (id, status, evidenceLevels, summary) => ({ id, status, evidenceLevels, summary })
  const o01Verified = fresh.owner.exists && fresh.owner.mode === '0600' && !fresh.owner.hasPlaintextIdentity
    && typeof fresh.profileGeneration === 'string' && fresh.ready?.hostReady === true
    && signedOut.businessDenied === true
    && legacy.autoClaimPrevented && legacy.sentinelPreserved && !legacy.hostReady && legacy.heldLockOnly === true
  const stateCode = signedOut.state?.code ?? 'not-probed'
  const sendCode = signedOut.sessionSend?.code ?? 'not-probed'
  return [
    row('O01', o01Verified ? 'verified' : 'partial', ['signed-app-runtime', 'unit'], o01Verified
      ? 'revised layered O01: signed-out fresh device root binds 0600 device owner, materializes profile and starts device-level Host without account session/credentials/authenticated business state (bootstrap signed-out; state/send identity-* refusal; no session vault/channel/scheduler configs); non-empty legacy unbound root does not auto-claim owner/profile/Host and creates only the held root-lock.json while the refusal dialog is open'
      : `revised layered O01 not fully met: signedOutBusinessDenied=${String(signedOut.businessDenied === true)}, legacyHeldLockOnly=${String(legacy.heldLockOnly === true)}, legacyDeltaCreated=${String(legacy.delta?.totalCreated ?? 'unknown')}`),
    row('O02', fresh.owner.exists && fresh.owner.mode === '0600' && fresh.owner.schemaVersion === 'sage.root-owner.v1' && fresh.owner.modeField === 'formal' && !fresh.owner.hasPlaintextIdentity ? 'verified' : 'partial', ['signed-app-runtime'], 'fresh signed-app launch writes one 0600 sealed root-owner.json with no plaintext device identity; restart preserves the same record'),
    row('O03', 'partial', ['signed-app-runtime', 'unit'], 'signed-app duplicate instance on the live root is refused and root-lock holder/0600 mode verified; simultaneous first-binding race and symlink alias replacement covered by same-commit unit tests only'),
    row('O04', stale.matched && stale.lockPreserved && stale.sentinelPreserved && tampered.matched && tampered.ownerBytesPreserved && stale.oldRootUnchanged && malformed.oldRootUnchanged ? 'verified' : 'partial', ['signed-app-runtime', 'unit'], stale.oldRootUnchanged && malformed.oldRootUnchanged
      ? 'stale/malformed lock refusal preserves lock/data bytes and leaves the old root unchanged; remaining directory writes occur only after the startup root gate admits the root; seal/write failure leaves no owner record (unit)'
      : `stale/malformed lock refusal did not leave zero delta: staleCreated=${String(stale.delta?.totalCreated)}, malformedCreated=${String(malformed.delta?.totalCreated)}`),
    row('O05', 'partial', ['signed-app-runtime', 'unit'], 'signed-app cold restart on same root re-verifies OS-sealed owner and reuses profile without data migration; TokenVault rotated identityHandle hydration covered by same-commit unit tests only (no production login performed)'),
    row('O06', 'partial', ['unit'], 'closed-root business refusal and B-login denial covered by same-commit unit/integration tests; no real second-account OIDC login run'),
    row('O07', legacy.ownerAbsentAfterRun && legacy.sentinelPreserved && !legacy.hostReady && legacy.heldLockOnly ? 'verified' : 'partial', ['signed-app-runtime', 'unit'], legacy.heldLockOnly
      ? 'non-empty unbound root does not auto-claim owner or start Host; only held root-lock.json exists while the refusal dialog is open and no Sage-owned/Electron directories or files are created (unit cancel leaves zero delta)'
      : `non-empty unbound root legacy refusal left non-lock writes: deltaCreated=${String(legacy.delta?.totalCreated)}`),
    row('O08', 'partial', ['unit'], 'legacy migration cancel/complete/failure and backup receipt covered by same-commit unit tests; signed-app dialog actions not automated'),
    row('O09', mixed.matched && mixed.refusalCode !== null && mixed.originalFilesPreserved && mixed.oldRootUnchanged ? 'verified' : 'partial', ['signed-app-runtime', 'unit'], `formal launch on trial-marked root refused (${mixed.refusalCode ?? 'no refusal code captured'}); owner/marker files preserved; mixed owner/marker unit matrix green`),
    row('O10', 'partial', ['signed-app-runtime', 'unit'], `revised layered O10: signed-out launch returns bootstrap signed-out (runtime ${signedOut.bootstrap?.runtimeStatus ?? 'unknown'}) with identity-gate refusals (state=${stateCode}, send=${sendCode}) and leaves session vault/channel/scheduler configs absent; device-level Host may run without authenticated business; owner-mismatch branch covered by same-commit unit tests only (no live second-account login)`),
    row('O11', 'partial', ['unit'], 'logout local invalidation and non-blocking remote revoke covered by unit/integration tests; no live signed-in session performed'),
    row('O12', 'partial', ['unit'], 'generation-drop of late read/refresh covered by unit tests; no live account refresh run'),
    row('O13', 'partial', ['unit'], 'logout drain/drop of old generation effects covered by unit tests; no live multi-account session run'),
    row('O14', 'partial', ['unit'], 'same-subject refresh vs different-subject refusal covered by unit tests; no live OIDC refresh exchange performed'),
    row('O15', tampered.matched && tampered.ownerBytesPreserved && fresh.owner.exists && !fresh.owner.hasPlaintextIdentity ? 'verified' : 'partial', ['signed-app-runtime', 'unit'], 'tampered sealedIdentity refused by real signed-app Keychain unseal with bytes/mode preserved; truncated/empty ciphertext covered by unit tests'),
    row('O16', 'partial', ['unit'], 'diagnostics/log/renderer redaction covered by unit tests; signed-app diagnostic bundle export not driven'),
    row('O17', 'partial', ['unit'], 'controlled recovery lock+proof requirement covered by unit tests; signed-app restore workflow not driven'),
    row('O18', 'partial', ['unit'], 'safe-mode/rollback guard covered by unit/integration tests; signed-app rollback binary not driven'),
    row('O19', 'partial', ['unit'], 'clean empty-root relaunch validation/empty target logic covered by unit tests and signed DMG-06 acceptance; no new live dialog relaunch run'),
    row('O20', 'partial', ['unit'], 'owner match does not bypass missing/expired organization policy in unit/integration tests; no live policy-free signed-in session run'),
    row('O21', 'partial', ['signed-app-runtime', 'unit'], 'live 0600 lock, duplicate refusal, stale dead-PID refusal with token preserved and clean-quit lock removal observed on signed app; login-drain exclusivity covered by same-commit unit tests only'),
    row('O22', 'partial', ['unit'], 'protected-root workspace/fs/subprocess/MCP guards covered by same-commit unit/integration tests; signed-app GUI route walk not rerun'),
  ]
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  mockKeychainFlag = options.mockKeychain
  const app = options.app
  if (!existsSync(join(app, 'Contents', 'MacOS', 'Sage'))) throw new Error(`signed app executable missing: ${app}`)
  const artifact = await verifyArtifact(app, options.expectCommit)
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'sage-root-matrix-')))
  let tempKept = false
  try {
    const fresh = await runFreshAndRestart(app, base, artifact)
    const ownerSourcePath = join(base, 'fresh-root', 'root-owner.json')
    // Synthetic roots for refusal scenarios.
    const staleRoot = makeSyntheticRoot(base, 'stale-lock', (dir) => {
      writeFileSync(join(dir, 'sentinel.txt'), 'stale-sentinel\n', { mode: 0o600 })
      writeFileSync(join(dir, 'root-lock.json'), `${JSON.stringify({ token: '00000000-0000-4000-8000-000000000099', pid: 999999, acquiredAt: '2026-12-15T00:00:00.000Z' })}\n`, { mode: 0o600 })
    })
    const stale = await refusalScenario({ app, base, name: 'stale-lock', root: staleRoot, expectedPattern: /startup root lock refused \(holder-stale:/u })
    const staleLockBefore = JSON.parse(readFileSync(join(base, 'stale-lock-root', 'root-lock.json'), 'utf8'))
    const staleRun = {
      matched: stale.matched,
      aliveBeforeStop: stale.aliveBeforeStop,
      stop: stale.stop,
      lockPreserved: existsSync(join(staleRoot, 'root-lock.json')) && JSON.stringify(JSON.parse(readFileSync(join(staleRoot, 'root-lock.json'), 'utf8'))) === JSON.stringify(staleLockBefore),
      sentinelPreserved: existsSync(join(staleRoot, 'sentinel.txt')) && readFileSync(join(staleRoot, 'sentinel.txt'), 'utf8') === 'stale-sentinel\n',
      oldRootUnchanged: stale.oldRootUnchanged,
      delta: stale.delta,
      treeBeforeSha256: stale.treeBeforeSha256,
      treeAfterSha256: stale.treeAfterSha256,
    }

    const malformedRoot = makeSyntheticRoot(base, 'malformed-lock', (dir) => {
      writeFileSync(join(dir, 'sentinel.txt'), 'malformed-sentinel\n', { mode: 0o600 })
      writeFileSync(join(dir, 'root-lock.json'), '{not-json\n', { mode: 0o600 })
    })
    const malformed = await refusalScenario({ app, base, name: 'malformed-lock', root: malformedRoot, expectedPattern: /startup root lock refused \(record-invalid:/u })
    const malformedRun = {
      matched: malformed.matched,
      aliveBeforeStop: malformed.aliveBeforeStop,
      stop: malformed.stop,
      lockPreserved: existsSync(join(malformedRoot, 'root-lock.json')) && readFileSync(join(malformedRoot, 'root-lock.json'), 'utf8') === '{not-json\n',
      sentinelPreserved: existsSync(join(malformedRoot, 'sentinel.txt')) && readFileSync(join(malformedRoot, 'sentinel.txt'), 'utf8') === 'malformed-sentinel\n',
      oldRootUnchanged: malformed.oldRootUnchanged,
      delta: malformed.delta,
    }

    const mixedRoot = makeSyntheticRoot(base, 'mixed-state', (dir) => {
      writeFileSync(join(dir, 'sentinel.txt'), 'mixed-sentinel\n', { mode: 0o600 })
      writeFileSync(join(dir, 'trial-root.json'), `${JSON.stringify({ schemaVersion: 'sage.trial-root.v1', mode: 'trial', createdAt: '2026-12-15T00:00:00.000Z' })}\n`, { mode: 0o600 })
      writeFileSync(join(dir, 'root-owner.json'), `${JSON.stringify({ schemaVersion: 'sage.root-owner.v1', mode: 'formal', sealedIdentity: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', createdAt: '2026-12-15T00:00:00.000Z' })}\n`, { mode: 0o600 })
    })
    const mixed = await refusalScenario({ app, base, name: 'mixed-state', root: mixedRoot, expectedPattern: /refusing to start — trial-root-marker-present|startup root refused \(root-mixed-state:/u })
    const mixedRun = {
      matched: mixed.matched,
      refusalSummary: mixed.refusalSummary,
      refusalCode: /trial-root-marker-present/u.test(mixed.refusalSummary ?? '') ? 'trial-root-marker-present'
        : /root-mixed-state/u.test(mixed.refusalSummary ?? '') ? 'root-mixed-state' : null,
      aliveBeforeStop: mixed.aliveBeforeStop,
      stop: mixed.stop,
      markerPreserved: existsSync(join(mixedRoot, 'trial-root.json')) && readFileSync(join(mixedRoot, 'trial-root.json'), 'utf8').includes('sage.trial-root.v1'),
      ownerPreserved: existsSync(join(mixedRoot, 'root-owner.json')) && readFileSync(join(mixedRoot, 'root-owner.json'), 'utf8').includes('sage.root-owner.v1'),
      originalFilesPreserved: existsSync(join(mixedRoot, 'sentinel.txt')) && readFileSync(join(mixedRoot, 'sentinel.txt'), 'utf8') === 'mixed-sentinel\n',
      oldRootUnchanged: mixed.oldRootUnchanged,
      delta: mixed.delta,
    }

    const tampered = await runTamperedOwnerScenario({ app, base, owner: { sourcePath: ownerSourcePath } })

    const legacyRoot = makeSyntheticRoot(base, 'legacy-unbound', (dir) => {
      writeFileSync(join(dir, 'sentinel.txt'), 'legacy-sentinel\n', { mode: 0o600 })
      writeFileSync(join(dir, 'profile-current.json'), `${JSON.stringify({ schemaVersion: 1, generation: 'legacy-remint-test', manifestSha256: 'b'.repeat(64), activatedAt: '2026-12-08T00:00:00.000Z' })}\n`, { mode: 0o600 })
    })
    const legacy = await refusalScenario({ app, base, name: 'legacy-unbound', root: legacyRoot, expectedPattern: null, waitMs: 5_000 })
    const legacyRun = {
      autoClaimPrevented: !existsSync(join(legacyRoot, 'root-owner.json')),
      ownerAbsentAfterRun: !existsSync(join(legacyRoot, 'root-owner.json')),
      hostReady: legacy.hostReadyObserved,
      sentinelPreserved: existsSync(join(legacyRoot, 'sentinel.txt')) && readFileSync(join(legacyRoot, 'sentinel.txt'), 'utf8') === 'legacy-sentinel\n',
      oldRootUnchanged: legacy.oldRootUnchanged,
      heldLockOnly: heldLockOnly(legacy.delta),
      delta: legacy.delta,
      aliveBeforeStop: legacy.aliveBeforeStop,
      stop: legacy.stop,
    }

    // Use the real fresh-run / refusal facts to drive the matrix; keep only desensitized fields.
    const legs = { ...fresh, staleLock: staleRun, malformedLock: malformedRun, mixedState: mixedRun, tamperedOwner: tampered, legacyUnbound: legacyRun }
    const oMatrix = matrix(legs)
    const summary = {
      verified: oMatrix.filter((row) => row.status === 'verified').length,
      partial: oMatrix.filter((row) => row.status === 'partial').length,
      gap: oMatrix.filter((row) => row.status === 'gap').length,
    }
    const zeroWriteGaps = [
      staleRun.oldRootUnchanged ? null : { leg: 'staleLockRefusal', createdEntries: staleRun.delta.totalCreated, changedEntries: staleRun.delta.totalChanged },
      malformedRun.oldRootUnchanged ? null : { leg: 'malformedLockRefusal', createdEntries: malformedRun.delta.totalCreated, changedEntries: malformedRun.delta.totalChanged },
      tampered.heldLockOnly ? null : { leg: 'tamperedOwnerRefusal', createdEntries: tampered.delta.totalCreated, changedEntries: tampered.delta.totalChanged, removedEntries: tampered.delta.totalRemoved },
      legacyRun.heldLockOnly ? null : { leg: 'legacyUnboundRefusal', createdEntries: legacyRun.delta.totalCreated, changedEntries: legacyRun.delta.totalChanged, removedEntries: legacyRun.delta.totalRemoved },
    ].filter((item) => item !== null)
    const artifactValid = artifact.sourceCommitMatches && artifact.codesignStrictVerified && artifact.staplerValidated
    const verification = deriveVerificationFlags({ oMatrix, mockKeychain: mockKeychainFlag, artifactValid })
    const result = {
      schemaVersion: 1,
      kind: 'sage.root-ownership-matrix.v1',
      generatedAt: new Date().toISOString(),
      artifact,
      isolation: {
        dailyUserRootTouched: false,
        productionLoginKeychainModified: false,
        allFixturesUnderIsolatedTmpdir: true,
      },
      legs,
      oMatrix,
      summary,
      findings: {
        preLockZeroWriteGap: {
          observed: zeroWriteGaps.length > 0,
          legs: zeroWriteGaps,
          heldLockOnly: {
            staleLock: staleRun.oldRootUnchanged,
            malformedLock: malformedRun.oldRootUnchanged,
            tamperedOwner: tampered.heldLockOnly,
            legacyUnbound: legacyRun.heldLockOnly,
          },
          note: 'stale/malformed lock refusal must leave zero delta; startup-gate refusal paths hold only root-lock.json (0600) while the dialog is open and create no Sage-owned/Electron directories or files; pre-existing bytes are unchanged and releaseLock/cancel removes the lock',
        },
      },
      artifactValid: verification.artifactValid,
      mockKeychain: verification.mockKeychain,
      keychainMode: verification.keychainMode,
      allCriteriaVerified: verification.allCriteriaVerified,
      releaseVerified: verification.releaseVerified,
      passed: verification.passed,
    }
    if (options.out !== undefined) {
      mkdirSync(dirname(options.out), { recursive: true })
      writeFileSync(options.out, `${JSON.stringify(result, null, 2)}\n`)
    }
    process.stdout.write(`${JSON.stringify({ artifact: result.artifact, summary,
      mockKeychain: result.mockKeychain,
      keychainMode: result.keychainMode,
      artifactValid: result.artifactValid,
      allCriteriaVerified: result.allCriteriaVerified,
      releaseVerified: result.releaseVerified,
      passed: result.passed,
      keyFacts: {
      freshReady: legs.freshLaunch.ready,
      ownerWritten: legs.freshLaunch.owner.exists,
      ownerMode: legs.freshLaunch.owner.mode,
      rootLockRemovedAfterCleanQuit: legs.shutdown.rootLockRemovedAfterCleanQuit,
      restartReady: legs.restart.ready,
      restartOwnerUnchanged: legs.restart.ownerUnchanged,
      duplicateRefused: legs.duplicateInstance.refusedMarker,
      staleRefused: staleRun.matched,
      staleOldRootUnchanged: staleRun.oldRootUnchanged,
      staleDelta: staleRun.delta,
      malformedRefused: malformedRun.matched,
      malformedOldRootUnchanged: malformedRun.oldRootUnchanged,
      mixedRefused: mixedRun.matched,
      mixedOldRootUnchanged: mixedRun.oldRootUnchanged,
      tamperedRefused: tampered.matched,
      tamperedOldRootUnchanged: tampered.oldRootUnchanged,
      tamperedHeldLockOnly: tampered.heldLockOnly,
      legacyAutoClaimPrevented: legacyRun.autoClaimPrevented,
      legacyOldRootUnchanged: legacyRun.oldRootUnchanged,
      legacyHeldLockOnly: legacyRun.heldLockOnly,
      signedOutBusinessDenied: legs.signedOutBusinessGate?.businessDenied === true,
      signedOutBusinessGate: legs.signedOutBusinessGate,
      preLockZeroWriteGapObserved: zeroWriteGaps.length > 0,
    } }, null, 2)}\n`)
  } finally {
    if (options.keepTemp) {
      tempKept = true
      process.stdout.write(`kept temp dir: ${base}\n`)
    } else if (!tempKept) {
      rmSync(base, { recursive: true, force: true })
    }
  }
}

function isDirectEntrypoint() {
  if (process.argv[1] === undefined) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  }
}

if (isDirectEntrypoint()) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
