import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  MATRIX_REL_PATH,
  ROUTE_MATRIX_REL_PATH,
  deriveSummary,
  gitTrackedEvidenceChecker,
  routeKeysFromAuthorityMatrix,
  validateMatrix,
} from './sage-sanbao-state-matrix.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const baseline = JSON.parse(readFileSync(join(repoRoot, MATRIX_REL_PATH), 'utf8'))
const routeKeys = routeKeysFromAuthorityMatrix(JSON.parse(readFileSync(join(repoRoot, ROUTE_MATRIX_REL_PATH), 'utf8')))
const options = {
  // Mirrors the real git-tracked checker for repo paths actually used by verification refs
  // (docs specs/notes, sage-shell tests/sources, packaging harness) — ADR-0283 D2 introduced
  // non-docs tracked refs, which the old docs/-only approximation misread as untracked.
  isTrackedEvidence: ref => typeof ref === 'string'
    && (ref.startsWith('docs/') || ref.startsWith('apps/') || ref.startsWith('packaging-sage/')),
  routeKeys,
}

function clone() {
  return structuredClone(baseline)
}

function refreshSummary(matrix) {
  matrix.summary = deriveSummary(matrix.states)
  return matrix
}

function issueCodes(matrix, override = {}) {
  return validateMatrix(matrix, { ...options, ...override }).map(issue => issue.code)
}

function assertIssue(matrix, code, override) {
  assert.ok(issueCodes(matrix, override).includes(code), `expected ${code}`)
}

const trackedEvidence = dimension => [{
  kind: 'test-report',
  ref: `docs/specs/2026-10-05-sanbao-in-sage-integration-spec.md#${dimension}`,
  countsAsVerification: true,
}]

