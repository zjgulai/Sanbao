/** Wave 145 (ADR-0429 D70): Pure Event Frame & Turn Process Folding Helpers for SessionChannel. */
import type { SessionCompactionView, SessionTurnStreamView } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { sanitizeSessionTitle } from '../../base/session-title-sanitize.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

/** One durable event envelope (`{type:'event', event:{type,seq,...}}`). */
export function eventOf(record: unknown): Record<string, unknown> | undefined {
  if (!isRecord(record) || record.type !== 'event' || !isRecord(record.event)) return undefined
  return record.event
}

/** The text parts of one message-shaped payload; anything else yields no text (never a guess). */
export function textOf(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const parts: string[] = []
  for (const part of content) {
    if (!isRecord(part) || part.type !== 'text' || typeof part.text !== 'string') continue
    parts.push(part.text)
  }
  return parts.length === 0 ? '' : parts.join('\n')
}

/** T7: classify one live assistant chunk frame (`{index, data?|chunk?}`). The legacy
 *  `data.text` form and a harness `text-delta` answer the answer channel; `reasoning-delta`
 *  answers the reasoning channel keyed by the model block index. Tool-call deltas and every
 *  other frame are no delta at all — never a guess. */
export function liveChunkDeltaOf(chunk: Record<string, unknown>):
  | { readonly kind: 'text', readonly text: string }
  | { readonly kind: 'reasoning', readonly text: string, readonly block: number }
  | undefined {
  const data = isRecord(chunk.data) ? chunk.data : undefined
  const innerChunk = isRecord(chunk.chunk) ? chunk.chunk : undefined
  if (data === undefined && innerChunk !== undefined
    && innerChunk.type === 'reasoning-delta' && typeof innerChunk.text === 'string') {
    const block = typeof innerChunk.index === 'number' && Number.isSafeInteger(innerChunk.index) ? innerChunk.index : 0
    return { kind: 'reasoning', text: innerChunk.text, block }
  }
  const text = data !== undefined && typeof data.text === 'string'
    ? data.text
    : innerChunk !== undefined && (innerChunk.type === undefined || innerChunk.type === 'text-delta') && typeof innerChunk.text === 'string'
      ? innerChunk.text
      : undefined
  return text === undefined ? undefined : { kind: 'text', text }
}

/** Ticket 014: the durable file blocks of one message payload (`{type:'file', attachment}`). */
export function filesOf(content: unknown): Array<{ readonly attachmentId: string, readonly name: string, readonly bytes: number }> {
  if (!Array.isArray(content)) return []
  const files: Array<{ attachmentId: string, name: string, bytes: number }> = []
  for (const part of content) {
    if (!isRecord(part) || part.type !== 'file' || !isRecord(part.attachment)) continue
    const { attachmentId, name, bytes } = part.attachment
    if (typeof attachmentId === 'string' && attachmentId !== '' && typeof name === 'string' && typeof bytes === 'number') {
      files.push({ attachmentId, name, bytes })
    }
  }
  return files
}

/** One durable user message that carried attachments (its own request id when the base kept one). */
export interface FoldedUserMessage {
  readonly requestId: string | null
  readonly text: string
  readonly files: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
}

/** ADR-0301: one write/edit tool run inside the last turn (display facts only). ADR-0302 adds
 *  the bounded diff facts from the tool result's own presentation meta (or, for a created file,
 *  the call's own content) — display text only, capped, never a machine path. */
export interface FoldTurnHunk {
  readonly old: string | null
  readonly new: string | null
}

export interface FoldTurnItem {
  readonly callId: string
  readonly name: string
  readonly file: string | null
  readonly state: 'running' | 'done' | 'failed'
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly added: number | null
  readonly removed: number | null
  readonly hunks: readonly FoldTurnHunk[]
  /** ADR-0302: a write call's own content, stashed at call time for the create fallback. */
  readonly createContent: string | null
}

/** ADR-0301: the last turn's process facts the fold accumulates (reset on turn/start). */
export interface FoldTurnProcess {
  /** A2: the `turn/start` data.turn this process window belongs to (null before the first
   *  turn or when the record carried none). The tool-results projection stamps the same
   *  number on each result so the renderer can group by turn without inventing boundaries. */
  readonly turn: number | null
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly steps: number
  /** ADR-0378: how many `llm/retry` records this turn carried. Per-turn on purpose — the retry
   *  budget question is "did THIS turn retry more than a healthy one", not a session lifetime
   *  total that mixes both turns into one number. `llm/retry-started` is ignored: every retry
   *  appends both records, so counting both would double it. */
  readonly retries: number
  /** ADR-0378: the log's own stamp of the newest `llm/retry` in this turn (null when none). */
  readonly lastRetryAt: number | null
  readonly items: readonly FoldTurnItem[]
}

export const EMPTY_TURN_PROCESS: FoldTurnProcess = { turn: null, startedAt: null, endedAt: null, steps: 0, retries: 0, lastRetryAt: null, items: [] }
export const WRITE_LIKE_TOOLS = new Set(['write', 'edit', 'apply_patch'])
export const MAX_TURN_ITEMS = 12
// ADR-0302 diff bounds: at most 4 hunks per item, 60 lines per side.
export const MAX_ITEM_HUNKS = 4
export const MAX_HUNK_LINES = 60
// ADR-0314 (M05 session-log half): the non-write tool results retained for the typed tool-results
// view — text only (the log carries no artifact references; images stay under the 015 home), and
// the write family is excluded (its fact home is the turn process). Bounded both ways.
export const MAX_TOOL_RESULTS = 32
export const MAX_OPEN_TOOL_CALLS = 64
// W8-A: the turn/part stream keeps the newest N turns and M parts per turn. Bounds exist so a
// long session cannot grow the wire payload without limit; the flat transcript stays the
// complete record and the stream is a bounded ordering view over it.
export const MAX_STREAM_TURNS = 12
export const MAX_STREAM_PARTS = 48
export const MAX_PENDING_USER_PARTS = 4
// Characters (UTF-16 units), matching the kernel's own text bound — not bytes.
export const MAX_TOOL_RESULT_TEXT = 8192
export const MAX_DELIVERABLE_VIEW_TEXT = 131_072
export const DELIVERABLE_VIEW_TOO_LARGE_SENTINEL = JSON.stringify({
  schema: 'sage.deliverable_view.v1',
  error: 'deliverable-view-too-large',
  maxChars: MAX_DELIVERABLE_VIEW_TEXT,
})
export const TOOL_TEXT_CUT = '\n…（已截断）'
export function boundToolText(text: string): string {
  return text.length <= MAX_TOOL_RESULT_TEXT ? text : text.slice(0, MAX_TOOL_RESULT_TEXT - TOOL_TEXT_CUT.length) + TOOL_TEXT_CUT
}
function boundDeliverableToolText(text: string): string {
  return text.length <= MAX_DELIVERABLE_VIEW_TEXT ? text : DELIVERABLE_VIEW_TOO_LARGE_SENTINEL
}

