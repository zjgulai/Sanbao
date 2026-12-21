/**
 * T15a / Wave B: the schedule→Trigger bridge — the third Source instance of the
 * domain layer. It turns `ctx.schedule` reminder deliveries into domain
 * Triggers for tasks that declared an Executor binding.
 *
 * Why a Sage-side mapping file: the upstream `ScheduleTask` record is read-only
 * pin (ADR-0008) and carries no Executor facts — `schedule-bindings.json`
 * (`sage.domain.schedule-binding.v1`) is the device-local declaration that maps
 * a schedule id to `{workspaceRoot, expertRef, matterRef?}`. A task without a
 * binding keeps its upstream behavior (delivery returns to the original
 * Session) and never produces a Ticket — the two paths coexist.
 *
 * Read position (superagent: the Source holds it, a restart never replays):
 * the sealed `schedule-state.v1` records each bound schedule's last observed
 * `lastDeliveryAt`. First observation of a schedule id is the baseline — a
 * delivery that predates the binding is history, not an event. A NEW
 * `lastDeliveryAt` is the event; the engine's processedKeys dedupe makes a
 * re-poll of the same delivery a no-op.
 *
 * Delivery surface: upstream exposes no delivery event, so the bridge is a
 * bounded poller over `schedule/catalog` (the same bridge read the Automation
 * page uses). Poll cadence is minutes-scale; idempotence carries correctness,
 * not the interval.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type { DomainTrigger } from './types.js'
import { adoptablePath, expandAdoptablePath, nullableString } from './declaration-fields.js'

import { createDeviceSealer, readSealedDocument } from '../matter/draft-store.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

const BINDINGS_VERSION = 'sage.domain.schedule-binding.v1'
const STATE_VERSION = 'sage.domain.schedule-state.v1'
const MAX_FILE_BYTES = 256 * 1024
const MAX_BINDINGS = 64
const DEFAULT_POLL_MS = 60_000
const MAX_PROMPT = 4000

export interface DomainScheduleBinding {
  readonly scheduleId: string
  readonly workspaceRoot: string | null
  readonly expertRef: string | null
  readonly matterRef: string | null
  /** E2E-04: absent means enabled; explicit `false` disables trigger ingestion without deleting the row. */
  readonly enabled?: boolean
  readonly autoDispatch?: boolean
}

export interface DomainScheduleStatusEntry {
  readonly scheduleId: string
  readonly armed: boolean
  readonly reason: string | null
}

export interface DomainScheduleSource {
  readonly start: () => void
  readonly stop: () => void
  readonly reload: () => Promise<void>
  /** One catalog poll — exposed so tests drive it with an injected clock
   *  instead of waiting for the interval. */
  readonly poll: () => Promise<void>
  readonly status: () => readonly DomainScheduleStatusEntry[]
}

export interface DomainScheduleSourceDeps {
  readonly bindingsFile: string
  readonly stateFile: string
  readonly callBridge: BridgeCaller
  readonly ingest: (trigger: DomainTrigger) => void
  readonly now: () => string
  readonly randomKey: () => Buffer
  readonly pollMs?: number
}

const bounded = (value: unknown, max = 512): value is string =>
  typeof value === 'string' && value !== '' && value.length <= max

type ScheduleBindingsDocumentRead =
  | { readonly state: 'absent' | 'unreadable' }
  | { readonly state: 'read', readonly bindings: readonly DomainScheduleBinding[] }

/** The three-state read the writer needs: `absent` is a fact (a first save may
 *  create the document), `unreadable` is a corrupt hand-declared file the writer
 *  must refuse over — silently overwriting it would destroy a declaration the
 *  device owner may still mean to keep. */
