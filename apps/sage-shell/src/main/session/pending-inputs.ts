/** Ticket 006 (US-014~019): Sage-side pending inputs while execution is paused.
 *
 * The coordination rule this store exists to enforce: **while paused, an input never reaches the
 * agent inbox.** The base's `prompt` admits a prompt to the inbox, and an inbox item can be
 * consumed by a later turn — so a paused Sage keeps the text here, in a device-local record, and
 * only `resume()` dispatches. That is also why the store keeps the item's state explicit:
 *
 * - `pending`   — never submitted; editable and removable;
 * - `submitted` — a prompt was acknowledged and the occurrence is still in the Session queue;
 * - `consumed`  — the occurrence left the queue: the base took it. **Frozen**: editing it is
 *                 refused rather than rewriting what was already accepted.
 *
 * Records are sealed with the same device sealer drafts use (0600 key file), so this family cannot
 * silently get a weaker at-rest scheme.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import { createDeviceSealer } from '../matter/draft-store.js'

export type PendingInputState = 'pending' | 'dispatching' | 'submitted' | 'consumed'

export interface PendingInput {
  readonly itemId: string
  readonly text: string
  readonly state: PendingInputState
  readonly createdAt: string
  readonly updatedAt: string
  /** Present once a prompt was acknowledged; the key that ties it to the base's queue. */
  readonly requestId?: string
  /** P1-T11: the identity minted BEFORE the prompt call. It survives a throw, so the next
   *  explicit resume can find the base's queue occurrence and re-dispatch with the same id
   *  (the base dedupes by source.rpcId, so a landed prompt can never run twice). */
  readonly dispatchRequestId?: string
  /** The queue occurrence id observed for this request (from the queue snapshot). */
  readonly queueItemId?: string
  /** Why the item stopped being `pending` while paused: drained at stop, or already taken. */
  readonly note?: 'drained-at-stop' | 'consumed-by-race'
}

/** A discriminated union on `state`: narrowing on it turns `code` into the named cause. Both arms
 *  carry the same field names, so readers that only touch shared fields (items/paused/revision)
 *  do not need to branch. */
export type PendingInputsSnapshot = PendingInputsReadableSnapshot | PendingInputsUnreadableSnapshot

export interface PendingInputsReadableSnapshot {
  readonly state: 'read'
  readonly code: null
  readonly paused: boolean
  readonly items: readonly PendingInput[]
  /** The state the UI offers: editing is only meaningful for `pending` items. */
  readonly editable: readonly string[]
  /** Ticket 007: monotonic revision — bumped by every mutation; the version the queue accounting
   *  reports under (a concurrent edit/enqueue during a dispatch loop moves it, and the loop is
   *  bound to re-read the live list rather than a stale snapshot). */
  readonly revision: number
}

/** The file exists but could not be trusted (see `code`). The remaining fields are inert defaults,
 *  NOT facts — `paused: false` here means "unknown", which is why `state` exists — and every
 *  mutation refuses so the file is preserved byte-for-byte. */
export interface PendingInputsUnreadableSnapshot {
  readonly state: 'unreadable'
  readonly code: PendingStoreReadCode
  readonly paused: boolean
  readonly items: readonly PendingInput[]
  readonly editable: readonly string[]
  readonly revision: number
}

