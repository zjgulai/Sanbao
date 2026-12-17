/**
 * W51-T07 / WP-D03-01: PRD 附件 11.02 EX-12 判据到账本公开接口的显式映射。
 *
 * 只调用 `business-matter-event-store.ts` 与 `business-matter-codec.ts` 的现有公开接口，
 * 不新增产品代码。完整行为覆盖仍在 `business-matter-event-store.spec.ts`、
 * `business-matter-event-store-process.spec.ts` 与 `business-matter-rehydration.spec.ts`；
 * 本文件只把每条判据钉成一个以判据编号开头的用例，并补「同 eventId、不同 payload」反例。
 */
import { chmodSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import {
  createBusinessMatter,
  enterEvidence,
  type BusinessMatter,
} from '../src/domain/business-matter.js'
import {
  BusinessMatterCodecError,
  encodeBusinessMatterEvents,
  rehydrateBusinessMatter,
} from '../src/domain/business-matter-codec.js'
import {
  BUSINESS_MATTER_STORE_FILENAME,
  openBusinessMatterEventStore,
  type AppendRequest,
  type BusinessMatterEventStore,
  type EncodedNewBusinessMatterEvent,
} from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const MATTER_ID = 'matter:prd-ex12'
const cleanups = useCleanupStack()

async function temporaryDatabase(): Promise<string> {
  const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-ledger-prd-ex12-'))
  const root = join(container, 'Sage')
  await mkdir(join(container, 'home'), { mode: 0o700 })
  await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
  cleanups.push(() => rm(container, { force: true, recursive: true }))
  return join(root, 'data', 'business-matter', BUSINESS_MATTER_STORE_FILENAME)
}

function openStore(databasePath: string): BusinessMatterEventStore {
  const root = dirname(dirname(dirname(databasePath)))
  const store = openBusinessMatterEventStore({
    sagePaths: resolveSagePaths({ home: join(dirname(root), 'home'), root, platform: process.platform }),
    maxStreamEvents: 32,
    maxPayloadBytes: 64 * 1024,
    busyTimeoutMs: 75,
    clock: () => '2026-12-17T00:10:00Z',
  })
  cleanups.push(() => store.close())
  return store
}

/** 合成 fixture：两条事件（created、revision-1），不含真实客户数据。 */
function matterWithEvidence(): BusinessMatter {
  const created = createBusinessMatter({
    matterId: MATTER_ID,
    eventId: `${MATTER_ID}:created`,
    occurredAt: '2026-12-17T00:00:00Z',
    goal: 'Prepare a reviewable draft.',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  })
  return enterEvidence(created, {
    eventId: `${MATTER_ID}:revision-1`,
    occurredAt: '2026-12-17T00:01:00Z',
    revisionId: 'revision:1',
    changeReason: 'Initial evidence.',
    scope: 'Draft only.',
    permissionBoundary: 'No publication.',
    dataDestination: 'Temporary test database.',
    evidence: [{
      evidenceId: 'evidence:brief',
      source: 'fixture:brief',
      observedAt: '2026-12-17T00:00:30Z',
      status: 'supported',
    }],
    unknowns: [],
    options: [],
    dependencies: [],
    experienceRefs: [],
    actionPolicies: [{
      actionScope: 'draft.prepare',
      effectClass: 'local-write',
      requiresDecision: false,
    }],
  })
}

function newEvents(): EncodedNewBusinessMatterEvent[] {
  return encodeBusinessMatterEvents(matterWithEvidence()).map((event) => ({
    matterId: event.matterId,
    eventId: event.eventId,
    eventType: event.eventType,
    eventSchemaVersion: event.eventSchemaVersion,
    occurredAt: event.occurredAt,
    payloadBytes: event.payloadBytes.slice(),
  }))
}

function request(
  appendId: string,
  events: readonly EncodedNewBusinessMatterEvent[],
  expected: AppendRequest['expectedVersion'],
): AppendRequest {
  return { matterId: MATTER_ID, appendId, expectedVersion: expected, events }
}

interface LedgerHead {
  readonly eventCount: number
  readonly headDigest: string | null
  readonly chain: ReadonlyArray<{ readonly version: number; readonly previous: string | null; readonly digest: string }>
}

/** 只在 store 关闭后用只读 SQL 观测账本头；不改表结构。 */
function readLedgerHead(databasePath: string): LedgerHead {
  const database = new DatabaseSync(databasePath, { readOnly: true })
  try {
    const rows = database.prepare(`
      SELECT stream_version, previous_digest, event_digest
      FROM business_matter_events WHERE matter_id = ? ORDER BY stream_version
    `).all(MATTER_ID) as Array<{
      stream_version: number
      previous_digest: Uint8Array | null
      event_digest: Uint8Array
    }>
    const hex = (bytes: Uint8Array | null) => bytes === null ? null : Buffer.from(bytes).toString('hex')
    const chain = rows.map((row) => ({
      version: row.stream_version,
      previous: hex(row.previous_digest),
      digest: hex(row.event_digest)!,
    }))
    return { eventCount: chain.length, headDigest: chain.at(-1)?.digest ?? null, chain }
  } finally {
    database.close()
    chmodSync(databasePath, 0o600)
  }
}

describe('PRD 11.02 EX-12 ledger contract (WP-D03-01)', () => {
  it('EX-12/append-only: appends extend the stream and chain previous_digest to the prior head', async () => {
    const databasePath = await temporaryDatabase()
    const [created, revision] = newEvents()
    const store = openStore(databasePath)
    expect(store.append(request('append:1', [created!], { kind: 'not-exists' })))
      .toEqual({ kind: 'appended', firstVersion: 1, lastVersion: 1 })
    expect(store.append(request('append:2', [revision!], { kind: 'exact', value: 1 })))
      .toEqual({ kind: 'appended', firstVersion: 2, lastVersion: 2 })
    store.close()

    const head = readLedgerHead(databasePath)
    expect(head.chain.map((row) => row.version)).toEqual([1, 2])
    expect(head.chain[0]!.previous).toBeNull()
    expect(head.chain[1]!.previous).toBe(head.chain[0]!.digest)
  })

  it('EX-12/dup-same-append-replays: the same appendId and content replays without a second write', async () => {
    const databasePath = await temporaryDatabase()
    const create = request('append:create', newEvents(), { kind: 'not-exists' })
    const store = openStore(databasePath)
    expect(store.append(create)).toEqual({ kind: 'appended', firstVersion: 1, lastVersion: 2 })
    expect(store.append(create)).toEqual({ kind: 'replayed', firstVersion: 1, lastVersion: 2 })
    store.close()
    expect(readLedgerHead(databasePath).eventCount).toBe(2)
  })

  it('EX-12/idempotency-conflict: the same appendId with different content is rejected', async () => {
    const databasePath = await temporaryDatabase()
    const events = newEvents()
    const store = openStore(databasePath)
    expect(store.append(request('append:create', events, { kind: 'not-exists' })).kind).toBe('appended')
    expect(store.append(request('append:create', events.slice(0, 1), { kind: 'not-exists' })))
      .toEqual({ kind: 'idempotency-conflict' })
    store.close()
    expect(readLedgerHead(databasePath).eventCount).toBe(2)
  })

  it('EX-12/version-conflict: a stale expectedVersion is rejected with the actual version', async () => {
    const databasePath = await temporaryDatabase()
    const [created, revision] = newEvents()
    const store = openStore(databasePath)
    expect(store.append(request('append:1', [created!], { kind: 'not-exists' })).kind).toBe('appended')
    expect(store.append(request('append:2', [revision!], { kind: 'not-exists' })))
      .toEqual({ kind: 'version-conflict', actualVersion: 1 })
    store.close()
    expect(readLedgerHead(databasePath).eventCount).toBe(1)
  })

  it('EX-12/same-eventId-different-payload-rejected (store): a second append reusing an eventId with another payload leaves the head unchanged', async () => {
    const databasePath = await temporaryDatabase()
    const [created, revision] = newEvents()
    const store = openStore(databasePath)
    expect(store.append(request('append:1', [created!], { kind: 'not-exists' })).kind).toBe('appended')
    store.close()
    const before = readLedgerHead(databasePath)

    // 同一 stream、同一 eventId（created），payload 换成 revision-1 的内容。
    const forged: EncodedNewBusinessMatterEvent = { ...revision!, eventId: created!.eventId }
    expect(Buffer.from(forged.payloadBytes).equals(Buffer.from(created!.payloadBytes))).toBe(false)
    const reopened = openStore(databasePath)
    expect(reopened.append(request('append:forged', [forged], { kind: 'exact', value: 1 })))
      .toEqual({ kind: 'duplicate-event-id' })
    const loaded = reopened.load(MATTER_ID)
    expect(loaded.kind === 'loaded' ? loaded.version : loaded.kind).toBe(1)
    reopened.close()

    const after = readLedgerHead(databasePath)
    expect(after.eventCount).toBe(before.eventCount)
    expect(after.headDigest).toBe(before.headDigest)
  })

  it('EX-12/same-eventId-different-payload-rejected (codec): strict replay refuses a stream that repeats an eventId with another payload', () => {
    const [created, revision] = encodeBusinessMatterEvents(matterWithEvidence())
    const tampered = [created!, { ...revision!, eventId: created!.eventId }]
    let caught: unknown
    try {
      rehydrateBusinessMatter(tampered)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(BusinessMatterCodecError)
    expect((caught as BusinessMatterCodecError).code).toBe('duplicate-event-id')
    expect((caught as BusinessMatterCodecError).eventId).toBe(created!.eventId)
  })
})