// The baseline used to carry `integrated: 0`; that stopped being true on 2026-10-21 when the
// first 8 P06 appearance rows completed all five dimensions (ADR-0379 D3 owner signoff), then 3
// voice rows the same day (ADR-0385) — 11 in total.
//
// 2026-10-24 adds the first two rows OUTSIDE the settings surface: the composer context-pressure
// chip and the workspace-files submenu. They are listed here deliberately, not by pattern: this
// constant is the place a new `integrated` row must be justified by hand, and widening it to a
// predicate would let a row complete without anyone noticing.
//
// Later on 2026-10-24 the owner signed the P06 model rows (8) and the O08 MCP rows (11) after
// reading their pending-user-review evidence packs. Each row below is therefore an owner-signed
// completion, not an inference from a screenshot: keep this list explicit.
const INTEGRATED_BASELINE = [
  // 2026-10-30: ADR-0427 withdrew 36 rows from this list. Two facts, both machine-checkable,
  // broke their evidence:
  //   (a) 20 rows were marked hostIntegration=not-applicable while their own routeRefs name a
  //       route whose main-side provider calls the Host bridge (search, session/history,
  //       workspace/files/candidates, model-config, credentials, session/send, artifacts/open).
  //       ADR-0379 D2 requires every routeRef to be an identity-exempt main-owned local
  //       projection; these are not, so the N/A verdict is withdrawn and the rows are pending.
  //   (b) 16 rows cited a host-turn JSON whose artifact.app reads "packaged Sage.app (trial
  //       build)" and whose sourceCommit equals the repo HEAD, while the capture batch recorded
  //       the attached process's userData as Sage Dev (unpackaged). ADR-0364 bars that copy as
  //       evidence and ADR-0399 D4 requires the binding to name the artifact that produced the
  //       reading, so those rows are pending again.
  // QDR.S01.session.streaming stays: its evidence came from the packaged probe, which reads
  // Contents/Resources/sage-build.json instead of the repo.
  // Rows are removed only with a withdrawal reason; never silently.
  // 2026-11-08: ADR-0442 B3/B4 withdrew the 24 rows below. Their screens were deleted, so a
  // five-dimension 'verified' verdict would assert a surface the product no longer has: the seven
  // QDR.OBS02.repo-wiki rows (tab removed), QDR.P01.anchor.preview (anchors moved to developer mode),
  // the two installed '.add.open' fake entries, and fourteen QDR.P06 settings panes (playground,
  // mode entry/default, mobile entry/partial, pet, memory, import, hooks, computer-control, git,
  // worktrees, experiments, network). Each row now carries applicability=not-applicable with
  // ADR-0442 as the decision ref; the rows stay because the PIN digests bind the sourceStateId set.
  'QDR.S10.context.usage',
  'QDR.P06.settings.appearance.default',
  'QDR.P06.settings.appearance.color-mode.open',
  'QDR.P06.settings.appearance.terminal-theme.open',
  'QDR.P06.settings.appearance.language.open',
  'QDR.P06.settings.appearance.font-style.open',
  'QDR.P06.settings.appearance.content-width.open',
  'QDR.P06.settings.appearance.file-icons.open',
  'QDR.P06.settings.appearance.icon-appearance.open',
  'QDR.O08.mcp.form.empty',
  'QDR.O08.mcp.json.default',
  'QDR.O08.mcp.transport.open',
  'QDR.O08.mcp.form.stdio',
  'QDR.O08.mcp.form.http',
  'QDR.O08.mcp.http.header-row',
  'QDR.O08.mcp.form.sse',
  'QDR.O08.mcp.name.preview',
  'QDR.O08.mcp.discard.open',
  'QDR.O08.mcp.stdio.argument-row',
  'QDR.O08.mcp.stdio.environment-row',
  'QDR.OBS02.knowledge.entry',
  'QDR.OBS02.knowledge.empty',
  'QDR.OBS02.knowledge.create.open',
  'QDR.P06.settings.appearance.entry',
  'QDR.OBS04.user.menu.open',
  'QDR.OBS04.appearance.menu.open',
  'QDR.OBS04.appearance.color-mode.open',
  'QDR.OBS04.appearance.language.open',
  'QDR.OBS04.appearance.font-style.open',
  'QDR.OBS04.appearance.content-width.open',
  'QDR.P06.settings.profile.entry',
  'QDR.P06.settings.profile.default',
  'QDR.P04.installed.plugins.empty',
  'QDR.O02.goal.mode.active',
  'QDR.O02.plan.mode.active',
  'QDR.O02.skills.menu.open',
  'QDR.O02.plugins.menu.open',
  'QDR.OBS02.knowledge.workspace-filter.open',
  'QDR.OBS02.knowledge.create.workspace',
  'QDR.OBS02.knowledge.create.ready',
  'QDR.P04.installed.skills.empty',
  'QDR.P04.installed.connectors.empty',
  'QDR.P04.installed.agents.empty',
  'QDR.P06.settings.shortcuts.entry',
  'QDR.P06.settings.shortcuts.default',
  'QDR.P06.settings.shortcuts.search.empty',
  'QDR.P06.settings.shortcuts.send-menu.open',
  'QDR.P06.settings.shortcuts.edit.settings',
  'QDR.P06.settings.extensions.entry',
  'QDR.P06.settings.security.entry',
  'QDR.P13.create.empty',
  'QDR.P01.home.workspace',
  'QDR.O01.context.menu.open',
  'QDR.P14.terminal.entry',
  'QDR.P14.sidepanel.entry',
  'QDR.OBS01.usage.open',
  'QDR.P03.list.empty',
  'QDR.P03.create.empty',
  'QDR.P04.market.plugins.default',
  'QDR.P04.market.skills.default',
  'QDR.P04.market.connectors.default',
  'QDR.P04.market.plugins.ppt.detail',
  'QDR.P04.market.plugins.superpowers.detail',
  'QDR.P04.market.plugins.superpowers.expanded',
  'QDR.P04.market.plugins.context7.detail',
  'QDR.P04.market.connectors.context7.error',
  'QDR.P04.market.skills.featured',
  'QDR.P04.market.skills.latest',
  'QDR.P04.market.skills.search.match',
  'QDR.P04.market.skills.search.empty',
  'QDR.P04.market.skills.deep-research.detail',
  'QDR.P04.market.connectors.github.detail',
  'QDR.P13.create.ready',
  'QDR.S01.session.streaming',
  'QDR.P16.review.summary',
  'QDR.P07.projects.list',
  'QDR.P07.projects.detail',
  'QDR.P07.projects.draft',
  'QDR.P08.discussions.list',
  'QDR.P08.discussions.detail',
  'QDR.P09.mywork.list',
  'QDR.P09.mywork.detail',
  // 2026-10-28: owner signed the O04 / O12 / S12 visual acceptances.
  'QDR.O04.admin.archive',
  'QDR.O04.admin.batch',
  // 2026-10-28: owner signed M03 bash output and M05 tool detail.
  'QDR.M03.tool.bash-output',
  'QDR.M05.result.details',
  // 2026-10-28: owner signed the S07 mid-turn followup trio after reading their live evidence pack
  // (docs/notes/implemented/surface/evidence/2026-10-28-s07-followup-readings.json) and the queue
  // screenshot. ADR-0401 made the path exist; these three are the leaves it unblocked.
  'QDR.S07.followup.compose',
  'QDR.S07.followup.queued',
  'QDR.S07.followup.delivered',
  // 2026-10-28: owner signed the two web-tool rows after a live turn that really invoked both
  // (docs/notes/implemented/surface/evidence/2026-10-28-m03-web-readings.json).
  'QDR.M03.tool.web-search',
  'QDR.M03.tool.web-fetch',
  // 2026-10-28: owner signed the artifact preview failure rows after ADR-0403 made the failure
  // state reachable at all — before the fix, `artifacts.open` was refused at candidate-match and
  // these two rows could not even be exercised
  // (docs/notes/implemented/surface/evidence/2026-10-28-artifact-preview-readings.json).
  'QDR.S13.preview.unavailable',
  'QDR.A05.artifact.version-failed',
  // 2026-10-28: owner signed QDR.O04.admin.rename after ADR-0408 wired the local sealed draft
  // custodian renameConvertedMatter port with disk read-back
  // (docs/notes/implemented/surface/evidence/2026-10-28-o04-rename-readings.json).
  'QDR.O04.admin.rename',
  // 2026-10-28: owner signed the 7 re-armed leaves (S05×3, M05×1, S12×3) after ADR-0409 fixed
  // the consumer-side filters (float delayMs in model-queue.ts, hardcoded 'text' in
  // session-channel.ts, and canonical base error codes QUOTA/RATE_LIMIT/AUTH in desktop/session/session-view.tsx)
  // and captured live Electron readings + 7 screenshots
  // (docs/notes/implemented/surface/evidence/2026-10-28-s05-m05-s12-readings.json).
  'QDR.S05.queue.pending',
  'QDR.S05.queue.retrying',
  'QDR.S05.queue.ready',
  'QDR.M05.result.unsupported',
  // 2026-10-30 (late): a real packaged DeepSeek turn on a clean trial root produced a reading
  // that satisfies ADR-0399 D1 for this row (rpcIdEqualsReceiptRequestId, attempt succeeded +
  // durableRun completed endSeq=48, send accepted/queue). Restored here by hand, not by predicate.
  'QDR.M01.reply.completed',
  // 2026-10-31: 29 rows closed with real packaged Sage.app host-turn evidence (Batches A/B/C/D)
  // after fixing TB-01/02/03 attempt-closure and follow-window defects and expanding
  // buildHostTurnEvidence with rowFacts, turnProcess, artifacts, and interrupted/ui-read shapes.
  'QDR.S01.session.running',
  'QDR.M01.reply.actions',
  'QDR.M02.file.writing',
  'QDR.M02.edit.expanded',
  'QDR.A01.changes.created',
  'QDR.A01.diff.created',
  'QDR.A01.diff.modified',
  'QDR.A02.output.html',
  'QDR.P14.preview.html',
  'QDR.O02.files.menu.open',
  'QDR.O12.runs.list',
  'QDR.O12.runs.detail',
  'QDR.S02.clarification.waiting',
  'QDR.S02.clarification.custom',
  'QDR.S02.clarification.submitted',
  'QDR.S08.reply.interrupted',
  'QDR.S08.reply.continued',
  'QDR.P06.settings.models.entry',
  'QDR.P06.settings.models.default',
  'QDR.P06.settings.models.add.default',
  'QDR.P06.settings.models.provider.open',
  'QDR.P06.settings.models.add.deepseek',
  'QDR.P06.settings.models.deepseek.models.open',
  'QDR.P06.settings.models.deepseek.type.open',
  'QDR.P06.settings.models.discard.open',
  'QDR.P06.settings.models.add.openai-compatible',
  'QDR.P06.settings.models.openai-compatible.api-type.open',
  'QDR.P06.settings.models.add.anthropic-compatible',
  // 2026-10-31: final 6 required rows (P02 search + S12 five failure states) closed with real
  // packaged Sage.app host-turn evidence (rpcIdEqualsReceiptRequestId=true, real turn/end:error
  // attempt-failed closure for QUOTA/RATE_LIMIT/AUTH/TRANSPORT/MISSING_CREDENTIAL, and UI-triggered
  // POST /.sage/search observation).
  'QDR.P02.search.empty',
  'QDR.S12.failure.quota',
  'QDR.S12.failure.throttled',
  'QDR.S12.failure.license',
  'QDR.S12.failure.network',
  'QDR.S12.failure.credential',
]

