import { collectStreamHints, EMPTY_TURN_PROCESS, appendUserMessages, eventOf, foldSessionFrames, foldSessionRecords, liveChunkDeltaOf, occurrencesFromInbox, queuePreviewFact, turnEndError, turnEndKind, turnProcessView, turnStreamsView, type QueueOccurrence, type SessionStreamHint } from './session-channel-fold.js'
import { createSessionRouteFailover } from './session-route-failover.js'
import { isRuntimeFailoverFailure } from '../settings/model-routing.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
export { foldSessionFrames, liveChunkDeltaOf, turnEndError, turnEndKind, turnProcessView, turnStreamsView, type SessionStreamHint }
/** Ticket 005 (US-012/013): the narrowest execution path — send, ack, stream, reconcile.
 *
 * Three rules carry the ticket's acceptance, and all three follow from the base's own contract
 * (`@deepseek-ai/dsh-api-session-controller`):
 *
 * - **ack ≠ execution.** `prompt` answers `{accepted: true}` — "the prompt entered the agent
 *   inbox" — and that answer never becomes "the model started working". Execution state comes
 *   from the session log: an open `turn/start` without its `turn/end` is the only evidence a turn
 *   is running.
 * - **History is the final word.** The live assistant frames are presentation; the reconciled text
 *   is folded from the durable `assistant/message` events read back through `page`. A broken
 *   stream therefore degrades to "re-read the history", not to "keep the partial text as final".
 * - **Reopening never re-sends.** The matter's session binding is persisted; a read reuses the
 *   session and only reads. Sending is a separate, explicit act with its own client-minted id.
 */
import { existsSync, readFileSync } from 'node:fs'
import { writeAtomicJson0600, writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'

import type { QueueItemOutcome, SessionChannelEntry, SessionChannelStatus, SessionControlOutcome, SessionReplyView, SessionSendOutcome } from '../../appservice/contracts.js'
import { PendingStoreUnreadableError, type PendingInputsStore } from './pending-inputs.js'
import type { RuntimeEffectiveObservation } from '../../protocol.js'
import type { SessionContextBindingsStore } from './context-bindings-store.js'
import { readSessionBindings } from './session-bindings.js'

const MAX_TEXT = 65_536
const MAX_ENTRIES = 64
const MAX_HISTORY_PAGES = 8

/** Ticket 014: one attachment riding the next send. The receipt is same-session authority; the
 *  file reference is what a transcript row shows — the receipt itself never enters a projection. */
export interface SessionAttachmentInput {
  readonly receiptId: string
  readonly attachmentId: string
  readonly name: string
  readonly bytes: number
}

/** P1-T8: a thrown bridge error may carry our own named code. The code decides the resume
 *  outcome: these three failures happen before any frame leaves the shell, so the prompt
 *  provably never reached the Host. Every other throw (send failed / result unknown / an
 *  unexpected rejection) may have landed the prompt and must stay outcome-unknown. */
function bridgeThrowCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && typeof (error as { readonly code?: unknown }).code === 'string'
    ? (error as { readonly code: string }).code
    : undefined
}

export const PROVABLY_NOT_SENT_BRIDGE_CODES = new Set([
  'bridge-agent-preset-invalid',
  'bridge-agent-preset-not-session-allowed',
  'bridge-agent-preset-unknown',
  'bridge-agent-preset-unmountable',
  'bridge-agent-preset-conflict',
  'bridge-host-not-ready',
  'bridge-endpoint-unsupported',
  'bridge-stream-requires-consumer',
])

/** C14 (ADR-0546 B3): the session-title rename outcome. A metadata write with its own named
 *  refusals — never reuses the session-control states, which mean stop/resume facts. */
export interface SessionRenameOutcome {
  readonly state: 'renamed' | 'refused'
  readonly code: string | null
}

export interface SessionChannelDeps {
  readonly bindingsFile: string
  readonly now: () => string
  readonly nextId: () => string
  /** The stream half of the same bridge (`bridgeStream` on main's side). */
  readonly streamCall: (endpoint: string, payload: readonly unknown[], onFrame: (frame: unknown) => boolean) => Promise<unknown>
  /** Ticket 006: the Sage-side pause state and pending inputs; without it nothing can be deferred. */
  readonly pending?: PendingInputsStore
  /** A17: the routing chain for a preset (primary first); empty keeps the deployment default. */
  readonly routingChain?: (preset: string) => readonly { readonly provider: string, readonly model: string, readonly reasoningEffort?: string }[]
  /** A09: the live preset roster. A named preset is validated before the host ever sees it. */
  readonly readRuntimeEffective?: () => RuntimeEffectiveObservation | undefined
  /** MKB-08: durable per-matter active preset + selected knowledge base store. */
  readonly contextBindings?: SessionContextBindingsStore
  /** ADR-0670 T5-3: `/compact` is handled by the ledger-pinned compactor. */
  readonly compact?: (input: { readonly matterRef: string; readonly sessionId: string; readonly requestId: string; readonly transcript: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[] }) => Promise<{ readonly ok: true; readonly commandId: string } | { readonly ok: false; readonly code: string }>
}

/** A29: the cold-session queue source. `session/control` only projects LIVE sessions, so a
 *  session whose agent is not attached has no baseline entry at all — but `agent/inbox/spliced`
 *  is durable, and the base's `session/projections` read reconstructs the exact same inbox
 *  value without activating the Session. Only a `sequenced` answer is authoritative: the
 *  `migration-required` kind carries cached hints, and `null` means the Session is gone — both
 *  stay unreadable rather than guessed. */
async function readProjectedInbox(callBridge: BridgeCaller, sessionId: string): Promise<{ readonly ok: true, readonly occurrences: readonly QueueOccurrence[] } | { readonly ok: false, readonly code: string }> {
  let answer: { readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }
  try {
    answer = asBridgeAnswer(await callBridge('session/projections', [{ sessionId }]))
  } catch (error) {
    return { ok: false, code: error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : 'bridge-host-not-ready' }
  }
  if (!answer.ok) return { ok: false, code: answer.code }
  if (!isRecord(answer.result) || answer.result.kind !== 'sequenced' || !isRecord(answer.result.values)) {
    return { ok: false, code: 'queue-snapshot-absent' }
  }
  const occurrences = occurrencesFromInbox(answer.result.values.inbox)
  return occurrences === undefined ? { ok: false, code: 'queue-snapshot-absent' } : { ok: true, occurrences }
}

/** Read the authoritative queue snapshot for one session (control stream, bounded window). */
async function readQueue(deps: SessionChannelDeps, callBridge: BridgeCaller, sessionId: string): Promise<{ readonly ok: boolean, readonly occurrences: readonly QueueOccurrence[], readonly code: string | null }> {
  const frames: unknown[] = []
  try {
    const answer = asBridgeAnswer(await deps.streamCall('session/control', [], (frame) => { frames.push(frame); return frames.length < 256 }))
    if (!answer.ok) return { ok: false, occurrences: [], code: answer.code }
  } catch (error) {
    return { ok: false, occurrences: [], code: error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : 'bridge-host-not-ready' }
  }
  let inbox: unknown
  let legacyItems: readonly unknown[] | undefined
  for (const frame of frames) {
    if (!isRecord(frame)) continue
    if (frame.type === 'baseline' && isRecord(frame.value)) {
      const projections = isRecord(frame.value.projections) ? frame.value.projections : undefined
      const session = projections?.[sessionId]
      const values = isRecord(session) ? session.values : undefined
      inbox = isRecord(values) ? values.inbox : undefined
      // The earlier queue transport remains readable for existing sessions until compatibility is retired.
      legacyItems = session === undefined && isRecord(frame.value.queues) && Array.isArray(frame.value.queues[sessionId])
        ? frame.value.queues[sessionId] as readonly unknown[] : undefined
    }
    if (frame.type === 'projection' && frame.sessionId === sessionId && frame.key === 'inbox') {
      inbox = frame.value
      legacyItems = undefined
    }
  }
  const liveOccurrences = occurrencesFromInbox(inbox)
  if (liveOccurrences !== undefined) return { ok: true, occurrences: liveOccurrences, code: null }
  if (legacyItems !== undefined) {
    const occurrences: QueueOccurrence[] = []
    for (const item of legacyItems) {
      if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') continue
      const position = item.placement === 'steering' ? 'steering' as const : item.placement === 'context' ? 'context' as const : 'queued' as const
      occurrences.push({
        queueItemId: item.id,
        position,
        ...(typeof item.rpcId === 'string' ? { requestId: item.rpcId } : {}),
        ...queuePreviewFact(item.message),
      })
    }
    return { ok: true, occurrences, code: null }
  }
  // No live projection AND no legacy row: the session's agent is not attached (cold). The
  // durable projection read is the same fact without the activation — absent everywhere is
  // still `queue-snapshot-absent`, never an assumed-empty queue.
  const projected = await readProjectedInbox(callBridge, sessionId)
  if (projected.ok) return { ok: true, occurrences: projected.occurrences, code: null }
  return { ok: false, occurrences: [], code: projected.code }
}

