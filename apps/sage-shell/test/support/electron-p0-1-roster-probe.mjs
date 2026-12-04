/**
 * P0-1 Electron realtime probe: the matter roster's 51-item boundary inside a real Electron
 * main process.
 *
 * The unit tests (test/matter-list.spec.ts, test/desktop-session.spec.ts) run in the vitest
 * worker and exercise createMatterList and classifyDesktopState in-process. This probe runs the
 * SAME derivation in a real Electron main process so the ticket's Electron acceptance has a
 * falsifiable artifact: "真实 active 旧事项可见" — the active formal matter survives the capping
 * when 50 newer records fill its partition.
 *
 * Scope note (honest boundary): this probe covers the roster derivation + serialization round
 * trip in a real Electron process. It does NOT cover the selection-then-state-reread half
 * ("选择后 state reread"), which needs the live route admission (projection-read + authorize
 * projection read) and therefore depends on the A2 session closure. That half stays a TODO.
 *
 * Contamination guard: the roster facts are INJECTED here, not read from a Host or a user data
 * root. The probe proves the derivation, and says so. A fixture pass is not ticket acceptance.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

import { createMatterList, unavailableMatterList } from '../../lib/main/matter/matter-list.js'

const RESULT_PREFIX = 'SAGE_P0_1_ROSTER_PROBE_RESULT '
const probeRoot = process.env.SAGE_P0_1_ROSTER_PROBE_ROOT

if (probeRoot === undefined || probeRoot.length === 0) {
  throw new Error('SAGE_P0_1_ROSTER_PROBE_ROOT is required')
}
for (const name of ['user-data', 'session-data', 'crash-dumps', 'logs']) {
  mkdirSync(join(probeRoot, name), { recursive: true })
}
app.setPath('userData', join(probeRoot, 'user-data'))
app.setPath('sessionData', join(probeRoot, 'session-data'))
app.setPath('crashDumps', join(probeRoot, 'crash-dumps'))
app.setAppLogsPath(join(probeRoot, 'logs'))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

function safeError(error) {
  return error instanceof Error ? `${error.name}: ${error.message.slice(0, 300)}` : String(error).slice(0, 300)
}

/** 51 facts, all in-progress, oldest first: item 0 is the one the cap displaces. */
function facts(count, emptyTitleAt = -1) {
  return Array.from({ length: count }, (_, index) => ({
    draftId: `draft-${index}`,
    matterRef: `matter:${index}`,
    title: index === emptyTitleAt ? '' : `事项 ${index}`,
    attempt: null,
    updatedAt: `2026-10-13T00:00:${String(index).padStart(2, '0')}Z`,
  }))
}

function listWith(activeMatterRef, rosterFacts) {
  return createMatterList({
    listDraftFacts: () => ({ state: 'ready', facts: rosterFacts }),
    ...(activeMatterRef === null ? {} : { activeMatterRef: () => activeMatterRef }),
    pendingCount: () => 0,
    acceptanceCandidateCount: () => 0,
  })
}

function run() {
  const failures = []

  // Case 1: the active 51st item (oldest) survives capping; the displaced second-oldest is gone.
  const active = listWith('matter:0', facts(51)).derive()
  if (active.items.length !== 50) failures.push(`expected 50 capped rows, got ${active.items.length}`)
  if (!active.items.some((item) => item.matterRef === 'matter:0')) {
    failures.push('the active 51st item (matter:0) was dropped from the capped partition')
  }
  if (active.items.some((item) => item.matterRef === 'matter:1')) {
    failures.push('matter:1 should have been displaced by the active row, but is present')
  }

  // Case 2: without an active selection the cap is a plain newest-first 50.
  const noActive = listWith(null, facts(51)).derive()
  if (noActive.items.length !== 50) failures.push(`expected 50 rows without active, got ${noActive.items.length}`)
  if (noActive.items.some((item) => item.matterRef === 'matter:0')) {
    failures.push('matter:0 must not appear when there is no active context to preserve it')
  }

  // Case 3: an empty goal never borrows the matter ref as a title (the parser trusts any
  // non-empty title, so a bare ref would leak into the workbench as a real matter name).
  const emptyTitle = listWith(null, facts(2, 0)).derive()
  const emptyRow = emptyTitle.items.find((item) => item.matterRef === 'matter:0')
  if (emptyRow === undefined) {
    failures.push('the empty-goal row disappeared entirely')
  } else if (emptyRow.title !== '') {
    failures.push(`empty goal produced a title of ${JSON.stringify(emptyRow.title)}, expected ""`)
  }

  // Case 4: an unreadable gate stays unavailable-first (never fixture rows).
  const unavailable = createMatterList({
    listDraftFacts: () => ({ state: 'unavailable', code: 'matter-list-locked' }),
    pendingCount: () => 0,
    acceptanceCandidateCount: () => 0,
  }).derive()
  if (unavailable.state !== 'unavailable' || unavailable.items.length !== 0) {
    failures.push('an unreadable gate must answer unavailable with zero rows')
  }
  const emptyDefault = unavailableMatterList('matter-list-unavailable')
  if (emptyDefault.state !== 'unavailable' || emptyDefault.items.length !== 0) {
    failures.push('unavailableMatterList must default to unavailable with zero rows')
  }

  return {
    schemaVersion: 1,
    outcome: failures.length === 0 ? 'pass' : 'no-go',
    versions: {
      electron: process.versions.electron ?? null,
      chromium: process.versions.chrome ?? null,
      node: process.versions.node,
      processType: process.type ?? null,
      electronRunAsNodePresent: process.env.ELECTRON_RUN_AS_NODE !== undefined,
    },
    cases: {
      activeSurvivesCap: {
        rowCount: active.items.length,
        activePresent: active.items.some((item) => item.matterRef === 'matter:0'),
        displaced: !active.items.some((item) => item.matterRef === 'matter:1'),
      },
      noActive: { rowCount: noActive.items.length },
      emptyGoal: { title: emptyRow === undefined ? null : emptyRow.title },
      unavailableFirst: { state: unavailable.state, rows: unavailable.items.length },
    },
    failures,
    harnessErrors: [],
    passed: failures.length === 0,
  }
}

app.whenReady().then(() => {
  let result
  try {
    result = run()
  } catch (error) {
    result = {
      schemaVersion: 1,
      outcome: 'harness-fatal',
      versions: {
        electron: process.versions.electron ?? null,
        chromium: process.versions.chrome ?? null,
        node: process.versions.node,
      },
      cases: {},
      failures: [],
      harnessErrors: [safeError(error)],
      passed: false,
      fatal: safeError(error),
    }
  }
  process.stdout.write(`${RESULT_PREFIX}${JSON.stringify(result)}\n`)
  app.quit()
}).catch((error) => {
  process.stderr.write(`probe bootstrap failed: ${safeError(error)}\n`)
  process.exit(1)
})
