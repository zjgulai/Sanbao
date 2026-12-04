/**
 * T9 / Wave B: the sealed Ticket ledger at `<root>/domain/tickets.v1`
 * (schema `sage.domain.tickets.v1`, mode 0600, one shared device key, one atomic
 * rename per commit — the same discipline as automation-store.ts).
 *
 * The document carries three things:
 *  - `tickets`: the domain records, capped at MAX_TICKETS newest-first.
 *  - `processedKeys`: the idempotency ring. Every ingested Trigger key lands
 *    here — accepted or gate-ignored — so a replayed Source event is a cheap
 *    no-op instead of a re-evaluation. Bounded; oldest keys age out, which only
 *    matters if a Source replays events older than the ring (Sources own their
 *    read positions, so this is defence-in-depth, not the primary guard).
 *
 * `null` from `read` is the named unavailable state, matching the automation
 * store's convention: a corrupt or oversized document is never read as empty.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type { DomainTicket } from './types.js'

import { createDeviceSealer } from '../matter/draft-store.js'
import { isRecord } from '../../base/record.js'

const STORE_VERSION = 'sage.domain.tickets.v1'
const MAX_FILE_BYTES = 512 * 1024
const MAX_TICKETS = 500
const MAX_PROCESSED_KEYS = 2000

export interface DomainTicketLedger {
  readonly tickets: readonly DomainTicket[]
  readonly processedKeys: readonly string[]
}

export interface DomainTicketStoreDeps {
  readonly file: string
  readonly now: () => string
  readonly nextId: () => string
  readonly randomKey: () => Buffer
}

export interface DomainTicketStore {
  readonly read: () => DomainTicketLedger | null
  /** Full-document commit; callers pass the complete next ledger. */
  readonly commit: (ledger: DomainTicketLedger) => boolean
  /** True when the key was already ingested (accepted or ignored). */
  readonly seen: (key: string, ledger: DomainTicketLedger) => boolean
  readonly remember: (keys: readonly string[], ledger: DomainTicketLedger) => DomainTicketLedger
}

const BOUNDED = 512

const nullableBinding = (binding: unknown): binding is string | null =>
  binding === null || (typeof binding === 'string' && binding.length <= BOUNDED)

const absolutePathString = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.includes('\u0000') && value.length <= 4096

function parseScope(value: unknown): DomainTicket['mandate']['scope'] | null {
  if (!isRecord(value)) return null
  const { matterRef, workspaceRoot, expertRef } = value
  if (!nullableBinding(matterRef) || !nullableBinding(workspaceRoot) || !nullableBinding(expertRef)) return null
  const binding = { matterRef, workspaceRoot, expertRef }
  if (value.kind === 'automation') {
    const { definitionId, playbookRef } = value
    if (typeof definitionId !== 'string' || definitionId === '' || definitionId.length > BOUNDED) return null
    if (playbookRef !== null && (typeof playbookRef !== 'string' || playbookRef.length > BOUNDED)) return null
    return { kind: 'automation', definitionId, playbookRef, ...binding }
  }
  if (value.kind === 'fs-watch') {
    const { watchId, directory } = value
    if (typeof watchId !== 'string' || watchId === '' || watchId.length > BOUNDED) return null
    if (!absolutePathString(directory)) return null
    return { kind: 'fs-watch', watchId, directory, ...binding }
  }
  if (value.kind === 'schedule') {
    const { scheduleId, title } = value
    if (typeof scheduleId !== 'string' || scheduleId === '' || scheduleId.length > BOUNDED) return null
    if (typeof title !== 'string' || title === '' || title.length > 500) return null
    return { kind: 'schedule', scheduleId, title, ...binding }
  }
  if (value.kind === 'webhook') {
    const { sourceId, eventName } = value
    if (typeof sourceId !== 'string' || sourceId === '' || sourceId.length > BOUNDED) return null
    if (typeof eventName !== 'string' || eventName === '' || eventName.length > 128) return null
    return { kind: 'webhook', sourceId, eventName, ...binding }
  }
  return null
}

function parseMandate(value: unknown): DomainTicket['mandate'] | null {
  if (!isRecord(value)) return null
  const { policyVersion, scope, matchedRules, grantedAt } = value
  if (typeof policyVersion !== 'string' || policyVersion === '' || policyVersion.length > 64) return null
  const parsedScope = parseScope(scope)
  if (parsedScope === null) return null
  if (!Array.isArray(matchedRules) || matchedRules.some(rule => typeof rule !== 'string' || rule.length > 128)) return null
  if (typeof grantedAt !== 'string' || grantedAt === '') return null
  return { policyVersion, scope: parsedScope, matchedRules, grantedAt }
}

const STATES = new Set(['pending', 'confirmed', 'running', 'ended'])
const END_REASONS = new Set(['succeeded', 'failed', 'rejected', 'executor-unbound'])

