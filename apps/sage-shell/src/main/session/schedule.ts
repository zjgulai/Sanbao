/** Ticket T4 (dsh-schedule 挂载): the durable Host reminder management over `ctx.schedule`.
 *
 * The rules the ticket names:
 *
 * - **The Automation page observes the WHOLE catalog, exactly like the upstream task page**:
 *   `catalog()` returns every active and inactive reminder with its original Session binding —
 *   no session is activated and no session history is read. A profile without the schedule
 *   service answers `bridge-provider-unavailable`, which the store maps to `unavailable` +
 *   reason — the surface shows the gap, never an empty catalog.
 * - **Create binds the admitted matter's session**: the renderer supplies a matterRef; the
 *   sessionId comes from main's own session bindings, never from the caller. A matter without
 *   a bound session refuses by name (`schedule-no-session`).
 * - **Only listed rows can be deleted** (the same discipline as terminal/job reads): a delete
 *   validates `(sessionId, id)` against the last catalog snapshot, so a vanished or fabricated
 *   row refuses by name (`schedule-not-listed`) instead of reaching for an unverified id.
 * - **The service's own stable codes keep their identity**: `invalid_prompt`, `invalid_selector`,
 *   `not_future`, `schedule_not_found` pass through as refusals; thrown failures are
 *   `unavailable` with the bridge's code.
 */

import type { ScheduleCatalogStatus, ScheduleEntryView, ScheduleWriteOutcome } from '../../appservice/contracts.js'
import type { RuntimeEffectiveObservation } from '../../protocol.js'
import { readSessionBindings } from './session-bindings.js'
import { deleteDomainScheduleBinding, domainScheduleBindingsReadable, saveDomainScheduleBinding, seedDomainSchedulePosition } from '../domain/schedule-source.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

const MAX_ENTRIES = 256
const MAX_TITLE = 120
const MAX_PROMPT = 4000
/** executorRef carries an upstream agent-preset id (`agt-001`, `standard`, …) or
 *  the literal `default` — the deployment default resolves at dispatch, late. */
const EXECUTOR_REF_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

export interface ScheduleSelector {
  readonly after_seconds?: number
  readonly at?: string | { readonly date: string, readonly time: string, readonly time_zone: string }
  readonly every_seconds?: number
  readonly daily?: { readonly time: string, readonly time_zone: string }
  readonly weekly?: { readonly time: string, readonly time_zone: string, readonly weekdays: readonly number[] }
  readonly cron?: { readonly expression: string, readonly time_zone: string }
}

export interface ScheduleDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
  /** T15: the Executor-binding write path — without this port a create carrying
   *  `executorRef` refuses by name instead of silently dropping the binding. */
  readonly executor?: {
    /** `domain/schedule-bindings.json` — the same document the schedule Source polls. */
    readonly bindingsFile: string
    /** `domain/schedule-state.v1` — the Source's sealed read position. */
    readonly stateFile: string
    /** matterRef → trusted default workspace root (matter-links), same resolver the
     *  session satellites use; the binding carries the matter's own workspace. */
    readonly workspaceRootOf: (matterRef: string) => string | undefined
    /** The live preset roster main observed — `undefined` means unverifiable, not false. */
    readonly runtimeEffective: () => RuntimeEffectiveObservation | undefined
    readonly randomKey: () => Buffer
  }
}

export interface ScheduleStore {
  readonly catalog: () => Promise<ScheduleCatalogStatus>
  readonly create: (input: {
    readonly matterRef: string
    readonly title: string
    readonly prompt: string
    readonly selector: ScheduleSelector
    /** T15: declared Executor — `'default'` or a preset id. Absent = the legacy
     *  reminder that only returns to its original Session. */
    readonly executorRef?: string
  }) => Promise<ScheduleWriteOutcome>
  readonly remove: (input: { readonly sessionId: string, readonly id: string }) => Promise<ScheduleWriteOutcome>
}

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max
    ? value
    : null
}

