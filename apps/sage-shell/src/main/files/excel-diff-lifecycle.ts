/** Canonical lifecycle commands for durable Excel writeback and rollback facts. */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { ExcelCanonicalResult } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from '../matter/matter-lifecycle-events.js'
import { assertSafePath } from '../security/path-jail.js'

const MAX_LEDGER_RECORDS = 512
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })

export type ExcelLifecycleOperation = 'write' | 'rollback'

/** Tri-state ledger read: a missing file is `absent`, never folded into a corrupt or empty read. */
export type ExcelLedgerReadOutcome =
  | { readonly state: 'absent'; readonly records: readonly Record<string, unknown>[] }
  | { readonly state: 'read'; readonly records: readonly Record<string, unknown>[] }
  | { readonly state: 'corrupt'; readonly quarantinePath: string | null }

export type ExcelLedgerWriteOutcome = 'recorded' | 'unavailable'
export type ExcelLedgerAppendOutcome = ExcelLedgerWriteOutcome | 'ledger-corrupt'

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
  persistRecordsFsync: ExcelLedgerPersist = persistRecords,
) {
  /** Copy corrupt ledger bytes beside the active path without replacing or dropping history. The
   *  active corrupt file stays in place so every subsequent read keeps refusing instead of
   *  treating the ledger as a fresh empty file. */
  const quarantineCorruptLedger = (safePath: string, rawBytes: Buffer | null): string | null => {
    try {
      if (rawBytes === null) {
        const moved = `${safePath}.corrupt-${randomUUID()}`
        renameSync(safePath, moved)
        return moved
      }
      const dir = dirname(safePath)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const prefix = `${basename(safePath)}.corrupt-`
      if (existsSync(dir)) {
        for (const entry of readdirSync(dir)) {
          if (!entry.startsWith(prefix)) continue
          try {
            if (readFileSync(join(dir, entry)).equals(rawBytes)) return join(dir, entry)
          } catch { /* ignore unreadable prior backup */ }
        }
      }
      const target = `${safePath}.corrupt-${randomUUID()}`
      writeFileSync(target, rawBytes, { mode: 0o600, flag: 'wx' })
      return target
    } catch {
      return null
    }
  }

  const readLedgerRecords = (): ExcelLedgerReadOutcome => {
    let safe: string
    try {
      safe = assertSafePath(ledgerPath, { allowedRoots: [dataRoot] })
    } catch {
      return { state: 'corrupt', quarantinePath: null }
    }
    let stat: ReturnType<typeof lstatSync>
    try {
      stat = lstatSync(safe)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'absent', records: [] }
      return { state: 'corrupt', quarantinePath: null }
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { state: 'corrupt', quarantinePath: quarantineCorruptLedger(safe, null) }
    }
    let raw: Buffer
    try {
      raw = readFileSync(safe)
    } catch {
      return { state: 'corrupt', quarantinePath: null }
    }
    try {
      const parsed: unknown = JSON.parse(UTF8_FATAL.decode(raw))
      if (!isRecord(parsed) || !Array.isArray(parsed.records)) throw new Error('invalid excel writeback ledger')
      const records: Record<string, unknown>[] = []
      for (const entry of parsed.records) {
        if (!isRecord(entry)) throw new Error('invalid excel writeback ledger record')
        records.push(entry)
      }
      return { state: 'read', records }
    } catch {
      return { state: 'corrupt', quarantinePath: quarantineCorruptLedger(safe, raw) }
    }
  }

  const writeWith = (
    records: readonly Record<string, unknown>[],
    persist: ExcelLedgerPersist,
  ): ExcelLedgerWriteOutcome => {
    try {
      mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 })
      const safe = assertSafePath(ledgerPath, { allowedRoots: [dataRoot] })
      return persist(safe, records.slice(-MAX_LEDGER_RECORDS)) ? 'recorded' : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }

  const writeLedgerRecords = (records: readonly Record<string, unknown>[]): ExcelLedgerAppendOutcome => {
    const current = readLedgerRecords()
    if (current.state === 'corrupt') return 'ledger-corrupt'
    return writeWith(records, persistRecords)
  }

  /** Phase-1 write-ahead ledger write: durably flush the pending row before the workbook changes. */
  const writePendingLedger = (records: readonly Record<string, unknown>[]): ExcelLedgerAppendOutcome => {
    const current = readLedgerRecords()
    if (current.state === 'corrupt') return 'ledger-corrupt'
    return writeWith(records, persistRecordsFsync)
  }

  const appendLedger = (record: Readonly<Record<string, unknown>>): ExcelLedgerAppendOutcome => {
    const current = readLedgerRecords()
    if (current.state === 'corrupt') return 'ledger-corrupt'
    return writeLedgerRecords([...current.records, { ...record }])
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
    const current = readLedgerRecords()
    if (current.state !== 'read') return { kind: 'blocked' }
    const record = current.records.find((entry) =>
      entry.pending !== true && entry.reviewId === reviewId && entry.matterRef === admittedMatterRef)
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

  return {
    readLedgerRecords,
    writeLedgerRecords,
    writePendingLedger,
    appendLedger,
    readLifecycleRevision,
    bindLifecycle,
    retryLifecycle,
  }
}
