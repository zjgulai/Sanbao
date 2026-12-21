import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strToU8, zipSync } from 'fflate'

import { createActionConfirmationStore } from '../../src/appservice/action-confirmations.js'
import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import { handleSageServiceRequest } from '../../src/appservice/route-skeleton.js'
import { projectBusinessMatter, type BusinessMatterProjection } from '../../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../../src/domain/business-matter-codec.js'
import { createSageAppServiceProviders } from '../../src/main/app-service.js'
import { createExcelDiffEngine } from '../../src/main/files/excel-diff-engine.js'
import { createExcelDiffWiring } from '../../src/main/files/excel-diff-wiring.js'
import { createKnowledgeAndCollaborationWiring } from '../../src/main/main-collaboration-knowledge-wiring.js'
import { createAcceptanceWiring } from '../../src/main/matter/acceptance-wiring.js'
import { createMatterCustody } from '../../src/main/matter/matter-custody.js'
import { createMatterLifecycleEvents } from '../../src/main/matter/matter-lifecycle-events.js'
import { readReviewStore, retryReviewLifecycle } from '../../src/main/matter/review-store.js'
import { createPlans } from '../../src/main/session/plans.js'
import {
  BUSINESS_MATTER_STORE_APPLICATION_ID,
  BUSINESS_MATTER_STORE_FILENAME,
  BUSINESS_MATTER_STORE_RELATIVE_DIRECTORY,
  BUSINESS_MATTER_STORE_USER_VERSION,
  computeBusinessMatterCommittedEventDigest,
  openBusinessMatterEventStore,
} from '../../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../../src/profile/paths.js'

const MATTER_ID = 'matter:sqlite-replay'
const CALLER = { correlation: 'sqlite-replay' } as const

