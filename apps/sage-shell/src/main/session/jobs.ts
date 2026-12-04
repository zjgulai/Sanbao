/** Ticket T3 (jobs 可视面): the read-only background-job roster over the base's job registry.
 *
 * The rules the ticket names:
 *
 * - **The panel lives in the session rail and only OBSERVES**: the job list and the retained
 *   output ring come from `ctx.jobs` (owner-fenced to the live agent's session id); there is NO
 *   write face at all — no start, no kill, no remove, no wait — so the panel cannot cancel a run
 *   and job output can never re-enter the conversation or the artifact list. The store touches
 *   exactly two read endpoints, and its call table is asserted.
 * - **No capability is a named 未就绪 with its missing item**: a composition without the jobs
 *   service answers `bridge-provider-unavailable`, which the store maps to `unavailable` +
 *   reason — the surface shows the gap, never an empty roster.
 * - **Only listed jobs can be paged** (the same discipline as terminal-read): an output read
 *   validates the id against the last list projection, so a vanished id refuses by name
 *   (`job-not-listed`), and the base's own owner fence makes a foreign job indistinguishable
 *   from a missing one (`bridge-job-unknown` passes through).
 * - **Output is a bounded observation page**: `{text ≤ 64KiB, next, lossy}` exactly as the base's
 *   ring reports; `readAt` reads by absolute offset and never moves the model's consuming
 *   cursor.
 */

import type { JobOutputOutcome, JobView, JobsStatus } from '../../appservice/contracts.js'
import { readSessionBindings } from './session-bindings.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

const MAX_JOBS = 64
const MAX_OFFSET = 16_777_216

export interface JobsDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
}

export interface JobsStore {
  readonly status: (input: { readonly matterRef: string }) => Promise<JobsStatus>
  readonly read: (input: { readonly matterRef: string, readonly jobId: string, readonly offset?: number }) => Promise<JobOutputOutcome>
}

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max
    ? value
    : null
}

const JOB_STATUSES = new Set(['running', 'stopping', 'completed', 'killed', 'failed'])

export function createJobs(deps: JobsDeps): JobsStore {

  const cache = new Map<string, readonly JobView[]>()

  const viewOf = (value: unknown): JobView | null => {
    if (!isRecord(value)) return null
    const id = bounded(value.id, 128)
    const kind = bounded(value.kind, 64)
    const label = bounded(value.label, 256)
    const status = bounded(value.status, 32)
    if (id === null || kind === null || label === null || status === null || !JOB_STATUSES.has(status)) return null
    return {
      id,
      kind,
      label,
      owner: bounded(value.owner, 128),
      status: status as JobView['status'],
      progress: bounded(value.progress, 256),
      detail: bounded(value.detail, 256),
      startedAt: typeof value.startedAt === 'number' && Number.isFinite(value.startedAt) ? value.startedAt : null,
      finishedAt: typeof value.finishedAt === 'number' && Number.isFinite(value.finishedAt) ? value.finishedAt : null,
      outputTotal: typeof value.outputTotal === 'number' && Number.isSafeInteger(value.outputTotal) && value.outputTotal >= 0 ? value.outputTotal : 0,
    }
  }

  return {
    async status(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'unavailable', reason: 'session-bindings-unreadable', jobs: [] }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'no-session', reason: null, jobs: [] }
      let answer: unknown
      try {
        answer = await deps.callBridge('session/jobs', [{ sessionId }])
      } catch (error) {
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        return { state: 'unavailable', reason: code, jobs: [] }
      }
      const record = isRecord(answer) ? answer : null
      if (record === null || record.ok !== true) {
        const code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'job-unrecognised'
        return { state: 'unavailable', reason: code, jobs: [] }
      }
      const result = record.result
      const rawRows = isRecord(result) && Array.isArray(result.jobs) ? result.jobs : null
      if (rawRows === null) return { state: 'unavailable', reason: 'job-unrecognised', jobs: [] }
      const jobs = rawRows.slice(0, MAX_JOBS).map(viewOf)
        .filter((row): row is JobView => row !== null)
      cache.set(sessionId, jobs)
      return { state: 'read', reason: null, jobs }
    },

    async read(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'unavailable', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'refused', code: 'job-no-session' }
      if (input.offset !== undefined && (!Number.isSafeInteger(input.offset) || input.offset < 0 || input.offset > MAX_OFFSET)) {
        return { state: 'refused', code: 'job-range-invalid' }
      }
      const listed = cache.get(sessionId)
      if (listed === undefined || !listed.some((entry) => entry.id === input.jobId)) {
        // Same discipline as the terminal page: an id that is not in the current list is refused
        // by name, never paged from nowhere.
        return { state: 'refused', code: 'job-not-listed' }
      }
      let answer: unknown
      try {
        answer = await deps.callBridge('session/job-output', [{
          sessionId,
          jobId: input.jobId,
          ...(input.offset === undefined ? {} : { offset: input.offset }),
        }])
      } catch (error) {
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        return { state: 'unavailable', code }
      }
      const record = isRecord(answer) ? answer : null
      if (record === null || record.ok !== true) {
        const code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'job-unrecognised'
        return { state: 'unavailable', code }
      }
      const result = record.result
      if (!isRecord(result) || typeof result.text !== 'string') return { state: 'unavailable', code: 'job-unrecognised' }
      return {
        state: 'read',
        text: result.text,
        next: typeof result.next === 'number' ? result.next : 0,
        lossy: result.lossy === true,
      }
    },
  }
}