test('tracked baseline is exactly 237 rows and the only integrated rows are the ones with an owner signoff', () => {
  assert.deepEqual(validateMatrix(baseline, options), [])
  assert.equal(baseline.summary.rows, 237)
  const integrated = baseline.states
    .filter(row => row.delivery.integrationStatus === 'integrated')
    .map(row => row.sourceStateId)
    .sort()
  assert.deepEqual(integrated, [...INTEGRATED_BASELINE].sort())
})

test('rejects a deleted row', () => {
  const matrix = clone()
  matrix.states.pop()
  refreshSummary(matrix)
  assertIssue(matrix, 'row-count')
})

test('rejects a duplicate sourceStateId', () => {
  const matrix = clone()
  matrix.states.at(-1).sourceStateId = matrix.states[0].sourceStateId
  refreshSummary(matrix)
  assertIssue(matrix, 'duplicate-state-id')
})

test('rejects an external sourceStateId', () => {
  const matrix = clone()
  matrix.states.at(-1).sourceStateId = 'EXTERNAL.NOT.IN.CATALOG'
  refreshSummary(matrix)
  assertIssue(matrix, 'state-id-set-drift')
})

test('prototype wired cannot be promoted to Sage integrated', () => {
  const matrix = clone()
  const row = matrix.states.find(item => item.prototype.normalizedStatus === 'prototype-host-wired')
  assert.ok(row)
  row.prototype.countsAsSageIntegration = true
  row.delivery.applicability = 'required'
  row.delivery.visualAcceptance = { status: 'pending', evidenceRefs: [] }
  row.delivery.integrationStatus = 'integrated'
  refreshSummary(matrix)
  const codes = issueCodes(matrix)
  assert.ok(codes.includes('prototype-promoted'))
  assert.ok(codes.includes('integrated-with-unverified-dimension'))
})

