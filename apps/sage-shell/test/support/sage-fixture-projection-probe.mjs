/** Real-window probe (WT-02D.1 / B4-2): exercises the main-owned /.sage/* chain — real protocol
 * handler, real route kernel, the production provider assembly from lib/main/app-service.js —
 * over the shipped desktop document (`serveDesktopDocument`), and asserts the designated Sage root
 * stays untouched.
 *
 * Env: SAGE_ELECTRON_FIXTURE_PROBE_ROOT (required), SAGE_FIXTURE_PROJECTION (fixture switch),
 * SAGE_FIXTURE_STAGE (exact fixture selector), SAGE_FIXTURE_PROBE_EXPECTATION=unavailable
 * (fail-closed negative modes), and SAGE_FIXTURE_PROBE_MUTATE=1 (writes a canary into the asserted
 * root). */
import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { app, nativeTheme, protocol, session } from 'electron'
import { SAGE_APP_ORIGIN } from '../../lib/product/contracts.js'
import { FramePolicy } from '../../lib/main/shell/frame-policy.js'
import { createSageWindow, loadTrustedUrl } from '../../lib/main/shell/window.js'
import { installSageCallerGate } from '../../lib/main/shell/caller-gate.js'
import { verifySageServiceCaller } from '../../lib/main/appservice-binding.js'
import { handleSageServiceRequest, isSageServicePath } from '../../lib/appservice/route-skeleton.js'
import { createSageAppServiceProviders, resolveFixtureProjection } from '../../lib/main/app-service.js'
import { createDisplayThemeAdapter } from '../../lib/main/shell/display-theme.js'
import { createPreferences } from '../../lib/main/settings/preferences.js'
import { createTokenVault } from '../../lib/main/authority/token-vault.js'
import { serveDesktopDocument } from '../../lib/main/shell/desktop-document.js'

const RESULT_PREFIX = 'SAGE_FIXTURE_PROJECTION_RESULT '
const PROBE_TIMEOUT_MS = 80_000
const STEP_TIMEOUT_MS = 5_000
const PROBE_VIEW_STATE = { status: 'ready', message: 'dsh probe', retryable: true }

const probeRoot = process.env.SAGE_ELECTRON_FIXTURE_PROBE_ROOT
if (probeRoot === undefined || probeRoot.length === 0) {
  throw new Error('SAGE_ELECTRON_FIXTURE_PROBE_ROOT is required')
}
for (const name of ['user-data', 'session-data', 'crash-dumps', 'logs']) {
  mkdirSync(join(probeRoot, 'electron', name), { recursive: true })
}
const sageRoot = join(probeRoot, 'sage-root')
mkdirSync(sageRoot, { recursive: true })
const mutate = process.env.SAGE_FIXTURE_PROBE_MUTATE === '1'
const expectedProjection = process.env.SAGE_FIXTURE_PROBE_EXPECTATION ?? 'fixture'
if (expectedProjection !== 'fixture' && expectedProjection !== 'unavailable') {
  throw new Error('SAGE_FIXTURE_PROBE_EXPECTATION must be fixture or unavailable')
}
const requestedStage = process.env.SAGE_FIXTURE_STAGE ?? 'clarification'
const queryStage = requestedStage === 'failed-retry' ? 'created' : 'failed-retry'
if (mutate) writeFileSync(join(sageRoot, 'canary.txt'), 'negative-control')

app.setPath('userData', join(probeRoot, 'electron', 'user-data'))
app.setPath('sessionData', join(probeRoot, 'electron', 'session-data'))
app.setPath('crashDumps', join(probeRoot, 'electron', 'crash-dumps'))
app.setAppLogsPath(join(probeRoot, 'electron', 'logs'))

protocol.registerSchemesAsPrivileged([{
  scheme: 'dsh-app',
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: false,
    stream: true,
    codeCache: true,
  },
}])
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const harnessErrors = []
const failures = []
const evidence = { mutateMode: mutate }

function requireCondition(condition, message) {
  if (!condition) failures.push(message)
}

function delay(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

async function waitUntil(predicate, message, timeoutMs = STEP_TIMEOUT_MS) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return
    await delay(10)
  }
  throw new Error(message)
}