export interface SessionChannel {
  readonly send: (input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly text: string
    readonly attachments?: readonly SessionAttachmentInput[]
    /** Ticket 008 (US-025): `steer` inserts at the next step boundary; default is `queue`. */
    readonly mode?: 'queue' | 'steer'
    /** Ticket 036: a caller-minted stable identity (the resend of one edit version). The base
     *  dedupes by `source.rpcId`, so the same identity can never be dispatched twice. */
    readonly requestId?: string
    readonly agentPreset?: string
  }) => Promise<SessionSendOutcome>
  readonly read: (input: { readonly matterRef: string }) => Promise<SessionChannelStatus>
  /** ADR-0314 (M05): the last read's non-write tool results AS the typed tool-results kernel
   *  declarations — synchronous, so the state assembly reads them in the SAME request that
   *  refreshed the fold. Empty when this matter has no completed read yet. */
  readonly toolResultDeclarations: (matterRef: string) => readonly unknown[]
  /** ADR-0298: the live half of the same follow stream — assistant chunks are pushed as they
   *  arrive (bounded re-subscribes until the turn ends or the caller aborts). It never becomes
   *  history and never writes: the durable fold stays the final word.
   *  `onReasoning` carries `reasoning-delta` chunks keyed by their model block index, so the
   *  surface can keep each 思考过程 block separate from the answer text. Both callbacks are
   *  presentation only. */
  /** CUX-12 (B1): lightweight stream hint frames that accelerate background refresh without
   *  mutating durable fold truth. */
  readonly followLive: (input: {
    readonly matterRef: string
    readonly signal: AbortSignal
    readonly onDelta: (text: string) => void
    readonly onReasoning?: (text: string, blockIndex: number) => void
    readonly onHint?: (hint: SessionStreamHint) => void
    readonly onTurnActive?: (active: boolean) => void
  }) => Promise<void>
  /** Ticket 008 (US-027): edit/remove one still-pending queue occurrence; `queue-item-not-found`
   *  means the base already started processing it. */
  readonly queueItem: (input: { readonly matterRef: string, readonly itemId: string, readonly action: 'edit' | 'remove', readonly text?: string }) => Promise<QueueItemOutcome>
  /** Ticket 006: stop — cancel the active turn, keep everything else in Sage's pending list. */
  readonly stop: (input: { readonly matterRef: string }) => Promise<SessionControlOutcome>
  /** Ticket 006: resume — dispatch pending inputs in order; the only path that re-enables sending. */
  readonly resume: (input: { readonly matterRef: string, readonly workspaceRoot: string, readonly agentPreset?: string }) => Promise<SessionControlOutcome>
  /** Ticket 014: the explicit act that binds (or creates) this matter's session — shared by send,
   *  resume, and attachment upload so the receipt's session is the one a send will use. */
  readonly ensureSession: (matterRef: string, workspaceRoot: string, agentPreset?: string) => Promise<{ readonly ok: true, readonly sessionId: string } | { readonly ok: false, readonly code: string }>
  /** Ticket 036: this matter's most recently read transcript rows (echo + history). Synchronous
   *  on purpose: the edit store resolves a message's original text from what the log last said,
   *  never from a client-supplied claim. Empty until the first read. */
  readonly transcriptOf: (matterRef: string) => readonly SessionChannelEntry[]
  /** ADR-0576: the command pairing id a `/`-send ran under, keyed by that send's request id.
   *  In-process only; after a restart the pre-boot orphan adjudication owns the attempt. */
  readonly commandOf?: (requestId: string) => string | undefined
  /** C14 (ADR-0546 B3): rename this matter's bound session — the base writes the durable
   *  `session/title` event; the next read's `sessionTitle` carries the new title. Refuses
   *  with the binding's own code when the matter has no session yet (nothing to rename).
   *  A metadata write, not a session control — its own outcome shape (`renamed | refused`). */
  readonly rename: (input: { readonly matterRef: string, readonly title: string }) => Promise<SessionRenameOutcome>
}

export function pendingSessionBindingsJournalPath(bindingsFile: string): string {
  return `${bindingsFile}.journal`
}

export function readPendingSessionBindingsJournal(bindingsFile: string): Record<string, string> {
  const journalFile = pendingSessionBindingsJournalPath(bindingsFile)
  if (!existsSync(journalFile)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(journalFile, 'utf8'))
    if (!isRecord(parsed)) return {}
    const entries: Record<string, string> = {}
    for (const [matterRef, sessionId] of Object.entries(parsed)) {
      if (matterRef !== '' && typeof sessionId === 'string' && sessionId !== '') {
        entries[matterRef] = sessionId
      }
    }
    return entries
  } catch {
    return {}
  }
}

/**
 * Replays any pre-bind journaled `matterRef -> sessionId` mappings written immediately after
 * `session/create` before `bindings.json` finished committing. Safe across process crashes:
 * only writes when `bindings.json` is readable or absent (never clobbers an unreadable table).
 */
export function reconcilePendingSessionBindings(
  bindingsFile: string,
  options?: { readonly now?: () => string },
): { readonly recoveredBindings: Readonly<Record<string, string>>; readonly pendingCount: number } {
  const journal = readPendingSessionBindingsJournal(bindingsFile)
  const journalKeys = Object.keys(journal)
  if (journalKeys.length === 0) return { recoveredBindings: {}, pendingCount: 0 }
  const read = readSessionBindings({
    bindingsFile,
    ...(options?.now === undefined ? {} : { archive: { now: options.now } }),
  })
  if (read.state === 'unreadable') {
    return { recoveredBindings: {}, pendingCount: journalKeys.length }
  }
  const current = read.state === 'read' ? read.bindings : {}
  const recovered: Record<string, string> = {}
  const merged: Record<string, string> = { ...current }
  for (const [matterRef, sessionId] of Object.entries(journal)) {
    if (merged[matterRef] === undefined) {
      merged[matterRef] = sessionId
      recovered[matterRef] = sessionId
    }
  }
  if (Object.keys(recovered).length > 0) {
    const written = writeAtomicJson0600Fsync(bindingsFile, merged)
    if (!written.ok) {
      return { recoveredBindings: {}, pendingCount: journalKeys.length }
    }
  }
  writeAtomicJson0600Fsync(pendingSessionBindingsJournalPath(bindingsFile), {})
  return { recoveredBindings: recovered, pendingCount: 0 }
}