test('ignored evidence cannot make a dimension verified', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.ui = {
    status: 'verified',
    evidenceRefs: [{
      kind: 'desktop-probe',
      ref: '.birdview/evidence/untracked/result.json',
      countsAsVerification: true,
    }],
  }
  refreshSummary(matrix)
  assertIssue(matrix, 'forbidden-verification-evidence')
})

test('fixture evidence cannot make a dimension verified', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.ui = {
    status: 'verified',
    evidenceRefs: [{
      kind: 'test-report',
      ref: 'docs/fixtures/fake-success.json',
      countsAsVerification: true,
    }],
  }
  refreshSummary(matrix)
  assertIssue(matrix, 'forbidden-verification-evidence')
})

test('candidate-only evidence cannot make a dimension verified', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.ui = {
    status: 'verified',
    evidenceRefs: [{
      kind: 'candidate-untracked',
      ref: 'docs/candidate/result.json',
      countsAsVerification: false,
    }],
  }
  refreshSummary(matrix)
  assertIssue(matrix, 'verified-with-candidate-evidence')
})

test('blocked Application Service cannot be integrated', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.applicability = 'required'
  row.delivery.applicationService = { status: 'blocked', routeRefs: [], evidenceRefs: [] }
  row.delivery.integrationStatus = 'integrated'
  refreshSummary(matrix)
  assertIssue(matrix, 'blocked-service-integrated')
})

test('rejects a hand-edited summary', () => {
  const matrix = clone()
  matrix.summary.rows = 205
  assertIssue(matrix, 'summary-drift')
})