export interface PendingInputsStore {
  readonly snapshot: (matterRef: string) => PendingInputsSnapshot
  readonly isPaused: (matterRef: string) => boolean
  readonly pause: (matterRef: string) => PendingInputsSnapshot
  readonly resume: (matterRef: string) => PendingInputsSnapshot
  /** Throws `PendingStoreUnreadableError` (with a named code) when the record exists but cannot
   *  be read: nothing is queued and the file is preserved. */
  readonly enqueue: (matterRef: string, text: string) => PendingInput
  /** Refuses a non-pending item: an already-accepted input is not rewritten. An unreadable record
   *  refuses too, with its own read code — the file is left untouched. */
  readonly edit: (matterRef: string, itemId: string, text: string) => { readonly ok: true, readonly item: PendingInput } | { readonly ok: false, readonly code: 'item-frozen' | 'item-unknown' | PendingStoreReadCode }
  readonly remove: (matterRef: string, itemId: string) => { readonly ok: true } | { readonly ok: false, readonly code: 'item-frozen' | 'item-unknown' | PendingStoreReadCode }
  /** Ticket 007: freeze one item while its prompt is in flight — dispatched text == recorded text.
   *  P1-T11: the pre-minted request identity is persisted with the freeze, so an outcome-unknown
   *  item keeps the key the authoritative queue can be matched against. */
  readonly beginDispatch: (matterRef: string, itemId: string, requestId?: string) => PendingInputsSnapshot
  /** The prompt never left (refused): the item goes back to pending to be resumed again. */
  readonly revertDispatch: (matterRef: string, itemId: string) => PendingInputsSnapshot
  readonly markSubmitted: (matterRef: string, itemId: string, requestId: string) => PendingInputsSnapshot
  /** Bring one submitted item back to `pending` (its occurrence was drained at stop). */
  readonly returnToPending: (matterRef: string, itemId: string, note: 'drained-at-stop') => PendingInputsSnapshot
  /** Fold the base's queue snapshot into the local states. Absent occurrences are consumed only
   *  when `absent:'consumed'` (the stop-drain semantics); resume accounting passes `'keep'` — a
   *  just-admitted prompt may not have materialised in the snapshot yet, and mistaking that for
   *  "taken" would freeze an input the user is still waiting on. */
  readonly foldQueue: (matterRef: string, occurrences: readonly { readonly queueItemId: string, readonly requestId?: string }[], note?: PendingInput['note'], options?: { readonly absent?: 'consumed' | 'keep' }) => PendingInputsSnapshot
}

export interface PendingInputsDeps {
  readonly pendingDir: string
  readonly now: () => string
  readonly nextId: () => string
  readonly randomKey: () => Buffer
}

const FILE_VERSION = 'sage.pending-inputs.v1'
const MAX_ITEMS = 128
const MAX_TEXT = 16_384

/** Why a record that EXISTS could not be read. Four facts that used to collapse into the same
 *  fabricated empty record — which was byte-identical to "no queued inputs", so the next mutation
 *  overwrote the file with it (irreversible). The code is the fact the caller acts on. */
export type PendingStoreReadCode =
  | 'pending-store-unreadable' // the file could not be read at all (fs error)
  | 'pending-store-oversize' // larger than any record this store can legally write
  | 'pending-store-auth-failed' // the sealer refused it (tampered, truncated, wrong key)
  | 'pending-store-schema-invalid' // opened, but not the record shape this store writes

/** Thrown by `enqueue` when the record exists but cannot be read: nothing is queued and the file
 *  is left untouched. A destruction-class refusal must not be silently ignorable at the one call
 *  site that turns it into a route answer (session-channel's paused-send guard), so this one
 *  carries the same named codes the other mutations return. */
export class PendingStoreUnreadableError extends Error {
  readonly code: PendingStoreReadCode
  constructor(code: PendingStoreReadCode) {
    super(code)
    this.name = 'PendingStoreUnreadableError'
    this.code = code
  }
}

/** The read guard is the store's OWN legal ceiling, derived from the same bounds the write side
 *  enforces (MAX_ITEMS items, MAX_TEXT chars each) — not an independent number. The old 4 MiB
 *  guard was smaller than the store's own maximum: 128 × 16,384 CJK chars ≈ 6.3 MB of JSON,
 *  sealed ≈ 8.4 MB, so a record this store can legally write tripped its own read guard, and the
 *  next mutation overwrote it with the empty record. Widening the guard (not trimming or refusing
 *  writes) is the choice that loses nothing: trimming would drop the user's text — the very loss
 *  this fix removes — and refusing writes would break the documented 128-full-items allowance.
 *  Above the derived ceiling the guard still fails closed: no legal writer can produce that file. */
