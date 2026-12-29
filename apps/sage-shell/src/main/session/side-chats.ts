/** Ticket 024 (FW-019, US-102~106): side chats — child sessions forked from a matter's main chat.
 *
 * The evidenced semantics (ADR-0205): `sessionController.fork({sessionId, atSeq?})` derives a child
 * from a **completed-turn prefix** — with no anchor it cuts at the last `turn/end`; an anchor inside
 * an unfinished turn is refused with `session/fork-unavailable`; the child is seeded with those
 * events and inherits cwd/preset, and nothing of it is written back into the parent log.
 *
 * What this module adds on top, and deliberately does not:
 *
 * - prompts in a side chat go to the CHILD session only — the main chat's history is untouched by
 *   opening, reading, or talking in a side chat (US-102/104);
 * - the matter still binds one main session; side chats are records next to it (US-103), persisted
 *   so a reopen lists and rereads them without forking again;
 * - bringing text back to the main chat is an explicit act that rides the ONE main send path
 *   (ack ≠ execution and all) — there is no automatic merge anywhere (US-105).
 */
import { readFileSync } from 'node:fs'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

import type {
  SessionChannelEntry,
  SessionChannelStatus,
  SideChatCreateOutcome,
  SideChatReadOutcome,
  SideChatRecord,
  SideChatReturnOutcome,
  SideChatSendOutcome,
  SideChatsStatus,
} from '../../appservice/contracts.js'
import { foldSessionFrames, liveChunkDeltaOf, turnProcessView, turnStreamsView } from './session-channel.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

const MAX_TEXT = 65_536
const MAX_SIDE_CHATS = 16

interface PersistedSideChat {
  readonly sideChatId: string
  readonly sessionId: string
  readonly atSeq: number | null
  readonly createdAt: string
}

interface LiveRecord extends PersistedSideChat {
  readonly matterRef: string
  execution: 'idle' | 'executing' | 'not-read'
  lastTurnEnd: string | null
}

export interface SideChatsDeps {
  readonly callBridge: BridgeCaller
  readonly streamCall: (endpoint: string, payload: readonly unknown[], onFrame: (frame: unknown) => boolean) => Promise<unknown>
  /** The matter's main session — created through the same explicit path everything else uses. */
  readonly ensureMainSession: (matterRef: string) => Promise<{ readonly ok: true, readonly sessionId: string } | { readonly ok: false, readonly code: string }>
  /** Sends carried-back text through the ONE main send path (echoes and pause semantics follow it). */
  /** `unknown` = the main session MAY hold this text; never report it as a definite refusal. */
  readonly sendToMain: (matterRef: string, text: string) => Promise<{ readonly state: 'accepted' | 'deferred' | 'unknown' | 'refused', readonly requestId?: string, readonly code?: string }>
  readonly isPaused: (matterRef: string) => boolean
  readonly now: () => string
  readonly nextId: () => string
  readonly file: string
  /** ADR-0670 T5-4: project successful session forks into the scenario fork DAG. */
  readonly onForked?: (input: {
    readonly matterRef: string
    readonly parentSessionId: string
    readonly childSessionId: string
    readonly atSeq: number | null
  }) => void
}

/** The only ownership fact a side chat exposes outward: which matter it belongs to (ADR-0389). */
export interface SideChatScope {
  readonly matterRef: string
}

