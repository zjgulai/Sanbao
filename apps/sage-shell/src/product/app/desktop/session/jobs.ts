import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** Ticket T3 (jobs 可视面): the background-job output read — read-only, same shape as the
 *  terminal page read. The body carries exactly the listed jobId and an optional absolute ring
 *  offset; nothing here writes, and the page never enters the conversation or the artifact
 *  list. Refusals keep their named code. */
const SAGE_SESSION_JOB_READ_PATH = '/.sage/session/job-read'

export type DesktopJobRead =
  | {
    readonly state: 'read'
    readonly text: string
    readonly next: number
    readonly lossy: boolean
  }
  | { readonly state: 'refused'; readonly code: string }

export async function readDesktopJobOutput(jobId: string, range?: { readonly offset?: number }): Promise<DesktopJobRead> {
  try {
    const response = await fetch(SAGE_SESSION_JOB_READ_PATH, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jobId,
        ...(range?.offset !== undefined ? { offset: range.offset } : {}),
      }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { state: 'refused', code: 'job-read-unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { state: 'refused', code: 'job-read-unavailable' }
    if (result.state === 'refused' || result.state === 'unavailable') {
      // The route's own named code (job-no-session / job-not-listed / job-range-invalid /
      // bridge-job-unknown / bridge codes) passes through — it is never flattened away.
      return { state: 'refused', code: typeof result.code === 'string' && result.code !== '' ? result.code : 'job-read-unavailable' }
    }
    if (result.state !== 'read' || typeof result.text !== 'string') return { state: 'refused', code: 'job-read-unavailable' }
    return {
      state: 'read', text: result.text,
      next: typeof result.next === 'number' && Number.isSafeInteger(result.next) ? result.next : 0,
      lossy: result.lossy === true,
    }
  } catch {
    return { state: 'refused', code: 'job-read-unavailable' }
  }
}
