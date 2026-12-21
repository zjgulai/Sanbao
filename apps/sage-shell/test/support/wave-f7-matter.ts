import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strToU8, zipSync } from 'fflate'

import { createActionConfirmationStore } from '../../src/appservice/action-confirmations.js'
import { projectBusinessMatter, type BusinessMatterEvent } from '../../src/domain/business-matter.js'
import {
  encodeBusinessMatterEvents,
  rehydrateBusinessMatter,
  type BusinessMatterEventEnvelope,
} from '../../src/domain/business-matter-codec.js'
import { createDesktopStoreClient } from '../../src/main/commerce/desktop-store-client.js'
import { createExcelDiffEngine, sha256OfBytes } from '../../src/main/files/excel-diff-engine.js'
import { createAcceptanceWiring } from '../../src/main/matter/acceptance-wiring.js'
import { createDraftStore } from '../../src/main/matter/draft-store.js'
import { createMatterCustody } from '../../src/main/matter/matter-custody.js'
import { createMatterLifecycleEvents, type MatterLifecycleCommand } from '../../src/main/matter/matter-lifecycle-events.js'
import { mutateReviewStore, readReviewStore, retryReviewLifecycle } from '../../src/main/matter/review-store.js'
import { createApprovals } from '../../src/main/session/approvals.js'
import { createClarifications } from '../../src/main/session/clarifications.js'
import { createPlans } from '../../src/main/session/plans.js'
import {
  BUSINESS_MATTER_STORE_APPLICATION_ID, BUSINESS_MATTER_STORE_FILENAME, BUSINESS_MATTER_STORE_RELATIVE_DIRECTORY,
  BUSINESS_MATTER_STORE_USER_VERSION, openBusinessMatterEventStore,
} from '../../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../../src/profile/paths.js'
import { auditMatterSqlite, type MatterSqliteAudit } from './matter-sqlite-replay.js'

/** Exhaustive canonical inventory. Zero means unobserved, not a passed event. */
const EVENT_BOUNDARIES = {
  'matter-created': 'Real draft conversion through createMatterCustody.',
  'revision-entered': 'Custody creation and persisted plans.updateWithLifecycle.',
  'clarification-requested': 'Main-owned unscoped lifecycle request; no relay question or answer.',
  'decision-recorded': 'Blocked: no trusted human actor and requiresDecision action policy.',
  'session-op-recorded': 'Real review create/apply and Excel writeback/rollback; not artifact evidence.',
  'decision-revoked': 'Blocked: no previously approved canonical decision.',
  'attempt-started': 'Blocked: no real protected-effect admission, identity, runtime and dispatched session.',
  'attempt-failed': 'Blocked: no real started attempt and verified failed execution.',
  'attempt-succeeded': 'Blocked: no real started attempt and verified successful execution.',
  'attempt-dispatch-unknown': 'Blocked: no real dispatch with an uncertain outcome.',
  'revision-reconfirmed': 'Blocked: not failed-retry and no full compatibility publication; plans.accept is local.',
  'artifact-recorded': 'Blocked: no running attempt and main-owned artifact binding.',
  'receipt-recorded': 'Blocked: no trusted actor, attempt, artifact, digest or receipt context.',
  'matter-outcome-reviewed': 'Blocked: no delivered-observing state or independent outcome evidence.',
  'matter-stopped': 'Real stop request refused: current stage is not failed-retry.',
} satisfies Record<BusinessMatterEvent['type'], string>