test('not-applicable requires a tracked decision and rationale', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.applicability = 'not-applicable'
  row.delivery.integrationStatus = 'not-applicable'
  delete row.delivery.notApplicableDecisionRef
  delete row.delivery.notApplicableRationale
  refreshSummary(matrix)
  const codes = issueCodes(matrix)
  assert.ok(codes.includes('n-a-without-decision'))
  assert.ok(codes.includes('n-a-without-rationale'))
})

test('verified Application Service requires a registered route', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.applicationService = {
    status: 'verified',
    routeRefs: ['POST /.sage/not-registered'],
    evidenceRefs: trackedEvidence('application-service'),
  }
  refreshSummary(matrix)
  assertIssue(matrix, 'unknown-route-ref')
})

test('allows integrated only after all five dimensions have tracked evidence', () => {
  const matrix = clone()
  const row = matrix.states[0]
  row.delivery.applicability = 'required'
  row.delivery.ui = { status: 'verified', evidenceRefs: trackedEvidence('ui') }
  // ADR-0427 D2: the host dimension must cite a reading that observed one of this row's routes,
  // so the fixture names the route the real packaged reading watched (not an arbitrary one).
  row.delivery.applicationService = {
    status: 'verified',
    routeRefs: ['GET /.sage/session/stream'],
    evidenceRefs: trackedEvidence('application-service'),
  }
  row.delivery.hostIntegration = {
    status: 'verified',
    evidenceRefs: [
      {
        kind: 'live-readings',
        ref: 'docs/notes/implemented/packaging/evidence/2026-10-24-packaged-first-run-host-turn.json',
        countsAsVerification: true,
      },
      ...trackedEvidence('host'),
    ],
  }
  row.delivery.electronAcceptance = { status: 'verified', evidenceRefs: trackedEvidence('electron') }
  row.delivery.visualAcceptance = { status: 'verified', evidenceRefs: trackedEvidence('visual') }
  row.delivery.integrationStatus = 'integrated'
  row.delivery.blockers = []
  refreshSummary(matrix)
  assert.deepEqual(validateMatrix(matrix, options), [])
  assertIssue(matrix, 'initial-integrated-count', { requireInitialZero: true })
})

// ADR-0379 D5. The fixtures start from a real tracked row whose hostIntegration is
// not-applicable, so the positive case exercises the same shape the matrix actually carries —
// a fixture-only shape could be green while the real row still fails.
function integratedRowWithHostNotApplicable(mutate = () => {}) {
  const matrix = clone()
  const row = matrix.states.find(item => item.delivery.hostIntegration.status === 'not-applicable')
  assert.ok(row, 'the tracked matrix must carry a not-applicable dimension for these fixtures')
  row.delivery.applicability = 'required'
  row.delivery.ui = { status: 'verified', evidenceRefs: trackedEvidence('ui') }
  row.delivery.applicationService = {
    status: 'verified',
    routeRefs: [routeKeys.values().next().value],
    evidenceRefs: trackedEvidence('application-service'),
  }
  row.delivery.hostIntegration = structuredClone(row.delivery.hostIntegration)
  mutate(row.delivery.hostIntegration)
  row.delivery.electronAcceptance = { status: 'verified', evidenceRefs: trackedEvidence('electron') }
  row.delivery.visualAcceptance = { status: 'verified', evidenceRefs: trackedEvidence('visual') }
  row.delivery.integrationStatus = 'integrated'
  row.delivery.blockers = []
  refreshSummary(matrix)
  return { matrix, stateId: row.sourceStateId }
}

