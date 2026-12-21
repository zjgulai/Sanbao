/** Canonical lifecycle commands for durable Excel writeback and rollback facts. */
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ExcelCanonicalResult } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { loadPersistedArray } from '../../persistence/atomic-json-store.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from '../matter/matter-lifecycle-events.js'
import { assertSafePath } from '../security/path-jail.js'

const MAX_LEDGER_RECORDS = 512

export type ExcelLifecycleOperation = 'write' | 'rollback'

function buildExcelLifecycleCommand(
  reviewId: string,
  operation: ExcelLifecycleOperation,
  occurredAt: string,
  revisionId: string,
): MatterLifecycleCommand {
  // New review IDs are UUIDs. Older ledger rows may contain arbitrary IDs, including paths.
  const safeReviewId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(reviewId)
    ? reviewId : `sha256-${createHash('sha256').update(reviewId).digest('hex')}`
  const eventId = `excel:${safeReviewId}:${operation}`
  return {
    type: 'session-op-recorded',
    input: {
      eventId,
      occurredAt,
      revisionId,
      requestId: eventId,
      op: operation === 'write' ? 'excel-writeback' : 'excel-rollback',
      outcome: 'recorded',
      actor: undefined,
      parentAttemptId: undefined,
    },
  }
}

export type ExcelLedgerPersist = (safePath: string, records: readonly Record<string, unknown>[]) => boolean

/** Persist the original revision and command in the same row as the local write or undo. */
export function createExcelLifecycleLedger(
  ledgerPath: string,
  dataRoot: string,
  lifecycle: MatterLifecycleEvents | undefined,
  persistRecords: ExcelLedgerPersist,
) {
  const readLedgerRecords = (): Record<string, unknown>[] => {
    try {
      const safe = assertSafePath(ledgerPath, { allowedRoots: [dataRoot] })
      return loadPersistedArray<Record<string, unknown>>(safe, 'records')
    } catch {
      return []
    }
  }

  const writeLedgerRecords = (records: readonly Record<string, unknown>[]): 'recorded' | 'unavailable' => {
    try {
      mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 })
      const safe = assertSafePath(ledgerPath, { allowedRoots: [dataRoot] })
      return persistRecords(safe, records.slice(-MAX_LEDGER_RECORDS)) ? 'recorded' : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }

  const appendLedger = (record: Readonly<Record<string, unknown>>): 'recorded' | 'unavailable' => {
    const records = readLedgerRecords()
    records.push({ ...record })
    return writeLedgerRecords(records)
  }

  const readLifecycleRevision = (matterRef: string): string | undefined => {
    try { return lifecycle?.current(matterRef)?.currentRevisionId }
    catch { return undefined }
  }

  const bindLifecycle = (reviewId: string, operation: ExcelLifecycleOperation, occurredAt: string, revisionId: string | undefined): Record<string, unknown> | undefined => {
    if (lifecycle === undefined) return undefined
    return revisionId === undefined ? {} : { revisionId, command: buildExcelLifecycleCommand(reviewId, operation, occurredAt, revisionId) }
  }

  const retryLifecycle = (reviewId: string, operation: ExcelLifecycleOperation, admittedMatterRef: string): ExcelCanonicalResult => {
    if (lifecycle === undefined) return { kind: 'blocked' }
    const record = readLedgerRecords().find((entry) => entry.reviewId === reviewId && entry.matterRef === admittedMatterRef)
    if (record === undefined || !isRecord(record.lifecycle)) return { kind: 'blocked' }
    const binding = record.lifecycle[operation]
    if (!isRecord(binding) || typeof binding.revisionId !== 'string' || binding.revisionId.trim() === '') return { kind: 'blocked' }
    const occurredAt = operation === 'write' ? record.at : record.restoredAt
    if (typeof occurredAt !== 'string' || (operation === 'rollback' && record.undoState !== 'restored')) return { kind: 'blocked' }
    const command = buildExcelLifecycleCommand(reviewId, operation, occurredAt, binding.revisionId)
    // Reject modified or incomplete persisted commands rather than replaying untrusted ledger data.
    if (JSON.stringify(binding.command) !== JSON.stringify(command)) return { kind: 'blocked' }
    try { return { kind: lifecycle.record(admittedMatterRef, binding.revisionId, command).kind } }
    catch { return { kind: 'pending' } }
  }

  return { readLedgerRecords, writeLedgerRecords, appendLedger, readLifecycleRevision, bindLifecycle, retryLifecycle }
}
