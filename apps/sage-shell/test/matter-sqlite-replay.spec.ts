import { describe, expect, it, vi } from 'vitest'

// The real Electron child window is unavailable in the Node test environment.
vi.mock('../src/main/files/excel-diff-window.js', () => ({
  createExcelDiffWindow: () => ({ open: () => true, current: () => null, close: () => undefined }),
}))

import { runMatterSqliteReplay } from './support/matter-sqlite-replay.js'

describe('SQLite matter lifecycle replay', () => {
  it('replays real custody, plan, Excel and review operations without inventing business facts', async () => {
    const evidence = await runMatterSqliteReplay()
    const { events, beforeRestart, afterRestart, operations, sqliteAudit } = evidence

    expect(events.map(({ streamVersion, eventType, origin }) => ({ streamVersion, eventType, origin }))).toEqual([
      { streamVersion: 1, eventType: 'matter-created', origin: 'runtime' },
      { streamVersion: 2, eventType: 'revision-entered', origin: 'runtime' },
      { streamVersion: 3, eventType: 'revision-entered', origin: 'runtime' },
      ...[4, 5, 6, 7].map((streamVersion) => ({ streamVersion, eventType: 'session-op-recorded', origin: 'runtime' })),
    ])
    expect(new Set(events.map((event) => event.eventId)).size).toBe(7)
    expect(beforeRestart.version).toBe(7)
    expect(afterRestart).toEqual(beforeRestart)
    expect(afterRestart.projection.currentRevisionId).toBe(operations.plan.revisionId)
    expect(afterRestart.projection.sessionOps).toMatchObject([
      { op: 'review.report-create', revisionId: operations.plan.revisionId, recordedAt: operations.review.created.savedAt, actor: undefined, parentAttemptId: undefined },
      { op: 'review.finding-apply', revisionId: operations.plan.revisionId, recordedAt: operations.review.applied.savedAt, actor: undefined, parentAttemptId: undefined },
      { op: 'excel-writeback', revisionId: operations.plan.revisionId, recordedAt: operations.excel.write.writtenAt, actor: undefined, parentAttemptId: undefined },
      { op: 'excel-rollback', revisionId: operations.plan.revisionId, recordedAt: operations.excel.rollback.restoredAt, actor: undefined, parentAttemptId: undefined },
    ])
    expect(events.slice(3).map((event) => event.occurredAt)).toEqual([
      operations.review.created.savedAt,
      operations.review.applied.savedAt,
      operations.excel.write.writtenAt,
      operations.excel.rollback.restoredAt,
    ])
    expect(afterRestart.projection).toMatchObject({ attempts: [], artifacts: [], receipts: [], outcomeReviews: [] })
    expect(operations.plan.revised).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'appended' } })
    expect(operations.plan.accepted).toMatchObject({ state: 'ok' })
    expect(operations.acceptance).toMatchObject({ state: 'saved' })
    expect(operations.excel.write).toMatchObject({ state: 'written', ledger: 'recorded', canonical: { kind: 'appended' } })
    expect(operations.excel.rollback).toMatchObject({ state: 'undone', ledger: 'recorded', canonical: { kind: 'appended' } })
    expect(operations.excel.bytes).toEqual({ writeMatchesDraft: true, writeDiffersFromOriginal: true, rollbackMatchesOriginal: true })
    expect(operations.excel.retryWrite).toEqual({ kind: 'replayed' })
    expect(operations.excel.retryRollback).toEqual({ kind: 'replayed' })
    expect(operations.review.created).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    expect(operations.review.applied).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    expect(operations.review.duplicate).toMatchObject({ state: 'rejected', code: 'finding-closed' })
    expect(operations.review.retry).toEqual([])
    expect(operations.versionAfterDuplicate).toBe(7)
    expect(operations.versionAfterRetries).toBe(7)
    expect(sqliteAudit.beforeRestart).toMatchObject({
      stream: { matterId: 'matter:sqlite-replay', currentVersion: 7, headDigestBytes: 32 },
      eventCount: 7, appendCount: 6, digestChainValid: true,
      rowsMatchCodec: true,
      appendRanges: [{ firstVersion: 1, lastVersion: 2 }, ...[3, 4, 5, 6, 7].map((version) => ({ firstVersion: version, lastVersion: version }))],
    })
    expect(sqliteAudit.afterRestart).toEqual(sqliteAudit.beforeRestart)
    expect(sqliteAudit.afterRetries).toEqual(sqliteAudit.beforeRestart)
  })
})