export function createSessionChannel(callBridge: BridgeCaller, deps: SessionChannelDeps): SessionChannel {
  // ADR-0670 T1: real Host `session/select-model` failover with in-memory route cooldowns.
  const routeFailover = createSessionRouteFailover({
    callBridge,
    ...(deps.routingChain === undefined ? {} : { routingChain: deps.routingChain }),
    nowMs: () => { const at = Date.parse(deps.now()); return Number.isFinite(at) ? at : Date.now() },
  })

  /** BUG-3.2a: per-matter bounded LRU caches so background reads of matterB never clobber matterA. */
  const MAX_CACHED_MATTERS = 32
  const transcriptByMatter = new Map<string, readonly SessionChannelEntry[]>()
  const toolResultsByMatter = new Map<string, readonly unknown[]>()
  const resumingMatters = new Set<string>()
  const setBoundedCache = <V>(map: Map<string, V>, key: string, value: V): void => {
    map.delete(key)
    map.set(key, value)
    while (map.size > MAX_CACHED_MATTERS) {
      const oldest = map.keys().next().value
      if (oldest === undefined) break
      map.delete(oldest)
    }
  }
  type BindingReadResult = { readonly ok: true, readonly bindings: Record<string, string>, readonly hadFile: boolean }
    | { readonly ok: false, readonly code: 'session-bindings-unreadable' | 'session-bindings-archive-failed' }
  const readBindings = (): BindingReadResult => {
    // ADR-0392 D7: the read itself is one shared home (session-bindings.ts). This store is the
    // only WRITER, so it is the only caller that archives: the corrupt bytes are preserved aside
    // exactly once before the write path may replace the table. The eight read-only consumers
    // pass no archive option and touch nothing.
    const read = readSessionBindings({ bindingsFile: deps.bindingsFile, archive: { now: deps.now } })
    if (read.state === 'read') return { ok: true, bindings: read.bindings, hadFile: true }
    if (read.state === 'absent') return { ok: true, bindings: {}, hadFile: false }
    return { ok: false, code: read.code }
  }
  const writeBinding = (
    matterRef: string,
    sessionId: string,
    options?: { readonly requireExistingFile?: boolean },
  ): { readonly ok: true, readonly bindings: Record<string, string>, readonly sessionId: string }
    | { readonly ok: false, readonly code: 'session-bindings-unreadable' | 'session-bindings-archive-failed' | 'persistence-unavailable' } => {
    const result = readBindings()
    if (!result.ok) return result
    if (options?.requireExistingFile === true && !result.hadFile) {
      return { ok: false, code: 'session-bindings-unreadable' }
    }
    const existing = result.bindings[matterRef]
    if (existing !== undefined) {
      return { ok: true, bindings: result.bindings, sessionId: existing }
    }
    const bindings = { ...result.bindings, [matterRef]: sessionId }
    const written = writeAtomicJson0600(deps.bindingsFile, bindings)
    if (!written.ok) return written
    return { ok: true, bindings, sessionId }
  }
  /** The local echo of what this device sent, so the transcript shows the user's own prompt even
   *  when the session was created before this run. */
  const echoes: Array<{
    readonly matterRef: string
    readonly requestId: string
    readonly text: string
    readonly at: string
    readonly accepted: boolean
    readonly attachments: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
  }> = []

  // Pre-binding durability journal (`bindings.json.journal`): as soon as `session/create` yields
  // a Host `sessionId`, we persist `matterRef -> sessionId` atomically via fsync BEFORE committing
  // `bindings.json`. If `bindings.json` fails to write or the process crashes in that window, both
  // startup orphan recovery and the next `createSessionChannel` hydrate from the durable journal
  // instead of losing the session binding or minting a duplicate Host session.
  const journalFile = pendingSessionBindingsJournalPath(deps.bindingsFile)
  const unrecordedSessions = new Set<string>()
  /** Host-created sessions whose `bindings.json` commit has not settled yet (hydrated from journal on boot). */
  const unrecordedSessionIds = new Map<string, string>()
  const hydratePendingJournal = (): void => {
    const journal = readPendingSessionBindingsJournal(deps.bindingsFile)
    const keys = Object.keys(journal)
    if (keys.length === 0) return
    const existing = readSessionBindings({ bindingsFile: deps.bindingsFile })
    const committed = existing.state === 'read' ? existing.bindings : {}
    let dirty = false
    const remaining: Record<string, string> = {}
    for (const [matterRef, sessionId] of Object.entries(journal)) {
      if (committed[matterRef] !== undefined) {
        dirty = true
        continue
      }
      remaining[matterRef] = sessionId
      unrecordedSessionIds.set(matterRef, sessionId)
      unrecordedSessions.add(matterRef)
    }
    if (dirty) {
      writeAtomicJson0600Fsync(journalFile, remaining)
    }
  }
  const persistPendingJournalEntry = (matterRef: string, sessionId: string): void => {
    const next = { ...readPendingSessionBindingsJournal(deps.bindingsFile), [matterRef]: sessionId }
    writeAtomicJson0600Fsync(journalFile, next)
  }
  const clearPendingJournalEntry = (matterRef: string): void => {
    const current = readPendingSessionBindingsJournal(deps.bindingsFile)
    if (!(matterRef in current)) return
    const next: Record<string, string> = {}
    for (const [key, val] of Object.entries(current)) {
      if (key !== matterRef) next[key] = val
    }
    writeAtomicJson0600Fsync(journalFile, next)
  }
  hydratePendingJournal()
  /**
   * One creation per matter at a time (ADR-0392 follow-up).
   *
   * The read-then-create below spans an `await`: two sends for the SAME matter both saw no
   * binding, both called `session/create`, and each sent its prompt to its own new session. The
   * second write won the binding, so the first session's turns were stranded — the matter had two
   * sessions and the user's transcript lived in the one nobody was bound to.
   *
   * Joining the in-flight promise closes this without a lock: the second caller gets the first
   * caller's session id. `writeBinding` is synchronous, so its own read-modify-write cannot
   * interleave and needs nothing here.
   */
  const creating = new Map<string, Promise<{ readonly ok: true, readonly sessionId: string, readonly created: boolean } | { readonly ok: false, readonly code: string }>>()
  const ensureSessionTracked = async (matterRef: string, workspaceRoot: string, agentPreset?: string): Promise<{ readonly ok: true, readonly sessionId: string, readonly created: boolean } | { readonly ok: false, readonly code: string }> => {
    const inFlight = creating.get(matterRef)
    if (inFlight !== undefined) return inFlight
    const attempt = ensureSessionOnce(matterRef, workspaceRoot, agentPreset)
    creating.set(matterRef, attempt)
    try {
      return await attempt
    } finally {
      creating.delete(matterRef)
    }
  }
  const ensureSession = async (matterRef: string, workspaceRoot: string, agentPreset?: string): Promise<{ readonly ok: true, readonly sessionId: string } | { readonly ok: false, readonly code: string }> => {
    const res = await ensureSessionTracked(matterRef, workspaceRoot, agentPreset)
    return res.ok ? { ok: true, sessionId: res.sessionId } : res
  }
  const ensureSessionOnce = async (matterRef: string, workspaceRoot: string, agentPreset?: string): Promise<{ readonly ok: true, readonly sessionId: string, readonly created: boolean } | { readonly ok: false, readonly code: string }> => {
    // A session the Host already created for this matter is reused, not re-created. Retrying the
    // binding write is the only remaining step, and it is idempotent.
    const known = unrecordedSessionIds.get(matterRef)
    if (known !== undefined) {
      try {
        const retried = writeBinding(matterRef, known)
        if (retried.ok) {
          unrecordedSessionIds.delete(matterRef)
          unrecordedSessions.delete(matterRef)
          clearPendingJournalEntry(matterRef)
          return { ok: true, sessionId: retried.sessionId, created: false }
        }
      } catch {
        return { ok: false, code: 'session-binding-outcome-unknown' }
      }
      return { ok: false, code: 'session-binding-outcome-unknown' }
    }
    if (unrecordedSessions.has(matterRef)) return { ok: false, code: 'session-binding-outcome-unknown' }
    const read = readBindings()
    if (!read.ok) return read
    const bound = read.bindings[matterRef]
    if (bound !== undefined) return { ok: true, sessionId: bound, created: false }
    // "Create or idempotently adopt one ordinary Session": the base owns session identity.
    const answer = asBridgeAnswer(await callBridge('session/create', [{ cwd: workspaceRoot, ...(agentPreset === undefined ? {} : { agentPreset }) }]))
    if (!answer.ok) return { ok: false, code: answer.code }
    const sessionId = isRecord(answer.result) && typeof answer.result.sessionId === 'string' && answer.result.sessionId !== ''
      ? answer.result.sessionId
      : undefined
    if (sessionId === undefined) return { ok: false, code: 'bridge-answer-unrecognised' }
    // Durably journal `matterRef -> sessionId` before `bindings.json` write so a crash in this
    // window never loses the Host session identity.
    persistPendingJournalEntry(matterRef, sessionId)
    try {
      const written = writeBinding(matterRef, sessionId, { requireExistingFile: read.hadFile })
      if (!written.ok) {
        // Keep the id both in memory and in the durable journal: the Host made this session and
        // this matter must reuse it once `bindings.json` becomes writable again.
        unrecordedSessionIds.set(matterRef, sessionId)
        unrecordedSessions.add(matterRef)
        return { ok: false, code: 'session-binding-outcome-unknown' }
      }
      clearPendingJournalEntry(matterRef)
      if (agentPreset !== undefined && agentPreset.trim() !== '') {
        deps.contextBindings?.setActivePreset(matterRef, agentPreset.trim())
      }
      return { ok: true, sessionId: written.sessionId, created: true }
    } catch {
      unrecordedSessionIds.set(matterRef, sessionId)
      unrecordedSessions.add(matterRef)
      return { ok: false, code: 'session-binding-outcome-unknown' }
    }
  }

  const commandRuns = new Map<string, string>()
  const lastSentPresetByMatter = new Map<string, string>()
  const matterControlTail = new Map<string, Promise<void>>()
  const serializeMatterControl = <T>(matterRef: string, fn: () => Promise<T>): Promise<T> => {
    const prev = matterControlTail.get(matterRef)
    const next = (async (): Promise<T> => {
      if (prev !== undefined) await prev
      return await fn()
    })()
    const settle = (): void => { if (matterControlTail.get(matterRef) === tracked) matterControlTail.delete(matterRef) }
    const tracked = next.then(settle, settle)
    matterControlTail.set(matterRef, tracked)
    return next
  }
  const deferIfPaused = (matterRef: string, text: string, hasAttachments: boolean) => {
    if (deps.pending === undefined) return null
    const pauseState = deps.pending.snapshot(matterRef)
    if (pauseState.state === 'unreadable') return { state: 'refused' as const, code: pauseState.code }
    if (!pauseState.paused) return null
    if (hasAttachments) return { state: 'refused' as const, code: 'session-paused-attachments' }
    try {
      return { state: 'deferred' as const, itemId: deps.pending.enqueue(matterRef, text).itemId }
    } catch (error) {
      if (error instanceof PendingStoreUnreadableError) return { state: 'refused' as const, code: error.code }
      throw error
    }
  }
  const emptyRead = (state: 'unavailable' | 'no-session', code: string | null, pendingState: ReturnType<NonNullable<SessionChannelDeps['pending']>['snapshot']> | undefined): SessionChannelStatus => ({
    state, sessionId: null, execution: 'idle', lastTurnEnd: null, lastTurnEndEdge: null,
    turnProcess: turnProcessView(EMPTY_TURN_PROCESS), contextUsage: null,
    reply: { text: null, endKind: null, failed: false, actions: [] }, transcript: [], turns: [],
    reconciled: false, streamBroken: false, code, records: 0, unapplied: 0,
    paused: pendingState?.state === 'read' ? pendingState.paused : false,
    pending: (pendingState?.state === 'read' ? pendingState.items : []).map((item) => ({
      itemId: item.itemId, text: item.text, state: item.state, note: item.note ?? null, editable: item.state === 'pending',
    })),
    queue: { state: 'no-session', occurrences: [], reason: null },
  })
  return {
    ensureSession,
    commandOf: (requestId) => commandRuns.get(requestId),
    transcriptOf: (matterRef) => transcriptByMatter.get(matterRef) ?? [],
    send: (input) => serializeMatterControl(input.matterRef, async () => {
      const attachments = input.attachments ?? []
      if (input.text.length > MAX_TEXT) return { state: 'refused', code: 'session-text-invalid' }
      if (input.text.trim() === '' && attachments.length === 0) return { state: 'refused', code: 'session-text-invalid' }
      const earlyPaused = deferIfPaused(input.matterRef, input.text, attachments.length > 0)
      if (earlyPaused !== null) return earlyPaused
      const requestedPreset = (input.agentPreset?.trim() || undefined) ?? input.text.match(/(?:推荐挂载专属技能包 \[|\[\s*@(?:preset|expert):)([a-z0-9-]+)\]/iu)?.[1]
      const preBindings = readBindings()
      const alreadyBound = preBindings.ok && preBindings.bindings[input.matterRef] !== undefined
      // A09 + CUX-16 + B1: validate requestedPreset both on first bind and mid-session hot-switch.
      if (requestedPreset !== undefined && deps.readRuntimeEffective !== undefined) {
        const observed = deps.readRuntimeEffective()
        if (observed !== undefined && observed.kind === 'observed') {
          const row = observed.presets.find((preset) => preset.id === requestedPreset)
          if (row === undefined) return { state: 'refused', code: 'expert-preset-unknown' }
          if (row.broken !== undefined) return { state: 'refused', code: 'expert-preset-broken' }
        }
      }
      const cleanText = input.text.replace(/^\[\s*@(?:preset|expert):[a-z0-9-]+\]\s*/iu, '')
      const session = await ensureSessionTracked(input.matterRef, input.workspaceRoot, alreadyBound ? undefined : requestedPreset)
      if (!session.ok) {
        return session.code === 'session-binding-outcome-unknown'
          ? { state: 'unknown', code: 'session-binding-outcome-unknown' }
          : { state: 'refused', code: session.code }
      }
      const persistedPreset = deps.contextBindings?.get(input.matterRef)?.activePresetId ?? lastSentPresetByMatter.get(input.matterRef) ?? null
      const switchingPreset = !session.created && requestedPreset !== undefined && requestedPreset !== persistedPreset
      const activePreset = requestedPreset ?? (session.created ? null : persistedPreset)
      if ((session.created || switchingPreset) && requestedPreset !== undefined) {
        if (switchingPreset) routeFailover.resetSession(session.sessionId)
        lastSentPresetByMatter.set(input.matterRef, requestedPreset)
        deps.contextBindings?.setActivePreset(input.matterRef, requestedPreset)
        await routeFailover.applyRoutingChain(requestedPreset, session.sessionId)
      } else if (persistedPreset !== null && persistedPreset !== '') {
        await routeFailover.applyRoutingChain(persistedPreset, session.sessionId)
      }
      const responsePreset = requestedPreset ?? (session.created ? null : persistedPreset)
      const presetReply = responsePreset !== null || input.agentPreset !== undefined ? { agentPreset: responsePreset } : {}
      if (input.requestId !== undefined && (input.requestId.trim() !== input.requestId || input.requestId === '' || input.requestId.length > 160)) {
        return { state: 'refused', code: 'session-request-id-invalid' }
      }
      const requestId = input.requestId ?? `req-${deps.nextId()}`
      const mode = input.mode === 'steer' ? 'steer' : 'queue'
      // Re-check pause state right before Host dispatch in case pending.pause() ran externally during session setup.
      const preDispatchPaused = deferIfPaused(input.matterRef, input.text, attachments.length > 0)
      if (preDispatchPaused !== null) return preDispatchPaused
      // Batch C / T12: a `/`-prefixed line is a command invocation, not a prompt — the command
      // registry parses and settles it without sending text to the model (`command/done` is the
      // durable outcome the readout surfaces). Unknown names refuse by name, never fall through
      // to the model pretending the command ran.
      if (cleanText.startsWith('/')) {
        const compacted = cleanText.trim() === '/compact' && deps.compact !== undefined ? await deps.compact({ matterRef: input.matterRef, sessionId: session.sessionId, requestId, transcript: transcriptByMatter.get(input.matterRef) ?? [] }) : null
        if (compacted !== null && !compacted.ok) return { state: 'refused', code: compacted.code }
        const commandAnswer = compacted !== null ? { ok: true as const, result: { kind: 'success', text: '已按账本锚点压缩上下文', commandId: compacted.commandId } } : asBridgeAnswer(await callBridge('commands/execute', [{ sessionId: session.sessionId, line: cleanText }]))
        if (!commandAnswer.ok) return { state: 'refused', code: commandAnswer.code }
        const commandResult = isRecord(commandAnswer.result) ? commandAnswer.result : null
        if (commandResult === null) return { state: 'refused', code: 'bridge-answer-unrecognised' }
        echoes.push({ matterRef: input.matterRef, requestId, text: input.text, at: deps.now(), accepted: true, attachments: [] })
        if (echoes.length > MAX_ENTRIES) echoes.splice(0, echoes.length - MAX_ENTRIES)
        if (typeof commandResult.commandId === 'string' && commandResult.commandId !== '') {
          commandRuns.set(requestId, commandResult.commandId)
          if (commandRuns.size > MAX_ENTRIES) commandRuns.delete(commandRuns.keys().next().value as string)
        }
        return { state: 'accepted', sessionId: session.sessionId, requestId, mode, ...presetReply }
      }
      const answer = asBridgeAnswer(await callBridge('session/prompt', [{
        requestId,
        sessionId: session.sessionId,
        mode,
        text: cleanText,
        ...(attachments.length === 0 ? {} : { receipts: attachments.map((attachment) => attachment.receiptId) }),
      }]))
      if (!answer.ok) {
        if (activePreset !== null && isRuntimeFailoverFailure({ code: answer.code })) {
          await routeFailover.advanceAfterRuntimeFailure({ sessionId: session.sessionId, preset: activePreset, failure: { code: answer.code } })
        }
        return { state: 'refused', code: answer.code }
      }
      // The base's ack is exactly `{accepted: true}`: admitted, and nothing more is claimed here.
      const accepted = isRecord(answer.result) && answer.result.accepted === true
      if (!accepted) return { state: 'refused', code: 'bridge-answer-unrecognised' }
      echoes.push({
        matterRef: input.matterRef,
        requestId,
        text: input.text,
        at: deps.now(),
        accepted: true,
        attachments: attachments.map(({ attachmentId, name, bytes }) => ({ attachmentId, name, bytes })),
      })
      if (echoes.length > MAX_ENTRIES) echoes.splice(0, echoes.length - MAX_ENTRIES)
      return { state: 'accepted', sessionId: session.sessionId, requestId, mode, ...presetReply }
    }),
    async read(input) {
      const binding = readBindings()
      if (!binding.ok) {
        transcriptByMatter.delete(input.matterRef)
        setBoundedCache(toolResultsByMatter, input.matterRef, [])
        return emptyRead('unavailable', binding.code, deps.pending?.snapshot(input.matterRef))
      }
      const sessionId = binding.bindings[input.matterRef]
      if (sessionId === undefined) {
        setBoundedCache(toolResultsByMatter, input.matterRef, [])
        const pendingState = deps.pending?.snapshot(input.matterRef)
        if (unrecordedSessions.has(input.matterRef)) {
          transcriptByMatter.delete(input.matterRef)
          return emptyRead('unavailable', pendingState?.state === 'unreadable' ? pendingState.code : 'session-binding-outcome-unknown', pendingState)
        }
        return emptyRead('no-session', pendingState?.state === 'unreadable' ? pendingState.code : null, pendingState)
      }
      const frames: unknown[] = []
      let streamBroken = false
      let code: string | null = null
      try {
        const answer = asBridgeAnswer(await deps.streamCall('session/follow', [{ sessionId }], (frame) => { frames.push(frame); return frames.length < 512 }))
        if (!answer.ok) {
          streamBroken = true
          code = answer.code
        }
      } catch (error) {
        streamBroken = true
        code = error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code
          : 'bridge-host-not-ready'
      }
      let fold = foldSessionFrames(frames)
      let reconciled = false
      if (streamBroken || fold.assistantText === null) {
        // Keep the follow cursor's exact cut; -1 is an empty log, never the first event.
        // Pages are message-bounded, so older records need beforeSeq until the chain ends.
        const records: unknown[] = []
        let beforeSeq: number | undefined
        let pageCode: string | null = null
        let complete = false
        for (let index = 0; index < MAX_HISTORY_PAGES; index++) {
          let page: { readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }
          try {
            page = asBridgeAnswer(await callBridge('session/page', [{
              sessionId,
              throughSeq: fold.cursor,
              maxMessages: 200,
              ...(beforeSeq === undefined ? {} : { beforeSeq }),
            }]))
          } catch (error) {
            page = {
              ok: false,
              code: error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' && (error as { code: string }).code !== ''
                ? (error as { code: string }).code
                : 'bridge-host-not-ready',
            }
          }
          if (!page.ok) {
            pageCode = page.code
            break
          }
          if (!isRecord(page.result) || !Array.isArray(page.result.records) || typeof page.result.hasMore !== 'boolean') {
            pageCode = 'reconcile-unrecognised'
            break
          }
          const earliest = page.result.records[0]
          const event = eventOf(earliest)
          const nextBeforeSeq = event?.seq
          if (page.result.hasMore && (typeof nextBeforeSeq !== 'number' || !Number.isSafeInteger(nextBeforeSeq)
            || nextBeforeSeq < 1 || (beforeSeq !== undefined && nextBeforeSeq >= beforeSeq))) {
            pageCode = 'reconcile-unrecognised'
            break
          }
          records.unshift(...page.result.records)
          if (!page.result.hasMore) {
            complete = true
            break
          }
          beforeSeq = nextBeforeSeq as number
        }
        if (complete) {
          const pageFold = foldSessionRecords(records)
          fold = {
            ...fold,
            assistantText: pageFold.assistantText ?? fold.assistantText,
            executingTurn: pageFold.executingTurn,
            lastTurnEnd: pageFold.lastTurnEnd,
            lastTurnEndEdge: pageFold.lastTurnEndEdge,
            lastTurnError: pageFold.lastTurnError ?? fold.lastTurnError,
            turnProcess: pageFold.turnProcess,
            toolResults: pageFold.toolResults,
            // Review fix: pending-call names merge instead of being replaced — a result arriving
            // after reconciliation still knows its tool.
            openToolCalls: new Map([...fold.openToolCalls, ...pageFold.openToolCalls]),
            contextPressure: pageFold.contextPressure ?? fold.contextPressure,
            unapplied: fold.unapplied + pageFold.unapplied,
            records: fold.records + records.length,
            userMessages: appendUserMessages(fold.userMessages, pageFold.userMessages),
            // W8-A: the page fold replays the same durable log from its start, so its turn
            // streams are the complete ordered view — replace, never merge (a merge could
            // double-count parts the live fold already saw).
            turns: pageFold.turns,
            pendingUserParts: pageFold.pendingUserParts,
          }
          reconciled = true
          if (streamBroken && pageFold.assistantText !== null) streamBroken = false
          if (streamBroken) code = code ?? 'reconcile-empty'
        } else if (streamBroken) {
          code = code ?? pageCode ?? 'reconcile-page-limit'
        }
      }
      const transcript: SessionChannelEntry[] = []
      const echoRequestIds = new Set<string>()
      for (const echo of echoes.filter((entry) => entry.matterRef === input.matterRef)) {
        echoRequestIds.add(echo.requestId)
        transcript.push({ role: 'user', text: echo.text, source: 'echo', at: echo.at, attachments: echo.attachments, messageRef: echo.requestId })
      }
      // Ticket 014 (US-076): attachments reappear from the durable log on reopen. Rows already
      // echoed by this run are skipped on their request id — one message, one row.
      for (const message of fold.userMessages) {
        if (message.requestId !== null && echoRequestIds.has(message.requestId)) continue
        transcript.push({ role: 'user', text: message.text, source: 'history', at: null, attachments: message.files, ...(message.requestId === null ? {} : { messageRef: message.requestId }) })
      }
      if (fold.assistantText !== null && fold.assistantText !== '') {
        transcript.push({ role: 'assistant', text: fold.assistantText, source: 'history', at: null, attachments: [] })
      }
      const pendingSnapshot = deps.pending?.snapshot(input.matterRef);
      // Ticket 008 (US-028): the queue panel reads the base's authoritative snapshot — bounded
      // stream read, placements and text previews included; a broken stream says unavailable.
      const queueSnapshot = await readQueue(deps, callBridge, sessionId)
      // Batch C / T12: the live agent's command catalog (for the `/` palette) and goal snapshot
      // (for the goal bar) ride the same read refresh. Both are best-effort reads: an
      // unavailable service or not-live agent yields empty/null, never a fabricated roster.
      const [commandsAnswer, goalAnswer] = await Promise.all([
        callBridge('commands/catalog', [{ sessionId }]).then(asBridgeAnswer).catch(() => null),
        callBridge('goals/get', [{ sessionId }]).then(asBridgeAnswer).catch(() => null),
      ])
      const commands = commandsAnswer !== null && commandsAnswer.ok && isRecord(commandsAnswer.result) && Array.isArray(commandsAnswer.result.entries)
        ? commandsAnswer.result.entries.filter((entry): entry is { readonly name: string, readonly description: string, readonly hint?: string } =>
            isRecord(entry) && typeof entry.name === 'string' && typeof entry.description === 'string')
          .slice(0, 64)
          .map((entry) => ({ name: entry.name, description: entry.description.slice(0, 400), ...(typeof entry.hint === 'string' ? { hint: entry.hint } : {}) }))
        : []
      const goalValue = goalAnswer !== null && goalAnswer.ok && isRecord(goalAnswer.result) ? goalAnswer.result.goal : null
      const goal = isRecord(goalValue) && typeof goalValue.objective === 'string' && typeof goalValue.phase === 'string'
        ? {
            objective: goalValue.objective.slice(0, 400),
            phase: goalValue.phase,
            roundsStarted: typeof goalValue.roundsStarted === 'number' ? goalValue.roundsStarted : null,
            maxGoalRounds: typeof goalValue.maxGoalRounds === 'number' ? goalValue.maxGoalRounds : null,
            activation: typeof goalValue.activation === 'string' ? goalValue.activation : null,
          }
        : null
      setBoundedCache(transcriptByMatter, input.matterRef, transcript)
      // Review fix: a still-broken stream (reconcile failed) carries a partial fold — nothing is
      // claimable from it, so the declarations go empty rather than shipping unverified partial
      // text; the session slot itself already tells 连接中断.
      setBoundedCache(toolResultsByMatter, input.matterRef, (streamBroken ? [] : fold.toolResults).map((entry) => ({
        resultId: entry.resultId, tool: entry.tool, title: entry.tool,
        at: entry.at === null ? '' : String(entry.at), turn: entry.turn,
        type: entry.type, text: entry.text,
        // label rides the link field's 80-char bound; the URL itself crosses unbounded.
        ...(entry.link === undefined ? {} : {
          label: entry.link.url.length <= 80 ? entry.link.url : `${entry.link.url.slice(0, 77)}…`,
          url: entry.link.url, statusCode: entry.link.statusCode,
        }),
      })))
      const reply: SessionReplyView = {
        text: fold.assistantText,
        endKind: fold.lastTurnEnd,
        failed: fold.lastTurnEnd === 'error',
        actions: fold.assistantText === null || fold.assistantText === ''
          ? []
          : fold.lastTurnEnd === 'error' ? ['copy', 'quote', 'retry'] : ['copy', 'quote'],
        ...(fold.lastTurnError === null ? {} : { error: fold.lastTurnError }),
      }
      if (fold.agentPreset !== null && fold.agentPreset.trim() !== '') {
        deps.contextBindings?.backfillActivePreset(input.matterRef, fold.agentPreset.trim())
      }
      const resolvedAgentPreset = fold.agentPreset
        ?? lastSentPresetByMatter.get(input.matterRef)
        ?? deps.contextBindings?.get(input.matterRef)?.activePresetId
        ?? null
      if (fold.lastTurnError !== null && resolvedAgentPreset !== null) {
        await routeFailover.handleTurnError({
          sessionId,
          preset: resolvedAgentPreset,
          failure: fold.lastTurnError,
          observed: fold.modelSelection,
          signature: `${fold.lastTurnEndEdge ?? ''}:${fold.lastTurnError.code}`,
        })
      }
      return {
        state: 'read',
        sessionId,
        sessionTitle: fold.sessionTitle,
        lastCommand: fold.lastCommand,
        commands,
        goal,
        execution: fold.executingTurn === null ? 'idle' : 'executing',
        lastTurnEnd: fold.lastTurnEnd,
        lastTurnEndEdge: fold.lastTurnEndEdge,
        turnProcess: turnProcessView(fold.turnProcess),
        contextUsage: (() => {
          const cacheHitPercent = fold.tokenUsage !== null
            && fold.tokenUsage.cacheReadTokens !== null
            && fold.tokenUsage.uncachedInputTokens + fold.tokenUsage.cacheReadTokens > 0
            ? Math.round((fold.tokenUsage.cacheReadTokens / (fold.tokenUsage.uncachedInputTokens + fold.tokenUsage.cacheReadTokens)) * 100)
            : undefined
          const imageOffloadCount = fold.imageOffloadCount > 0 ? fold.imageOffloadCount : undefined
          if (fold.contextPressure === null && fold.compaction === null && imageOffloadCount === undefined && cacheHitPercent === undefined) {
            return null
          }
          return {
            pressureTokens: fold.contextPressure?.pressureTokens ?? null,
            contextWindow: fold.contextPressure?.contextWindow ?? null,
            ...(fold.compaction === null ? {} : { compaction: fold.compaction }),
            ...(imageOffloadCount === undefined ? {} : { imageOffloadCount }),
            ...(cacheHitPercent === undefined ? {} : { cacheHitPercent }),
          }
        })(),
        tokenUsage: fold.tokenUsage, modelSelection: fold.modelSelection,
        agentPreset: resolvedAgentPreset,
        contextBreakdown: fold.contextBreakdown,
        reply,
        transcript,
        // W8-A: a broken stream's partial fold claims no ordering — the flat transcript is the
        // degraded view; an empty turns list is the honest "no ordered facts" signal.
        turns: streamBroken ? [] : turnStreamsView(fold.turns),
        reconciled,
        streamBroken,
        // An unreadable pending record wins the code slot: it is the actionable data-safety fact,
        // while a reconcile code only describes presentation freshness (both can be true at once,
        // and one field can carry one fact).
        code: pendingSnapshot?.state === 'unreadable' ? pendingSnapshot.code : code,
        records: fold.records,
        unapplied: fold.unapplied,
        paused: pendingSnapshot?.state === 'read' ? pendingSnapshot.paused : false,
        pending: (pendingSnapshot?.state === 'read' ? pendingSnapshot.items : []).map((item) => ({
          itemId: item.itemId,
          text: item.text,
          state: item.state,
          note: item.note ?? null,
          editable: item.state === 'pending',
        })),
        queue: queueSnapshot.ok
          ? {
              state: 'read' as const,
              occurrences: queueSnapshot.occurrences.map((occurrence) => ({
                queueItemId: occurrence.queueItemId,
                position: occurrence.position,
                requestId: occurrence.requestId ?? null,
                preview: occurrence.preview,
              })),
            }
          : { state: 'unavailable' as const, occurrences: [], reason: queueSnapshot.code },
      }
    },
    async queueItem(input) {
      const binding = readBindings()
      if (!binding.ok) return { state: 'refused', code: binding.code }
      const sessionId = binding.bindings[input.matterRef]
      if (sessionId === undefined) {
        return { state: 'refused', code: unrecordedSessions.has(input.matterRef) ? 'session-binding-outcome-unknown' : 'queue-no-session' }
      }
      const text = input.action === 'edit' ? (input.text ?? '').trim() : ''
      if (input.action === 'edit' && (text === '' || text.length > MAX_TEXT)) return { state: 'refused', code: 'queue-edit-invalid' }
      const answer = input.action === 'edit'
        ? asBridgeAnswer(await callBridge('session/queue-edit', [{ sessionId, itemId: input.itemId, text }]))
        : asBridgeAnswer(await callBridge('session/queue-remove', [{ sessionId, itemId: input.itemId }]))
      if (!answer.ok) return { state: 'refused', code: answer.code === 'bridge-queue-item-not-found' ? 'queue-item-not-found' : answer.code }
      return { state: 'ok' }
    },
    toolResultDeclarations(matterRef) {
      // ADR-0314: same-request sync read; a different matter's stash is never borrowed.
      return toolResultsByMatter.get(matterRef) ?? []
    },

    async followLive(input) {
      // ADR-0298: bounded re-subscribes over the same session/follow seam the read uses.
      // Chunk indexes guard against a re-subscribe replaying chunks the consumer already saw;
      // a turn/start resets the index for the next turn. The loop ends on the first turn/end
      // (the renderer then reads the durable fold) or on abort (window closed, matter switched).
      const binding = readBindings()
      if (!binding.ok) return
      const sessionId = binding.bindings[input.matterRef]
      if (sessionId === undefined) return
      let lastChunkIndex = -1
      let turnActive = false
      const openToolNames = new Map<string, string>()
      const liveFailureHolder: { value: { readonly seq: string; readonly error: { readonly code: string; readonly message: string; readonly status?: number } } | null } = { value: null }
      while (!input.signal.aborted) {
        let sawTurnEnd = false
        try {
          await deps.streamCall('session/follow', [{ sessionId }], (frame) => {
            if (input.signal.aborted) return false
            if (isRecord(frame) && frame.type === 'assistant-stream' && isRecord(frame.frame)) {
              const chunk = frame.frame
              if (chunk.type === 'start') {
                lastChunkIndex = -1
              } else {
                const index = typeof chunk.index === 'number' && Number.isSafeInteger(chunk.index) ? chunk.index : undefined
                const delta = liveChunkDeltaOf(chunk)
                if (index !== undefined && index > lastChunkIndex && delta !== undefined) {
                  lastChunkIndex = index
                  if (delta.kind === 'reasoning') input.onReasoning?.(delta.text, delta.block)
                  else input.onDelta(delta.text)
                }
              }
            } else if (isRecord(frame) && frame.type === 'snapshot' && Array.isArray(frame.records)) {
              // BUG-3.2b: walk snapshot turn boundaries in order so a historical turn/end followed
              // by a newer active turn/start does NOT prematurely close the Turn 2+ live stream.
              let snapshotTurnActive = false
              for (const record of frame.records) {
                const event = eventOf(record)
                if (event !== undefined) {
                  if (event.type === 'turn/start') { sawTurnEnd = false; snapshotTurnActive = true }
                  else if (event.type === 'turn/end') { sawTurnEnd = true; snapshotTurnActive = false }
                }
              }
              if (snapshotTurnActive !== turnActive) { turnActive = snapshotTurnActive; input.onTurnActive?.(turnActive) }
            } else {
              const event = eventOf(frame)
              if (event !== undefined) {
                if (event.type === 'turn/start') {
                  sawTurnEnd = false
                  lastChunkIndex = -1
                  openToolNames.clear()
                  if (!turnActive) { turnActive = true; input.onTurnActive?.(true) }
                } else if (event.type === 'turn/end') {
                  sawTurnEnd = true
                  if (turnActive) { turnActive = false; input.onTurnActive?.(false) }
                  const failure = turnEndError(event.data)
                  if (failure !== null) {
                    liveFailureHolder.value = {
                      seq: String(typeof event.seq === 'number' ? event.seq : ''),
                      error: failure,
                    }
                  }
                } else if (input.onHint !== undefined) {
                  for (const hint of collectStreamHints(event, openToolNames)) input.onHint(hint)
                }
              }
            }
            return !input.signal.aborted
          })
        } catch {
          // A host hiccup between re-subscribes must not fabricate a delta; the loop retries
          // below while the caller still wants the stream.
        }
        if (liveFailureHolder.value !== null) {
          const detected = liveFailureHolder.value
          liveFailureHolder.value = null
          const preset = lastSentPresetByMatter.get(input.matterRef) ?? deps.contextBindings?.get(input.matterRef)?.activePresetId ?? null
          await routeFailover.handleTurnError({ sessionId, preset, failure: detected.error, signature: `${detected.seq}:${detected.error.code}` })
        }
        if (sawTurnEnd || input.signal.aborted) return
        // Breathe between bounded re-subscribes so a dead host is not hammered.
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    },
    stop: (input) => serializeMatterControl(input.matterRef, async () => {
      const pending = deps.pending
      const binding = readBindings()
      if (!binding.ok) return { state: 'refused', code: binding.code, paused: false, drained: [], consumed: [], dispatched: [] }
      const sessionId = binding.bindings[input.matterRef]
      if (sessionId === undefined && unrecordedSessions.has(input.matterRef)) {
        return { state: 'refused', code: 'session-binding-outcome-unknown', paused: false, drained: [], consumed: [], dispatched: [] }
      }
      if (pending === undefined) return { state: 'refused', code: 'pending-store-unavailable', paused: false, drained: [], consumed: [], dispatched: [] }
      // 1) Pause first: from here on nothing new can enter the inbox. An unreadable record refuses
      //    the pause — and refuses the whole stop with its own name: continuing would report
      //    `paused: true` for a file this act could not even read.
      const pauseResult = pending.pause(input.matterRef)
      if (pauseResult.state === 'unreadable') {
        return { state: 'refused', code: pauseResult.code, paused: false, drained: [], consumed: [], dispatched: [] }
      }
      if (sessionId === undefined) return { state: 'stopped', paused: true, drained: [], consumed: [], dispatched: [], code: null }
      // 2) Cancel the active turn. The base keeps its pending inbox, which is exactly why step 3 exists.
      const cancelled = asBridgeAnswer(await callBridge('session/cancel', [{ sessionId }]))
      if (!cancelled.ok) return { state: 'refused', code: cancelled.code, paused: true, drained: [], consumed: [], dispatched: [] }
      // 3) Drain still-pending occurrences that belong to our submitted items. The race this closes:
      //    between cancel and this read the loop may already have consumed one — the snapshot says
      //    which. Consumed ones are frozen as such; the rest go back to 待继续.
      const queue = await readQueue(deps, callBridge, sessionId)
      if (queue.ok) {
        const before = pending.snapshot(input.matterRef).items
        pending.foldQueue(input.matterRef, queue.occurrences)
        const drained: string[] = []
        const consumed: string[] = []
        let remainingOccurrences = [...queue.occurrences]
        for (const item of before) {
          if (item.state !== 'submitted' || item.requestId === undefined) continue
          const occurrence = remainingOccurrences.find((entry) => entry.requestId === item.requestId)
          if (occurrence === undefined) {
            consumed.push(item.itemId)
            continue
          }
          const removed = asBridgeAnswer(await callBridge('session/queue-remove', [{ sessionId, itemId: occurrence.queueItemId }]))
          remainingOccurrences = remainingOccurrences.filter((entry) => entry.queueItemId !== occurrence.queueItemId)
          if (removed.ok) {
            pending.returnToPending(input.matterRef, item.itemId, 'drained-at-stop')
            drained.push(item.itemId)
          } else {
            // BUG-3.2c: only this occurrence vanished between snapshot and removal; pass the
            // remainingOccurrences instead of [] so sibling queued items are not marked consumed.
            pending.foldQueue(input.matterRef, remainingOccurrences, 'consumed-by-race')
            consumed.push(item.itemId)
          }
        }
        return { state: 'stopped', paused: true, drained, consumed, dispatched: [], code: null }
      }
      // No queue snapshot: nothing could be drained, and we say so instead of pretending otherwise.
      return { state: 'stopped', paused: true, drained: [], consumed: [], dispatched: [], code: queue.code }
    }),

    async rename(input) {
      // C14 (ADR-0546 B3): local metadata write over the session's own title fact — the base
      // writes the durable `session/title` event; the fold's `sessionTitle` projection carries
      // it to the renderer on the next state read. Same binding discipline as stop: the
      // matter's bound session is the only one this act can name.
      const binding = readBindings()
      if (!binding.ok) return { state: 'refused', code: binding.code }
      const sessionId = binding.bindings[input.matterRef]
      if (sessionId === undefined) return { state: 'refused', code: 'session-binding-outcome-unknown' }
      const title = input.title.trim()
      if (title.length < 1 || title.length > 60) return { state: 'refused', code: 'session/title-invalid' }
      const answer = asBridgeAnswer(await callBridge('session/rename', [{ sessionId, title }]))
      if (!answer.ok) return { state: 'refused', code: answer.code }
      return { state: 'renamed', code: null }
    },
    async resume(input) {
      const pending = deps.pending
      if (resumingMatters.has(input.matterRef)) {
        const snap = pending?.snapshot(input.matterRef)
        return { state: 'refused', code: 'session-resume-in-flight', paused: snap?.paused ?? false, drained: [], consumed: [], dispatched: [], ...(snap?.revision === undefined ? {} : { revision: snap.revision }) }
      }
      resumingMatters.add(input.matterRef)
      try {
      const binding = readBindings()
      if (!binding.ok) return { state: 'refused', code: binding.code, paused: false, drained: [], consumed: [], dispatched: [] }
      const sessionId = binding.bindings[input.matterRef]
      if (pending === undefined) return { state: 'refused', code: 'pending-store-unavailable', paused: false, drained: [], consumed: [], dispatched: [] }
      // Dispatch needs a session; with none bound yet, an explicit resume is the act that creates
      // it (unlike a read, which must not).
      let target = sessionId
      if (target === undefined) {
        const created = await ensureSession(input.matterRef, input.workspaceRoot, input.agentPreset)
        if (!created.ok) return { state: 'refused', code: created.code, paused: true, drained: [], consumed: [], dispatched: [] }
        target = created.sessionId
      }
      const resumeResult = pending.resume(input.matterRef)
      if (resumeResult.state === 'unreadable') {
        return { state: 'refused', code: resumeResult.code, paused: false, drained: [], consumed: [], dispatched: [] }
      }
      // P1-T11: an outcome-unknown prompt keeps its item frozen in `dispatching` — it is never
      // auto-replayed. This explicit resume is the only reconciliation act. The authoritative
      // queue snapshot says whether the earlier prompt is real: a present occurrence settles the
      // item as submitted without dispatching it again; an absent occurrence makes it pending,
      // and the dispatch below reuses its persisted requestId (the base dedupes by source.rpcId,
      // so a prompt that did land can never run twice). Without a queue snapshot there is no
      // evidence, so nothing is dispatched at all and the item stays frozen.
      const unresolved = pending.snapshot(input.matterRef).items.filter((item) => item.state === 'dispatching')
      if (unresolved.length > 0) {
        const unkeyed = unresolved.some((item) => (item.dispatchRequestId ?? item.requestId) === undefined)
        const queue = unkeyed ? undefined : await readQueue(deps, callBridge, target)
        if (queue === undefined || !queue.ok) {
          const snapshot = pending.snapshot(input.matterRef)
          return { state: 'refused', code: 'session-resume-reconcile-unavailable', paused: snapshot.paused, drained: [], consumed: [], dispatched: [], revision: snapshot.revision }
        }
        for (const item of unresolved) {
          const requestId = item.dispatchRequestId ?? item.requestId
          if (requestId === undefined) continue
          if (queue.occurrences.some((occurrence) => occurrence.requestId === requestId)) {
            pending.markSubmitted(input.matterRef, item.itemId, requestId)
          } else {
            pending.revertDispatch(input.matterRef, item.itemId)
          }
        }
      }
      // US-021/029 + ticket 007: dispatch pending inputs in order — and only this explicit act does
      // it. Every iteration re-reads the LIVE list (an edit or a new paused send landing between
      // two dispatches is honoured, never a stale snapshot), and a re-pause (a stop racing this
      // resume) halts the loop before the next prompt — nothing past that point is sent.
      const dispatched: string[] = []
      let interrupted = false
      for (;;) {
        const live = pending.snapshot(input.matterRef)
        // A record that flipped unreadable mid-resume stops the loop by name: dispatching out of
        // an unreadable list would be dispatching from nothing.
        if (live.state === 'unreadable') {
          return { state: 'refused', code: live.code, paused: false, drained: [], consumed: [], dispatched, revision: live.revision }
        }
        if (live.paused) { interrupted = true; break }
        const next = live.items.find((entry) => entry.state === 'pending')
        if (next === undefined) break
        // Freeze before the prompt: the dispatched text is exactly the recorded text — an edit
        // racing this dispatch is refused (`item-frozen`) instead of rewriting what was sent.
        // P1-T11: reuse the identity minted by the failed attempt (if any), so a retry after an
        // outcome-unknown is the same prompt to the base and its rpcId dedupe holds.
        const requestId = next.dispatchRequestId ?? `req-${deps.nextId()}`
        pending.beginDispatch(input.matterRef, next.itemId, requestId)
        let rawAnswer: unknown
        try {
          rawAnswer = await callBridge('session/prompt', [{
            requestId,
            sessionId: target,
            mode: 'queue',
            text: next.text,
          }])
        } catch (error) {
          const thrownCode = bridgeThrowCode(error)
          const definite = thrownCode !== undefined && PROVABLY_NOT_SENT_BRIDGE_CODES.has(thrownCode)
          // P1-T8/P1-T11: a throw that provably happened before any frame left the shell goes back
          // to pending and keeps its own determinate code. Every other throw may have landed the
          // prompt, so the item stays frozen in `dispatching` with its dispatchRequestId — the
          // next explicit resume reconciles it against the queue instead of auto-replaying it.
          if (definite) pending.revertDispatch(input.matterRef, next.itemId)
          const snapshot = pending.snapshot(input.matterRef)
          return {
            state: 'refused',
            code: definite && thrownCode !== undefined ? thrownCode : 'protected-effect-outcome-unknown',
            paused: snapshot.paused,
            drained: [],
            consumed: [],
            dispatched,
            revision: snapshot.revision,
          }
        }
        const answer = asBridgeAnswer(rawAnswer)
        if (!answer.ok || !(isRecord(answer.result) && answer.result.accepted === true)) {
          // The prompt never left: back to 待继续 so a later resume can try again.
          pending.revertDispatch(input.matterRef, next.itemId)
          const code = answer.ok ? 'bridge-answer-unrecognised' : answer.code
          const snapshot = pending.snapshot(input.matterRef)
          return { state: 'refused', code, paused: snapshot.paused, drained: [], consumed: [], dispatched, revision: snapshot.revision }
        }
        pending.markSubmitted(input.matterRef, next.itemId, requestId)
        echoes.push({ matterRef: input.matterRef, requestId, text: next.text, at: deps.now(), accepted: true, attachments: [] })
        dispatched.push(next.itemId)
      }
      // 队列版本对账（US-021）：dispatch 收束后按权威队列快照折叠一次 —— occurrence 在=记下
      // queueItemId（有据在队）；不在=已被取走，如实标 consumed-by-race。快照拿不到就带 code 说明，
      // 不假装对过账。
      const queue = await readQueue(deps, callBridge, target)
      if (queue.ok) pending.foldQueue(input.matterRef, queue.occurrences, undefined, { absent: 'keep' })
      const snapshot = pending.snapshot(input.matterRef)
      return { state: interrupted ? 'interrupted' : 'resumed', paused: snapshot.paused, drained: [], consumed: [], dispatched, revision: snapshot.revision, code: queue.ok ? null : queue.code }
      } finally { resumingMatters.delete(input.matterRef) }
    },
  }
}