export interface FoldedToolResult {
  readonly resultId: string
  readonly tool: string
  /** Batch C / T11: a `web_fetch` result's durable link facts from its own meta
   *  (`{url, statusCode}` — the same envelope upstream presents as the fetch card).
   *  Absent for every other result; never derived by re-parsing the body text. */
  readonly link?: { readonly url: string, readonly statusCode: number }
  readonly at: number | null
  /** A2: the executing turn's `data.turn` at append time (null when the result arrived
   *  outside a tracked turn). Lets the process view group by turn — the fold's own fact,
   *  never inferred from ordering. */
  readonly turn: number | null
  readonly type: string
  readonly text: string
}

/** Extract the declared result type from `tool/result`: explicit `meta.resultType`, a non-text
 *  content block type, or a `sage.tool-result.v1` JSON envelope; plain text outputs default to `'text'`. */
export function declaredToolResultType(message: unknown, meta: unknown, text: string): string {
  if (isRecord(meta) && typeof meta.resultType === 'string' && meta.resultType.trim() !== '') {
    return meta.resultType.trim()
  }
  if (isRecord(message) && Array.isArray(message.content)) {
    for (const part of message.content) {
      if (isRecord(part) && typeof part.type === 'string' && part.type.trim() !== '' && part.type !== 'text') {
        return part.type.trim()
      }
    }
  }
  const trimmed = text.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    if (trimmed.length > MAX_DELIVERABLE_VIEW_TEXT && /"schema(?:_version)?"\s*:\s*"sage\.deliverable_view\.v1"/u.test(trimmed.slice(0, 4096))) {
      return 'deliverable-view'
    }
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isRecord(parsed)) {
        if (parsed.schema === 'sage.deliverable_view.v1' || parsed.schema_version === 'sage.deliverable_view.v1') {
          return 'deliverable-view'
        }
        if (isRecord(parsed.view_template) && (parsed.view_template.schema === 'sage.deliverable_view.v1' || parsed.view_template.schema_version === 'sage.deliverable_view.v1')) {
          return 'deliverable-view'
        }
        if (parsed.schema === 'sage.tool-result.v1' && typeof parsed.type === 'string' && parsed.type.trim() !== '') {
          return parsed.type.trim()
        }
      }
    } catch {
      // Not JSON — keep default text type.
    }
  }
  return 'text'
}

export function boundLines(text: string): string {
  const lines = text.split('\n')
  if (lines.length <= MAX_HUNK_LINES) return text
  return [...lines.slice(0, MAX_HUNK_LINES), '…'].join('\n')
}

export function countLines(text: string): number {
  return text === '' ? 0 : text.split('\n').length
}

/** The tool result's presentation diffs, bounded and validated; malformed pieces are dropped. */
export function hunksFromMeta(meta: unknown): { readonly hunks: readonly FoldTurnHunk[], readonly added: number, readonly removed: number } | undefined {
  if (!isRecord(meta) || !Array.isArray(meta.diffs)) return undefined
  const hunks: FoldTurnHunk[] = []
  let added = 0
  let removed = 0
  for (const entry of meta.diffs) {
    if (hunks.length >= MAX_ITEM_HUNKS) break
    if (!isRecord(entry)) continue
    const oldText = typeof entry.oldText === 'string' ? entry.oldText : null
    const newText = typeof entry.newText === 'string' ? entry.newText : null
    if (oldText === null && newText === null) continue
    if (oldText !== null) removed += countLines(oldText)
    if (newText !== null) added += countLines(newText)
    hunks.push({ old: oldText === null ? null : boundLines(oldText), new: newText === null ? null : boundLines(newText) })
  }
  // An empty (or unparsable) diff set is "no diff facts": the create fallback may still apply.
  if (hunks.length === 0 && added === 0 && removed === 0) return undefined
  return { hunks, added, removed }
}

/** ADR-0301: the status face of the fold's turn process (bounded, display-only). */
export function turnProcessView(process: FoldTurnProcess): {
  readonly turn: number | null
  readonly durationMs: number | null
  readonly endedAt: number | null
  readonly iterations: number | null
  /** ADR-0378: this turn's `llm/retry` count (0 when the log carried none). */
  readonly retries: number
  /** ADR-0378: the log's own stamp of the newest retry, or null. */
  readonly lastRetryAt: number | null
  readonly fileWrites: readonly {
    readonly name: string
    readonly file: string | null
    readonly state: 'running' | 'done' | 'failed'
    readonly durationMs: number | null
    readonly added: number | null
    readonly removed: number | null
    readonly hunks: readonly {
      readonly old: string | null
      readonly new: string | null
    }[]
  }[]
} {
  const durationMs = process.startedAt !== null && process.endedAt !== null && process.endedAt >= process.startedAt
    ? process.endedAt - process.startedAt
    : null
  return {
    turn: process.turn,
    durationMs,
    endedAt: process.endedAt,
    iterations: process.steps > 0 ? process.steps : null,
    retries: process.retries,
    lastRetryAt: process.lastRetryAt,
    fileWrites: process.items.map((item) => ({
      name: item.name,
      file: item.file,
      state: item.state,
      durationMs: item.startedAt !== null && item.endedAt !== null && item.endedAt >= item.startedAt
        ? item.endedAt - item.startedAt
        : null,
      added: item.added,
      removed: item.removed,
      hunks: item.hunks,
    })),
  }
}

/** The log's own millisecond stamp, or null when the record carries none. */
export function eventTime(event: Record<string, unknown>): number | null {
  return typeof event.time === 'number' && Number.isSafeInteger(event.time) && event.time >= 0 ? event.time : null
}

/** ADR-0303: the snapshot's context-pressure projection, validated; null when absent or malformed
 *  (the host may carry none at all — the surface then simply has no occupancy figure).
 *
 *  The wire nests it one level down: `projectionBlock()` (session-controller/history.ts) emits
 *  `{asOfSeq, values}`, and `values` is keyed by projection name. Reading `projections.contextPressure`
 *  matched nothing the host ever sends, so the chip stayed absent on every real turn — and the
 *  tracked fixture used the same flat shape, so the suite agreed with the bug. One shape, no
 *  fallback: a second accepted shape would let a broken wire keep looking healthy. */