function workbook(value: number): Buffer {
  const files = {
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData><row r="1"><c r="A1"><v>${String(value)}</v></c></row></sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

interface Snapshot {
  readonly version: number
  readonly projection: BusinessMatterProjection
}

type SavedReview = { readonly state: 'saved'; readonly id: string; readonly savedAt: string; readonly lifecycle?: string }
type RejectedReview = { readonly state: 'rejected'; readonly code: string }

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

function rowNullableBytes(row: SqlRow, column: string): Uint8Array | null {
  const value = row[column]
  if (value === null) return null
  if (!(value instanceof Uint8Array)) throw new Error(`SQLite column ${column} is not a nullable blob`)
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

export interface MatterSqliteAudit {
  readonly schema: { readonly applicationId: number; readonly userVersion: number }
  readonly stream: {
    readonly matterId: string
    readonly currentVersion: number
    readonly headDigestBytes: number
    readonly headMatchesLastDigest: boolean
    readonly createdAt: string
    readonly updatedAt: string
  }
  readonly eventCount: number
  readonly appendCount: number
  readonly digestChainValid: boolean
  readonly rowsMatchCodec: boolean
  readonly appendRangesCoverStream: boolean
  readonly appendRanges: readonly {
    readonly appendId: string
    readonly firstVersion: number
    readonly lastVersion: number
    readonly requestFingerprintBytes: number
    readonly committedAt: string
  }[]
  readonly events: readonly {
    readonly streamVersion: number
    readonly eventId: string
    readonly eventType: string
    readonly eventSchemaVersion: number
    readonly occurredAt: string
    readonly recordedAt: string
    readonly payloadBytes: number
    readonly previousDigestBytes: number | null
    readonly eventDigestHex: string
  }[]
}

export function auditMatterSqlite(
  databasePath: string,
  matterId: string,
  codecEvents: ReturnType<typeof encodeBusinessMatterEvents>,
): MatterSqliteAudit {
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
      throw new Error(`Unexpected SQLite schema identity: ${String(applicationId)}/${String(userVersion)}`)
    }
    const streamRow = sqlRow(database.prepare(
      'SELECT matter_id, current_version, head_digest, created_at, updated_at FROM business_matter_streams WHERE matter_id = ?',
    ).get(matterId), 'business_matter_streams')
    const rawEvents = database.prepare(
      'SELECT stream_version, event_id, event_type, event_schema_version, occurred_at, recorded_at, payload_bytes, previous_digest, event_digest FROM business_matter_events WHERE matter_id = ? ORDER BY stream_version ASC',
    ).all(matterId).map((row) => sqlRow(row, 'business_matter_events'))
    const rawAppends = database.prepare(
      'SELECT append_id, request_fingerprint, first_version, last_version, committed_at FROM business_matter_appends WHERE matter_id = ? ORDER BY first_version ASC, append_id ASC',
    ).all(matterId).map((row) => sqlRow(row, 'business_matter_appends'))

    const headDigest = rowBytes(streamRow, 'head_digest')
    const currentVersion = rowNumber(streamRow, 'current_version')
    const storedMatterId = rowString(streamRow, 'matter_id')
    let digestChainValid = true
    let previousDigest: Uint8Array | null = null
    const events = rawEvents.map((row, index) => {
      const streamVersion = rowNumber(row, 'stream_version')
      const eventId = rowString(row, 'event_id')
      const eventType = rowString(row, 'event_type')
      const eventSchemaVersion = rowNumber(row, 'event_schema_version')
      const occurredAt = rowString(row, 'occurred_at')
      const recordedAt = rowString(row, 'recorded_at')
      const payloadBytes = rowBytes(row, 'payload_bytes')
      const previousBytes = rowNullableBytes(row, 'previous_digest')
      const eventDigest = rowBytes(row, 'event_digest')
      const computed = computeBusinessMatterCommittedEventDigest({
        matterId: storedMatterId,
        streamVersion,
        eventId,
        eventType,
        eventSchemaVersion,
        occurredAt,
        recordedAt,
        payloadBytes,
        previousDigest: previousBytes,
      })
      if (streamVersion !== index + 1) digestChainValid = false
      if (streamVersion === 1) {
        if (previousBytes !== null || previousDigest !== null) digestChainValid = false
      } else if (previousBytes === null || previousDigest === null || !bytesEqual(previousBytes, previousDigest)) {
        digestChainValid = false
      }
      if (eventDigest.byteLength !== 32 || !bytesEqual(eventDigest, computed)) digestChainValid = false
      previousDigest = eventDigest
      return {
        streamVersion, eventId, eventType, eventSchemaVersion, occurredAt, recordedAt,
        payloadBytes: payloadBytes.byteLength, previousDigestBytes: previousBytes?.byteLength ?? null,
        eventDigestHex: Buffer.from(eventDigest).toString('hex'),
      }
    })
    const lastEvent = rawEvents.at(-1)
    const headMatchesLastDigest = lastEvent !== undefined
      && currentVersion === rawEvents.length
      && bytesEqual(headDigest, rowBytes(lastEvent, 'event_digest'))
    if (!headMatchesLastDigest) digestChainValid = false

    const codecEventsTyped = codecEvents
    let rowsMatchCodec = rawEvents.length === codecEventsTyped.length && rawEvents.length === currentVersion
    if (rowsMatchCodec) {
      for (let index = 0; index < rawEvents.length; index += 1) {
        const row = rawEvents[index]
        const codecEvent = codecEventsTyped[index]
        if (row === undefined || codecEvent === undefined) {
          rowsMatchCodec = false
          break
        }
        if (rowNumber(row, 'stream_version') !== codecEvent.streamVersion
          || rowString(row, 'event_id') !== codecEvent.eventId
          || rowString(row, 'event_type') !== codecEvent.eventType
          || rowNumber(row, 'event_schema_version') !== codecEvent.eventSchemaVersion
          || rowString(row, 'occurred_at') !== codecEvent.occurredAt
          || !bytesEqual(rowBytes(row, 'payload_bytes'), codecEvent.payloadBytes)) {
          rowsMatchCodec = false
          break
        }
      }
    }

    const appendRanges = rawAppends.map((row) => ({
      appendId: rowString(row, 'append_id'),
      firstVersion: rowNumber(row, 'first_version'),
      lastVersion: rowNumber(row, 'last_version'),
      requestFingerprintBytes: rowBytes(row, 'request_fingerprint').byteLength,
      committedAt: rowString(row, 'committed_at'),
    }))
    let expectedVersion = 1
    let appendRangesCoverStream = appendRanges.length > 0
    for (const range of appendRanges) {
      if (range.firstVersion !== expectedVersion || range.lastVersion < range.firstVersion
        || range.requestFingerprintBytes !== 32) {
        appendRangesCoverStream = false
        break
      }
      expectedVersion = range.lastVersion + 1
    }
    if (appendRangesCoverStream && expectedVersion - 1 !== currentVersion) appendRangesCoverStream = false

    return {
      schema: { applicationId, userVersion },
      stream: {
        matterId: storedMatterId,
        currentVersion,
        headDigestBytes: headDigest.byteLength,
        headMatchesLastDigest,
        createdAt: rowString(streamRow, 'created_at'),
        updatedAt: rowString(streamRow, 'updated_at'),
      },
      eventCount: rawEvents.length,
      appendCount: appendRanges.length,
      digestChainValid,
      rowsMatchCodec,
      appendRangesCoverStream,
      appendRanges,
      events,
    }
  } finally {
    database.close()
  }
}

export interface MatterSqliteReplayEvidence {
  readonly events: readonly {
    readonly streamVersion: number
    readonly eventId: string
    readonly eventType: string
    readonly occurredAt: string
    readonly origin: 'fixture' | 'runtime'
    readonly payload: unknown
  }[]
  readonly beforeRestart: Snapshot
  readonly afterRestart: Snapshot
  readonly operations: {
    readonly plan: {
      readonly revised: ReturnType<ReturnType<typeof createPlans>['updateWithLifecycle']>
      readonly accepted: ReturnType<ReturnType<typeof createPlans>['accept']>
      readonly revisionId: string
    }
    /** A real local decision; no canonical artifact/receipt is inferred from it. */
    readonly acceptance: ReturnType<ReturnType<typeof createAcceptanceWiring>['acceptanceDecide']>
    readonly excel: {
      readonly write: Extract<ReturnType<ReturnType<typeof createExcelDiffWiring>['providers']['excelDiffConfirm']>, { state: 'written' }>
      readonly rollback: Extract<ReturnType<ReturnType<typeof createExcelDiffWiring>['providers']['excelDiffConfirm']>, { state: 'undone' }>
      readonly bytes: { readonly writeMatchesDraft: boolean; readonly writeDiffersFromOriginal: boolean; readonly rollbackMatchesOriginal: boolean }
      readonly retryWrite: ReturnType<ReturnType<typeof createExcelDiffEngine>['retryLifecycle']>
      readonly retryRollback: ReturnType<ReturnType<typeof createExcelDiffEngine>['retryLifecycle']>
    }
    readonly review: {
      readonly created: SavedReview
      readonly applied: SavedReview
      readonly duplicate: RejectedReview
      readonly retry: ReturnType<typeof retryReviewLifecycle>
    }
    readonly versionAfterDuplicate: number
    readonly versionAfterRetries: number
  }
  readonly sqliteAudit: {
    readonly beforeRestart: MatterSqliteAudit
    readonly afterRestart: MatterSqliteAudit
    readonly afterRetries: MatterSqliteAudit
  }
}

function requireSaved(value: unknown): SavedReview {
  if (typeof value !== 'object' || value === null || !('state' in value) || value.state !== 'saved'
    || !('id' in value) || typeof value.id !== 'string' || !('savedAt' in value) || typeof value.savedAt !== 'string') {
    throw new Error(`Review was not saved: ${JSON.stringify(value)}`)
  }
  return value as SavedReview
}

/** Runs with a test-only Electron window seam; all stores, routes, and file operations are real. */
export async function runMatterSqliteReplay(): Promise<MatterSqliteReplayEvidence> {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'sage-matter-replay-'))
  let db: ReturnType<typeof openBusinessMatterEventStore> | undefined
  let custody: ReturnType<typeof createMatterCustody> | undefined
  let excel: ReturnType<typeof createExcelDiffWiring> | undefined
  try {
    const home = join(dir, 'home')
    const root = join(dir, 'Sage')
    const dataRoot = join(root, 'data')
    const workspace = join(dir, 'workspace')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(dataRoot, 'business-matter'), { mode: 0o700, recursive: true })
    await mkdir(workspace, { mode: 0o700 })
    const sagePaths = resolveSagePaths({ home, root, platform: process.platform })
    const databasePath = join(sagePaths.root, BUSINESS_MATTER_STORE_RELATIVE_DIRECTORY, BUSINESS_MATTER_STORE_FILENAME)
    const open = () => openBusinessMatterEventStore({
      sagePaths, maxStreamEvents: 32, maxPayloadBytes: 64 * 1024, busyTimeoutMs: 75,
      clock: () => new Date().toISOString(),
    })
    const clock = () => new Date().toISOString()
    custody = createMatterCustody({ sagePaths, clock })
    const matter = custody.createMatter({ correlation: CALLER.correlation, intent: {
      matterId: 'draft:sqlite-replay', revisionId: 'draft-revision:1', actionType: 'create-matter',
      actionScope: 'revision', origin: 'renderer-action',
      payload: { goal: 'Exercise local Excel and review operations.', deliverable: 'A reviewed workbook.', responsibleParty: 'sqlite-replay-owner' },
    } })
    if (matter?.receiptRef !== MATTER_ID || 'denied' in matter) throw new Error(`Custody create failed: ${JSON.stringify(matter)}`)
    custody.close()
    custody = undefined
    db = open()
    const lifecycle = createMatterLifecycleEvents(() => db)
    const planClock = () => new Date().toISOString()
    let planSequence = 0
    const confirmations = createActionConfirmationStore({ now: planClock, nextId: () => `confirmation:${String(++planSequence)}` })
    const plans = createPlans({
      filePath: join(root, 'plans.json'), lifecycle, now: planClock, nextId: () => `plan:${String(++planSequence)}`,
      premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
      confirmations: { store: confirmations, facts: () => ({ environmentRef: null }) },
    })
    const createdPlan = plans.create({ matterRef: MATTER_ID, title: 'Review workbook', steps: ['Review', 'Write back'] })
    if (createdPlan.state !== 'ok') throw new Error(`Plan create failed: ${JSON.stringify(createdPlan)}`)
    const revised = plans.updateWithLifecycle({
      planId: createdPlan.planId, title: 'Review and roll back workbook', steps: ['Review', 'Write back', 'Roll back'],
      context: { requestId: 'request:sqlite-replay-plan-revision', occurredAt: planClock(), changeReason: 'Add an explicit rollback verification step.' },
    })
    if (revised.lifecycle.kind !== 'appended') throw new Error(`Plan lifecycle append failed: ${JSON.stringify(revised)}`)
    const revisionId = revised.lifecycle.state.currentRevisionId
    const accepted = plans.accept({ planId: createdPlan.planId })
    if (accepted.state !== 'ok') throw new Error(`Plan accept failed: ${JSON.stringify(accepted)}`)
    const wiring = createKnowledgeAndCollaborationWiring(sagePaths, { lifecycle })
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'local', retryable: false },
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out' as const, displayName: null }), identitySession: () => null, signOut: () => undefined } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: CALLER, framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      ...wiring.reviewWiring,
    })
    const call = async (body: unknown): Promise<unknown> => {
      const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/reviews', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      }), { callerBinding: CALLER, providers: providers as ReturnType<typeof createUnavailableFirstService> })
      if (response.status !== 200) throw new Error(`Review route status: ${String(response.status)}`)
      return response.json() as Promise<unknown>
    }
    const created = requireSaved(await call({
      action: 'report-create', matterId: MATTER_ID, verdict: 'Needs revision', expertIds: ['AGT-044'],
      findings: [{ category: 'Policy', severity: 'high', quote: 'Unverified claim', suggestion: 'Remove claim', basis: 'Local review' }],
    }))
    const store = readReviewStore(root)
    const finding = store.state === 'read' ? store.findings[0] : undefined
    if (finding === undefined) throw new Error('Persisted finding missing')
    const applied = requireSaved(await call({ action: 'finding-apply', findingId: finding.findingId }))
    const duplicateValue = await call({ action: 'finding-apply', findingId: finding.findingId })
    if (typeof duplicateValue !== 'object' || duplicateValue === null || !('state' in duplicateValue)
      || duplicateValue.state !== 'rejected' || !('code' in duplicateValue) || typeof duplicateValue.code !== 'string') {
      throw new Error(`Expected rejected duplicate: ${JSON.stringify(duplicateValue)}`)
    }
    const duplicate: RejectedReview = { state: 'rejected', code: duplicateValue.code }

    const original = workbook(1)
    const draft = workbook(2)
    const target = join(workspace, 'report.xlsx')
    await writeFile(target, original)
    await writeFile(join(workspace, 'report.draft.xlsx'), draft)
    excel = createExcelDiffWiring({
      dataRoot, parentWindow: () => null,
      trustedWorkspaceRoot: (matterRef) => matterRef === MATTER_ID ? workspace : undefined,
      artifactOf: () => undefined, lifecycle,
    })
    const opened = excel.providers.excelDiffLocal({ action: 'open', matterRef: MATTER_ID, path: 'report.xlsx' })
    if (opened.state !== 'opened') throw new Error(`Excel open failed: ${JSON.stringify(opened)}`)
    const reviewId = opened.review.reviewId
    const write = excel.providers.excelDiffConfirm({ reviewId, admittedMatterRef: MATTER_ID })
    if (write.state !== 'written') throw new Error(`Excel write failed: ${JSON.stringify(write)}`)
    const written = await readFile(target)
    const rollback = excel.providers.excelDiffConfirm({ action: 'rollback', snapshotId: reviewId, admittedMatterRef: MATTER_ID })
    if (rollback.state !== 'undone') throw new Error(`Excel rollback failed: ${JSON.stringify(rollback)}`)
    const restored = await readFile(target)
    const acceptance = createAcceptanceWiring(sagePaths, lifecycle).acceptanceDecide({
      matterRef: MATTER_ID, outcome: 'returned', reason: 'The workbook was rolled back.', artifactVersion: null, lock: false,
    })
    if (acceptance.state !== 'saved') throw new Error(`Acceptance save failed: ${JSON.stringify(acceptance)}`)
    const loadedMatter = () => {
      const loaded = db?.load(MATTER_ID)
      if (loaded?.kind !== 'loaded') throw new Error(`SQLite load failed: ${JSON.stringify(loaded)}`)
      return loaded
    }
    const snapshot = (): Snapshot => {
      const loaded = loadedMatter()
      return { version: loaded.version, projection: projectBusinessMatter(loaded.matter) }
    }
    const codecEvents = (): ReturnType<typeof encodeBusinessMatterEvents> => encodeBusinessMatterEvents(loadedMatter().matter)
    const beforeRestart = snapshot()
    const codecBeforeRestart = codecEvents()
    const versionAfterDuplicate = beforeRestart.version
    db.close()
    db = undefined
    const auditBeforeRestart = auditMatterSqlite(databasePath, MATTER_ID, codecBeforeRestart)
    db = open()
    const afterRestart = snapshot()
    const codecAfterRestart = codecEvents()
    db.close()
    db = undefined
    const auditAfterRestart = auditMatterSqlite(databasePath, MATTER_ID, codecAfterRestart)
    db = open()
    const retryEngine = createExcelDiffEngine({ dataRoot, lifecycle })
    const retryWrite = retryEngine.retryLifecycle(reviewId, 'write', MATTER_ID)
    const retryRollback = retryEngine.retryLifecycle(reviewId, 'rollback', MATTER_ID)
    const retry = retryReviewLifecycle(root, created.id, lifecycle)
    const versionAfterRetries = snapshot().version
    const loaded = loadedMatter()
    const codecAfterRetries = encodeBusinessMatterEvents(loaded.matter)
    db.close()
    db = undefined
    const auditAfterRetries = auditMatterSqlite(databasePath, MATTER_ID, codecAfterRetries)
    const events = codecAfterRetries.map((event) => ({
      streamVersion: event.streamVersion, eventId: event.eventId, eventType: event.eventType, occurredAt: event.occurredAt,
      origin: 'runtime' as const,
      payload: JSON.parse(Buffer.from(event.payloadBytes).toString('utf8')) as unknown,
    }))
    return {
      events, beforeRestart, afterRestart,
      operations: {
        plan: { revised, accepted, revisionId }, acceptance,
        excel: { write, rollback, bytes: { writeMatchesDraft: written.equals(draft), writeDiffersFromOriginal: !written.equals(original), rollbackMatchesOriginal: restored.equals(original) }, retryWrite, retryRollback },
        review: { created, applied, duplicate, retry }, versionAfterDuplicate, versionAfterRetries,
      },
      sqliteAudit: { beforeRestart: auditBeforeRestart, afterRestart: auditAfterRestart, afterRetries: auditAfterRetries },
    }
  } finally {
    custody?.close()
    excel?.close()
    db?.close()
    await rm(dir, { recursive: true, force: true })
  }
}