function workbook(value: number): Buffer {
  return Buffer.from(zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData><row r="1"><c r="A1"><v>${String(value)}</v></c></row></sheetData></worksheet>`),
  }, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

function assertAudit(audit: MatterSqliteAudit, count: number, appends: number): void {
  assert.equal(audit.eventCount, count)
  assert.equal(audit.appendCount, appends)
  assert.equal(audit.stream.currentVersion, count)
  assert.equal(audit.stream.headDigestBytes, 32)
  assert.equal(audit.stream.headMatchesLastDigest, true)
  assert.equal(audit.digestChainValid, true)
  assert.equal(audit.rowsMatchCodec, true)
  assert.equal(audit.appendRangesCoverStream, true)
  assert.ok(audit.appendRanges.every(range => range.requestFingerprintBytes === 32))
  assert.deepEqual(audit.events.map(event => event.streamVersion), Array.from({ length: count }, (_, i) => i + 1))
}

type SqlRow = Record<string, unknown>

function sqlRow(value: unknown, context: string): SqlRow {
  if (typeof value !== 'object' || value === null) throw new Error(`${context}: row is missing`)
  return value as SqlRow
}

function rowString(row: SqlRow, column: string): string {
  const value = row[column]
  if (typeof value !== 'string') throw new Error(`SQLite column ${column} is not text: ${JSON.stringify(value)}`)
  return value
}

function rowNumber(row: SqlRow, column: string): number {
  const value = row[column]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`SQLite column ${column} is not an integer: ${JSON.stringify(value)}`)
  }
  return value
}

function rowBytes(row: SqlRow, column: string): Uint8Array {
  const value = row[column]
  if (!(value instanceof Uint8Array)) throw new Error(`SQLite column ${column} is not a blob`)
  return new Uint8Array(value)
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index])
}

function pragmaNumber(database: DatabaseSync, pragma: 'application_id' | 'user_version'): number {
  const row = database.prepare(`PRAGMA ${pragma}`).get()
  if (row === undefined) throw new Error(`PRAGMA ${pragma} returned no row`)
  const value = Object.values(row)[0]
  if (typeof value !== 'number') throw new Error(`PRAGMA ${pragma} is not numeric: ${JSON.stringify(value)}`)
  return value
}

/** Replay strictly from SQLite business_matter_events bytes through the production codec. */
function readMatterSqliteReplay(databasePath: string, matterId: string) {
  const database = new DatabaseSync(databasePath, {
    readOnly: true,
    enableForeignKeyConstraints: true,
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
    timeout: 75,
    readBigInts: false,
    returnArrays: false,
  })
  try {
    const applicationId = pragmaNumber(database, 'application_id')
    const userVersion = pragmaNumber(database, 'user_version')
    if (applicationId !== BUSINESS_MATTER_STORE_APPLICATION_ID || userVersion !== BUSINESS_MATTER_STORE_USER_VERSION) {
      throw new Error(`Unexpected SQLite schema identity during replay: ${String(applicationId)}/${String(userVersion)}`)
    }
    const streamRow = sqlRow(database.prepare(
      'SELECT matter_id, current_version FROM business_matter_streams WHERE matter_id = ?',
    ).get(matterId), 'business_matter_streams')
    if (rowString(streamRow, 'matter_id') !== matterId) throw new Error('SQLite replay stream matter_id mismatch')
    const currentVersion = rowNumber(streamRow, 'current_version')
    const rawEvents = database.prepare(
      'SELECT matter_id, stream_version, event_id, event_type, event_schema_version, occurred_at, payload_bytes FROM business_matter_events WHERE matter_id = ? ORDER BY stream_version ASC',
    ).all(matterId).map(row => sqlRow(row, 'business_matter_events'))
    if (rawEvents.length === 0) throw new Error('SQLite replay found no committed events')
    if (rawEvents.length !== currentVersion) throw new Error('SQLite replay event count does not match stream version')
    const envelopes: BusinessMatterEventEnvelope[] = rawEvents.map((row, index) => {
      if (rowString(row, 'matter_id') !== matterId) throw new Error('SQLite replay event matter_id mismatch')
      const streamVersion = rowNumber(row, 'stream_version')
      if (streamVersion !== index + 1) throw new Error(`SQLite replay stream version gap at ${String(index + 1)}`)
      const payloadBytes = rowBytes(row, 'payload_bytes')
      if (payloadBytes.byteLength === 0) throw new Error(`SQLite replay event ${String(streamVersion)} has empty payload`)
      return {
        matterId,
        streamVersion,
        eventId: rowString(row, 'event_id'),
        eventType: rowString(row, 'event_type'),
        eventSchemaVersion: rowNumber(row, 'event_schema_version'),
        occurredAt: rowString(row, 'occurred_at'),
        payloadBytes,
      }
    })
    const restored = rehydrateBusinessMatter(envelopes)
    const canonical = encodeBusinessMatterEvents(restored)
    if (canonical.length !== envelopes.length) throw new Error('Replayed event count changed during canonical encoding')
    for (const [index, source] of envelopes.entries()) {
      const encoded = canonical[index]
      if (encoded === undefined
        || encoded.matterId !== source.matterId
        || encoded.streamVersion !== source.streamVersion
        || encoded.eventId !== source.eventId
        || encoded.eventType !== source.eventType
        || encoded.eventSchemaVersion !== source.eventSchemaVersion
        || encoded.occurredAt !== source.occurredAt
        || !bytesEqual(encoded.payloadBytes, source.payloadBytes)) {
        throw new Error(`SQLite replay canonical payload mismatch at streamVersion ${String(source.streamVersion)}`)
      }
    }
    const events = envelopes.map(envelope => ({
      streamVersion: envelope.streamVersion,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
      eventSchemaVersion: envelope.eventSchemaVersion,
      occurredAt: envelope.occurredAt,
      payloadBytesHex: Buffer.from(envelope.payloadBytes).toString('hex'),
      payload: JSON.parse(Buffer.from(envelope.payloadBytes).toString('utf8')) as unknown,
    }))
    return {
      source: 'business_matter_events' as const,
      matterId,
      version: envelopes.length,
      events,
      projection: projectBusinessMatter(restored),
    }
  } finally {
    database.close()
  }
}

/**
 * Install beside matter-sqlite-replay.ts after its one-line audit export.
 * evidenceDirectory must be an isolated scratch directory supplied by the caller.
 * These are direct main-owned calls. This does NOT prove route admission, UI, live identity,
 * online commerce, expert execution, attempt execution, canonical acceptance or 15-event closure.
 * All strings supplied here are declared local test inputs, never authenticated actor/receipt facts.
 */
export async function runWaveF7MatterReplay(evidenceDirectory: string) {
  await mkdir(evidenceDirectory, { recursive: true, mode: 0o700 })
  // The SQLite store requires SagePaths.root to use its canonical physical path; macOS tmpdir() is /var -> /private/var.
  const canonicalEvidenceDirectory = await realpath(evidenceDirectory)
  const dir = await mkdtemp(join(canonicalEvidenceDirectory, 'matter-main-replay-'))
  let db: ReturnType<typeof openBusinessMatterEventStore> | undefined
  let custody: ReturnType<typeof createMatterCustody> | undefined
  try {
    const home = join(dir, 'home')
    const root = join(dir, 'Sage')
    const dataRoot = join(root, 'data')
    const workspace = join(dir, 'workspace')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(dataRoot, 'business-matter'), { recursive: true, mode: 0o700 })
    await mkdir(workspace, { mode: 0o700 })
    const clock = () => new Date().toISOString()
    const sagePaths = resolveSagePaths({ home, root, platform: process.platform })
    const databasePath = join(root, BUSINESS_MATTER_STORE_RELATIVE_DIRECTORY, BUSINESS_MATTER_STORE_FILENAME)
    const open = () => openBusinessMatterEventStore({ sagePaths, clock, maxStreamEvents: 32, maxPayloadBytes: 64 * 1024, busyTimeoutMs: 75 })

    // Local store gate is injected explicitly. No real sign-in/admission is asserted.
    const drafts = createDraftStore({ draftsDir: join(root, 'device-drafts'), now: clock, nextId: randomUUID, randomKey: () => randomBytes(32) })
    assert.equal(drafts.list(false).state, 'locked')
    const draftGate = drafts.create('Verify this local workbook and preserve the original bytes.', true)
    assert.equal(draftGate?.state, 'ready')
    if (draftGate?.state !== 'ready' || draftGate.drafts[0] === undefined) throw new Error('Local draft was not persisted')
    const draftId = draftGate.drafts[0].draftId
    const updatedDraft = drafts.update(draftId, { fields: {
      goal: 'Verify local review, writeback and rollback.', deliverable: 'A byte-verified restored workbook.',
      responsibility: 'Local test declaration; no authenticated human actor.', projectRef: '',
    } }, true)
    assert.equal(updatedDraft?.state, 'ready')
    const conversion = drafts.prepareConversion(draftId, true)
    assert.equal(conversion.state, 'ready')
    if (conversion.state !== 'ready') throw new Error('Real draft conversion prerequisites missing')
    const correlation = randomUUID()
    custody = createMatterCustody({ sagePaths, clock })
    const creation = custody.createMatter({ correlation, intent: {
      matterId: conversion.request.matterId, revisionId: conversion.request.revisionId,
      actionType: 'create-matter', actionScope: 'revision', origin: 'renderer-action', payload: conversion.request.payload,
    } })
    assert.ok(creation && 'receiptRef' in creation)
    if (!creation || !('receiptRef' in creation)) throw new Error('Custody did not return a real receipt')
    const matterId = creation.receiptRef
    assert.equal(matterId, `matter:${correlation}`)
    assert.ok(drafts.commitConversion(draftId, matterId))
    assert.equal(drafts.prepareConversion(draftId, true).state, 'already-converted')
    assert.deepEqual(custody.reconcileCreation({ draftId, correlation }), { state: 'settled', matterRef: matterId })
    custody.close()
    custody = undefined
    db = open()
    const lifecycle = createMatterLifecycleEvents(() => db)
    const loaded = () => {
      const value = db?.load(matterId)
      if (value?.kind !== 'loaded') throw new Error('Authoritative matter load failed')
      return value
    }
    const snapshot = () => ({ version: loaded().version, projection: projectBusinessMatter(loaded().matter) })
    const initial = snapshot()
    assert.equal(initial.version, 2)
    assert.equal(initial.projection.currentRevisionId, 'revision:1')
    assert.equal(initial.projection.stage, 'evidence')

    const confirmations = createActionConfirmationStore({ now: clock, nextId: randomUUID })
    const makePlans = () => createPlans({
      filePath: join(root, 'plans.json'), lifecycle, now: clock, nextId: randomUUID,
      premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
      confirmations: { store: confirmations, facts: () => ({ environmentRef: null }) },
    })
    const plans = makePlans()
    const createdPlan = plans.create({ matterRef: matterId, title: 'Verify workbook', steps: ['Review', 'Write back'] })
    assert.equal(createdPlan.state, 'ok')
    if (createdPlan.state !== 'ok') throw new Error('Plan creation failed')
    const planRequestId = randomUUID()
    const revisedPlan = plans.updateWithLifecycle({
      planId: createdPlan.planId, title: 'Verify and restore workbook', steps: ['Review', 'Write back', 'Roll back'],
      context: { requestId: planRequestId, occurredAt: clock(), changeReason: 'Verify rollback against the original bytes.' },
    })
    assert.equal(revisedPlan.lifecycle.kind, 'appended')
    if (revisedPlan.lifecycle.kind !== 'appended') throw new Error('Plan revision was not committed')
    const revisionId = revisedPlan.lifecycle.state.currentRevisionId
    if (revisionId === undefined) throw new Error('Plan revision has no canonical identity')
    const planAcceptance = plans.accept({ planId: createdPlan.planId })
    assert.equal(planAcceptance.state, 'ok')
    assert.equal(snapshot().version, 3)
    assert.equal(snapshot().projection.revisions[1]?.predecessorRevisionId, 'revision:1')

    let bridgeCalls = 0
    let networkCalls = 0
    const noBridge = async () => { bridgeCalls++; throw new Error('No real relay session; bridge must not run') }
    const bindingsFile = join(root, 'session-bindings.json')
    const approvals = createApprovals({ bindingsFile, now: clock, callBridge: noBridge })
    const approvalRead = await approvals.read({ matterRef: matterId })
    const approvalAnswer = await approvals.answer({ matterRef: matterId, requestId: randomUUID(), outcome: 'allowed-once' })
    assert.deepEqual(approvalAnswer, { state: 'refused', code: 'approval-no-session' })
    assert.equal(approvalRead.state, 'no-session')
    assert.deepEqual(approvalRead.pending, [])
    assert.deepEqual(approvalRead.receipts, [])
    const clarificationStore = createClarifications({ bindingsFile, now: clock, callBridge: noBridge })
    const clarificationRead = await clarificationStore.read({ matterRef: matterId })
    const clarificationAnswer = await clarificationStore.answer({ matterRef: matterId, requestId: randomUUID(), answers: [] })
    assert.equal(clarificationRead.state, 'no-session')
    assert.deepEqual(clarificationRead.pending, [])
    assert.deepEqual(clarificationRead.receipts, [])
    assert.deepEqual(clarificationAnswer, { state: 'refused', code: 'clarification-no-session' })
    const quote = await createDesktopStoreClient({
      accessToken: () => null, rootGeneration: () => null,
      fetchImpl: async () => { networkCalls++; throw new Error('Signed-out quote must not use network') },
    }).act({ action: 'store-quote', workflow: 'data-collect' })
    assert.deepEqual(quote, { state: 'refused', code: 'cloud-signed-out' })
    assert.equal(bridgeCalls, 0)
    assert.equal(networkCalls, 0)
    assert.equal(snapshot().version, 3)

    // expertIds is a local report declaration. No expert execution or trusted reviewer is claimed.
    const reviewCreated = mutateReviewStore(root, {
      kind: 'report-create', matterId, verdict: 'Local rollback verification required', expertIds: ['AGT-044'],
      findings: [{ category: 'Integrity', severity: 'high', quote: 'Original bytes must survive writeback.', suggestion: 'Roll back and compare bytes.', basis: 'Local test input' }],
    }, lifecycle)
    assert.equal(reviewCreated.state, 'saved')
    if (reviewCreated.state !== 'saved') throw new Error('Review report was not saved')
    assert.equal(reviewCreated.lifecycle, 'appended')
    const reviewBefore = readReviewStore(root)
    if (reviewBefore.state !== 'read') throw new Error('Review store unreadable')
    const finding = reviewBefore.findings.find(item => item.reportId === reviewCreated.id)
    if (finding === undefined) throw new Error('Real persisted finding missing')
    const reviewApplied = mutateReviewStore(root, { kind: 'finding-apply', findingId: finding.findingId }, lifecycle)
    assert.equal(reviewApplied.state, 'saved')
    if (reviewApplied.state !== 'saved') throw new Error('Review finding was not applied')
    assert.equal(reviewApplied.lifecycle, 'appended')
    const reviewDuplicate = mutateReviewStore(root, { kind: 'finding-apply', findingId: finding.findingId }, lifecycle)
    assert.equal(reviewDuplicate.state, 'rejected')
    if (reviewDuplicate.state !== 'rejected') throw new Error('Duplicate finding was not refused')
    assert.equal(reviewDuplicate.code, 'finding-closed')
    assert.equal(snapshot().version, 5)

    const original = workbook(1)
    const candidate = workbook(2)
    const target = join(workspace, 'report.xlsx')
    await writeFile(target, original)
    await writeFile(join(workspace, 'report.draft.xlsx'), candidate)
    const excel = createExcelDiffEngine({ dataRoot, lifecycle })
    const opened = excel.prepare({ matterRef: matterId, workspaceRoot: workspace, path: 'report.xlsx' })
    assert.equal(opened.state, 'opened')
    if (opened.state !== 'opened') throw new Error('Real Excel diff could not be prepared')
    const reviewId = opened.review.reviewId
    const excelWrite = excel.confirm(reviewId, matterId)
    assert.equal(excelWrite.state, 'written')
    if (excelWrite.state !== 'written') throw new Error('Real Excel writeback failed')
    assert.equal(excelWrite.ledger, 'recorded')
    assert.equal(excelWrite.canonical?.kind, 'appended')
    const written = await readFile(target)
    assert.ok(written.equals(candidate))
    assert.ok(!written.equals(original))
    const excelRollback = excel.rollback(reviewId, matterId)
    assert.equal(excelRollback.state, 'undone')
    if (excelRollback.state !== 'undone') throw new Error('Real Excel rollback failed')
    assert.equal(excelRollback.ledger, 'recorded')
    assert.equal(excelRollback.canonical?.kind, 'appended')
    const restored = await readFile(target)
    assert.ok(restored.equals(original))
    assert.equal(snapshot().version, 7)

    const acceptance = createAcceptanceWiring(sagePaths, lifecycle)
    const localReturn = acceptance.acceptanceDecide({
      matterRef: matterId, outcome: 'returned', reason: 'The workbook was rolled back and matches the original bytes.', artifactVersion: null, lock: false,
    })
    assert.equal(localReturn.state, 'saved')
    const invalidAcceptance = acceptance.acceptanceDecide({ matterRef: matterId, outcome: 'accepted', reason: 'No trusted artifact is available.', artifactVersion: null, lock: true })
    assert.equal(invalidAcceptance.state, 'refused')
    const acceptanceBefore = acceptance.acceptance()
    assert.equal(snapshot().version, 7)

    const clarificationCommand: Extract<MatterLifecycleCommand, { type: 'clarification-requested' }> = {
      type: 'clarification-requested', input: {
        eventId: randomUUID(), occurredAt: clock(), revisionId, actionScope: undefined,
        reason: 'Rollback is verified. No trusted execution, artifact or receipt binding exists for delivery.',
      },
    }
    const clarificationRequested = lifecycle.record(matterId, revisionId, clarificationCommand)
    assert.equal(clarificationRequested.kind, 'appended')
    custody = createMatterCustody({ sagePaths, clock })
    const stopped = custody.stopMatter({ matterRef: matterId, revisionId, eventId: randomUUID(), occurredAt: clock(), reason: 'No failed-retry execution exists.' })
    assert.deepEqual(stopped, { kind: 'blocked' })
    custody.close()
    custody = undefined
    const beforeRestart = snapshot()
    const reviewBeforeRestart = readReviewStore(root)
    assert.equal(reviewBeforeRestart.state, 'read')
    if (reviewBeforeRestart.state !== 'read') throw new Error('Review store unreadable before restart')
    const codecBeforeRestart = encodeBusinessMatterEvents(loaded().matter)
    assert.equal(beforeRestart.version, 8)
    assert.equal(beforeRestart.projection.stage, 'clarification')
    assert.equal(beforeRestart.projection.pendingClarification?.eventId, clarificationCommand.input.eventId)
    for (const field of ['decisions', 'attempts', 'artifacts', 'receipts', 'outcomeReviews'] as const) assert.deepEqual(beforeRestart.projection[field], [])
    assert.equal(beforeRestart.projection.activeAttemptId, undefined)
    assert.equal(beforeRestart.projection.conclusion, undefined)
    assert.deepEqual(codecBeforeRestart.map(event => event.eventType), [
      'matter-created', 'revision-entered', 'revision-entered', 'session-op-recorded',
      'session-op-recorded', 'session-op-recorded', 'session-op-recorded', 'clarification-requested',
    ])
    assert.deepEqual(beforeRestart.projection.sessionOps.map(op => op.op), ['review.report-create', 'review.finding-apply', 'excel-writeback', 'excel-rollback'])
    db.close()
    db = undefined
    const auditBeforeRestart = auditMatterSqlite(databasePath, matterId, codecBeforeRestart)
    assertAudit(auditBeforeRestart, 8, 7)
    db = open()
    const afterRestart = snapshot()
    assert.deepEqual(afterRestart, beforeRestart)
    assert.deepEqual(encodeBusinessMatterEvents(loaded().matter), codecBeforeRestart)
    assert.deepEqual(createAcceptanceWiring(sagePaths, lifecycle).acceptance(), acceptanceBefore)
    const reviewAfterRestart = readReviewStore(root)
    assert.equal(reviewAfterRestart.state, 'read')
    if (reviewAfterRestart.state !== 'read') throw new Error('Review store unreadable after restart')
    assert.deepEqual(reviewAfterRestart.reports, reviewBeforeRestart.reports)
    assert.deepEqual(reviewAfterRestart.findings, reviewBeforeRestart.findings)
    const restartedDrafts = createDraftStore({ draftsDir: join(root, 'device-drafts'), now: clock, nextId: randomUUID, randomKey: () => randomBytes(32) })
    const restartedDraftGate = restartedDrafts.list(true)
    assert.equal(restartedDraftGate.state, 'ready')
    if (restartedDraftGate.state !== 'ready') throw new Error('Sealed draft did not reopen')
    assert.equal(restartedDraftGate.drafts[0]?.matterRef, matterId)
    assert.equal(restartedDraftGate.drafts[0]?.status, 'converted')
    assert.ok((await readFile(target)).equals(original))
    db.close()
    db = undefined
    const auditAfterRestart = auditMatterSqlite(databasePath, matterId, codecBeforeRestart)
    assert.deepEqual(auditAfterRestart, auditBeforeRestart)
    db = open()
    const retryPlan = makePlans().retryUpdateLifecycle({ planId: createdPlan.planId, requestId: planRequestId })
    assert.equal(retryPlan.lifecycle.kind, 'replayed')
    const retryReview = retryReviewLifecycle(root, reviewCreated.id, lifecycle)
    assert.deepEqual(retryReview, [])
    const retryExcel = createExcelDiffEngine({ dataRoot, lifecycle })
    const retryWrite = retryExcel.retryLifecycle(reviewId, 'write', matterId)
    const retryRollback = retryExcel.retryLifecycle(reviewId, 'rollback', matterId)
    assert.equal(retryWrite.kind, 'replayed')
    assert.equal(retryRollback.kind, 'replayed')
    const retryClarification = lifecycle.record(matterId, revisionId, clarificationCommand)
    assert.equal(retryClarification.kind, 'replayed')
    const conflictingClarification = lifecycle.record(matterId, revisionId, {
      ...clarificationCommand, input: { ...clarificationCommand.input, reason: 'Different input for the committed event identifier.' },
    })
    assert.deepEqual(conflictingClarification, { kind: 'blocked' })
    assert.deepEqual(snapshot(), beforeRestart)
    const finalCodec = encodeBusinessMatterEvents(loaded().matter)
    assert.deepEqual(finalCodec, codecBeforeRestart)
    db.close()
    db = undefined
    const auditAfterRetries = auditMatterSqlite(databasePath, matterId, finalCodec)
    assert.deepEqual(auditAfterRetries, auditBeforeRestart)
    const events = finalCodec.map(event => ({
      streamVersion: event.streamVersion, eventId: event.eventId, eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion, occurredAt: event.occurredAt,
      payloadBytesHex: Buffer.from(event.payloadBytes).toString('hex'),
      payload: JSON.parse(Buffer.from(event.payloadBytes).toString('utf8')) as unknown,
      origin: 'main-production-port' as const,
    }))
    const canonicalInventory = Object.entries(EVENT_BOUNDARIES).map(([type, boundary]) => ({
      type, boundary, count: events.filter(event => event.eventType === type).length,
      eventIds: events.filter(event => event.eventType === type).map(event => event.eventId),
    }))
    assert.equal(canonicalInventory.length, 15)
    const sqliteReplay = readMatterSqliteReplay(databasePath, matterId)
    assert.equal(sqliteReplay.matterId, matterId)
    assert.equal(sqliteReplay.version, beforeRestart.version)
    assert.deepEqual(sqliteReplay.projection, beforeRestart.projection)
    assert.deepEqual(sqliteReplay.projection, afterRestart.projection)
    assert.deepEqual(
      sqliteReplay.events,
      events.map(({ origin: _origin, ...event }) => event),
    )
    return {
      complete: false as const, matterId, eventCount: events.length, eventTypeCount: canonicalInventory.filter(item => item.count > 0).length,
      appendCount: auditAfterRetries.appendCount, canonicalInventory, events, beforeRestart, afterRestart, sqliteReplay,
      sqliteAudit: { beforeRestart: auditBeforeRestart, afterRestart: auditAfterRestart, afterRetries: auditAfterRetries },
      operations: {
        creation, initial, draftId, plan: { created: createdPlan, revised: revisedPlan, accepted: planAcceptance, retry: retryPlan },
        approvals: { read: approvalRead, answer: approvalAnswer }, relayClarifications: { read: clarificationRead, answer: clarificationAnswer },
        quote, bridgeCalls, networkCalls, review: { created: reviewCreated, applied: reviewApplied, duplicate: reviewDuplicate, retry: retryReview },
        excel: { write: excelWrite, rollback: excelRollback, retryWrite, retryRollback, originalHash: sha256OfBytes(original), candidateHash: sha256OfBytes(candidate), writtenHash: sha256OfBytes(written), restoredHash: sha256OfBytes(restored) },
        acceptance: { returned: localReturn, invalid: invalidAcceptance, snapshot: acceptanceBefore, canonicalReceipt: 'not-submitted-missing-trusted-context' },
        clarificationRequested, retryClarification, conflictingClarification, stopped,
      },
      boundaries: [
        'Direct main-owned production services; route admission and renderer UI are not verified.',
        'The isolated draft ready gate is injected; no authenticated identity is asserted.',
        'No backend business-action declaration exists; approval/clarification execute only no-session refusals.',
        'The signed-out quote refusal is real but has no matter-bound quote receipt.',
        'Review input is local test data; no expert execution, authenticated reviewer or canonical artifact is asserted.',
        'Excel session operations and local acceptance decisions are not canonical artifacts or receipts.',
        'No online attempt or Store reservation/release/refund reconciliation is available.',
        'Unobserved canonical event classes remain blocked. This is not full end-to-end closure.',
      ],
    }
  } finally {
    custody?.close()
    db?.close()
    await rm(dir, { recursive: true, force: true })
  }
}