export function contextPressureOf(projections: unknown): { readonly pressureTokens: number | null, readonly contextWindow: number | null } | null {
  if (!isRecord(projections)) return null
  const values = projections.values
  if (!isRecord(values)) return null
  const pressure = values.contextPressure
  if (!isRecord(pressure)) return null
  const tokens = typeof pressure.pressureTokens === 'number' && Number.isSafeInteger(pressure.pressureTokens) && pressure.pressureTokens >= 0
    ? pressure.pressureTokens : null
  const window = typeof pressure.contextWindow === 'number' && Number.isSafeInteger(pressure.contextWindow) && pressure.contextWindow > 0
    ? pressure.contextWindow : null
  if (tokens === null && window === null) return null
  return { pressureTokens: tokens, contextWindow: window }
}

/** ADR-0493 D13 (A02): the token-meter's `tokenUsage` projection. Exact per-log counts; null
 *  when the projection is absent or malformed (never zero — a missing reading is not "no cost"). */
export function tokenUsageOf(projections: unknown): { readonly uncachedInputTokens: number, readonly outputTokens: number, readonly cacheReadTokens: number | null, readonly cacheWriteTokens: number | null } | null {
  if (!isRecord(projections)) return null
  const values = projections.values
  if (!isRecord(values)) return null
  const usage = values.tokenUsage
  if (!isRecord(usage)) return null
  const count = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
  const uncached = count(usage.uncachedInputTokens)
  const output = count(usage.outputTokens)
  if (uncached === null || output === null) return null
  return {
    uncachedInputTokens: uncached,
    outputTokens: output,
    cacheReadTokens: count(usage.cacheReadTokens),
    cacheWriteTokens: count(usage.cacheWriteTokens),
  }
}

/** ADR-0493 D13 (A02): the token-meter's heuristic `contextBreakdown`. An estimate, presented as
 *  composition, never as the billed total. Null when absent or malformed. */
/** A17: the session's own model selection from the same projections payload. Null when the
 *  projection is absent or malformed — never a fallback to the deployment default. */
export function modelSelectionOf(projections: unknown): { readonly provider: string, readonly model: string } | null {
  if (!isRecord(projections)) return null
  const values = projections.values
  if (!isRecord(values)) return null
  const selection = values.modelSelection
  if (!isRecord(selection)) return null
  const provider = selection.provider
  const model = selection.model
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return null
  return { provider, model }
}

export function contextBreakdownOf(projections: unknown): { readonly systemTokens: number, readonly toolsTokens: number, readonly messageTokens: number } | null {
  if (!isRecord(projections)) return null
  const values = projections.values
  if (!isRecord(values)) return null
  const breakdown = values.contextBreakdown
  if (!isRecord(breakdown)) return null
  const count = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
  const system = count(breakdown.systemTokens)
  const tools = count(breakdown.toolsTokens)
  const messages = count(breakdown.messageTokens)
  if (system === null || tools === null || messages === null) return null
  return { systemTokens: system, toolsTokens: tools, messageTokens: messages }
}

/** Display basename only — a machine path never crosses this fold. */
export function baseNameOf(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return null
  const parts = value.split(/[\\/]/u)
  const name = parts[parts.length - 1]
  return name === undefined || name === '' ? null : name
}