export interface SideChats {
  readonly create: (matterRef: string) => Promise<SideChatCreateOutcome>
  readonly send: (input: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatSendOutcome>
  readonly read: (input: { readonly sideChatId: string }) => Promise<SideChatReadOutcome>
  readonly returnToMain: (input: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatReturnOutcome>
  readonly list: (matterRef: string) => SideChatsStatus
  /**
   * ADR-0389: the admission's opaque resolver. Returns ownership or undefined — never the
   * sessionId or the transcript. Unreadable store, unknown id and an empty matter all collapse to
   * undefined so the answer cannot become an existence oracle.
   */
  readonly scopeOf: (sideChatId: string) => SideChatScope | undefined
  /** Read-only list of internal child session IDs so session search excludes side-chat sessions. */
  readonly sessionIds?: () => readonly string[]
  /** Test seam for the projection: the store never merges side content anywhere by itself. */
}

export function createSideChats(deps: SideChatsDeps): SideChats {
  const records: LiveRecord[] = []
  const echoes = new Map<string, Array<{ readonly requestId: string, readonly text: string, readonly at: string }>>()
  const unrecordedForks = new Map<string, LiveRecord>()

  const readPersisted = (): {
    readonly state: 'absent' | 'read' | 'unreadable'
    readonly entries: readonly (PersistedSideChat & { readonly matterRef: string })[]
  } => {
    let bytes: Buffer
    try {
      bytes = readFileSync(deps.file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'absent', entries: [] }
      return { state: 'unreadable', entries: [] }
    }
    try {
      // ADR-0392 D1: round-trip check. `readFileSync(path, 'utf8')` replaces invalid UTF-8 bytes
      // with U+FFFD, which still parses as JSON and would let the next `create()` overwrite the
      // original bytes on disk.
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) return { state: 'unreadable', entries: [] }
      const value = JSON.parse(decoded) as unknown
      if (!isRecord(value)) return { state: 'unreadable', entries: [] }
      const entries: Array<PersistedSideChat & { matterRef: string }> = []
      for (const [matterRef, list] of Object.entries(value)) {
        if (matterRef === '' || !Array.isArray(list)) return { state: 'unreadable', entries: [] }
        for (const item of list) {
          if (!isRecord(item)
            || typeof item.sideChatId !== 'string' || item.sideChatId === ''
            || typeof item.sessionId !== 'string' || item.sessionId === ''
            || (item.atSeq !== null && (typeof item.atSeq !== 'number' || !Number.isSafeInteger(item.atSeq)))
            || typeof item.createdAt !== 'string') {
            return { state: 'unreadable', entries: [] }
          }
          entries.push({ matterRef, sideChatId: item.sideChatId, sessionId: item.sessionId, atSeq: item.atSeq as number | null, createdAt: item.createdAt })
        }
      }
      return { state: 'read', entries }
    } catch {
      return { state: 'unreadable', entries: [] }
    }
  }

  const load = (): { readonly ok: boolean, readonly hadFile: boolean } => {
    const persisted = readPersisted()
    if (persisted.state === 'unreadable') return { ok: false, hadFile: true }
    const known = new Set(records.map((record) => record.sideChatId))
    for (const entry of persisted.entries) {
      if (!known.has(entry.sideChatId)) {
        records.push({ ...entry, execution: 'not-read', lastTurnEnd: null })
      }
    }
    return { ok: true, hadFile: persisted.state === 'read' }
  }

  const persist = (options?: { readonly requireExistingFile?: boolean }): boolean => {
    const check = readPersisted()
    if (check.state === 'unreadable') return false
    if (options?.requireExistingFile === true && check.state === 'absent') return false
    const known = new Set(records.map((record) => record.sideChatId))
    for (const entry of check.entries) {
      if (!known.has(entry.sideChatId)) {
        records.push({ ...entry, execution: 'not-read', lastTurnEnd: null })
      }
    }
    const grouped: Record<string, PersistedSideChat[]> = {}
    for (const record of records) {
      ;(grouped[record.matterRef] ??= []).push({
        sideChatId: record.sideChatId,
        sessionId: record.sessionId,
        atSeq: record.atSeq,
        createdAt: record.createdAt,
      })
    }
    return writeAtomicJson0600(deps.file, grouped).ok
  }

  const find = (sideChatId: string): LiveRecord | undefined => records.find((record) => record.sideChatId === sideChatId)

  const project = (record: LiveRecord): SideChatRecord => ({
    sideChatId: record.sideChatId,
    sessionId: record.sessionId,
    atSeq: record.atSeq,
    createdAt: record.createdAt,
    execution: record.execution,
    lastTurnEnd: record.lastTurnEnd,
  })

  const refreshFold = async (record: LiveRecord): Promise<SessionChannelStatus | { readonly code: string }> => {
    const MAX_DURABLE_FOLLOW_FRAMES = 4096
    const frames: unknown[] = []
    let liveStreamText = ''
    let hitFrameCap = false
    let streamBroken = false
    let code: string | null = null
    try {
      const answer = asBridgeAnswer(await deps.streamCall('session/follow', [{ sessionId: record.sessionId }], (frame) => {
        if (isRecord(frame) && frame.type === 'assistant-stream') {
          const delta = liveChunkDeltaOf(frame)
          if (delta?.kind === 'text') liveStreamText += delta.text
          return true
        }
        frames.push(frame)
        if (frames.length >= MAX_DURABLE_FOLLOW_FRAMES) {
          hitFrameCap = true
          return false
        }
        return true
      }))
      if (!answer.ok) {
        streamBroken = true
        code = answer.code
      }
    } catch (error) {
      streamBroken = true
      code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
    }
    let fold = foldSessionFrames(frames)
    let reconciled = false
    if (streamBroken || fold.assistantText === null) {
      // A1a: a negative fold cursor means nothing was observed yet — ask for the latest cut
      // (omitting throughSeq) instead of clamping to 0, which returns the empty prefix.
      let page: { readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }
      try {
        page = asBridgeAnswer(await deps.callBridge('session/page', [{
          sessionId: record.sessionId,
          ...(fold.cursor < 0 ? {} : { throughSeq: fold.cursor }),
          maxMessages: 200,
        }]))
      } catch (error) {
        page = { ok: false, code: isRecord(error) && typeof error.code === 'string' && error.code !== '' ? error.code : 'bridge-host-not-ready' }
      }
      if (page.ok && isRecord(page.result) && Array.isArray(page.result.records)) {
        const pageFold = foldSessionFrames(page.result.records.map((entry) => entry))
        fold = {
          ...fold,
          assistantText: pageFold.assistantText ?? fold.assistantText,
          executingTurn: pageFold.records > 0 ? pageFold.executingTurn : fold.executingTurn,
          lastTurnEnd: pageFold.records > 0 ? pageFold.lastTurnEnd : fold.lastTurnEnd,
          lastTurnEndEdge: pageFold.records > 0 ? pageFold.lastTurnEndEdge : fold.lastTurnEndEdge,
          turnProcess: pageFold.records > 0 ? pageFold.turnProcess : fold.turnProcess,
          contextPressure: pageFold.contextPressure ?? fold.contextPressure,
          unapplied: fold.unapplied + pageFold.unapplied,
          records: fold.records + page.result.records.length,
          turns: pageFold.turns.length > 0 ? pageFold.turns : fold.turns,
        }
        const complete = page.result.hasMore !== true
        const batchCapOnly = code === 'bridge-stream-overflow' || (hitFrameCap && code === 'bridge-stream-closed')
        reconciled = true
        if (streamBroken && (pageFold.assistantText !== null || (batchCapOnly && complete))) {
          streamBroken = false
          if (batchCapOnly) code = null
        }
        if (streamBroken) code = code ?? 'reconcile-empty'
      } else if (streamBroken) {
        code = code ?? (page.ok ? 'reconcile-unrecognised' : page.code)
      }
    }
    const streamingReply = fold.executingTurn !== null && (fold.assistantText === null || fold.assistantText === '') && liveStreamText !== ''
    const rawReplyText = streamingReply ? liveStreamText : fold.assistantText
    const resolvedReplyText = rawReplyText === null ? null : sanitizeSellerOutputText(rawReplyText)
    record.execution = fold.executingTurn === null ? 'idle' : 'executing'
    record.lastTurnEnd = fold.lastTurnEnd
    const transcript: SessionChannelEntry[] = []
    for (const echo of echoes.get(record.sideChatId) ?? []) {
      transcript.push({ role: 'user', text: echo.text, source: 'echo', at: echo.at, attachments: [] })
    }
    if (resolvedReplyText !== null && resolvedReplyText !== '') {
      transcript.push({ role: 'assistant', text: resolvedReplyText, source: 'history', at: null, attachments: [] })
    }
    const reply = {
      text: resolvedReplyText,
      endKind: fold.lastTurnEnd,
      failed: fold.lastTurnEnd === 'error',
      actions: (rawReplyText === null || rawReplyText === '' || streamingReply
        ? []
        : fold.lastTurnEnd === 'error' ? ['copy', 'quote', 'retry'] : ['copy', 'quote']) as readonly ('copy' | 'quote' | 'retry')[],
    }
    const baseTurns = streamBroken ? [] : turnStreamsView(fold.turns)
    const turns = streamingReply && !streamBroken
      ? baseTurns.map((turn, idx) => (idx === baseTurns.length - 1 && turn.endKind === null && !turn.parts.some((p) => p.kind === 'text')
          ? {
              ...turn,
              parts: [...turn.parts, { kind: 'text' as const, turn: turn.turn, step: null, text: sanitizeSellerOutputText(liveStreamText), interrupted: false, seq: Math.max(fold.cursor, 0) }],
            }
          : turn))
      : baseTurns
    return {
      state: 'read',
      sessionId: record.sessionId,
      execution: fold.executingTurn === null ? 'idle' : 'executing',
      lastTurnEnd: fold.lastTurnEnd,
      lastTurnEndEdge: fold.lastTurnEndEdge,
      turnProcess: turnProcessView(fold.turnProcess),
      contextUsage: fold.contextPressure,
      reply,
      transcript,
      turns,
      reconciled,
      streamBroken,
      code,
      records: fold.records,
      unapplied: fold.unapplied,
      paused: false,
      queue: { state: 'unavailable' as const, occurrences: [], reason: 'side-chat-queue-unavailable' },
      pending: [],
    }
  }

  return {
    async create(matterRef) {
      const pendingFork = unrecordedForks.get(matterRef)
      if (pendingFork !== undefined) {
        const initial = load()
        if (!initial.ok) return { state: 'refused', code: 'side-chat-store-unreadable' }
        if (!records.some((entry) => entry.sideChatId === pendingFork.sideChatId)) {
          records.push(pendingFork)
        }
        if (!persist({ requireExistingFile: initial.hadFile })) {
          const index = records.findIndex((entry) => entry.sideChatId === pendingFork.sideChatId)
          if (index >= 0) records.splice(index, 1)
          return { state: 'refused', code: 'side-chat-store-unreadable' }
        }
        unrecordedForks.delete(matterRef)
        return { state: 'created', item: project(pendingFork) }
      }
      const initial = load()
      if (!initial.ok) return { state: 'refused', code: 'side-chat-store-unreadable' }
      if (records.filter((record) => record.matterRef === matterRef).length >= MAX_SIDE_CHATS) {
        return { state: 'refused', code: 'side-chat-limit' }
      }
      const main = await deps.ensureMainSession(matterRef)
      if (!main.ok) return { state: 'refused', code: main.code }
      const forked = asBridgeAnswer(await deps.callBridge('session/fork', [{ sessionId: main.sessionId }]))
      if (!forked.ok) return { state: 'refused', code: forked.code }
      const childId = isRecord(forked.result) && typeof forked.result.sessionId === 'string' && forked.result.sessionId !== ''
        ? forked.result.sessionId
        : undefined
      if (childId === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised' }
      const record: LiveRecord = {
        sideChatId: `side-${deps.nextId()}`,
        matterRef,
        sessionId: childId,
        atSeq: null,
        createdAt: deps.now(),
        execution: 'not-read',
        lastTurnEnd: null,
      }
      records.push(record)
      if (!persist({ requireExistingFile: initial.hadFile })) {
        const index = records.findIndex((entry) => entry.sideChatId === record.sideChatId)
        if (index >= 0) records.splice(index, 1)
        unrecordedForks.set(matterRef, record)
        return { state: 'refused', code: 'side-chat-store-unreadable' }
      }
      deps.onForked?.({ matterRef, parentSessionId: main.sessionId, childSessionId: childId, atSeq: null })
      return { state: 'created', item: project(record) }
    },

    async send(input) {
      if (!load().ok) return { state: 'refused', code: 'side-chat-store-unreadable' }
      const record = find(input.sideChatId)
      if (record === undefined) return { state: 'refused', code: 'side-chat-unknown' }
      // Pause is the matter's main-chat contract; a side chat refuses instead of quietly deferring.
      if (deps.isPaused(record.matterRef)) return { state: 'refused', code: 'side-chat-paused' }
      const text = input.text.trim()
      if (text === '' || text.length > MAX_TEXT) return { state: 'refused', code: 'side-chat-text-invalid' }
      const requestId = `side-${deps.nextId()}`
      const answer = asBridgeAnswer(await deps.callBridge('session/prompt', [{
        requestId,
        sessionId: record.sessionId,
        mode: 'queue',
        text,
      }]))
      if (!answer.ok) return { state: 'refused', code: answer.code }
      if (!(isRecord(answer.result) && answer.result.accepted === true)) {
        return { state: 'refused', code: 'bridge-answer-unrecognised' }
      }
      const list = echoes.get(record.sideChatId) ?? []
      list.push({ requestId, text, at: deps.now() })
      echoes.set(record.sideChatId, list)
      return { state: 'accepted', requestId }
    },

    async read(input) {
      if (!load().ok) return { state: 'refused', code: 'side-chat-store-unreadable' }
      const record = find(input.sideChatId)
      if (record === undefined) return { state: 'refused', code: 'side-chat-unknown' }
      const channel = await refreshFold(record)
      if ('code' in channel && !('state' in channel)) return { state: 'refused', code: channel.code }
      return { state: 'read', item: project(record), channel: channel as SessionChannelStatus }
    },

    async returnToMain(input) {
      if (!load().ok) return { state: 'refused', code: 'side-chat-store-unreadable' }
      const record = find(input.sideChatId)
      if (record === undefined) return { state: 'refused', code: 'side-chat-unknown' }
      const text = input.text.trim()
      if (text === '' || text.length > MAX_TEXT) return { state: 'refused', code: 'side-chat-text-invalid' }
      // The explicit act: the text enters the MAIN chat as a normal prompt through the one send
      // path. The side chat's own history is not touched, and nothing merges on its own (US-105).
      const sent = await deps.sendToMain(record.matterRef, text)
      // "Not confirmed" is its own answer. Reporting it as `refused` would invite a retry that
      // sends the same text twice.
      if (sent.state === 'unknown') return { state: 'unknown', code: sent.code ?? 'side-return-unconfirmed' }
      if (sent.state !== 'accepted' && sent.state !== 'deferred') return { state: 'refused', code: sent.code ?? 'side-return-failed' }
      return { state: 'accepted', mainRequestId: sent.requestId ?? `side-${record.sideChatId}` }
    },

    list(matterRef) {
      if (!load().ok) return { state: 'unavailable', code: 'side-chat-store-unreadable', items: [] }
      return {
        state: 'read',
        code: null,
        items: records.filter((record) => record.matterRef === matterRef).map(project),
      }
    },

    /** ADR-0389: ownership only. `load()` is lazy on first call, so this works before any list. */
    scopeOf(sideChatId) {
      if (!load().ok) return undefined
      const record = find(sideChatId)
      if (record === undefined || record.matterRef === '') return undefined
      return { matterRef: record.matterRef }
    },

    sessionIds() {
      if (!load().ok) return []
      return records.map((record) => record.sessionId)
    },
  }
}
