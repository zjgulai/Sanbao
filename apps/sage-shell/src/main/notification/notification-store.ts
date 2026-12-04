/**
 * R10: the device-local notification ledger.
 *
 * One sealed document at `<root>/notifications/records.v1` (schema `sage.notifications.v1`,
 * mode 0600, shared device key with the draft store), written with one atomic rename. The
 * ledger holds records only; the unread count is computed from `readAt` on every read, so a
 * stored counter can never drift from the list the user sees.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationRecord,
  type NotificationStatus,
  type NotificationWriteOutcome,
  type NotificationWriteRequest,
} from '../../appservice/contracts.js'

import { createDeviceSealer } from '../matter/draft-store.js'
import { isRecord } from '../../base/record.js'

const FILE_VERSION = 'sage.notifications.v1'
// Hard cap from the R10 ticket: 500 records. When the ledger overflows, the oldest entries by
// `createdAt` are evicted first (insertion order breaks ties). Eviction is a real, documented
// loss: an evicted unread record disappears from the list and from the unread count together,
// because neither is stored separately.
const MAX_RECORDS = 500
// shortcut: one sealed document, no paging. Raise the cap or add per-month files when a
// long-lived root approaches this size.
const MAX_FILE_BYTES = 256 * 1024

export interface NotificationStoreDeps {
  readonly file: string
  readonly now: () => string
  /** One notification id; the caller supplies the random source so tests stay deterministic. */
  readonly nextId: () => string
  readonly randomKey: () => Buffer
}

export interface NotificationStore {
  readonly snapshot: () => NotificationStatus
  readonly write: (request: NotificationWriteRequest) => NotificationWriteOutcome
}

const isKind = (value: unknown): value is NotificationRecord['kind'] =>
  value === 'task' || value === 'service' || value === 'system'

const isCategory = (value: unknown): value is NotificationCategory =>
  typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value)

function parseRecord(value: unknown): NotificationRecord | null {
  if (!isRecord(value)) return null
  const { notificationId, kind, title, body, readAt, createdAt } = value
  if (typeof notificationId !== 'string' || notificationId === '' || notificationId.length > 128) return null
  if (!isKind(kind)) return null
  if (typeof title !== 'string' || title.length > 200) return null
  if (typeof body !== 'string' || body.length > 2000) return null
  if (readAt !== null && (typeof readAt !== 'string' || readAt === '')) return null
  if (typeof createdAt !== 'string' || createdAt === '') return null
  const { category, action } = value
  if (category !== undefined && !isCategory(category)) return null
  if (action !== undefined) {
    // T9: the main-minted Panel link — a closed shape, same main-only rule as category.
    if (!isRecord(action) || action.kind !== 'domain-ticket'
      || typeof action.ticketId !== 'string' || action.ticketId === '' || action.ticketId.length > 128) return null
  }
  return {
    notificationId, kind, title, body, readAt, createdAt,
    ...(category === undefined ? {} : { category }),
    ...(action === undefined ? {} : { action: action as NotificationRecord['action'] & object }),
  }
}

const unreadOf = (items: readonly NotificationRecord[]): number =>
  items.reduce((count, item) => count + (item.readAt === null ? 1 : 0), 0)