function readScheduleBindingsDocument(bindingsFile: string): ScheduleBindingsDocumentRead {
  let value: unknown
  try {
    if (!existsSync(bindingsFile)) return { state: 'absent' }
    if (statSync(bindingsFile).size > MAX_FILE_BYTES) return { state: 'unreadable' }
    value = JSON.parse(readFileSync(bindingsFile, 'utf8'))
  } catch {
    return { state: 'unreadable' }
  }
  if (!isRecord(value) || value.version !== BINDINGS_VERSION || !Array.isArray(value.bindings)) return { state: 'unreadable' }
  if (value.bindings.length > MAX_BINDINGS) return { state: 'unreadable' }
  const bindings: DomainScheduleBinding[] = []
  const seen = new Set<string>()
  for (const entry of value.bindings) {
    if (!isRecord(entry)) return { state: 'unreadable' }
    const { scheduleId } = entry
    // Absent binding facts normalize to null — an undeclared Executor stays
    // honestly unbound instead of failing the whole document.
    const workspaceRoot = entry.workspaceRoot ?? null
    const expertRef = entry.expertRef ?? null
    const matterRef = entry.matterRef ?? null
    if (!bounded(scheduleId, 128) || seen.has(scheduleId)) return { state: 'unreadable' }
    seen.add(scheduleId)
    if (!nullableString(workspaceRoot, 4096) || !nullableString(expertRef, 256) || !nullableString(matterRef, 256)) return { state: 'unreadable' }
    const expandedWorkspaceRoot = workspaceRoot === null ? null : expandAdoptablePath(workspaceRoot)
    if (workspaceRoot !== null && expandedWorkspaceRoot === null) return { state: 'unreadable' }
    if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') return { state: 'unreadable' }
    if (entry.autoDispatch !== undefined && typeof entry.autoDispatch !== 'boolean') return { state: 'unreadable' }
    bindings.push({
      scheduleId,
      workspaceRoot: expandedWorkspaceRoot,
      expertRef,
      matterRef,
      ...(typeof entry.enabled === 'boolean' ? { enabled: entry.enabled } : {}),
      ...(typeof entry.autoDispatch === 'boolean' ? { autoDispatch: entry.autoDispatch } : {}),
    })
  }
  return { state: 'read', bindings }
}

/** Bindings are a device-local declaration: plain JSON. An unreadable or invalid
 *  document binds nothing — the bridge then has zero rules and reports an empty
 *  roster, never a guessed mapping. */
export function loadDomainScheduleBindings(bindingsFile: string): readonly DomainScheduleBinding[] {
  const read = readScheduleBindingsDocument(bindingsFile)
  return read.state === 'read' ? read.bindings : []
}

/** Pre-flight for the write path: `false` only on a corrupt document — the
 *  caller names `schedule-bindings-unreadable` instead of discovering it after
 *  the upstream reminder already exists. */
export function domainScheduleBindingsReadable(bindingsFile: string): boolean {
  return readScheduleBindingsDocument(bindingsFile).state !== 'unreadable'
}

function bindingWritable(entry: DomainScheduleBinding): boolean {
  return bounded(entry.scheduleId, 128)
    && nullableString(entry.workspaceRoot, 4096) && nullableString(entry.expertRef, 256) && nullableString(entry.matterRef, 256)
    && (entry.workspaceRoot === null || adoptablePath(entry.workspaceRoot))
    && (entry.enabled === undefined || typeof entry.enabled === 'boolean')
    && (entry.autoDispatch === undefined || typeof entry.autoDispatch === 'boolean')
}

function writeScheduleBindings(bindingsFile: string, bindings: readonly DomainScheduleBinding[]): boolean {
  // ADR-0577: a plain JSON value write converges to the canonical byte shape (pretty + newline);
  // JSON.parse semantics are unchanged and nothing byte-compares this document.
  return writeAtomicJson0600(bindingsFile, { version: BINDINGS_VERSION, bindings }).ok
}

/** T15b write half: the schedule `create` route lands a declared Executor binding
 *  next to hand-declared rows — one document, two writers, same schema. Upserts
 *  by scheduleId; `false` on a corrupt document or IO failure, never a clobber. */
export function saveDomainScheduleBinding(bindingsFile: string, entry: DomainScheduleBinding): boolean {
  if (!bindingWritable(entry)) return false
  const normalizedWorkspaceRoot = entry.workspaceRoot === null ? null : expandAdoptablePath(entry.workspaceRoot)
  if (entry.workspaceRoot !== null && normalizedWorkspaceRoot === null) return false
  const normalizedEntry: DomainScheduleBinding = { ...entry, workspaceRoot: normalizedWorkspaceRoot }
  const read = readScheduleBindingsDocument(bindingsFile)
  if (read.state === 'unreadable') return false
  const existing = read.state === 'read' ? read.bindings : []
  if (!existing.some((row) => row.scheduleId === normalizedEntry.scheduleId) && existing.length >= MAX_BINDINGS) return false
  const merged = [...existing.filter((row) => row.scheduleId !== normalizedEntry.scheduleId), normalizedEntry]
  return writeScheduleBindings(bindingsFile, merged)
}