test('D5: a not-applicable dimension with a tracked ref and rationale passes', () => {
  const { matrix, stateId } = integratedRowWithHostNotApplicable()
  const issues = validateMatrix(matrix, { ...options, isTrackedEvidence: gitTrackedEvidenceChecker(repoRoot) })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('D5: a not-applicable dimension without a decision ref fails', () => {
  const { matrix } = integratedRowWithHostNotApplicable(host => { delete host.notApplicableDecisionRef })
  assertIssue(matrix, 'integrated-with-unverified-dimension')
})

test('D5: a not-applicable dimension with an untracked decision ref fails', () => {
  const { matrix } = integratedRowWithHostNotApplicable(host => {
    host.notApplicableDecisionRef = 'docs/adr/ADR-0000-untracked-negative-fixture.md'
  })
  assertIssue(matrix, 'integrated-with-unverified-dimension', { isTrackedEvidence: gitTrackedEvidenceChecker(repoRoot) })
})

test('D5: a not-applicable dimension with an empty rationale fails', () => {
  const { matrix } = integratedRowWithHostNotApplicable(host => { host.notApplicableRationale = '' })
  assertIssue(matrix, 'integrated-with-unverified-dimension')
})

// Evidence JSON declares its own schema. These fixtures inject the reader so the negative cases
// stay in memory: committing a failed acceptance result into the evidence directory to test the
// gate would plant exactly the artefact the rule exists to reject.
const EVIDENCE_JSON_REF = 'docs/notes/implemented/packaging/evidence/2099-01-01-dmg99-acceptance-result.json'

function rowWithEvidenceJsonRef() {
  const matrix = clone()
  const row = matrix.states.find(item => item.delivery.electronAcceptance.status === 'verified')
  assert.ok(row, 'the tracked matrix must carry a verified electronAcceptance row for these fixtures')
  row.delivery.electronAcceptance = {
    status: 'verified',
    evidenceRefs: [{ kind: 'live-readings', ref: EVIDENCE_JSON_REF, countsAsVerification: true }],
  }
  refreshSummary(matrix)
  return { matrix, stateId: row.sourceStateId }
}

test('a failed acceptance result cannot serve as verification evidence', () => {
  const { matrix } = rowWithEvidenceJsonRef()
  assertIssue(matrix, 'acceptance-evidence-not-passed', {
    readEvidenceJson: () => ({ kind: 'sage.packaged-acceptance.v1', passed: false }),
  })
})

test('a passed acceptance result is accepted as verification evidence', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    readEvidenceJson: () => ({ kind: 'sage.packaged-acceptance.v1', passed: true }),
  })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('a failed host-turn evidence file cannot serve as hostIntegration verification (host-turn evidence verdict rule)', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    readEvidenceJson: () => ({ kind: 'sage.host-turn-evidence.v2', passed: false }),
  })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'acceptance-evidence-not-passed'),
    'a host-turn evidence declaring passed=false must be rejected',
  )
})

test('a passed host-turn evidence file is accepted as hostIntegration verification (host-turn evidence verdict rule)', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    readEvidenceJson: () => ({ kind: 'sage.host-turn-evidence.v2', passed: true }),
  })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('evidence JSON with an unrecognized schema is not judged by the verdict rule', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    readEvidenceJson: () => ({ kind: 'some.other.evidence.v9', passed: false }),
  })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('an unreadable evidence JSON fails by its own named code', () => {
  const { matrix } = rowWithEvidenceJsonRef()
  assertIssue(matrix, 'unreadable-evidence-json', { readEvidenceJson: () => undefined })
})

test('B1-4: an evidence JSON whose artifact.sha256 disagrees with currentReleaseArtifactSha256 is rejected as stale-evidence-artifact-hash', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    currentReleaseArtifactSha256: 'b'.repeat(64),
    readEvidenceJson: () => ({
      kind: 'sage.packaged-acceptance.v1',
      passed: true,
      artifact: { sha256: 'a'.repeat(64) },
    }),
  })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'stale-evidence-artifact-hash'),
    'an evidence ref pointing to an older artifact sha256 must fail with stale-evidence-artifact-hash',
  )
})

test('B1-4: an evidence JSON whose artifact.sha256 matches currentReleaseArtifactSha256 is accepted', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    currentReleaseArtifactSha256: 'a'.repeat(64),
    readEvidenceJson: () => ({
      kind: 'sage.packaged-acceptance.v1',
      passed: true,
      artifact: { sha256: 'a'.repeat(64) },
    }),
  })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('B1-4: when currentReleaseArtifactSha256 is absent (pre-B1-6), historical artifact.sha256 is not flagged as stale', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    readEvidenceJson: () => ({
      kind: 'sage.packaged-acceptance.v1',
      passed: true,
      artifact: { sha256: 'a'.repeat(64) },
    }),
  })
  assert.deepEqual(issues.filter(issue => issue.stateId === stateId), [])
})