export function createNotificationStore(deps: NotificationStoreDeps): NotificationStore {
  const directory = join(deps.file, '..')
  const sealer = createDeviceSealer({ keyFile: join(directory, '.device-key'), directory, randomKey: deps.randomKey })

  /** `null` is the named unavailable state: every non-absent failure folds here, never to empty. */
  const read = (): readonly NotificationRecord[] | null => {
    if (!existsSync(deps.file)) return []
    try {
      if (statSync(deps.file).size > MAX_FILE_BYTES) return null
      const opened = sealer.open(readFileSync(deps.file))
      if (!isRecord(opened) || opened.schemaVersion !== FILE_VERSION) return null
      if (!Array.isArray(opened.items)) return null
      const items: NotificationRecord[] = []
      for (const entry of opened.items) {
        const record = parseRecord(entry)
        if (record === null) return null
        items.push(record)
      }
      return items
    } catch {
      return null
    }
  }

  const write = (items: readonly NotificationRecord[]): boolean => {
    try {
      return writeAtomicBytes0600(deps.file, sealer.seal({ schemaVersion: FILE_VERSION, items })).ok
    } catch {
      return false
    }
  }

  /** Keep the newest MAX_RECORDS by `createdAt`; the result stays in ascending time order. */
  const capped = (items: readonly NotificationRecord[]): readonly NotificationRecord[] => {
    if (items.length <= MAX_RECORDS) return items
    const indexed = items.map((item, index) => ({ item, index }))
    indexed.sort((left, right) => {
      if (left.item.createdAt === right.item.createdAt) return left.index - right.index
      return left.item.createdAt < right.item.createdAt ? -1 : 1
    })
    return indexed.slice(-MAX_RECORDS).map((entry) => entry.item)
  }

  return {
    snapshot() {
      const items = read()
      return items === null
        ? { state: 'unavailable', reason: 'notification-store-unavailable' }
        : { state: 'read', items, unread: unreadOf(items) }
    },
    write(request) {
      const items = read()
      if (items === null) return { state: 'unavailable', reason: 'notification-store-unavailable' }
      if (request.operation === 'record') {
        // The route already checks this; the store repeats it because a record that fails the
        // read parser would turn the WHOLE ledger into the named unavailable on the next boot.
        if (!isKind(request.kind) || typeof request.title !== 'string'
          || request.title.trim() === '' || request.title.length > 200
          || typeof request.body !== 'string' || request.body.length > 2000) {
          return { state: 'refused', code: 'notification-invalid' }
        }
        // T9: `action` is the producer's Panel link — the store validates its closed
        // shape before persisting, same discipline as the read parser.
        if (request.action !== undefined
          && (typeof request.action !== 'object' || request.action === null
            || request.action.kind !== 'domain-ticket'
            || typeof request.action.ticketId !== 'string' || request.action.ticketId === '' || request.action.ticketId.length > 128)) {
          return { state: 'refused', code: 'notification-invalid' }
        }
        const record: NotificationRecord = {
          notificationId: `notification-${deps.nextId()}`,
          kind: request.kind,
          title: request.title,
          body: request.body,
          readAt: null,
          createdAt: deps.now(),
          ...(request.category === undefined ? {} : { category: request.category }),
          ...(request.action === undefined ? {} : { action: request.action }),
        }
        const next = capped([...items, record])
        return write(next)
          ? { state: 'saved', record, changed: 1 }
          : { state: 'unavailable', reason: 'notification-store-unavailable' }
      }
      if (request.operation === 'mark-all-read') {
        const now = deps.now()
        let changed = 0
        const next = items.map((item) => {
          if (item.readAt !== null) return item
          changed += 1
          return { ...item, readAt: now }
        })
        if (changed === 0) return { state: 'saved', record: null, changed: 0 }
        return write(next)
          ? { state: 'saved', record: null, changed }
          : { state: 'unavailable', reason: 'notification-store-unavailable' }
      }
      const index = items.findIndex((item) => item.notificationId === request.notificationId)
      // A mark-read of an id this ledger does not hold is a named refusal, never a success:
      // reporting "read" for a record that does not exist would be a fake receipt.
      if (index < 0) return { state: 'refused', code: 'notification-not-found' }
      const existing = items[index]
      if (existing === undefined) return { state: 'refused', code: 'notification-not-found' }
      if (existing.readAt !== null) return { state: 'saved', record: existing, changed: 0 }
      const updated: NotificationRecord = { ...existing, readAt: deps.now() }
      const next = items.map((item, itemIndex) => itemIndex === index ? updated : item)
      return write(next)
        ? { state: 'saved', record: updated, changed: 1 }
        : { state: 'unavailable', reason: 'notification-store-unavailable' }
    },
  }
}