function parseTicket(value: unknown): DomainTicket | null {
  if (!isRecord(value)) return null
  const {
    ticketId, threadKey, state, mandate, triggerKeys, summary, instruction,
    createdAt, decidedAt, endedAt, endReason, lastDispatch,
  } = value
  if (typeof ticketId !== 'string' || ticketId === '' || ticketId.length > 128) return null
  if (typeof threadKey !== 'string' || threadKey === '' || threadKey.length > BOUNDED) return null
  if (typeof state !== 'string' || !STATES.has(state)) return null
  const parsedMandate = parseMandate(mandate)
  if (parsedMandate === null) return null
  if (!Array.isArray(triggerKeys) || triggerKeys.some(key => typeof key !== 'string' || key.length > BOUNDED)) return null
  if (typeof summary !== 'string' || summary === '' || summary.length > 500) return null
  if (typeof instruction !== 'string' || instruction.length > 8000) return null
  if (typeof createdAt !== 'string' || createdAt === '') return null
  if (decidedAt !== null && (typeof decidedAt !== 'string' || decidedAt === '')) return null
  if (endedAt !== null && (typeof endedAt !== 'string' || endedAt === '')) return null
  if (endReason !== null && (typeof endReason !== 'string' || !END_REASONS.has(endReason))) return null
  let dispatch: DomainTicket['lastDispatch'] = null
  if (lastDispatch !== null) {
    if (!isRecord(lastDispatch)) return null
    const { at, code } = lastDispatch
    if (typeof at !== 'string' || at === '') return null
    if (code !== null && (typeof code !== 'string' || code.length > 128)) return null
    dispatch = { at, code }
  }
  if (state === 'ended' && (endedAt === null || endReason === null)) return null
  if (state !== 'ended' && (endedAt !== null || endReason !== null)) return null
  return {
    ticketId, threadKey, state: state as DomainTicket['state'], mandate: parsedMandate,
    triggerKeys, summary, instruction, createdAt,
    decidedAt, endedAt, endReason: endReason as DomainTicket['endReason'], lastDispatch: dispatch,
  }
}

export function createDomainTicketStore(deps: DomainTicketStoreDeps): DomainTicketStore {
  const directory = join(deps.file, '..')
  const sealer = createDeviceSealer({ keyFile: join(directory, '.device-key'), directory, randomKey: deps.randomKey })

  const readDocument = (): Record<string, unknown> | null => {
    if (!existsSync(deps.file)) return Object.freeze({})
    try {
      if (statSync(deps.file).size > MAX_FILE_BYTES) return null
      const opened = sealer.open(readFileSync(deps.file))
      if (!isRecord(opened) || opened.schemaVersion !== STORE_VERSION) return null
      return opened
    } catch {
      return null
    }
  }

  const writeDocument = (body: Record<string, unknown>): boolean => {
    try {
      return writeAtomicBytes0600(deps.file, sealer.seal({ schemaVersion: STORE_VERSION, ...body })).ok
    } catch {
      return false
    }
  }

  const read = (): DomainTicketLedger | null => {
    const document = readDocument()
    if (document === null) return null
    const ticketsRaw = document.tickets ?? []
    if (!Array.isArray(ticketsRaw)) return null
    const tickets: DomainTicket[] = []
    for (const entry of ticketsRaw) {
      const ticket = parseTicket(entry)
      if (ticket === null) return null
      tickets.push(ticket)
    }
    const keysRaw = document.processedKeys ?? []
    if (!Array.isArray(keysRaw) || keysRaw.some(key => typeof key !== 'string')) return null
    return { tickets, processedKeys: keysRaw as string[] }
  }

  const commit = (ledger: DomainTicketLedger): boolean => {
    const tickets = ledger.tickets.length <= MAX_TICKETS
      ? ledger.tickets
      : [...ledger.tickets]
        .map((ticket, index) => ({ ticket, index }))
        .sort((left, right) => left.ticket.createdAt === right.ticket.createdAt
          ? left.index - right.index
          : (left.ticket.createdAt < right.ticket.createdAt ? -1 : 1))
        .slice(-MAX_TICKETS)
        .map(entry => entry.ticket)
    const processedKeys = ledger.processedKeys.length <= MAX_PROCESSED_KEYS
      ? ledger.processedKeys
      : ledger.processedKeys.slice(-MAX_PROCESSED_KEYS)
    return writeDocument({ tickets, processedKeys })
  }

  return {
    read,
    commit,
    seen(key, ledger) {
      return ledger.processedKeys.includes(key)
    },
    remember(keys, ledger) {
      const fresh = keys.filter(key => !ledger.processedKeys.includes(key))
      return { tickets: ledger.tickets, processedKeys: [...ledger.processedKeys, ...fresh] }
    },
  }
}