/** Deleting a schedule removes its binding row too; an absent file or absent row
 *  is already the goal. A corrupt document refuses — the row may be real. */
export function deleteDomainScheduleBinding(bindingsFile: string, scheduleId: string): boolean {
  const read = readScheduleBindingsDocument(bindingsFile)
  if (read.state === 'unreadable') return false
  if (read.state !== 'read' || !read.bindings.some((row) => row.scheduleId === scheduleId)) return true
  return writeScheduleBindings(bindingsFile, read.bindings.filter((row) => row.scheduleId !== scheduleId))
}

/** E2E-04: enable/disable an existing schedule binding without deleting its history or Executor link. */
export function toggleDomainScheduleBinding(bindingsFile: string, scheduleId: string, enabled: boolean): boolean {
  const read = readScheduleBindingsDocument(bindingsFile)
  if (read.state !== 'read') return false
  if (!read.bindings.some((row) => row.scheduleId === scheduleId)) return false
  const next = read.bindings.map((row) => (row.scheduleId === scheduleId ? { ...row, enabled } : row))
  return writeScheduleBindings(bindingsFile, next)
}

/** A route-created binding marks its position at once: a schedule the create
 *  just minted has no delivery history, so the honest position is the empty
 *  string — the FIRST delivery must fire, not be eaten as a baseline. A stored
 *  position wins over re-seeding (a binding rewrite must not rewind history). */
function readSealedDeliveries(stateFile: string, sealer: ReturnType<typeof createDeviceSealer>): Record<string, string> {
  const opened = readSealedDocument(stateFile, sealer, STATE_VERSION, MAX_FILE_BYTES)
  if (opened === 'absent' || opened === null || !isRecord(opened.deliveries)) return {}
  const deliveries: Record<string, string> = {}
  for (const [scheduleId, at] of Object.entries(opened.deliveries)) {
    if (typeof scheduleId !== 'string' || typeof at !== 'string') return {}
    deliveries[scheduleId] = at
  }
  return deliveries
}

export function seedDomainSchedulePosition(stateFile: string, randomKey: () => Buffer, scheduleId: string): boolean {
  const stateDirectory = join(stateFile, '..')
  const sealer = createDeviceSealer({
    keyFile: join(stateDirectory, '.device-key'),
    directory: stateDirectory,
    randomKey,
  })
  const deliveries = readSealedDeliveries(stateFile, sealer)
  if (deliveries[scheduleId] !== undefined) return true
  try {
    return writeAtomicBytes0600(stateFile, sealer.seal({ schemaVersion: STATE_VERSION, deliveries: { ...deliveries, [scheduleId]: '' } })).ok
  } catch {
    return false
  }
}

interface CatalogEntry {
  readonly id: string
  readonly title: string
  readonly prompt: string | null
  readonly lastDeliveryAt: string | null
}

function catalogEntries(result: unknown): readonly CatalogEntry[] | null {
  if (!isRecord(result) || !Array.isArray(result.entries)) return null
  const entries: CatalogEntry[] = []
  for (const raw of result.entries) {
    if (!isRecord(raw)) return null
    if (!bounded(raw.id, 128) || !bounded(raw.title, 500)) return null
    if (raw.lastDeliveryAt !== null && typeof raw.lastDeliveryAt !== 'string') return null
    entries.push({
      id: raw.id,
      title: raw.title,
      prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, MAX_PROMPT) : null,
      lastDeliveryAt: typeof raw.lastDeliveryAt === 'string' && raw.lastDeliveryAt !== '' ? raw.lastDeliveryAt : null,
    })
  }
  return entries
}