async function evaluate(window, source) {
  return await Promise.race([
    window.webContents.executeJavaScript(source),
    delay(STEP_TIMEOUT_MS).then(() => { throw new Error('page evaluation timed out') }),
  ])
}

function snapshotEntries(directory, base = directory) {
  const entries = []
  for (const dirent of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, dirent.name)
    if (dirent.isDirectory()) entries.push(...snapshotEntries(full, base))
    else entries.push(relative(base, full))
  }
  return entries.sort()
}

function observedSystemDark() {
  return typeof nativeTheme?.shouldUseDarkColors === 'boolean' ? nativeTheme.shouldUseDarkColors : null
}

async function run() {
  await app.whenReady()
  const policy = new FramePolicy()
  const vault = createTokenVault({ mintSessionRef: () => 'probe-session-ref' })
  const stubAdapter = { startLogin: async () => ({ ok: false, code: 'probe-unused' }) }
  const fixtureProjection = resolveFixtureProjection(process.env)
  const preferencesFile = join(sageRoot, 'preferences', 'display.prefs')
  const preferences = createPreferences({
    file: preferencesFile,
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  const displayThemeAdapter = createDisplayThemeAdapter(nativeTheme)
  const startupPreferences = preferences.snapshot(observedSystemDark())
  const startupThemeApply = displayThemeAdapter.apply(startupPreferences.requested.theme)
  evidence.startupThemeApply = startupThemeApply
  requireCondition(startupThemeApply.state === 'applied', `startup theme apply failed: ${JSON.stringify(startupThemeApply)}`)
  const preferenceWiring = {
    preferencesRead: () => preferences.snapshot(observedSystemDark()),
    preferencesSave: (patch) => {
      const targetTheme = patch.theme ?? preferences.snapshot(observedSystemDark()).requested.theme
      const applied = displayThemeAdapter.apply(targetTheme)
      if (applied.state !== 'applied') return undefined
      return preferences.save(patch, observedSystemDark())
    },
  }

  let activeWindow = null
  const callerGate = installSageCallerGate(session.defaultSession, () => activeWindow)

  protocol.handle('dsh-app', (request) => {
    const url = new URL(request.url)
    if (isSageServicePath(url.pathname)) {
      const callerBinding = verifySageServiceCaller(url, request, policy, {
        readVerifiedOrigin: (req) => callerGate.resolveVerifiedOrigin(req),
        readActiveSession: () => vault.identitySession(),
        hasReadPolicy: () => true,
      })
      const providers = createSageAppServiceProviders({
        viewState: PROBE_VIEW_STATE,
        vault,
        adapter: stubAdapter,
        ...(fixtureProjection === undefined ? {} : { fixtureProjection }),
        ...preferenceWiring,
        authority: {
          policyPath: join(sageRoot, 'organization-policy.json'),
          readFileBytes: (path) => readFileSync(path),
          now: () => new Date().toISOString(),
        },
      })
      return handleSageServiceRequest(request, { callerBinding, providers })
    }
    return serveDesktopDocument(request) ?? new Response(null, { status: 404 })
  })

  const window = createSageWindow(policy)
  activeWindow = window
  window.setContentSize(1440, 900)
  const loadedUrl = `${SAGE_APP_ORIGIN}/index.html`
  await loadTrustedUrl(window, policy, loadedUrl)
  const queryNavigation = await evaluate(window, `(async () => {
    const queryUrl = ${JSON.stringify(`${SAGE_APP_ORIGIN}/index.html`)} + '?stage=' + encodeURIComponent(${JSON.stringify(queryStage)})
    const queryDocumentStatus = await fetch(queryUrl, { cache: 'no-store' }).then((response) => response.status)
    history.replaceState(null, '', '/index.html?stage=' + encodeURIComponent(${JSON.stringify(queryStage)}) + '#stage=' + encodeURIComponent(${JSON.stringify(queryStage)}))
    return { queryDocumentStatus, visibleSearch: location.search, visibleHash: location.hash }
  })()`)
  evidence.navigationFacts = { requestedStage, queryStage, loadedUrl, ...queryNavigation }
  requireCondition(queryNavigation.queryDocumentStatus === 403, 'custom-scheme document accepted a query-bearing product URL')

  // 1. Wait for the shipped desktop document to mount under the strict CSP.
  const mountDeadline = Date.now() + STEP_TIMEOUT_MS
  while (Date.now() < mountDeadline) {
    if (await evaluate(window, `document.querySelector('[data-sage-desktop-mounted="true"]') !== null`)) break
    await delay(20)
  }
  const documentFacts = await evaluate(window, `(() => ({
    desktopMounted: document.querySelector('[data-sage-desktop-mounted="true"]') !== null,
    desktopRootClass: document.querySelector('#sage-desktop-root > .sage-desktop') === null ? null : 'sage-desktop',
    desktopMainLabel: document.querySelector('main[aria-label="Sage 桌面"]') !== null,
    desktopSidebarLabel: document.querySelector('aside[aria-label="桌面侧栏"]') !== null,
    desktopReadState: document.querySelector('.sage-desktop')?.getAttribute('data-desktop-read') ?? null,
    bodyBackground: getComputedStyle(document.body).backgroundColor,
  }))()`)
  evidence.documentFacts = documentFacts
  requireCondition(documentFacts.desktopMounted === true, 'shipped desktop root did not mount under the strict CSP')
  requireCondition(documentFacts.desktopRootClass === 'sage-desktop', 'shipped .sage-desktop shell is missing')
  requireCondition(documentFacts.desktopMainLabel === true, 'shipped main[aria-label="Sage 桌面"] is missing')
  requireCondition(documentFacts.desktopSidebarLabel === true, 'shipped aside[aria-label="桌面侧栏"] is missing')
  requireCondition(documentFacts.bodyBackground !== 'rgba(0, 0, 0, 0)', 'shipped desktop style did not apply')

  // 2. The real protocol wire carries the fixture matter projection (or fail-closed denial).
  const stateProbe = await evaluate(window, `fetch('/.sage/state', {cache: 'no-store'})
    .then(async (response) => ({ status: response.status, body: await response.json() }))
    .catch((error) => ({ status: 'rejected:' + error.name }))`)
  const wireMatter = stateProbe.body?.matter ?? null
  evidence.stateProbe = stateProbe.status === 200
    ? {
        status: stateProbe.status,
        matterPresent: wireMatter !== null,
        matterId: wireMatter?.matter?.matterId ?? null,
        matterGoal: wireMatter?.matter?.goal ?? null,
        matterStage: wireMatter?.matter?.stage ?? null,
        matterConclusion: wireMatter?.matter?.conclusion ?? null,
        matterRevision: wireMatter?.matter?.currentRevisionId ?? null,
        revisionCount: wireMatter?.matter?.revisionCount ?? null,
        evidenceCount: wireMatter?.matter?.evidenceCount ?? null,
        unknownCount: wireMatter?.matter?.unknownCount ?? null,
        dependencyCount: wireMatter?.matter?.dependencyCount ?? null,
        pendingClarification: wireMatter?.matter?.pendingClarification !== undefined,
        decisionIds: Array.isArray(wireMatter?.decisions) ? wireMatter.decisions.map((decision) => decision.decisionId) : [],
        attempts: Array.isArray(wireMatter?.attempts) ? wireMatter.attempts.map((attempt) => ({ attemptId: attempt.attemptId, status: attempt.status })) : [],
        artifactIds: Array.isArray(wireMatter?.artifacts) ? wireMatter.artifacts.map((artifact) => artifact.artifactId) : [],
        receiptIds: Array.isArray(wireMatter?.receipts) ? wireMatter.receipts.map((receipt) => receipt.receiptId) : [],
        actionsBlocked: Array.isArray(wireMatter?.actions) && wireMatter.actions.every((action) => action.actionability === 'blocked'),
        routeCode: stateProbe.body?.code ?? null,
        routeStage: stateProbe.body?.stage ?? null,
        routeRetryable: stateProbe.body?.retryable ?? null,
        matterProjectionSource: wireMatter?.projectionSource ?? null,
        matterActionability: wireMatter?.actionability ?? null,
        matterDenialReason: wireMatter?.denialReason ?? null,
        serviceStatus: stateProbe.body?.service?.status ?? null,
        runtimeStatus: stateProbe.body?.runtime?.status ?? null,
        authStatus: stateProbe.body?.service?.auth?.status ?? null,
      }
    : stateProbe
  requireCondition(stateProbe.status === 200, `/.sage/state over the wire returned ${JSON.stringify(stateProbe.status)}`)

  const wire = evidence.stateProbe
  if (expectedProjection === 'fixture') {
    requireCondition(wire.matterPresent === true, 'fixture matter is absent on the wire')
    requireCondition(wire.matterStage === requestedStage, 'URL query or fallback overrode the env-selected fixture stage')
    requireCondition(wire.matterProjectionSource === 'fixture', 'matter projection source is not fixture on the wire')
    requireCondition(wire.matterActionability === 'blocked', 'fixture matter is not blocked')
    requireCondition(wire.matterDenialReason === 'fixture-only', 'fixture matter denial reason is not fixture-only')
    requireCondition(wire.actionsBlocked === true, 'fixture wire contains a non-blocked action')
    requireCondition(wire.serviceStatus === 'unavailable', 'service status drifted from unavailable-first')
    requireCondition(wire.runtimeStatus === 'ready', 'runtime projection missing on the wire')
    requireCondition(wire.authStatus === 'signed-out', 'fresh vault did not report signed-out')
  } else {
    requireCondition(wire.matterPresent === false, 'fail-closed route returned a matter projection')
    requireCondition(wire.matterProjectionSource === null, 'fail-closed route returned projection provenance')
    requireCondition(wire.routeCode === 'projection-read-unavailable', 'fail-closed route did not return the projection-read-unavailable code')
    requireCondition(wire.routeStage === 'caller', 'fail-closed route denial stage drifted')
    requireCondition(wire.routeRetryable === true, 'fail-closed route denial lost its retryable flag')
  }

  // 3. The blocked write path stays typed under the fixture switch (read-only surface).
  const actionsProbe = await evaluate(window, `fetch('/.sage/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'retry' }),
  }).then(async (response) => ({ status: response.status, body: await response.json() }))`)
  evidence.actionsProbe = { status: actionsProbe.status, code: actionsProbe.body?.code ?? null, stage: actionsProbe.body?.stage ?? null }
  requireCondition(actionsProbe.status === 200 && actionsProbe.body?.code === 'identity-unavailable', 'actions denial is not the typed identity-unavailable shape')
  requireCondition(actionsProbe.body?.stage === 'identity-policy', 'actions denial stage drifted')

  // 4. No write landed in the designated Sage root while the fixture reads were served.
  const entries = snapshotEntries(sageRoot)
  evidence.sageRootEntries = entries
  evidence.sageRootClean = entries.length === 0
  requireCondition(entries.length === 0, `the designated Sage root gained entries: ${JSON.stringify(entries)}`)

  window.destroy()
  await waitUntil(() => window.isDestroyed(), 'window did not destroy')
}

let fatal = null
const globalTimeout = setTimeout(() => {
  fatal = `probe timed out after ${PROBE_TIMEOUT_MS}ms`
  void finish()
}, PROBE_TIMEOUT_MS)

let finished = false
async function finish() {
  if (finished) return
  finished = true
  clearTimeout(globalTimeout)
  if (fatal !== null) harnessErrors.push(fatal)
  const outcome = harnessErrors.length > 0 ? 'harness-fatal' : failures.length > 0 ? 'no-go' : 'pass'
  const exitCode = outcome === 'pass' ? 0 : outcome === 'no-go' ? 2 : 1
  const result = {
    schemaVersion: 1,
    outcome,
    electron: process.versions.electron ?? null,
    chromium: process.versions.chrome ?? null,
    processType: process.type ?? null,
    evidence,
    failures,
    harnessErrors,
    passed: outcome === 'pass',
    ...(fatal === null ? {} : { fatal }),
  }
  writeFileSync(1, `${RESULT_PREFIX}${JSON.stringify(result)}\n`)
  app.exit(exitCode)
}

run()
  .catch((error) => {
    fatal = `${error instanceof Error ? error.name : 'Error'}:${error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)}`
  })
  .finally(() => { void finish() })