test('B1-4: an unrecognized evidence schema carrying a stale artifact.sha256 is still rejected', () => {
  const { matrix, stateId } = rowWithEvidenceJsonRef()
  const issues = validateMatrix(matrix, {
    ...options,
    currentReleaseArtifactSha256: 'b'.repeat(64),
    readEvidenceJson: () => ({
      kind: 'sage.dmg-receipt.v1',
      artifact: { sha256: 'a'.repeat(64) },
    }),
  })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'stale-evidence-artifact-hash'),
    'even schemas outside EVIDENCE_VERDICT_SCHEMAS must be checked for stale artifact.sha256',
  )
})

// T4 (2026-10-20): the delivery matrix and the route authority matrix contradicted each
// other while both gates were green. A verified Application Service may not rest on a route
// the authority matrix calls a violation.
test('a verified Application Service over a violation route fails', () => {
  const authority = JSON.parse(readFileSync(join(repoRoot, ROUTE_MATRIX_REL_PATH), 'utf8'))
  // E2E-14 (ADR-0607) retired all live violation routes; synthesize one on this in-memory copy
  // so the cross-check negative control stays active without reintroducing live matrix debt.
  const target = authority.routes.find((route) => route.currentAuthority?.status === 'violation')
    ?? authority.routes[0]
  assert.ok(target, 'the authority matrix must carry at least one route for this negative')
  target.currentAuthority = { status: 'violation', mode: 'synthetic-selftest-violation' }
  const key = `${target.method} ${target.path}`

  const matrix = clone()
  const row = matrix.states.find((state) => state.delivery.applicationService.status !== 'verified')
  row.delivery.applicationService = {
    status: 'verified',
    routeRefs: [key],
    evidenceRefs: trackedEvidence('application-service'),
  }
  refreshSummary(matrix)
  assertIssue(matrix, 'verified-service-over-violation-route', { routeAuthority: authority })
})

test('a verified Application Service over a compliant route passes the cross-check', () => {
  const authority = JSON.parse(readFileSync(join(repoRoot, ROUTE_MATRIX_REL_PATH), 'utf8'))
  const compliant = authority.routes.find((route) => route.currentAuthority?.status === 'compliant')
  assert.ok(compliant, 'the authority matrix must carry a compliant route for this control')
  const key = `${compliant.method} ${compliant.path}`

  const matrix = clone()
  const row = matrix.states.find((state) => state.delivery.applicationService.status !== 'verified')
  row.delivery.applicationService = {
    status: 'verified',
    routeRefs: [key],
    evidenceRefs: trackedEvidence('application-service'),
  }
  refreshSummary(matrix)
  assert.ok(
    !issueCodes(matrix, { routeAuthority: authority }).includes('verified-service-over-violation-route'),
    'a compliant route must not be reported',
  )
})

test('the tracked matrix no longer claims a verified service over a violation route', () => {
  const authority = JSON.parse(readFileSync(join(repoRoot, ROUTE_MATRIX_REL_PATH), 'utf8'))
  assert.ok(
    !issueCodes(baseline, { routeAuthority: authority }).includes('verified-service-over-violation-route'),
    'the shipped matrix must be clean of this defect',
  )
})

// Before this control, the ADR-0283 bar on a dimension-level not-applicable was only enforced by
// dimensionSatisfiesCompletion(), which runs solely for rows already marked integrated. Any pending
// row could therefore carry `status: not-applicable` with both fields empty and the gate stayed
// silent. The fixtures below start from a real tracked row that is *not* integrated, so they
// exercise the state the matrix actually spends almost every row in.
function pendingRowWithHostNotApplicable(mutate = () => {}) {
  const matrix = clone()
  const row = matrix.states.find(item =>
    item.delivery.integrationStatus !== 'integrated'
    && item.delivery.applicability !== 'not-applicable'
    && item.delivery.hostIntegration.status === 'pending') ?? matrix.states[0]
  assert.ok(row, 'the tracked matrix must carry a row for these fixtures')
  row.delivery.applicability = 'required'
  row.delivery.integrationStatus = 'pending'
  const host = { status: 'not-applicable', evidenceRefs: [] }
  mutate(host)
  row.delivery.hostIntegration = host
  refreshSummary(matrix)
  return { matrix, stateId: row.sourceStateId }
}