export function createDomainScheduleSource(deps: DomainScheduleSourceDeps): DomainScheduleSource {
  const stateDirectory = join(deps.stateFile, '..')
  const sealer = createDeviceSealer({
    keyFile: join(stateDirectory, '.device-key'),
    directory: stateDirectory,
    randomKey: deps.randomKey,
  })
  let timer: ReturnType<typeof setInterval> | undefined
  let pollHealth: { readonly ok: boolean; readonly reason: string | null } = { ok: false, reason: 'schedule-poll-pending' }

  const readState = (): Record<string, string> => readSealedDeliveries(deps.stateFile, sealer)

  const writeState = (deliveries: Record<string, string>): void => {
    // A failed position commit means the next poll re-offers the same
    // deliveries — the engine's processedKeys dedupe absorbs them.
    try {
      void writeAtomicBytes0600(deps.stateFile, sealer.seal({ schemaVersion: STATE_VERSION, deliveries }))
    } catch {
      // The dedupe comment above covers seal failures the same way.
    }
  }

  const poll = async (): Promise<void> => {
    const bindings = loadDomainScheduleBindings(deps.bindingsFile).filter((binding) => binding.enabled !== false)
    const byId = new Map(bindings.map((binding) => [binding.scheduleId, binding]))
    let answer: unknown
    try {
      answer = await deps.callBridge('schedule/catalog', [{}])
    } catch {
      pollHealth = { ok: false, reason: 'bridge-host-not-ready' }
      return
    }
    const record = isRecord(answer) ? answer : null
    if (record === null || record.ok !== true) {
      const code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'schedule-unrecognised'
      pollHealth = { ok: false, reason: code }
      return
    }
    const entries = catalogEntries(record.result)
    if (entries === null) {
      pollHealth = { ok: false, reason: 'schedule-unrecognised' }
      return
    }
    pollHealth = { ok: true, reason: null }
    if (byId.size === 0) return

    const deliveries = readState()
    let dirty = false
    for (const entry of entries) {
      const binding = byId.get(entry.id)
      if (binding === undefined) continue
      const seen = deliveries[entry.id]
      if (entry.lastDeliveryAt === null) {
        // A bound schedule that never delivered marks an EMPTY baseline — the
        // first real delivery is new work, not history to absorb.
        if (seen === undefined) { deliveries[entry.id] = ''; dirty = true }
        continue
      }
      if (seen === entry.lastDeliveryAt) continue
      if (seen === undefined) {
        // First observation with a delivery already on it is the baseline: a
        // delivery that predates the binding is history, exactly like a
        // watch's first listing.
        deliveries[entry.id] = entry.lastDeliveryAt
        dirty = true
        continue
      }
      deliveries[entry.id] = entry.lastDeliveryAt
      dirty = true
      deps.ingest({
        sourceId: `schedule:${entry.id}`,
        sourceEventId: `delivery:${entry.lastDeliveryAt}`,
        threadKey: `schedule:${entry.id}`,
        occurredAt: entry.lastDeliveryAt,
        summary: `定时提醒：${entry.title}`,
        instruction: `执行定时提醒「${entry.title}」。\n\n提醒内容：\n${entry.prompt ?? entry.title}\n\n触发时间：${entry.lastDeliveryAt}（schedule ${entry.id}）。`,
        scope: {
          kind: 'schedule',
          scheduleId: entry.id,
          title: entry.title,
          matterRef: binding.matterRef,
          workspaceRoot: binding.workspaceRoot,
          expertRef: binding.expertRef,
        },
        ...(binding.autoDispatch === true ? { autoDispatch: true } : {}),
        payload: { scheduleId: entry.id, lastDeliveryAt: entry.lastDeliveryAt },
      })
    }
    if (dirty) writeState(deliveries)
  }

  return {
    start() {
      if (timer !== undefined) return
      void poll()
      timer = setInterval(() => { void poll() }, deps.pollMs ?? DEFAULT_POLL_MS)
      timer.unref?.()
    },
    stop() {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    },
    reload: () => poll(),
    poll,
    status() {
      return loadDomainScheduleBindings(deps.bindingsFile).map((binding) => (
        binding.enabled === false
          ? { scheduleId: binding.scheduleId, armed: false, reason: 'schedule-disabled' }
          : {
            scheduleId: binding.scheduleId,
            armed: pollHealth.ok,
            reason: pollHealth.ok ? null : pollHealth.reason,
          }
      ))
    },
  }
}