const MAX_TEXT_BYTES = MAX_TEXT * 3 // worst case per UTF-16 unit: 3 UTF-8 bytes (CJK)
const ITEM_OVERHEAD_BYTES = 512 // keys, ids, timestamps, quotes/colons, with headroom
const MAX_RECORD_BYTES = MAX_ITEMS * (MAX_TEXT_BYTES + ITEM_OVERHEAD_BYTES)
const MAX_SEALED_BYTES = Math.ceil(MAX_RECORD_BYTES / 3) * 4 + 1024 // base64 expansion + envelope

function slug(matterRef: string): string {
  return matterRef.replace(/[^A-Za-z0-9_-]/gu, '_').slice(0, 96)
}

function parseState(value: unknown): PendingInputState | undefined {
  return value === 'pending' || value === 'dispatching' || value === 'submitted' || value === 'consumed' ? value : undefined
}

function parseItem(value: unknown): PendingInput | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const state = parseState(record.state)
  if (typeof record.itemId !== 'string' || record.itemId === '' || typeof record.text !== 'string') return undefined
  if (state === undefined || typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string') return undefined
  if (record.requestId !== undefined && typeof record.requestId !== 'string') return undefined
  if (record.dispatchRequestId !== undefined && typeof record.dispatchRequestId !== 'string') return undefined
  if (record.queueItemId !== undefined && typeof record.queueItemId !== 'string') return undefined
  if (record.note !== undefined && record.note !== 'drained-at-stop' && record.note !== 'consumed-by-race') return undefined
  return {
    itemId: record.itemId,
    text: record.text,
    state,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.requestId === undefined ? {} : { requestId: record.requestId }),
    ...(record.dispatchRequestId === undefined ? {} : { dispatchRequestId: record.dispatchRequestId }),
    ...(record.queueItemId === undefined ? {} : { queueItemId: record.queueItemId }),
    ...(record.note === undefined ? {} : { note: record.note }),
  }
}

interface RecordShape {
  readonly schemaVersion: string
  readonly paused: boolean
  readonly revision: number
  readonly items: readonly PendingInput[]
}

function parseRecord(value: unknown): RecordShape | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== FILE_VERSION || typeof record.paused !== 'boolean' || !Array.isArray(record.items)) return undefined
  const revision = typeof record.revision === 'number' && Number.isSafeInteger(record.revision) && record.revision >= 0 ? record.revision : 0
  const items: PendingInput[] = []
  for (const raw of record.items) {
    const item = parseItem(raw)
    if (item === undefined) return undefined
    items.push(item)
  }
  return { schemaVersion: FILE_VERSION, paused: record.paused, revision, items }
}