/** Parse tool/call `arguments`: the base log stores either a plain object or a JSON-encoded string. */
export function toolArgumentsOf(raw: unknown): Record<string, unknown> | undefined {
  if (isRecord(raw)) return raw
  if (typeof raw === 'string' && raw !== '') {
    try {
      const parsed: unknown = JSON.parse(raw)
      return isRecord(parsed) ? parsed : undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

/** Extract the call id from a `tool/result` message: the base writes `toolCallId` (and `source.callId`), while older fixtures use `callId`. */
export function toolResultCallIdOf(message: unknown): string | null {
  if (!isRecord(message)) return null
  if (typeof message.callId === 'string' && message.callId !== '') return message.callId
  if (typeof message.toolCallId === 'string' && message.toolCallId !== '') return message.toolCallId
  const source = message.source
  if (isRecord(source) && typeof source.callId === 'string' && source.callId !== '') return source.callId
  return null
}

/** W8-A: one ordered part inside a turn's stream. Every fact comes from the durable event
 *  that produced it — `seq` is the log position, `turn`/`step` the model coordinates the
 *  event itself carried (null when absent, never inferred). */
export type FoldStreamPart =
  | {
    readonly kind: 'user'
    readonly requestId: string | null
    readonly text: string
    readonly files: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
    readonly seq: number
  }
  | {
    readonly kind: 'reasoning'
    readonly turn: number | null
    readonly step: number | null
    readonly text: string
    readonly interrupted: boolean
    readonly seq: number
  }
  | {
    readonly kind: 'text'
    readonly turn: number | null
    readonly step: number | null
    readonly text: string
    readonly interrupted: boolean
    readonly seq: number
  }
  | {
    readonly kind: 'tool'
    readonly callId: string
    readonly name: string
    readonly file: string | null
    readonly turn: number | null
    readonly step: number | null
    readonly state: 'running' | 'done' | 'failed'
    readonly startedAt: number | null
    readonly endedAt: number | null
    readonly added: number | null
    readonly removed: number | null
    readonly hunks: readonly FoldTurnHunk[]
    /** A write call's own content, kept for the create fallback (never leaves the fold). */
    readonly createContent: string | null
    readonly resultType: string | null
    readonly resultText: string | null
    readonly link?: { readonly url: string, readonly statusCode: number }
    readonly seq: number
  }

/** A user message that arrived before its turn opened — buffered until `turn/start` claims it.
 *  Bounded; an unclaimed buffer is dropped rather than pinned to a guessed position. */
export interface FoldPendingUserPart {
  readonly requestId: string | null
  readonly text: string
  readonly files: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
  readonly seq: number
}

/** W8-A: one turn's ordered stream — the run window's own boundaries (`turn/start` … the
 *  next `turn/start`), parts in durable seq order. `endKind` stays null when the log carries
 *  no `turn/end` (a broken or truncated read says so instead of guessing). */
export interface FoldTurnStream {
  readonly runSeq: number
  readonly turn: number | null
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly endKind: string | null
  readonly endError: FoldedTurnError | null
  readonly parts: readonly FoldStreamPart[]
  /** true when the part bound dropped middle parts — the first user anchor and the newest
   *  parts survive; the renderer must say coverage is partial, never imply completeness. */
  readonly partsTruncated: boolean
}

export function turnStreamView(turn: FoldTurnStream): SessionTurnStreamView {
  return {
    runSeq: turn.runSeq,
    turn: turn.turn,
    startedAt: turn.startedAt,
    endedAt: turn.endedAt,
    endKind: turn.endKind,
    endError: turn.endError === null ? null : { ...turn.endError, message: sanitizeSellerOutputText(turn.endError.message) },
    partsTruncated: turn.partsTruncated,
    parts: turn.parts.map((part) => {
      if (part.kind === 'text' || part.kind === 'reasoning') return { ...part, text: sanitizeSellerOutputText(part.text) }
      if (part.kind !== 'tool') return part
      const { createContent: _createContent, ...rest } = part
      return part.state === 'failed' && part.resultText !== null
        ? { ...rest, resultText: sanitizeSellerOutputText(part.resultText) }
        : rest
    }),
  }
}

export function turnStreamsView(turns: readonly FoldTurnStream[]): readonly SessionTurnStreamView[] {
  return turns.map(turnStreamView)
}

export interface Fold {
  readonly assistantText: string | null
  readonly cursor: number
  readonly executingTurn: number | null
  readonly lastTurnEnd: string | null
  /** ADR-0293: `${cursor}:${kind}` of the last turn end — the observers' edge key. */
  readonly lastTurnEndEdge: string | null
  /** ADR-0377: the failed turn's two readable scalars from `reason.error` (the durable
   *  `LlmFailure` carries message/code/status/requestId — only code+message cross here). */
  readonly lastTurnError: FoldedTurnError | null
  readonly records: number
  readonly unapplied: number
  /** Only attachment-bearing user messages are folded: plain text history rows stayed hidden (005). */
  readonly userMessages: readonly FoldedUserMessage[]
  readonly turnProcess: FoldTurnProcess
  /** ADR-0303: the newest snapshot's context-pressure projection (null until the host carries
   *  one). Fields stay independent — a fresh capacity may pair with an older pressure. */
  readonly contextPressure: { readonly pressureTokens: number | null, readonly contextWindow: number | null } | null
  /** ADR-0493 D13 (A02): durable-log token counts and the heuristic context composition. */
  readonly tokenUsage: { readonly uncachedInputTokens: number, readonly outputTokens: number, readonly cacheReadTokens: number | null, readonly cacheWriteTokens: number | null } | null
  readonly modelSelection: { readonly provider: string, readonly model: string } | null
  readonly agentPreset: string | null
  readonly contextBreakdown: { readonly systemTokens: number, readonly toolsTokens: number, readonly messageTokens: number } | null
  /** ADR-0314: non-write tool results retained for the typed view (bounded, text only). */
  readonly toolResults: readonly FoldedToolResult[]
  /** ADR-0314: callId → tool name for calls whose result has not arrived yet; the result record
   *  itself carries no name. Bounded by insertion order. */
  readonly openToolCalls: ReadonlyMap<string, string>
  /** Batch C / T11: the newest `session/title` event's durable title (null until the title
   *  service — provider, fallback, or user rename — writes one). */
  readonly sessionTitle: string | null
  /** Batch C / T12: the newest `command/done` lifecycle record — the slash command's own
   *  settled outcome (kind + bounded text), never mistaken for a model reply. */
  readonly lastCommand: { readonly kind: string, readonly text: string | null } | null
  /** A07: the newest COMPLETED compaction transaction in this read window (null = none read;
   *  the window is bounded, so null never means "never compacted"). */
  readonly compaction: SessionCompactionView | null
  /** A18: cumulative count of `image/offload` events observed in this session fold window. */
  readonly imageOffloadCount: number
  /** W8-A: bounded per-turn part streams in durable order (newest MAX_STREAM_TURNS kept). */
  readonly turns: readonly FoldTurnStream[]
  /** W8-A: user messages seen before their turn opened; claimed by the next `turn/start`. */
  readonly pendingUserParts: readonly FoldPendingUserPart[]
  /** A07 assembly state: the transaction between `compaction/start` and `compaction/end`.
   *  Internal — surfaces read `compaction`, never this. */
  readonly openCompaction: {
    readonly compactionId: string
    readonly trigger: 'auto' | 'manual'
    readonly summary: {
      readonly shadowedTokens: number | null
      readonly provider: string | null
      readonly model: string | null
      readonly inputTokens: number | null
      readonly outputTokens: number | null
    } | null
    readonly pruned: boolean
  } | null
}

/** ADR-0377: the two scalars the product surface may read from a failed turn. */
export interface FoldedTurnError {
  readonly code: string
  readonly message: string
  /** ADR-0670 T1: provider HTTP status when the durable failure carried one. */
  readonly status?: number
}

export const EMPTY_FOLD: Fold = { assistantText: null, cursor: -1, executingTurn: null, lastTurnEnd: null, lastTurnEndEdge: null, lastTurnError: null, records: 0, unapplied: 0, userMessages: [], turnProcess: EMPTY_TURN_PROCESS, contextPressure: null, tokenUsage: null, modelSelection: null, agentPreset: null, contextBreakdown: null, toolResults: [], openToolCalls: new Map(), sessionTitle: null, lastCommand: null, compaction: null, imageOffloadCount: 0, openCompaction: null, turns: [], pendingUserParts: [] }

/** The `web_fetch` result's presentation link: the meta the tool itself persisted. */
export function webFetchLinkOf(meta: unknown): { readonly url: string, readonly statusCode: number } | undefined {
  if (!isRecord(meta)) return undefined
  if (typeof meta.url !== 'string' || meta.url === '') return undefined
  if (typeof meta.statusCode !== 'number' || !Number.isSafeInteger(meta.statusCode)) return undefined
  return { url: meta.url, statusCode: meta.statusCode }
}

/** Fold the session log: an open turn is the only "executing" evidence; the final text is the last
 *  `assistant/message`. Unknown frames are counted, never interpreted. */
/** Ticket 037: the base writes `turn/end` reasons as objects (`{kind: 'completed'|'blocked'|
 *  'max-tokens'|'aborted'|'error'}`); older evidence and fakes use plain strings. Normalize both
 *  to the kind string so "determinate failure" is judgeable (`kind === 'error'`). */
export function turnEndKind(data: unknown): string {
  if (!isRecord(data)) return 'ended'
  const reason = data.reason
  if (typeof reason === 'string' && reason !== '') return reason
  if (isRecord(reason) && typeof reason.kind === 'string' && reason.kind !== '') return reason.kind
  return 'ended'
}

/** ADR-0377: read the failed turn's two scalars from `reason.error` (the durable `LlmFailure`).
 *  Absent, non-error, or shapeless reasons fold to null — never a guessed message. */
export function turnEndError(data: unknown): FoldedTurnError | null {
  if (!isRecord(data) || !isRecord(data.reason)) return null
  const error = data.reason.error
  if (!isRecord(error)) return null
  if (typeof error.code !== 'string' || typeof error.message !== 'string') return null
  const status = typeof error.status === 'number' && Number.isInteger(error.status) && error.status >= 100 && error.status <= 599
    ? error.status
    : undefined
  return { code: error.code, message: error.message, ...(status === undefined ? {} : { status }) }
}


/** Append page-folded attachment messages the stream fold has not already seen (same event, one row). */
export function appendUserMessages(
  base: readonly FoldedUserMessage[],
  extra: readonly FoldedUserMessage[],
): readonly FoldedUserMessage[] {
  const seen = new Set(base.map((message) => message.requestId
    ?? (message.text + '|' + message.files.map((file) => file.attachmentId).join(','))))
  const out = [...base]
  for (const message of extra) {
    const key = message.requestId ?? (message.text + '|' + message.files.map((file) => file.attachmentId).join(','))
    if (seen.has(key)) continue
    seen.add(key)
    out.push(message)
  }
  return out
}

export function foldSessionFrames(frames: readonly unknown[]): Fold {
  let fold = EMPTY_FOLD
  for (const frame of frames) {
    if (!isRecord(frame)) {
      fold = { ...fold, unapplied: fold.unapplied + 1 }
      continue
    }
    if (frame.type === 'snapshot') {
      const records = Array.isArray(frame.records) ? frame.records : []
      const snapshotFold = foldSessionRecords(records)
      const cursor = typeof frame.cursor === 'number' && Number.isSafeInteger(frame.cursor) ? frame.cursor : snapshotFold.cursor
      const headerPreset = isRecord(frame.header) && typeof frame.header.agentPreset === 'string' && frame.header.agentPreset.trim() !== ''
        ? frame.header.agentPreset.trim()
        : null
      fold = {
        ...snapshotFold,
        cursor,
        records: records.length,
        contextPressure: contextPressureOf(frame.projections),
        tokenUsage: tokenUsageOf(frame.projections),
        modelSelection: modelSelectionOf(frame.projections),
        agentPreset: headerPreset,
        contextBreakdown: contextBreakdownOf(frame.projections),
      }
      continue
    }
    if (frame.type === 'assistant-stream') {
      // Live presentation only: it never becomes the final text (history owns that).
      continue
    }
    const event = eventOf(frame)
    if (event === undefined) {
      fold = { ...fold, unapplied: fold.unapplied + 1 }
      continue
    }
    fold = applyEvent(fold, event)
    fold = { ...fold, records: fold.records + 1 }
  }
  return fold
}

export function foldSessionRecords(records: readonly unknown[]): Fold {
  let fold = EMPTY_FOLD
  for (const record of records) {
    const event = eventOf(record)
    if (event === undefined) {
      fold = { ...fold, unapplied: fold.unapplied + 1 }
      continue
    }
    fold = applyEvent(fold, event)
    fold = { ...fold, records: fold.records + 1 }
  }
  return fold
}

/** W8-A: the turn a new part may anchor to — the newest turn with no recorded end. A part
 *  arriving after `turn/end` (or before the first `turn/start`) has no honest position and
 *  is dropped rather than pinned to a guessed turn. */
function openStreamTurn(fold: Fold): FoldTurnStream | undefined {
  const last = fold.turns[fold.turns.length - 1]
  return last !== undefined && last.endKind === null ? last : undefined
}

function appendStreamParts(fold: Fold, parts: readonly FoldStreamPart[]): Fold {
  if (parts.length === 0 || openStreamTurn(fold) === undefined) return fold
  const index = fold.turns.length - 1
  const current = fold.turns[index] as FoldTurnStream
  let next: FoldStreamPart[] = current.parts.slice()
  let truncated = current.partsTruncated
  for (const part of parts) {
    if (next.length >= MAX_STREAM_PARTS) {
      // Keep a leading user anchor (the prompt that opened the turn) and the newest parts.
      const dropAt = next[0]?.kind === 'user' && next.length > 1 ? 1 : 0
      next = [...next.slice(0, dropAt), ...next.slice(dropAt + 1)]
      truncated = true
    }
    next.push(part)
  }
  const turns = fold.turns.slice()
  turns[index] = { ...current, parts: next, partsTruncated: truncated }
  return { ...fold, turns }
}

/** W8-A: settle the newest open tool part by callId (results may arrive for a call the
 *  turn stream saw; older turns are searched newest-first so a reused id cannot hit twice). */
function updateStreamToolPart(
  fold: Fold,
  callId: string,
  update: (part: Extract<FoldStreamPart, { readonly kind: 'tool' }>) => FoldStreamPart,
): Fold {
  for (let ti = fold.turns.length - 1; ti >= 0; ti -= 1) {
    const turn = fold.turns[ti] as FoldTurnStream
    let found = -1
    for (let pi = turn.parts.length - 1; pi >= 0; pi -= 1) {
      const part = turn.parts[pi]
      if (part !== undefined && part.kind === 'tool' && part.callId === callId) { found = pi; break }
    }
    if (found < 0) continue
    const parts = turn.parts.map((part, i) => (i === found && part.kind === 'tool' ? update(part) : part))
    const turns = fold.turns.map((item, i) => (i === ti ? { ...item, parts } : item))
    return { ...fold, turns }
  }
  return fold
}

function applyEvent(fold: Fold, event: Record<string, unknown>): Fold {
  const seq = typeof event.seq === 'number' && Number.isSafeInteger(event.seq) ? event.seq : fold.cursor
  const data = event.data
  if (event.type === 'turn/start') {
    const turn = isRecord(data) && typeof data.turn === 'number' ? data.turn : null
    // A new turn starts with NO assistant text. Without this, a turn that fails before producing any
    // output kept the previous turn's final text, and the surface showed a plausible answer above
    // 「回合失败」 — measured 2026-10-27 with MISSING_CREDENTIAL, which rendered the prior successful reply.
    // W8-A: the turn opens its own stream; user messages buffered since the last turn are claimed
    // here — they are this turn's prompt, the only position the log actually proves.
    const claimed: FoldStreamPart[] = fold.pendingUserParts.map((pending) => ({
      kind: 'user' as const, requestId: pending.requestId, text: pending.text, files: pending.files, seq: pending.seq,
    }))
    let turns = [...fold.turns, {
      runSeq: seq, turn, startedAt: eventTime(event), endedAt: null, endKind: null, endError: null,
      parts: claimed, partsTruncated: false,
    }]
    while (turns.length > MAX_STREAM_TURNS) turns = turns.slice(1)
    return {
      ...fold, cursor: seq, executingTurn: turn, assistantText: null, lastTurnEnd: null, lastTurnEndEdge: null,
      lastTurnError: null,
      turnProcess: { turn, startedAt: eventTime(event), endedAt: null, steps: 0, retries: 0, lastRetryAt: null, items: [] },
      turns,
      pendingUserParts: [],
    }
  }
  if (event.type === 'turn/end') {
    const kind = turnEndKind(data)
    const error = turnEndError(data)
    const at = eventTime(event)
    const lastIndex = fold.turns.length - 1
    const lastTurn = lastIndex >= 0 ? fold.turns[lastIndex] : undefined
    const turns = lastTurn !== undefined && lastTurn.endKind === null
      ? fold.turns.map((item, index) => (index === lastIndex ? { ...item, endedAt: at, endKind: kind, endError: error } : item))
      : fold.turns
    return {
      ...fold, cursor: seq, executingTurn: null, lastTurnEnd: kind, lastTurnEndEdge: `${seq}:${turnEndKind(data)}`,
      lastTurnError: error,
      turnProcess: { ...fold.turnProcess, endedAt: at },
      turns,
    }
  }
  if (event.type === 'step/start') {
    // ADR-0301: one model iteration of the turn ("模型迭代").
    return { ...fold, cursor: seq, turnProcess: { ...fold.turnProcess, steps: fold.turnProcess.steps + 1 } }
  }
  if (event.type === 'llm/retry') {
    // ADR-0378: the base already appends this record with retryId/turn/step/provider/retry/
    // delayMs/failure; the fold only counts it. `llm/retry-started` is deliberately absent —
    // both records describe the same retry, so folding it too would double the count.
    return {
      ...fold, cursor: seq,
      turnProcess: { ...fold.turnProcess, retries: fold.turnProcess.retries + 1, lastRetryAt: eventTime(event) },
    }
  }
  if (event.type === 'tool/call') {
    // ADR-0314: every tool's name is remembered while its result is pending (the result record
    // itself carries no name); the oldest pending call is dropped first, so the map stays bounded.
    const name = isRecord(data) && typeof data.name === 'string' ? data.name : null
    const callId = isRecord(data) && typeof data.callId === 'string' && data.callId !== '' ? data.callId : null
    if (name === null || callId === null) return { ...fold, cursor: seq }
    // W8-A: every tool call is a stream part — write-like or not — so the turn view can place
    // approvals and activity where the log actually ran them.
    const args = isRecord(data) ? toolArgumentsOf(data.arguments) : undefined
    const file = args === undefined ? null : baseNameOf(args.file_path) ?? baseNameOf(args.path)
    const createContent = name === 'write' && args !== undefined && typeof args.content === 'string' ? args.content : null
    const callTurn = isRecord(data) && typeof data.turn === 'number' ? data.turn : fold.executingTurn
    const callStep = isRecord(data) && typeof data.step === 'number' ? data.step : null
    const part: FoldStreamPart = {
      kind: 'tool', callId, name, file, turn: callTurn, step: callStep, state: 'running',
      startedAt: eventTime(event), endedAt: null, added: null, removed: null, hunks: [],
      createContent, resultType: null, resultText: null, seq,
    }
    const openToolCalls = new Map(fold.openToolCalls)
    openToolCalls.set(callId, name)
    while (openToolCalls.size > MAX_OPEN_TOOL_CALLS) {
      const oldest = openToolCalls.keys().next().value
      if (oldest === undefined) break
      openToolCalls.delete(oldest)
    }
    const withCall = appendStreamParts({ ...fold, cursor: seq, openToolCalls }, [part])
    // ADR-0301: only the write/edit family feeds the file-process list; basename only.
    if (!WRITE_LIKE_TOOLS.has(name)) return withCall
    const item: FoldTurnItem = {
      callId, name, file, state: 'running', startedAt: eventTime(event), endedAt: null,
      added: null, removed: null, hunks: [], createContent,
    }
    const items = [...withCall.turnProcess.items, item]
    return {
      ...withCall,
      turnProcess: { ...withCall.turnProcess, items: items.length > MAX_TURN_ITEMS ? items.slice(items.length - MAX_TURN_ITEMS) : items },
    }
  }
  if (event.type === 'tool/result') {
    const message = isRecord(data) ? data.message : undefined
    const callId = toolResultCallIdOf(message)
    if (callId === null) return { ...fold, cursor: seq }
    const toolName = fold.openToolCalls.get(callId) ?? null
    const openToolCalls = new Map(fold.openToolCalls)
    openToolCalls.delete(callId)
    // ADR-0314 + ADR-0409: retain non-write tool results with their declared type for the typed
    // tool-results view (the write family's home is the turn process).
    const meta = isRecord(data) ? data.meta : undefined
    let toolResults = fold.toolResults
    if (toolName !== null && !WRITE_LIKE_TOOLS.has(toolName)) {
      const text = isRecord(message) ? textOf(message.content) ?? '' : ''
      const resultType = declaredToolResultType(message, meta, text)
      if (text !== '' || resultType !== 'text') {
        // Batch C / T11: `web_fetch` declares no resultType — its meta carries the durable
        // `{url, statusCode}` envelope upstream presents as the fetch card. Re-declare it as
        // the typed `link` result so the tool-results view renders a link-reading card with
        // the fetched body beside it, instead of an anonymous text blob.
        const fetchLink = toolName === 'web_fetch' ? webFetchLinkOf(meta) : undefined
        const declaredType = fetchLink === undefined ? resultType : 'link'
        const boundedText = declaredType === 'deliverable-view' ? boundDeliverableToolText(text) : boundToolText(text)
        const appended = [...toolResults, { resultId: callId, tool: toolName, at: eventTime(event), turn: fold.executingTurn, type: declaredType, text: boundedText, ...(fetchLink === undefined ? {} : { link: fetchLink }) }]
        toolResults = appended.length > MAX_TOOL_RESULTS ? appended.slice(appended.length - MAX_TOOL_RESULTS) : appended
      }
    }
    // W8-A: settle the stream's tool part with the same facts the turn process reads — state,
    // timing, diff hunks (meta first, the write call's own content as create fallback), the
    // declared result type and the web_fetch link envelope.
    const enriched = updateStreamToolPart({ ...fold, cursor: seq, toolResults, openToolCalls }, callId, (part) => {
      const failed = isRecord(message) && message.isError === true
      const at = eventTime(event)
      const fromMeta = hunksFromMeta(meta)
      const diff = failed ? undefined
        : fromMeta !== undefined ? fromMeta
          : part.createContent !== null
            ? { hunks: [{ old: null, new: boundLines(part.createContent) }] as readonly FoldTurnHunk[], added: countLines(part.createContent), removed: 0 }
            : undefined
      const resultTextRaw = isRecord(message) ? textOf(message.content) ?? '' : ''
      const fetchLink = part.name === 'web_fetch' ? webFetchLinkOf(meta) : undefined
      const declared = fetchLink === undefined
        ? declaredToolResultType(message, meta, resultTextRaw)
        : 'link'
      return {
        ...part,
        state: failed ? 'failed' as const : 'done' as const,
        endedAt: at,
        ...(diff === undefined ? {} : { added: diff.added, removed: diff.removed, hunks: diff.hunks }),
        resultType: declared,
        resultText: resultTextRaw === '' ? null : boundToolText(resultTextRaw),
        ...(fetchLink === undefined ? {} : { link: fetchLink }),
      }
    })
    if (!enriched.turnProcess.items.some((item) => item.callId === callId && item.state === 'running')) {
      return enriched
    }
    const failed = isRecord(message) && message.isError === true
    const at = eventTime(event)
    const fromMeta = hunksFromMeta(meta)
    return {
      ...enriched,
      turnProcess: {
        ...enriched.turnProcess,
        items: enriched.turnProcess.items.map((item) => {
          if (item.callId !== callId || item.state !== 'running') return item
          const diff = failed ? undefined
            : fromMeta !== undefined ? fromMeta
              // ADR-0302 create fallback: a new file's result meta carries no hunks; the call's
              // own content is the insertion.
              : item.createContent !== null
                ? { hunks: [{ old: null, new: boundLines(item.createContent) }] as readonly FoldTurnHunk[], added: countLines(item.createContent), removed: 0 }
                : undefined
          return {
            ...item,
            state: failed ? 'failed' as const : 'done' as const,
            endedAt: at,
            ...(diff === undefined ? {} : { added: diff.added, removed: diff.removed, hunks: diff.hunks }),
          }
        }),
      },
    }
  }
  if (event.type === 'assistant/message') {
    // "Assembled assistant message for one step (derived history uses this)." The message is the
    // durable final text; the stream record beside it is not.
    const message = isRecord(data) ? data.message : undefined
    const text = isRecord(message) ? textOf(message.content) : undefined
    if (text === undefined) return { ...fold, cursor: seq, unapplied: fold.unapplied + 1 }
    // W8-A: the message's own blocks become ordered parts — reasoning and text in content
    // order, each stamped with the step coordinates the event carried. Tool-call blocks are
    // skipped: their facts live in the tool/call events, and emitting both would double them.
    const messageTurn = isRecord(data) && typeof data.turn === 'number' ? data.turn : null
    const messageStep = isRecord(data) && typeof data.step === 'number' ? data.step : null
    const interrupted = isRecord(data) && data.interrupted === true
    const content = isRecord(message) ? message.content : undefined
    const parts: FoldStreamPart[] = []
    if (Array.isArray(content)) {
      for (const block of content) {
        if (!isRecord(block) || typeof block.type !== 'string' || typeof block.text !== 'string' || block.text === '') continue
        if (block.type === 'reasoning') {
          parts.push({ kind: 'reasoning', turn: messageTurn, step: messageStep, text: block.text, interrupted, seq })
        } else if (block.type === 'text') {
          parts.push({ kind: 'text', turn: messageTurn, step: messageStep, text: block.text, interrupted, seq })
        }
      }
    }
    return appendStreamParts({ ...fold, cursor: seq, assistantText: text }, parts)
  }
  if (event.type === 'user/message') {
    // Ticket 014: a user message with file blocks is how a reopened matter shows its attachments
    // (US-076). Text-only user rows remain out of the transcript — 005's echo model is unchanged.
    // The host writes the UserMessage itself as `data` (content/source/role), never under
    // `message` — that nesting belongs to assistant/tool events.
    if (!isRecord(data)) return { ...fold, cursor: seq }
    const files = filesOf(data.content)
    const source = isRecord(data.source) ? data.source : undefined
    const requestId = isRecord(source) && source.kind === 'user' && typeof source.rpcId === 'string' && source.rpcId !== ''
      ? source.rpcId
      : null
    const text = textOf(data.content) ?? ''
    // W8-A: the runtime appends the prompt INSIDE its turn — `turn/start` → `step/start` →
    // `user/message` (agent-loop `step()`). A user-sourced message arriving while a turn is
    // open belongs to THAT turn's stream; buffering it for the next `turn/start` shifted every
    // prompt one turn late and dropped the newest turn's prompt entirely. Injected context
    // (runtime-context / skill-catalog / time-context / …) shares the event type but is model
    // input, never user speech — it must not become a 'user' part anywhere.
    const isUserSpeech = isRecord(source) && source.kind === 'user'
    let next: Fold = { ...fold, cursor: seq }
    if (files.length > 0) {
      const folded: FoldedUserMessage = { requestId, text, files }
      next = { ...next, userMessages: [...next.userMessages, folded] }
    }
    if (!isUserSpeech) return next
    const part: FoldStreamPart = { kind: 'user', requestId, text, files, seq }
    if (openStreamTurn(next) !== undefined) return appendStreamParts(next, [part])
    // No open turn (pre-window history or an idle gap): buffer for the next `turn/start`,
    // bounded; unclaimed messages drop rather than pin to a guessed position.
    const pending = [...next.pendingUserParts, { requestId, text, files, seq }]
    const bounded = pending.length > MAX_PENDING_USER_PARTS ? pending.slice(pending.length - MAX_PENDING_USER_PARTS) : pending
    return { ...next, pendingUserParts: bounded }
  }
  if (event.type === 'session/title') {
    // Batch C / T11: the title service's durable event — provider, fallback, or user rename all
    // land here. The newest one wins; malformed data folds like any other unhandled frame.
    const title = isRecord(data) && typeof data.title === 'string'
      ? sanitizeSessionTitle(data.title)
      : ''
    if (title === '') return { ...fold, cursor: seq }
    return { ...fold, cursor: seq, sessionTitle: title }
  }
  if (event.type === 'command/done') {
    // Batch C / T12: a slash command's settled outcome (its `command/run` pair never renders as
    // a model turn; this is where the user sees what the command did).
    const kind = isRecord(data) && typeof data.kind === 'string' ? data.kind : null
    if (kind === null) return { ...fold, cursor: seq }
    const text = isRecord(data) && typeof data.text === 'string' ? sanitizeSellerOutputText(data.text).slice(0, 8192) : null
    return { ...fold, cursor: seq, lastCommand: { kind, text } }
  }
  if (event.type === 'compaction/start') {
    const start = isRecord(data) ? data : {}
    const compactionId = typeof start.compactionId === 'string' && start.compactionId !== '' ? start.compactionId : null
    if (compactionId === null) return { ...fold, cursor: seq }
    const turn = typeof start.turn === 'number' && Number.isSafeInteger(start.turn) ? start.turn : null
    const fromCommand = typeof start.sourceCommandId === 'string' && start.sourceCommandId !== ''
    // A transaction that opened outside a turn (or under a human `/compact`) is manual — the
    // same two facts the upstream client uses to tell manual from auto.
    return {
      ...fold, cursor: seq,
      openCompaction: { compactionId, trigger: turn === null || fromCommand ? 'manual' : 'auto', summary: null, pruned: false },
    }
  }
  if (event.type === 'compaction/summary') {
    if (fold.openCompaction === null) return { ...fold, cursor: seq }
    const summary = isRecord(data) ? data : {}
    const count = (value: unknown): number | null =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
    const usage = isRecord(summary.usage) ? summary.usage : {}
    return {
      ...fold, cursor: seq,
      openCompaction: {
        ...fold.openCompaction,
        summary: {
          shadowedTokens: count(summary.shadowedTokenCount),
          provider: typeof summary.provider === 'string' && summary.provider !== '' ? summary.provider : null,
          model: typeof summary.model === 'string' && summary.model !== '' ? summary.model : null,
          inputTokens: count(usage.inputTokens),
          outputTokens: count(usage.outputTokens),
        },
      },
    }
  }
  if (event.type === 'compaction/prune') {
    if (fold.openCompaction === null) return { ...fold, cursor: seq }
    return { ...fold, cursor: seq, openCompaction: { ...fold.openCompaction, pruned: true } }
  }
  if (event.type === 'compaction/end') {
    const open = fold.openCompaction
    if (open === null) return { ...fold, cursor: seq }
    const end = isRecord(data) ? data : {}
    if (typeof end.compactionId === 'string' && end.compactionId !== '' && end.compactionId !== open.compactionId) {
      return { ...fold, cursor: seq }
    }
    // A failure keeps its message; `kind: 'none'` says the transaction ended without a summary
    // or a prune, which a successful one cannot (the format requires a summary on success).
    const compaction: SessionCompactionView = {
      at: eventTime(event),
      trigger: open.trigger,
      kind: open.summary !== null ? 'summary' : open.pruned ? 'prune' : 'none',
      shadowedTokens: open.summary?.shadowedTokens ?? null,
      provider: open.summary?.provider ?? null,
      model: open.summary?.model ?? null,
      inputTokens: open.summary?.inputTokens ?? null,
      outputTokens: open.summary?.outputTokens ?? null,
      error: typeof end.error === 'string' && end.error !== '' ? sanitizeSellerOutputText(end.error).slice(0, 200) : null,
    }
    return { ...fold, cursor: seq, openCompaction: null, compaction }
  }
  if (event.type === 'image/offload') {
    const offloaded = isRecord(data) && typeof data.count === 'number' && Number.isSafeInteger(data.count) && data.count > 0
      ? data.count
      : 1
    return { ...fold, cursor: seq, imageOffloadCount: fold.imageOffloadCount + offloaded }
  }
  return { ...fold, cursor: seq }
}

export interface QueueOccurrence {
  readonly queueItemId: string
  readonly position: 'queued' | 'steering' | 'context'
  readonly requestId?: string
  readonly preview: string
  /** Produced where the cut happens; a 140-char message and a truncated one look identical. */
  readonly truncated: boolean
}

const MAX_QUEUE_PREVIEW = 140

export function queuePreviewFact(message: unknown): { readonly preview: string, readonly truncated: boolean } {
  if (!isRecord(message) || !Array.isArray(message.content)) return { preview: '', truncated: false }
  for (const part of message.content) {
    if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
      return { preview: part.text.slice(0, MAX_QUEUE_PREVIEW), truncated: part.text.length > MAX_QUEUE_PREVIEW }
    }
  }
  return { preview: '', truncated: false }
}

/** One inbox projection value (`{'next-turn': [...], 'next-step': [...]}`) folded into queue occurrences. */
export function occurrencesFromInbox(inbox: unknown): readonly QueueOccurrence[] | undefined {
  if (!isRecord(inbox) || !Array.isArray(inbox['next-turn']) || !Array.isArray(inbox['next-step'])) return undefined
  const occurrences: QueueOccurrence[] = []
  for (const target of ['next-turn', 'next-step'] as const) {
    for (const item of inbox[target] as readonly unknown[]) {
      if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') continue
      const source = isRecord(item.source) ? item.source : undefined
      const position = target === 'next-turn' ? 'queued' as const : source?.kind === 'user' ? 'steering' as const : 'context' as const
      occurrences.push({
        queueItemId: item.id,
        position,
        ...(source?.kind === 'user' && typeof source.rpcId === 'string' && source.rpcId !== '' ? { requestId: source.rpcId } : {}),
        ...queuePreviewFact(item),
      })
    }
  }
  return occurrences
}

/** CUX-12 (B1): lightweight stream hint frames derived purely from live SSE events. */
export type SessionStreamHint =
  | { readonly event: 'tool', readonly callId: string, readonly name: string, readonly state: 'running' | 'done' | 'failed' }
  | { readonly event: 'attention', readonly kind: 'approval' | 'clarification', readonly requestId: string }

/** Derive 0..2 advisory stream hints from one non-stream event while tracking open tool calls. */
export function collectStreamHints(
  event: Record<string, unknown>,
  openToolNames: Map<string, string>,
): readonly SessionStreamHint[] {
  const data = isRecord(event.data) ? event.data : undefined
  if (data === undefined) return []
  if (event.type === 'tool/call') {
    const callId = typeof data.callId === 'string' && data.callId !== '' ? data.callId : undefined
    const name = typeof data.name === 'string' && data.name !== '' ? data.name : undefined
    if (callId === undefined || name === undefined) return []
    if (openToolNames.size >= MAX_OPEN_TOOL_CALLS) {
      const oldest = openToolNames.keys().next().value
      if (oldest !== undefined) openToolNames.delete(oldest)
    }
    openToolNames.set(callId, name)
    const hints: SessionStreamHint[] = [{ event: 'tool', callId, name, state: 'running' }]
    if (name === 'ask_user_question') {
      hints.push({ event: 'attention', kind: 'clarification', requestId: callId })
    }
    return hints
  }
  if (event.type === 'tool/result') {
    const callId = toolResultCallIdOf(data.message)
    if (callId === null) return []
    const name = openToolNames.get(callId) ?? ''
    openToolNames.delete(callId)
    const isError = isRecord(data.message) && data.message.isError === true
    return [{ event: 'tool', callId, name, state: isError ? 'failed' : 'done' }]
  }
  if (event.type === 'approval/asked' || event.type === 'approval/ask') {
    const id = typeof data.id === 'string' && data.id !== ''
      ? data.id
      : typeof data.requestId === 'string' && data.requestId !== '' ? data.requestId : undefined
    return id === undefined ? [] : [{ event: 'attention', kind: 'approval', requestId: id }]
  }
  if (event.type === 'clarification/asked' || event.type === 'clarification/ask') {
    const id = typeof data.id === 'string' && data.id !== ''
      ? data.id
      : typeof data.requestId === 'string' && data.requestId !== '' ? data.requestId : undefined
    return id === undefined ? [] : [{ event: 'attention', kind: 'clarification', requestId: id }]
  }
  return []
}
