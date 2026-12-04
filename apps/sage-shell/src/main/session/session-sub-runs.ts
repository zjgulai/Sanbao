/**
 * A10 (ADR-0493 D21): read the subagent children one session spawned, and read each child's page.
 *
 * The only place a child is named in the parent's log is the `subagent` tool's result —
 * `{ kind: 'activation', subagentId }` (`dsh-tool-subagent/src/index.ts`). Upstream types that
 * `childId` as a `SessionId` (`dsh-subagent/src/types.ts`), so the id opens the child's own
 * `session/page`. Nothing else in the parent names the child, and there is no host endpoint that
 * lists children, so the parent's tool results are the discovery source.
 *
 * The read is bounded: at most `MAX_PAGES` pages per session and at most `MAX_SUBRUNS` children,
 * because a single delegation-heavy turn can name many.
 */
import { foldSessionRecords } from './session-channel-fold.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

export const MAX_SUBRUNS = 20
const MAX_PAGES = 3
const PAGE_SIZE = 200
const EXCERPT_CHARS = 160

export interface SubRunSummary {
  /** The child's session id, as the parent's `subagent` tool result named it. */
  readonly sessionId: string
  /** The parent's tool call this child came from — the anchor back to the step. */
  readonly toolCallId: string
  readonly state: 'running' | 'completed' | 'failed' | 'unreadable'
  readonly excerpt: string | null
}

export type SubRunsRead =
  | { readonly state: 'read'; readonly parentSessionId: string; readonly subRuns: readonly SubRunSummary[] }
  | { readonly state: 'unavailable'; readonly code: string }

const answerOf = (value: unknown): { readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string } => {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return { ok: false, code: 'bridge-answer-unrecognised' }
  if (value.ok === true) return { ok: true, result: value.result }
  return { ok: false, code: typeof value.code === 'string' && value.code !== '' ? value.code : 'bridge-answer-unrecognised' }
}

/** Bounded newest-page walk; a summary does not need the whole log. */
async function readRecords(callBridge: BridgeCaller, sessionId: string): Promise<readonly unknown[] | null> {
  const records: unknown[] = []
  let beforeSeq: number | undefined
  for (let index = 0; index < MAX_PAGES; index += 1) {
    let answer
    try {
      answer = answerOf(await callBridge('session/page', [{
        sessionId,
        maxMessages: PAGE_SIZE,
        ...(beforeSeq === undefined ? {} : { beforeSeq }),
      }]))
    } catch {
      return null
    }
    if (!answer.ok) return null
    if (!isRecord(answer.result) || !Array.isArray(answer.result.records)) return null
    records.unshift(...answer.result.records)
    if (answer.result.hasMore !== true) return records
    const earliest = answer.result.records[0]
    const seq = isRecord(earliest) && isRecord(earliest.event) && typeof earliest.event.seq === 'number' ? earliest.event.seq : undefined
    if (seq === undefined || seq < 1 || (beforeSeq !== undefined && seq >= beforeSeq)) return records
    beforeSeq = seq
  }
  return records
}

/** `{kind:'activation', subagentId}` is JSON in the result body; the text form is the fallback. */
function subagentIdOf(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text)
    if (isRecord(parsed) && typeof parsed.subagentId === 'string' && parsed.subagentId !== '') return parsed.subagentId
  } catch {
    // The model-facing body is not always JSON; fall through to the text form.
  }
  const matched = text.match(/\bsubagentId\b["']?\s*[:=]\s*["']?([A-Za-z0-9_-]{6,})/u)
  return matched === null ? null : matched[1] ?? null
}

export async function readSubRuns(callBridge: BridgeCaller, parentSessionId: string): Promise<SubRunsRead> {
  const parentRecords = await readRecords(callBridge, parentSessionId)
  if (parentRecords === null) return { state: 'unavailable', code: 'sub-runs-parent-unreadable' }
  const parentFold = foldSessionRecords(parentRecords)
  const seen = new Set<string>()
  const spawned: Array<{ readonly sessionId: string, readonly toolCallId: string }> = []
  for (const result of parentFold.toolResults) {
    if (!/subagent/iu.test(result.tool)) continue
    const sessionId = subagentIdOf(result.text)
    if (sessionId === null || seen.has(sessionId)) continue
    seen.add(sessionId)
    spawned.push({ sessionId, toolCallId: result.resultId })
    if (spawned.length >= MAX_SUBRUNS) break
  }

  const subRuns: SubRunSummary[] = []
  for (const entry of spawned) {
    const records = await readRecords(callBridge, entry.sessionId)
    if (records === null) {
      subRuns.push({ ...entry, state: 'unreadable', excerpt: null })
      continue
    }
    const fold = foldSessionRecords(records)
    const text = fold.assistantText === null ? null : fold.assistantText.trim()
    const excerpt = text === null || text === '' ? null : text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text
    const state = fold.lastTurnEnd === null ? 'running' : fold.lastTurnEnd === 'completed' ? 'completed' : 'failed'
    subRuns.push({ ...entry, state, excerpt })
  }
  return { state: 'read', parentSessionId, subRuns }
}