export function createPendingInputs(deps: PendingInputsDeps): PendingInputsStore {
  const fileOf = (matterRef: string): string => join(deps.pendingDir, `${slug(matterRef)}.pending`)
  const sealer = createDeviceSealer({
    keyFile: join(deps.pendingDir, '.device-key'),
    directory: deps.pendingDir,
    randomKey: deps.randomKey,
  })

  const emptyRecord = (): RecordShape => ({ schemaVersion: FILE_VERSION, paused: false, revision: 0, items: [] })

  /** The failure classes stay apart. A record that exists but cannot be read is a fact about the
   *  FILE, not "no queued inputs": folding the two together is what let the next mutation
   *  overwrite it with a fabricated empty record. */
  const read = (matterRef: string): { readonly state: 'read', readonly record: RecordShape } | { readonly state: 'unreadable', readonly code: PendingStoreReadCode } => {
    const path = fileOf(matterRef)
    if (!existsSync(path)) return { state: 'read', record: emptyRecord() }
    let bytes: Buffer
    try {
      if (statSync(path).size > MAX_SEALED_BYTES) return { state: 'unreadable', code: 'pending-store-oversize' }
      bytes = readFileSync(path)
    } catch {
      return { state: 'unreadable', code: 'pending-store-unreadable' }
    }
    // Each refusal keeps its own name: a tampered record is not a schema drift, and neither is
    // "the file is gone". A half-read pending list could silently drop an item the user is still
    // waiting to resume — so an unopenable record is refused, never partially adopted.
    const opened = sealer.open(bytes)
    if (opened === undefined) return { state: 'unreadable', code: 'pending-store-auth-failed' }
    const record = parseRecord(opened)
    if (record === undefined) return { state: 'unreadable', code: 'pending-store-schema-invalid' }
    return { state: 'read', record }
  }

  const write = (matterRef: string, record: RecordShape): void => {
    // ADR-0577: same throw contract, canonical bytes — the raw fs error object never crossed a boundary.
    const written = writeAtomicBytes0600(fileOf(matterRef), sealer.seal(record))
    if (!written.ok) throw new Error(`sage shell: pending-input write failed: ${written.code}`)
  }

  const snapshotOf = (record: RecordShape): PendingInputsSnapshot => ({
    state: 'read',
    code: null,
    paused: record.paused,
    items: record.items,
    editable: record.items.filter((item) => item.state === 'pending').map((item) => item.itemId),
    revision: record.revision,
  })

  const unreadableSnapshot = (code: PendingStoreReadCode): PendingInputsSnapshot => ({
    state: 'unreadable',
    code,
    // Inert defaults, not facts: when state==='unreadable' the file's paused/revision/items are
    // unknown, and this shape says so through `state`/`code`.
    paused: false,
    items: [],
    editable: [],
    revision: 0,
  })

  /** Every mutation goes through this. An unreadable record refuses with its own code and the
   *  file is never written — this is the exact spot the old code destroyed data: a failed read
   *  became an empty record, and the next write atomically replaced the original with it. */
  const withRecord = <T>(matterRef: string, use: (record: RecordShape) => T, refused: (code: PendingStoreReadCode) => T): T => {
    const result = read(matterRef)
    return result.state === 'read' ? use(result.record) : refused(result.code)
  }

  const replace = (record: RecordShape, itemId: string, mutate: (item: PendingInput) => PendingInput): RecordShape => ({
    ...record,
    items: record.items.map((item) => (item.itemId === itemId ? mutate(item) : item)),
  })

  return {
    snapshot: (matterRef) => withRecord(matterRef, snapshotOf, unreadableSnapshot),
    /** An unreadable store is NOT the same fact as "not paused": this boolean stays false there
     *  because its consumers use it only as "is the pause act in force"; callers that must
     *  distinguish use `snapshot().state`. */
    isPaused: (matterRef) => {
      const result = read(matterRef)
      return result.state === 'read' && result.record.paused
    },
    pause(matterRef) {
      return withRecord(matterRef, (record) => {
        const next = { ...record, paused: true, revision: record.revision + 1 }
        write(matterRef, next)
        return snapshotOf(next)
      }, unreadableSnapshot)
    },
    resume(matterRef) {
      return withRecord(matterRef, (record) => {
        const next = { ...record, paused: false, revision: record.revision + 1 }
        write(matterRef, next)
        return snapshotOf(next)
      }, unreadableSnapshot)
    },
    enqueue(matterRef, text) {
      const opened = read(matterRef)
      if (opened.state === 'unreadable') throw new PendingStoreUnreadableError(opened.code)
      const record = opened.record
      const timestamp = deps.now()
      const item: PendingInput = {
        itemId: `pending-${deps.nextId()}`,
        text: text.slice(0, MAX_TEXT),
        state: 'pending',
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      const items = [...record.items, item].slice(-MAX_ITEMS)
      write(matterRef, { ...record, items, revision: record.revision + 1 })
      return item
    },
    edit(matterRef, itemId, text) {
      const opened = read(matterRef)
      if (opened.state === 'unreadable') return { ok: false, code: opened.code }
      const record = opened.record
      const item = record.items.find((entry) => entry.itemId === itemId)
      if (item === undefined) return { ok: false, code: 'item-unknown' }
      // US-018: an input the base already accepted is frozen — editing it would rewrite what was
      // executed, not what will be.
      if (item.state !== 'pending') return { ok: false, code: 'item-frozen' }
      const updated: PendingInput = { ...item, text: text.slice(0, MAX_TEXT), updatedAt: deps.now() }
      write(matterRef, { ...replace(record, itemId, () => updated), revision: record.revision + 1 })
      return { ok: true, item: updated }
    },
    remove(matterRef, itemId) {
      const opened = read(matterRef)
      if (opened.state === 'unreadable') return { ok: false, code: opened.code }
      const record = opened.record
      const item = record.items.find((entry) => entry.itemId === itemId)
      if (item === undefined) return { ok: false, code: 'item-unknown' }
      if (item.state !== 'pending') return { ok: false, code: 'item-frozen' }
      write(matterRef, { ...record, items: record.items.filter((entry) => entry.itemId !== itemId), revision: record.revision + 1 })
      return { ok: true }
    },
    returnToPending(matterRef, itemId, note) {
      return withRecord(matterRef, (record) => {
        const next = replace(record, itemId, (item) => ({ ...item, state: 'pending', note, updatedAt: deps.now() }))
        write(matterRef, { ...next, revision: record.revision + 1 })
        return snapshotOf(next)
      }, unreadableSnapshot)
    },
    beginDispatch(matterRef, itemId, requestId) {
      return withRecord(matterRef, (record) => {
        const next = replace(record, itemId, (item) => (item.state !== 'pending' ? item : {
          ...item,
          state: 'dispatching',
          ...(requestId === undefined ? {} : { dispatchRequestId: requestId }),
          updatedAt: deps.now(),
        }))
        write(matterRef, { ...next, revision: record.revision + 1 })
        return snapshotOf({ ...next, revision: record.revision + 1 })
      }, unreadableSnapshot)
    },
    revertDispatch(matterRef, itemId) {
      return withRecord(matterRef, (record) => {
        const next = replace(record, itemId, (item) => (item.state !== 'dispatching' ? item : { ...item, state: 'pending', updatedAt: deps.now() }))
        write(matterRef, { ...next, revision: record.revision + 1 })
        return snapshotOf({ ...next, revision: record.revision + 1 })
      }, unreadableSnapshot)
    },
    markSubmitted(matterRef, itemId, requestId) {
      return withRecord(matterRef, (record) => {
        const next = replace(record, itemId, (item) => ({ ...item, state: 'submitted', requestId, updatedAt: deps.now() }))
        write(matterRef, { ...next, revision: record.revision + 1 })
        return snapshotOf(next)
      }, unreadableSnapshot)
    },
    foldQueue(matterRef, occurrences, note, options) {
      const opened = read(matterRef)
      if (opened.state === 'unreadable') return unreadableSnapshot(opened.code)
      const record = opened.record
      const byRequest = new Map<string, { queueItemId: string, requestId?: string }>()
      for (const occurrence of occurrences) {
        if (occurrence.requestId !== undefined) byRequest.set(occurrence.requestId, occurrence)
      }
      const absentBecomesConsumed = options?.absent !== 'keep'
      const next: RecordShape = {
        ...record,
        revision: record.revision + 1,
        items: record.items.map((item) => {
          if (item.state !== 'submitted' || item.requestId === undefined) return item
          const occurrence = byRequest.get(item.requestId)
          if (occurrence !== undefined) {
            return { ...item, queueItemId: occurrence.queueItemId, updatedAt: deps.now() }
          }
          if (!absentBecomesConsumed) return item
          // The occurrence left the queue while we were paused: the base took it, and no local
          // record may pretend otherwise (this is the race's honest outcome).
          return { ...item, state: 'consumed', note: note ?? 'consumed-by-race', updatedAt: deps.now() }
        }),
      }
      write(matterRef, next)
      return snapshotOf(next)
    },
  }
}

/** Every matter that currently has a pending-input record (used by the restart check). */
export function listPendingMatters(deps: { readonly pendingDir: string }): readonly string[] {
  if (!existsSync(deps.pendingDir)) return []
  return readdirSync(deps.pendingDir).filter((name) => name.endsWith('.pending'))
}