test('a pending row cannot mark a dimension not-applicable without a decision ref', () => {
  const { matrix, stateId } = pendingRowWithHostNotApplicable()
  const issues = validateMatrix(matrix, { ...options, isTrackedEvidence: () => true })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'dimension-n-a-without-decision'),
    'a non-integrated row must not mark a dimension N/A with no decision ref',
  )
})

test('a pending row cannot mark a dimension not-applicable without a rationale', () => {
  const { matrix, stateId } = pendingRowWithHostNotApplicable(host => {
    host.notApplicableDecisionRef = 'docs/adr/ADR-0379.md'
  })
  const issues = validateMatrix(matrix, { ...options, isTrackedEvidence: () => true })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'dimension-n-a-without-rationale'),
    'a non-integrated row must not mark a dimension N/A with an empty rationale',
  )
})

test('a pending row cannot cite an untracked decision for a dimension-level N/A', () => {
  const { matrix, stateId } = pendingRowWithHostNotApplicable(host => {
    host.notApplicableDecisionRef = 'docs/adr/ADR-0000-untracked-negative-fixture.md'
    host.notApplicableRationale = 'negative fixture rationale'
  })
  const issues = validateMatrix(matrix, {
    ...options,
    isTrackedEvidence: gitTrackedEvidenceChecker(repoRoot),
  })
  assert.ok(
    issues.some(issue => issue.stateId === stateId && issue.code === 'dimension-n-a-with-untracked-decision'),
    'an untracked ref must be named, not silently accepted',
  )
})

test('a whole-row not-applicable is exempt: its dimension-level N/A derives from the row decision', () => {
  const matrix = clone()
  const row = matrix.states.find(item => item.delivery.applicability === 'not-applicable')
  assert.ok(row, 'the tracked matrix must carry a whole-row not-applicable row for this fixture')
  row.delivery.ui = { status: 'not-applicable', evidenceRefs: [] }
  refreshSummary(matrix)
  const issues = validateMatrix(matrix, { ...options, isTrackedEvidence: () => true })
  assert.ok(
    !issues.some(issue => issue.stateId === row.sourceStateId && issue.code.startsWith('dimension-n-a-')),
    'a whole-row N/A already carries its decision at the row level and must not be asked twice',
  )
})

test('the shipped matrix carries no dimension-level N/A without its ADR-0283 fields', () => {
  const issues = validateMatrix(baseline, { ...options, isTrackedEvidence: gitTrackedEvidenceChecker(repoRoot) })
  assert.ok(
    !issues.some(issue => issue.code.startsWith('dimension-n-a-')),
    'the shipped matrix must be clean of this defect',
  )
})

test('ADR-0427 D1: hostIntegration=not-applicable may not cite a host-bridge route', () => {
  const matrix = clone()
  const row = matrix.states.find(item => item.delivery.hostIntegration?.status === 'not-applicable'
    && (item.delivery.applicationService?.routeRefs ?? []).length > 0)
  assert.ok(row, 'the shipped matrix should still carry N/A rows citing local routes')
  // Point it at a route whose main-side provider calls the bridge.
  row.delivery.applicationService.routeRefs = ['POST /.sage/search']
  refreshSummary(matrix)
  assertIssue(matrix, 'host-n-a-over-bridge-route')
})

test('ADR-0427 D2: a host verified row must cite a reading that observed one of its own routes', () => {
  const matrix = clone()
  const row = matrix.states.find(item => item.delivery.hostIntegration?.status === 'verified')
  assert.ok(row, 'the shipped matrix keeps one genuine host verified row (session.streaming)')
  // Keep the evidence but strip the row of the route that evidence actually watched.
  row.delivery.applicationService.routeRefs = ['GET /.sage/settings']
  refreshSummary(matrix)
  assertIssue(matrix, 'host-verified-evidence-observes-no-row-route')
})

test('the shipped matrix carries no host N/A row over a bridge route', () => {
  const issues = validateMatrix(baseline, { ...options, isTrackedEvidence: gitTrackedEvidenceChecker(repoRoot) })
  assert.ok(
    !issues.some(issue => issue.code === 'host-n-a-over-bridge-route'),
    'the shipped matrix must be clean of this defect',
  )
})