export function createSchedule(deps: ScheduleDeps): ScheduleStore {

  const cache = new Map<string, readonly ScheduleEntryView[]>()

  const entryOf = (value: unknown): ScheduleEntryView | null => {
    if (!isRecord(value)) return null
    const id = bounded(value.id, 128)
    const sessionId = bounded(value.sessionId, 128)
    const kind = bounded(value.kind, 32)
    const title = bounded(value.title, 160)
    const scheduledAt = bounded(value.scheduledAt, 64)
    if (id === null || sessionId === null || kind === null || title === null || scheduledAt === null) return null
    if (value.status !== 'active' && value.status !== 'inactive') return null
    return {
      id,
      sessionId,
      kind,
      title,
      prompt: bounded(value.prompt, MAX_PROMPT),
      status: value.status,
      scheduledAt,
      lastDeliveryAt: bounded(value.lastDeliveryAt, 64),
    }
  }

  const callSchedule = async (endpoint: string, payload: readonly unknown[]): Promise<{ readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }> => {
    let answer: unknown
    try {
      answer = await deps.callBridge(endpoint, payload)
    } catch (error) {
      const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
      return { ok: false, code }
    }
    const record = isRecord(answer) ? answer : null
    if (record === null || record.ok !== true) {
      const code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'schedule-unrecognised'
      return { ok: false, code }
    }
    return { ok: true, result: record.result }
  }

  return {
    async catalog() {
      const answer = await callSchedule('schedule/catalog', [{}])
      if (!answer.ok) return { state: 'unavailable', reason: answer.code, entries: [] }
      const rawRows = isRecord(answer.result) && Array.isArray(answer.result.entries) ? answer.result.entries : null
      if (rawRows === null) return { state: 'unavailable', reason: 'schedule-unrecognised', entries: [] }
      const entries = rawRows.slice(0, MAX_ENTRIES).map(entryOf)
        .filter((row): row is ScheduleEntryView => row !== null)
      for (const entry of entries) {
        const listed = cache.get(entry.sessionId) ?? []
        cache.set(entry.sessionId, [...listed.filter((row) => row.id !== entry.id), entry])
      }
      return { state: 'read', reason: null, entries }
    },

    async create(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'unavailable', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'refused', code: 'schedule-no-session' }
      const title = bounded(input.title, MAX_TITLE)
      const prompt = bounded(input.prompt, MAX_PROMPT)
      if (title === null || prompt === null) return { state: 'refused', code: 'schedule-input-invalid' }
      // T15: the declared Executor resolves BEFORE the upstream reminder exists —
      // a create that cannot honour its binding refuses whole, never lands a
      // reminder that silently fell back to unbound.
      let binding: { readonly workspaceRoot: string, readonly expertRef: string | null } | null = null
      if (input.executorRef !== undefined) {
        const executor = deps.executor
        if (executor === undefined) return { state: 'refused', code: 'schedule-executor-unavailable' }
        const expertRef = input.executorRef === 'default' ? null : input.executorRef
        if (expertRef !== null && !EXECUTOR_REF_PATTERN.test(expertRef)) {
          return { state: 'refused', code: 'executor-ref-invalid' }
        }
        // Roster validation is verification, never guesswork: an observed roster
        // names an unknown/broken preset by code; an unobserved one defers the
        // verdict to dispatch (the same check the dispatch port runs).
        const roster = executor.runtimeEffective()
        if (expertRef !== null && roster !== undefined && roster.kind === 'observed') {
          const row = roster.presets.find((preset) => preset.id === expertRef)
          if (row === undefined) return { state: 'refused', code: 'executor-ref-unknown' }
          if (row.broken !== undefined) return { state: 'refused', code: 'executor-preset-broken' }
        }
        const workspaceRoot = executor.workspaceRootOf(input.matterRef)
        if (workspaceRoot === undefined) return { state: 'refused', code: 'executor-workspace-unavailable' }
        if (!domainScheduleBindingsReadable(executor.bindingsFile)) {
          return { state: 'refused', code: 'schedule-bindings-unreadable' }
        }
        binding = { workspaceRoot, expertRef }
      }
      const answer = await callSchedule('schedule/create', [{
        sessionId, title, prompt, ...input.selector,
      }])
      if (!answer.ok) return { state: answer.code === 'schedule-unrecognised' ? 'unavailable' : 'refused', code: answer.code }
      const record = isRecord(answer.result) && isRecord(answer.result.record) ? answer.result.record : null
      const id = record === null ? null : bounded(record.id, 128)
      if (record === null || id === null) return { state: 'unavailable', code: 'schedule-unrecognised' }
      if (binding !== null && deps.executor !== undefined) {
        // The schedule id exists only now — the binding row, then the position
        // seed (a minted schedule has no history: '' means the FIRST delivery
        // fires). A failed write is compensated by the delete the service
        // already offers; the reminder is never left half-bound silently.
        const bound = saveDomainScheduleBinding(deps.executor.bindingsFile, {
          scheduleId: id,
          workspaceRoot: binding.workspaceRoot,
          expertRef: binding.expertRef,
          matterRef: null,
        }) && seedDomainSchedulePosition(deps.executor.stateFile, deps.executor.randomKey, id)
        if (!bound) {
          await callSchedule('schedule/delete', [{ sessionId, id }]).catch(() => undefined)
          return { state: 'unavailable', code: 'schedule-binding-write-failed' }
        }
      }
      return {
        state: 'created',
        record: {
          id,
          kind: bounded(record.kind, 32) ?? 'after',
          title: bounded(record.title, 160) ?? title,
          scheduledAt: bounded(record.scheduledAt, 64) ?? '',
        },
      }
    },

    async remove(input) {
      const listed = cache.get(input.sessionId)
      if (listed === undefined || !listed.some((entry) => entry.id === input.id)) {
        // Same discipline as the terminal page: an id that is not in the current catalog is
        // refused by name, never deleted from nowhere.
        return { state: 'refused', code: 'schedule-not-listed' }
      }
      const answer = await callSchedule('schedule/delete', [{ sessionId: input.sessionId, id: input.id }])
      if (!answer.ok) return { state: answer.code === 'schedule-unrecognised' ? 'unavailable' : 'refused', code: answer.code }
      const id = isRecord(answer.result) ? bounded(answer.result.id, 128) : null
      if (id === null || !isRecord(answer.result) || answer.result.deleted !== true) {
        return { state: 'unavailable', code: 'schedule-unrecognised' }
      }
      cache.set(input.sessionId, listed.filter((entry) => entry.id !== id))
      // The binding row dies with the reminder: a dangling row is inert (the id
      // never re-enters the catalog) but would linger as a false declaration.
      if (deps.executor !== undefined) deleteDomainScheduleBinding(deps.executor.bindingsFile, id)
      return { state: 'deleted', id }
    },
  }
}
