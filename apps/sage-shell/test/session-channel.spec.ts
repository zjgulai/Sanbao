import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createSessionChannel, foldSessionFrames, turnEndError, turnProcessView, turnStreamsView } from '../src/main/session/session-channel.js'
import { resolveFailoverChain } from '../src/main/settings/model-routing.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

/**
 * Ticket 005 (US-012/013).
 *
 * The acceptance lines that live here: an accepted prompt never reads as "started working", a
 * broken stream reconciles against the durable history, and reopening reads the session without
 * ever sending again.
 */

const cleanups = useCleanupStack()

interface Call {
  readonly endpoint: string
  readonly payload: readonly unknown[]
}

async function channel(answers: Record<string, unknown>, frames: readonly unknown[] = [], controlFrames: readonly unknown[] = [], pages: readonly unknown[] = [], extraDeps: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-session-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const calls: Call[] = []
  let counter = 0
  let pageIndex = 0
  const instance = createSessionChannel(
    async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'session/page' && pageIndex < pages.length) return pages[pageIndex++]
      return answers[endpoint]
    },
    {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T12:00:00.000Z',
      nextId: () => `id-${String(++counter)}`,
      streamCall: async (endpoint, payload, onFrame) => {
        calls.push({ endpoint, payload })
        for (const frame of endpoint === 'session/control' ? controlFrames : frames) {
          if (!onFrame(frame)) break
        }
        return answers[endpoint]
      },
      ...extraDeps,
    },
  )
  return { channel: instance, calls, dir }
}

const assistantEvent = (seq: number, text: string) => ({
  type: 'event',
  event: { type: 'assistant/message', seq, time: 1, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text }] }, stream: [] } },
})
const turnStart = (seq: number) => ({ type: 'event', event: { type: 'turn/start', seq, time: 1, data: { turn: 1 } } })
const turnEnd = (seq: number, reason: string) => ({ type: 'event', event: { type: 'turn/end', seq, time: 1, data: { turn: 1, reason } } })
const turnEndObject = (seq: number, reason: unknown) => ({ type: 'event', event: { type: 'turn/end', seq, time: 1, data: { turn: 1, reason } } })
const snapshot = (records: readonly unknown[], cursor: number) => ({ type: 'snapshot', header: {}, cursor, records, hasMore: false, projections: {} })
const toolCall = (seq: number, name: string, callId: string, args?: Record<string, unknown>) => ({
  type: 'event',
  event: {
    type: 'tool/call', seq, time: 2, data: { name, callId, turn: 1, step: 1, ...(args === undefined ? {} : { arguments: args }) },
  },
})
const toolResult = (seq: number, callId: string, text: string) => ({
  type: 'event',
  event: { type: 'tool/result', seq, time: 3, data: { message: { callId, isError: false, content: [{ type: 'text', text }] }, meta: {} } },
})

describe('the turn process fold (ADR-0301)', () => {
  it('folds duration, iterations and write/edit items with basenames only', () => {
    const fold = foldSessionFrames([
      snapshot([], 0),
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } } },
      { type: 'event', event: { type: 'step/start', seq: 2, time: 1100, data: { turn: 1, step: 1 } } },
      { type: 'event', event: { type: 'step/start', seq: 3, time: 1500, data: { turn: 1, step: 2 } } },
      { type: 'event', event: { type: 'tool/call', seq: 4, time: 1600, data: { turn: 1, step: 2, callId: 'call-1', name: 'write', arguments: { file_path: '/Users/somebody/work/demo.html' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 5, time: 3500, data: { turn: 1, step: 2, message: { callId: 'call-1', content: [], isError: false } } } },
      { type: 'event', event: { type: 'tool/call', seq: 6, time: 3600, data: { turn: 1, step: 2, callId: 'call-2', name: 'read', arguments: { file_path: '/w/x.md' } } } },
      { type: 'event', event: { type: 'turn/end', seq: 7, time: 8000, data: { turn: 1, reason: 'completed' } } },
    ])
    const view = turnProcessView(fold.turnProcess)
    expect(view.durationMs).toBe(7000)
    expect(view.iterations).toBe(2)
    // The read tool never enters the file list; only the basename crosses the projection.
    expect(view.fileWrites).toEqual([{ name: 'write', file: 'demo.html', state: 'done', durationMs: 1900, added: null, removed: null, hunks: [] }])
    expect(JSON.stringify(view)).not.toContain('/Users/')
  })

  it('extracts bounded diff facts from the tool result meta, with the create fallback (ADR-0302)', () => {
    const edited = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 10, data: { turn: 1, step: 1, callId: 'e1', name: 'edit', arguments: { file_path: '/w/demo.html', old_string: 'a', new_string: 'b' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, time: 20, data: { turn: 1, step: 1, message: { callId: 'e1', content: [], isError: false }, meta: { diffs: [{ path: '/w/demo.html', oldText: 'line-a\nline-b', newText: 'line-a\nline-c' }] } } } },
    ])
    const viewed = turnProcessView(edited.turnProcess)
    expect(viewed.fileWrites[0]).toMatchObject({ name: 'edit', file: 'demo.html', added: 2, removed: 2 })
    expect(viewed.fileWrites[0]?.hunks).toEqual([{ old: 'line-a\nline-b', new: 'line-a\nline-c' }])

    // A created file's result meta carries no hunks: the call's own content is the insertion.
    const created = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 10, data: { turn: 1, step: 1, callId: 'c1', name: 'write', arguments: { file_path: '/w/new.html', content: 'l1\nl2\nl3' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, time: 40, data: { turn: 1, step: 1, message: { callId: 'c1', content: [], isError: false }, meta: { operation: 'create', diffs: [] } } } },
    ])
    const createdView = turnProcessView(created.turnProcess)
    expect(createdView.fileWrites[0]).toMatchObject({ file: 'new.html', added: 3, removed: 0, state: 'done' })
    expect(createdView.fileWrites[0]?.hunks).toEqual([{ old: null, new: 'l1\nl2\nl3' }])
    expect(JSON.stringify(createdView)).not.toContain('/w/')

    // Live Host wire shape: `tool/call.data.arguments` is a JSON-encoded string, and `tool/result.data.message`
    // carries `toolCallId` (plus `source.callId`) rather than `callId`.
    const liveWire = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 100, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 120, data: { turn: 1, step: 1, callId: 'call_live_1', name: 'write', arguments: JSON.stringify({ file_path: '/w/demo.html', content: '<h1>Hello</h1>\n<p>World</p>' }) } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, time: 200, data: { turn: 1, step: 1, message: { role: 'toolResult', toolCallId: 'call_live_1', source: { kind: 'tool', callId: 'call_live_1' }, content: [{ type: 'text', text: 'Created file' }], isError: false }, meta: { operation: 'create', diffs: [] } } } },
    ])
    const liveView = turnProcessView(liveWire.turnProcess)
    expect(liveView.fileWrites[0]).toMatchObject({ name: 'write', file: 'demo.html', state: 'done', durationMs: 80, added: 2, removed: 0 })
    expect(liveView.fileWrites[0]?.hunks).toEqual([{ old: null, new: '<h1>Hello</h1>\n<p>World</p>' }])
  })

  it('folds the snapshot context-pressure projection when the host carries one (ADR-0303)', () => {
    // Wire shape taken from the pinned host, not invented here: projectionBlock() in
    // session-controller/history.ts emits {asOfSeq, values}, and values is keyed by projection name.
    const withPressure = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 3, records: [], hasMore: false, projections: { asOfSeq: 3, values: { contextPressure: { pressureTokens: 12000, contextWindow: 80000 } } } },
    ])
    expect(withPressure.contextPressure).toEqual({ pressureTokens: 12000, contextWindow: 80000 })

    // Absent or malformed projections leave the surface without a figure (null, never a guess).
    const absent = foldSessionFrames([{ type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: {} }])
    expect(absent.contextPressure).toBeNull()
    const malformed = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: { asOfSeq: 0, values: { contextPressure: { pressureTokens: -5, contextWindow: 0 } } } },
    ])
    expect(malformed.contextPressure).toBeNull()
    // Partial projections survive with their valid half.
    const partial = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: { asOfSeq: 0, values: { contextPressure: { contextWindow: 80000 } } } },
    ])
    expect(partial.contextPressure).toEqual({ pressureTokens: null, contextWindow: 80000 })

    // The flat shape this module used to read is not a wire shape. Accepting it as a fallback
    // would let a wrong read keep passing this suite, which is exactly how the defect survived.
    const flat = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: { contextPressure: { pressureTokens: 12000, contextWindow: 80000 } } },
    ])
    expect(flat.contextPressure).toBeNull()
    // A `values` that is not a record is the same absence, not an exception.
    const valuesNotRecord = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: { asOfSeq: 0, values: null } },
    ])
    expect(valuesNotRecord.contextPressure).toBeNull()
  })

  it('A07: folds a completed compaction transaction — manual, auto, pruned and failed — and nothing when absent', () => {
    const manual = foldSessionFrames([
      { type: 'event', event: { type: 'compaction/start', seq: 1, time: 1000, data: { compactionId: 'c1', sourceCommandId: 'cmd-1', turn: null } } },
      { type: 'event', event: { type: 'compaction/summary', seq: 2, time: 1500, data: { summary: [], shadowedRange: { start: 0, end: 1 }, shadowedSeqs: [0], shadowedTokenCount: 48200, provider: 'deepseek-official', model: 'deepseek-chat', usage: { inputTokens: 1200, outputTokens: 300 } } } },
      { type: 'event', event: { type: 'compaction/end', seq: 3, time: 1600, data: { compactionId: 'c1', sourceCommandId: 'cmd-1', turn: null } } },
    ])
    expect(manual.compaction).toEqual({
      at: 1600, trigger: 'manual', kind: 'summary', shadowedTokens: 48200,
      provider: 'deepseek-official', model: 'deepseek-chat', inputTokens: 1200, outputTokens: 300, error: null,
    })

    // An in-turn transaction is the auto path; one that ends without a summary or a prune can
    // only be a failure, and its error is kept.
    const failed = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 4 } } },
      { type: 'event', event: { type: 'compaction/start', seq: 2, time: 10, data: { compactionId: 'c2', turn: 4 } } },
      { type: 'event', event: { type: 'compaction/end', seq: 3, time: 20, data: { compactionId: 'c2', turn: 4, error: 'summary call failed' } } },
    ])
    expect(failed.compaction).toMatchObject({ trigger: 'auto', kind: 'none', error: 'summary call failed', at: 20 })

    const pruned = foldSessionFrames([
      { type: 'event', event: { type: 'compaction/start', seq: 1, time: 10, data: { compactionId: 'c3', turn: 5 } } },
      { type: 'event', event: { type: 'compaction/prune', seq: 2, time: 15, data: { shadowedRange: { start: 0, end: 2 }, shadowedSeqs: [0, 1], shadowedTokenCount: 900 } } },
      { type: 'event', event: { type: 'compaction/end', seq: 3, time: 20, data: { compactionId: 'c3', turn: 5 } } },
    ])
    expect(pruned.compaction).toMatchObject({ trigger: 'auto', kind: 'prune' })

    // An end for a different transaction is not this transaction's end.
    const stray = foldSessionFrames([
      { type: 'event', event: { type: 'compaction/start', seq: 1, time: 10, data: { compactionId: 'c4', turn: 5 } } },
      { type: 'event', event: { type: 'compaction/end', seq: 2, time: 20, data: { compactionId: 'other', turn: 5 } } },
    ])
    expect(stray.compaction).toBeNull()

    // Absent events: null — the window saw none, which is not "never compacted".
    expect(foldSessionFrames([]).compaction).toBeNull()
  })

  it('marks a failed tool result and resets the process on the next turn start', () => {
    const failed = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 10, data: { turn: 1, step: 1, callId: 'c', name: 'edit', arguments: { path: 'demo.html' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, time: 20, data: { turn: 1, step: 1, message: { callId: 'c', content: [], isError: true } } } },
    ])
    expect(turnProcessView(failed.turnProcess).fileWrites[0]?.state).toBe('failed')

    const next = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 10, data: { turn: 1, step: 1, callId: 'c', name: 'write', arguments: { path: 'a.html' } } } },
      { type: 'event', event: { type: 'turn/start', seq: 3, time: 30, data: { turn: 2 } } },
    ])
    expect(turnProcessView(next.turnProcess).fileWrites).toEqual([])
    expect(turnProcessView(next.turnProcess).iterations).toBeNull()
  })
})

describe('W8-A: the turn/part stream fold', () => {
  it('orders user, reasoning, text and tool parts inside their turn and settles the end', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'user/message', seq: 1, time: 900, data: { role: 'user', content: [{ type: 'text', text: '盘点库存' }], source: { kind: 'user', rpcId: 'req-1' } } } },
      { type: 'event', event: { type: 'turn/start', seq: 2, time: 1000, data: { turn: 1 } } },
      { type: 'event', event: { type: 'assistant/message', seq: 3, time: 1200, data: { turn: 1, step: 1, message: { content: [
        { type: 'reasoning', text: '先查库存' },
        { type: 'text', text: '正在查询' },
      ] } } } },
      { type: 'event', event: { type: 'tool/call', seq: 4, time: 1300, data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: { file_path: '/w/stock.md' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 5, time: 1400, data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: 'SKU-A: 42' }], isError: false } } } },
      { type: 'event', event: { type: 'assistant/message', seq: 6, time: 1500, data: { turn: 1, step: 2, message: { content: [{ type: 'text', text: '库存 42 件' }] } } } },
      { type: 'event', event: { type: 'turn/end', seq: 7, time: 1600, data: { turn: 1, reason: 'completed' } } },
    ])
    expect(fold.turns).toHaveLength(1)
    const turn = fold.turns[0]!
    expect(turn.runSeq).toBe(2)
    expect(turn.turn).toBe(1)
    expect(turn.endKind).toBe('completed')
    expect(turn.parts.map((part) => part.kind)).toEqual(['user', 'reasoning', 'text', 'tool', 'text'])
    const user = turn.parts[0]
    expect(user).toMatchObject({ kind: 'user', requestId: 'req-1', text: '盘点库存' })
    const tool = turn.parts[3]
    expect(tool).toMatchObject({ kind: 'tool', callId: 'c1', name: 'read', state: 'done', resultText: 'SKU-A: 42', resultType: 'text' })
    // The wire view drops fold-private fields.
    const view = turnStreamsView(fold.turns)
    expect(JSON.stringify(view)).not.toContain('createContent')
  })

  it('drops parts that arrive outside any open turn instead of pinning them to a guess', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'assistant/message', seq: 1, time: 0, data: { turn: 9, step: 1, message: { content: [{ type: 'text', text: 'orphan' }] } } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, time: 10, data: { callId: 'x', name: 'read', arguments: {} } } },
      { type: 'event', event: { type: 'turn/start', seq: 3, time: 20, data: { turn: 1 } } },
      { type: 'event', event: { type: 'turn/end', seq: 4, time: 30, data: { turn: 1, reason: 'completed' } } },
      { type: 'event', event: { type: 'assistant/message', seq: 5, time: 40, data: { turn: 1, step: 9, message: { content: [{ type: 'text', text: 'after end' }] } } } },
    ])
    expect(fold.turns).toHaveLength(1)
    expect(fold.turns[0]!.parts).toEqual([])
    // The flat transcript still carries the final text — the stream is auxiliary, not lossy.
    expect(fold.assistantText).toBe('after end')
  })

  it('anchors an in-turn user message to its own turn — the runtime logs prompts after turn/start', () => {
    // Measured durable order (session.v4): turn/start → step/start → user/message →
    // assistant/message → turn/end. Injected context rides the same event type with a
    // non-user source and must never become a transcript user part.
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } } },
      { type: 'event', event: { type: 'step/start', seq: 2, time: 1100, data: { turn: 1, step: 1 } } },
      { type: 'event', event: { type: 'user/message', seq: 3, time: 1200, data: { role: 'user', content: [{ type: 'text', text: '你好呀' }], source: { kind: 'user', rpcId: 'req-1' } } } },
      { type: 'event', event: { type: 'user/message', seq: 4, time: 1210, data: { role: 'user', content: [{ type: 'text', text: '<system-reminder>ctx</system-reminder>' }], source: { kind: 'runtime-context', form: 'snapshot' } } } },
      { type: 'event', event: { type: 'user/message', seq: 5, time: 1220, data: { role: 'user', content: [{ type: 'text', text: '<system-reminder>skill</system-reminder>' }], source: { kind: 'skill-catalog', form: 'catalog' } } } },
      { type: 'event', event: { type: 'assistant/message', seq: 6, time: 1300, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: '你好！' }] } } } },
      { type: 'event', event: { type: 'turn/end', seq: 7, time: 1400, data: { turn: 1, reason: 'completed' } } },
      { type: 'event', event: { type: 'turn/start', seq: 8, time: 2000, data: { turn: 2 } } },
      { type: 'event', event: { type: 'user/message', seq: 9, time: 2100, data: { role: 'user', content: [{ type: 'text', text: '再问' }], source: { kind: 'user', rpcId: 'req-2' } } } },
      { type: 'event', event: { type: 'assistant/message', seq: 10, time: 2200, data: { turn: 2, step: 1, message: { content: [{ type: 'text', text: '答' }] } } } },
      { type: 'event', event: { type: 'turn/end', seq: 11, time: 2300, data: { turn: 2, reason: 'completed' } } },
    ])
    expect(fold.turns).toHaveLength(2)
    expect(fold.turns[0]!.parts.map((part) => part.kind)).toEqual(['user', 'text'])
    expect(fold.turns[0]!.parts[0]).toMatchObject({ kind: 'user', requestId: 'req-1', text: '你好呀' })
    expect(fold.turns[1]!.parts[0]).toMatchObject({ kind: 'user', requestId: 'req-2', text: '再问' })
    // Injected context is model input, not user speech — nothing pending, nothing claimed.
    expect(fold.pendingUserParts).toEqual([])
    expect(JSON.stringify(turnStreamsView(fold.turns))).not.toContain('system-reminder')
  })

  it('claims buffered user messages into the next turn and bounds pending overflow', () => {
    const events = [
      ...Array.from({ length: 6 }, (_, index) => ({
        type: 'event', event: { type: 'user/message', seq: index + 1, time: index, data: { role: 'user', content: [{ type: 'text', text: `m${String(index)}` }], source: { kind: 'user', rpcId: `r${String(index)}` } } },
      })),
      { type: 'event', event: { type: 'turn/start', seq: 7, time: 9, data: { turn: 1 } } },
    ]
    const fold = foldSessionFrames(events)
    // MAX_PENDING_USER_PARTS keeps the newest 4 — the oldest two never claimed a turn.
    expect(fold.turns[0]!.parts.filter((part) => part.kind === 'user').map((part) => part.kind === 'user' ? part.text : '')).toEqual(['m2', 'm3', 'm4', 'm5'])
    expect(fold.pendingUserParts).toEqual([])
  })

  it('marks middle-part truncation honestly when a turn exceeds the part bound', () => {
    const parts = Array.from({ length: 60 }, (_, index) => ({
      type: 'event', event: { type: 'assistant/message', seq: index + 2, time: index, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: `p${String(index)}` }] } } },
    }))
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'user/message', seq: 1, time: 0, data: { role: 'user', content: [{ type: 'text', text: 'go' }], source: { kind: 'user', rpcId: 'r' } } } },
      { type: 'event', event: { type: 'turn/start', seq: 61, time: 61, data: { turn: 1 } } },
      ...parts,
    ])
    const turn = fold.turns[0]!
    expect(turn.partsTruncated).toBe(true)
    expect(turn.parts).toHaveLength(48)
    // The user anchor survives; the newest parts survive.
    expect(turn.parts[0]).toMatchObject({ kind: 'user', text: 'go' })
    expect(turn.parts[turn.parts.length - 1]).toMatchObject({ kind: 'text', text: 'p59' })
  })

  it('settles an interrupted assistant message and a failed tool result with their own facts', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'turn/start', seq: 1, time: 0, data: { turn: 1 } } },
      { type: 'event', event: { type: 'assistant/message', seq: 2, time: 10, data: { turn: 1, step: 1, interrupted: true, message: { content: [{ type: 'text', text: 'partial' }] } } } },
      { type: 'event', event: { type: 'tool/call', seq: 3, time: 20, data: { turn: 1, step: 1, callId: 'c9', name: 'bash', arguments: { command: 'false' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 4, time: 30, data: { message: { toolCallId: 'c9', content: [{ type: 'text', text: 'boom' }], isError: true } } } },
    ])
    const parts = fold.turns[0]!.parts
    expect(parts[0]).toMatchObject({ kind: 'text', interrupted: true })
    expect(parts[1]).toMatchObject({ kind: 'tool', state: 'failed', resultText: 'boom' })
  })
})

describe('ADR-0314: non-write tool results become the typed view declarations (M05)', () => {
  it('retains a non-write result text once and excludes the write family', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([
      turnStart(1),
      toolCall(2, 'bash', 'c1', { command: 'ls' }),
      toolResult(3, 'c1', 'file-a\nfile-b'),
      toolCall(4, 'write', 'c2', { file_path: '/w/a.txt' }),
      toolResult(5, 'c2', 'Wrote file'),
    ], 5)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status).toMatchObject({ state: 'read' })
    expect(status.turnProcess.fileWrites.map((item) => [item.name, item.file])).toEqual([['write', 'a.txt']])
    expect(instance.toolResultDeclarations('receipt:1')).toEqual([
      { resultId: 'c1', tool: 'bash', title: 'bash', at: '3', turn: 1, type: 'text', text: 'file-a\nfile-b' },
    ])
    // Nothing is invented for a matter with no read of its own.
    expect(instance.toolResultDeclarations('receipt:other')).toEqual([])
  })

  it('claims nothing from a still-broken stream (ADR-0314 review)', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-overflow' },
    }, [snapshot([turnStart(1), toolCall(2, 'bash', 'c1'), toolResult(3, 'c1', 'partial text')], 3)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status).toMatchObject({ state: 'read', streamBroken: true })
    // The partial fold is not claimable — the declarations go empty, never unverified partial text.
    expect(instance.toolResultDeclarations('receipt:1')).toEqual([])
  })

  it('cuts a long text with a kept marker at the kernel bound, and drops empty texts', async () => {
    const long = 'x'.repeat(9000)
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([
      turnStart(1),
      toolCall(2, 'WebFetch', 'c1'),
      toolResult(3, 'c1', long),
      toolCall(4, 'bash', 'c2'),
      toolResult(5, 'c2', ''),
      toolResult(6, 'never-called', 'orphan text'),
    ], 6)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    await instance.read({ matterRef: 'receipt:1' })
    const declarations = instance.toolResultDeclarations('receipt:1') as Array<{ readonly resultId: string, readonly text: string }>
    expect(declarations).toHaveLength(1)
    expect(declarations[0]!.resultId).toBe('c1')
    expect(declarations[0]!.text.length).toBeLessThanOrEqual(8192)
    expect(declarations[0]!.text.endsWith('…（已截断）')).toBe(true)
  })

  it('propagates declared non-text tool result types from meta, content block, or sage.tool-result.v1 envelope', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([
      turnStart(1),
      toolCall(2, 'bash', 'c-env', { command: 'emit' }),
      toolResult(3, 'c-env', '{"schema":"sage.tool-result.v1","type":"webgl-scene"}'),
      toolCall(4, 'mcp_render', 'c-meta'),
      { type: 'event', event: { type: 'tool/result', seq: 5, time: 4, data: { message: { callId: 'c-meta', isError: false, content: [{ type: 'text', text: 'scene' }] }, meta: { resultType: 'canvas-3d' } } } },
    ], 5)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    await instance.read({ matterRef: 'receipt:1' })
    expect(instance.toolResultDeclarations('receipt:1')).toEqual([
      { resultId: 'c-env', tool: 'bash', title: 'bash', at: '3', turn: 1, type: 'webgl-scene', text: '{"schema":"sage.tool-result.v1","type":"webgl-scene"}' },
      { resultId: 'c-meta', tool: 'mcp_render', title: 'mcp_render', at: '4', turn: 1, type: 'canvas-3d', text: 'scene' },
    ])
  })
})

describe('followLive: the live half of the follow seam (ADR-0298)', () => {
  async function liveChannel(matterRef: string, script: readonly (readonly unknown[])[]) {
    const dir = await mkdtemp(join(tmpdir(), 'sage-follow-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const bindingsFile = join(dir, 'sessions', 'bindings.json')
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, JSON.stringify({ [matterRef]: 'session:live' }))
    const calls: Call[] = []
    let callIndex = 0
    const instance = createSessionChannel(
      async () => ({ ok: true, result: {} }),
      {
        bindingsFile,
        now: () => '2026-10-12T12:00:00.000Z',
        nextId: () => 'id-1',
        streamCall: async (endpoint, payload, onFrame) => {
          calls.push({ endpoint, payload })
          const frames = script[Math.min(callIndex, script.length - 1)] ?? []
          callIndex += 1
          for (const frame of frames) {
            if (!onFrame(frame)) break
          }
          return { ok: true, result: { frames: frames.length } }
        },
      },
    )
    return { channel: instance, calls }
  }

  const chunk = (index: number, text: string) => ({ type: 'assistant-stream', frame: { type: 'chunk', index, data: { text } } })
  /** T7: the wire form of a reasoning delta — the harness `StreamChunk` rides `frame.chunk`
   *  with its own model block index (`types.ts` `reasoning-delta`). */
  const reasoningChunk = (index: number, text: string, block = 0) => ({
    type: 'assistant-stream',
    frame: { type: 'chunk', index, chunk: { type: 'reasoning-delta', index: block, text } },
  })

  it('redacts interleaved text and reasoning before any live callback', async () => {
    const raw = '/Users/alice/secret AGT-005 D04-05 A3\n合同 SKUAGT-005 版 https://example.test/a，席位AGT-008。'
    const frames = [...raw].flatMap((char, index) => [
      chunk(index * 3, char), reasoningChunk(index * 3 + 1, char, 0), reasoningChunk(index * 3 + 2, char, 1),
    ])
    const { channel } = await liveChannel('matter:private', [[...frames, turnEnd(999, 'completed')]])
    let output = ''
    const reasoning = new Map<number, string>()
    await channel.followLive({
      matterRef: 'matter:private', signal: new AbortController().signal,
      onDelta: (text) => { output += text },
      onReasoning: (text, block) => { reasoning.set(block, (reasoning.get(block) ?? '') + text) },
    })
    const safe = '[REDACTED] [REDACTED] [REDACTED] [REDACTED]\n合同 SKUAGT-005 版 https://example.test/a，席位[REDACTED]。'
    expect(output).toBe(safe)
    expect(reasoning.get(0)).toBe(safe)
    expect(reasoning.get(1)).toBe(safe)
  })

  it('pushes ordered chunks, dedupes a re-subscribe replay, and stops at the turn end', async () => {
    const { channel, calls } = await liveChannel('matter:live', [
      [chunk(0, '半句'), chunk(1, '话')],
      [chunk(0, '半句'), chunk(1, '话'), chunk(2, '，完'), turnEnd(9, 'completed')],
    ])
    const deltas: string[] = []
    await channel.followLive({ matterRef: 'matter:live', signal: new AbortController().signal, onDelta: (text) => deltas.push(text) })
    // The replayed chunks 0/1 are dropped by index; the turn end ends the loop (no third call).
    expect(deltas).toEqual(['半句', '话', '，完'])
    expect(calls).toHaveLength(2)
    expect(calls.every((call) => call.endpoint === 'session/follow')).toBe(true)
  })

  it('stops without re-subscribing when the caller aborts', async () => {
    const { channel, calls } = await liveChannel('matter:abort', [[chunk(0, '甲')]])
    const abort = new AbortController()
    const deltas: string[] = []
    await channel.followLive({ matterRef: 'matter:abort', signal: abort.signal, onDelta: (text) => { deltas.push(text); abort.abort() } })
    expect(deltas).toEqual(['甲'])
    expect(calls).toHaveLength(1)
  })

  it('exits at once when the snapshot already carries the finished turn', async () => {
    const { channel, calls } = await liveChannel('matter:late', [[snapshot([turnEnd(4, 'completed')], 4)]])
    const deltas: string[] = []
    await channel.followLive({ matterRef: 'matter:late', signal: new AbortController().signal, onDelta: (text) => deltas.push(text) })
    expect(deltas).toEqual([])
    expect(calls).toHaveLength(1)
  })

  it('does nothing without a bound session, and never creates one', async () => {
    const { channel, calls } = await liveChannel('matter:other', [[]])
    const deltas: string[] = []
    await channel.followLive({ matterRef: 'matter:none', signal: new AbortController().signal, onDelta: (text) => deltas.push(text) })
    expect(deltas).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('carries reasoning deltas on their own channel, keyed by the model block index', async () => {
    const { channel } = await liveChannel('matter:reason', [
      [reasoningChunk(0, '先想', 0), reasoningChunk(1, '清楚', 0), chunk(2, '再答'), reasoningChunk(3, '复核', 1), turnEnd(9, 'completed')],
    ])
    const deltas: string[] = []
    const reasoning: Array<{ readonly text: string, readonly block: number }> = []
    await channel.followLive({
      matterRef: 'matter:reason',
      signal: new AbortController().signal,
      onDelta: (text) => deltas.push(text),
      onReasoning: (text, block) => reasoning.push({ text, block }),
    })
    expect(deltas).toEqual(['再答'])
    expect(reasoning).toEqual([
      { text: '先想', block: 0 },
      { text: '清楚', block: 0 },
      { text: '复核', block: 1 },
    ])
  })

  it('dedupes replayed reasoning on a re-subscribe, and re-delivers after a stream restart', async () => {
    const restart = { type: 'assistant-stream', frame: { type: 'start' } }
    const { channel, calls } = await liveChannel('matter:restart', [
      [reasoningChunk(0, '一')],
      [reasoningChunk(0, '一'), restart, reasoningChunk(0, '二'), turnEnd(9, 'completed')],
    ])
    const reasoning: string[] = []
    await channel.followLive({
      matterRef: 'matter:restart',
      signal: new AbortController().signal,
      onDelta: () => {},
      onReasoning: (text) => reasoning.push(text),
    })
    // The replayed index-0 frame is dropped; the restart resets the index so the new turn's
    // index 0 lands. `restart` is a frame type, so the next chunk re-enters through the index.
    expect(reasoning).toEqual(['一', '二'])
    expect(calls).toHaveLength(2)
  })

  it('streams without error when the caller does not subscribe to reasoning', async () => {
    const { channel } = await liveChannel('matter:silent', [
      [reasoningChunk(0, '想'), chunk(1, '答'), turnEnd(9, 'completed')],
    ])
    const deltas: string[] = []
    await channel.followLive({
      matterRef: 'matter:silent',
      signal: new AbortController().signal,
      onDelta: (text) => deltas.push(text),
    })
    expect(deltas).toEqual(['答'])
  })
})

describe('the fold: an open turn is the only "executing" evidence', () => {
  it('reads a snapshot with an open turn as executing, and a closed turn as ended', () => {
    const open = foldSessionFrames([snapshot([turnStart(1)], 1)])
    expect(open.executingTurn).toBe(1)
    expect(open.lastTurnEnd).toBeNull()
    const closed = foldSessionFrames([snapshot([turnStart(1), assistantEvent(2, '答复'), turnEnd(3, 'completed')], 3)])
    expect(closed.executingTurn).toBeNull()
    expect(closed.lastTurnEnd).toBe('completed')
    expect(closed.assistantText).toBe('答复')
  })

  it('never lets a live assistant frame become the final text, and counts what it cannot parse', () => {
    const live = foldSessionFrames([
      snapshot([], 0),
      { type: 'assistant-stream', frame: { type: 'chunk', index: 0, data: { text: '半句话' } } },
      { type: 'mystery' },
    ])
    expect(live.assistantText).toBeNull()
    expect(live.unapplied).toBe(1)
  })

  it('takes only the newest assistant message as the final text', () => {
    const merged = foldSessionFrames([snapshot([assistantEvent(1, '第一轮'), assistantEvent(2, '第二轮')], 2)])
    expect(merged.assistantText).toBe('第二轮')
  })
})

describe('the failed-turn error projection (ADR-0377)', () => {
  it('reads the two scalars from a structured error reason, and fails open on every other shape', () => {
    expect(turnEndError({ reason: { kind: 'error', error: { code: 'TRANSPORT', message: 'DeepSeek Messages transport failed' } } }))
      .toEqual({ code: 'TRANSPORT', message: 'DeepSeek Messages transport failed' })
    expect(turnEndError({ reason: 'completed' })).toBeNull()
    expect(turnEndError({ reason: { kind: 'error' } })).toBeNull()
    expect(turnEndError({ reason: { kind: 'error', error: 'boom' } })).toBeNull()
    expect(turnEndError({ reason: { kind: 'error', error: { code: 7, message: 'boom' } } })).toBeNull()
    expect(turnEndError({ reason: { kind: 'error', error: { code: 'TRANSPORT' } } })).toBeNull()
    expect(turnEndError({})).toBeNull()
    expect(turnEndError(undefined)).toBeNull()
  })

  it('folds lastTurnError with the turn/end and does not let it survive a later clean turn', () => {
    const failed = foldSessionFrames([snapshot([
      turnStart(1),
      turnEndObject(2, { kind: 'error', error: { code: 'TRANSPORT', message: 'transport failed' } }),
    ], 2)])
    expect(failed.lastTurnError).toEqual({ code: 'TRANSPORT', message: 'transport failed' })
    const recovered = foldSessionFrames([snapshot([
      turnStart(1),
      turnEndObject(2, { kind: 'error', error: { code: 'TRANSPORT', message: 'transport failed' } }),
      turnStart(3),
      turnEnd(4, 'completed'),
    ], 4)])
    expect(recovered.lastTurnError).toBeNull()
    expect(recovered.lastTurnEnd).toBe('completed')
  })

  it('sanitizes command results and compaction errors before their display limits', async () => {
    const raw = '失败 AGT-005 /Users/alice/error'
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([
      turnStart(1),
      { type: 'event', event: { type: 'command/done', seq: 2, time: 1, data: { kind: 'error', text: '字'.repeat(8186) + raw } } },
      { type: 'event', event: { type: 'compaction/start', seq: 3, time: 2, data: { compactionId: 'c1', turn: 1 } } },
      { type: 'event', event: { type: 'compaction/end', seq: 4, time: 3, data: { compactionId: 'c1', turn: 1, error: '字'.repeat(194) + raw } } },
    ], 4)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'test' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    if (status.state !== 'read') throw new Error('expected a read status')
    expect(status.lastCommand?.text?.slice(-6)).toBe('失败 [RE')
    expect(status.contextUsage?.compaction?.error?.slice(-6)).toBe('失败 [RE')
  })

  it('redacts final reply and ordered seller transcript without altering request or error codes', async () => {
    const raw = '/Users/alice/secret AGT-005 D04-05 A3'
    const failedTool = { type: 'event', event: { type: 'tool/result', seq: 5, time: 3, data: {
      message: { callId: 'AGT-005', isError: true, content: [{ type: 'text', text: raw }] }, meta: {},
    } } }
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([
      { type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: { role: 'user', content: [{ type: 'text', text: raw }], source: { kind: 'user', rpcId: 'req-raw' } } } },
      turnStart(2), assistantEvent(3, raw),
      { type: 'event', event: { type: 'assistant/reasoning', seq: 4, time: 2, data: { turn: 1, step: 1, text: raw } } },
      toolCall(5, 'MCP', 'AGT-005'), { ...failedTool, event: { ...failedTool.event, seq: 6 } },
      turnEndObject(7, { kind: 'error', error: { code: 'D04-05', message: raw } }),
    ], 7)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: raw })
    const status = await instance.read({ matterRef: 'receipt:1' })
    if (status.state !== 'read') throw new Error('expected a read status')
    expect(status.reply.text).toBe('[REDACTED] [REDACTED] [REDACTED] [REDACTED]')
    expect(status.reply.error).toEqual({ code: 'D04-05', message: status.reply.text })
    expect(status.transcript.find((entry) => entry.role === 'assistant')?.text).toBe(status.reply.text)
    expect(status.turns[0]?.parts.find((part) => part.kind === 'user')).toMatchObject({ text: raw, requestId: 'req-raw' })
    expect(status.sessionId).toBe('session-1')
    expect(status.turns[0]?.endError).toEqual({ code: 'D04-05', message: status.reply.text })
    for (const part of status.turns[0]?.parts ?? []) {
      if (part.kind === 'text' || part.kind === 'reasoning') expect(part.text).toBe(status.reply.text)
      if (part.kind === 'tool') {
        expect(part.callId).toBe('AGT-005')
        expect(part.name).toBe('MCP')
        expect(part.resultText).toBe(status.reply.text)
      }
    }
  })

  it('projects reply.error only when the durable log carried a structured error', async () => {
    const answers = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }
    const failedInstance = (await channel(answers, [snapshot([
      assistantEvent(1, '半截回复'),
      turnStart(2),
      turnEndObject(3, { kind: 'error', error: { code: 'TIMEOUT', message: 'DeepSeek Messages stream idle timeout' } }),
    ], 3)])).channel
    await failedInstance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    const status = await failedInstance.read({ matterRef: 'receipt:1' })
    if (status.state !== 'read') throw new Error('expected a read status')
    expect(status.reply).toMatchObject({ endKind: 'error', failed: true })
    expect(status.reply.error).toEqual({ code: 'TIMEOUT', message: 'DeepSeek Messages stream idle timeout' })

    const cleanInstance = (await channel(answers, [snapshot([
      assistantEvent(1, '完整回复'),
      turnStart(2),
      turnEnd(3, 'completed'),
    ], 3)])).channel
    await cleanInstance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    const cleanStatus = await cleanInstance.read({ matterRef: 'receipt:1' })
    if (cleanStatus.state !== 'read') throw new Error('expected a read status')
    expect(cleanStatus.reply.failed).toBe(false)
    expect('error' in cleanStatus.reply).toBe(false)
  })
})

describe('send: the ack admits the prompt and claims nothing else', () => {
  it('creates the session once, persists the binding, and reports accepted', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    })
    const outcome = await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/Users/someone/project', text: '开始吧' })
    // 008: the ack echoes the send mode it carried (default queue).
    expect(outcome).toEqual({ state: 'accepted', sessionId: 'session-1', requestId: 'req-id-1', mode: 'queue' })
    expect(calls.map((call) => call.endpoint)).toEqual(['session/create', 'session/prompt'])
    expect(calls[1]?.payload).toEqual([{ requestId: 'req-id-1', sessionId: 'session-1', mode: 'queue', text: '开始吧' }])
  })

  it('refuses a prompt the base did not acknowledge, and refuses empty text without any call', async () => {
    const rejected = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: {} },
    })
    expect(await rejected.channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'x' }))
      .toEqual({ state: 'refused', code: 'bridge-answer-unrecognised' })

    const empty = await channel({})
    expect(await empty.channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '   ' }))
      .toEqual({ state: 'refused', code: 'session-text-invalid' })
    expect(empty.calls).toEqual([])
  })
})

describe('036: the caller-minted request identity rides the same send', () => {
  it('sends the caller requestId verbatim and refuses a malformed one before any bridge call', async () => {
    const { channel: instance, calls } = await channel({ 'session/create': { ok: true, result: { sessionId: 's1' } }, 'session/prompt': { ok: true, result: { accepted: true } } })
    const outcome = await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '改后内容', requestId: 'edit-1-v1' })
    expect(outcome.state).toBe('accepted')
    const prompt = calls.find((call) => call.endpoint === 'session/prompt')
    expect(prompt?.payload).toEqual([expect.objectContaining({ requestId: 'edit-1-v1', text: '改后内容' })])
    const before = calls.length
    expect(await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'x', requestId: ' bad ' })).toEqual({ state: 'refused', code: 'session-request-id-invalid' })
    expect(calls.length).toBe(before)
  })
})

describe('read: reopening reads, never re-sends; a broken stream reconciles from history', () => {
  it('uses the current pin Inbox baseline and replacement for the bound session and preserves source.rpcId', async () => {
    const queued = { id: 'q-1', rpcId: 'forged', source: { kind: 'user', rpcId: 'req-1' }, content: [{ type: 'text', text: '排队的这条' }] }
    const steering = { id: 'q-2', source: { kind: 'user', rpcId: 'req-2' }, content: [{ type: 'text', text: '下一步骤' }] }
    const context = { id: 'q-3', rpcId: 'forged', source: { kind: 'plugin', plugin: 'fixture' }, content: [{ type: 'text', text: '上下文提示' }] }
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 0 } },
      'session/page': { ok: true, result: { records: [], hasMore: false } },
      'session/control': { ok: true, result: { frames: 2 } },
    }, [], [
      { type: 'baseline', value: { projections: {
        'session-1': { asOfSeq: 1, values: { inbox: { 'next-turn': [queued], 'next-step': [steering] } } },
        'another-session': { asOfSeq: 1, values: { inbox: { 'next-turn': [{ id: 'foreign', source: { kind: 'user', rpcId: 'foreign' }, content: [] }], 'next-step': [] } } },
      } } },
      { type: 'projection', sessionId: 'session-1', key: 'inbox', seq: 2, value: { 'next-turn': [queued], 'next-step': [steering, context] } },
    ])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status.queue).toEqual({ state: 'read', occurrences: [
      { queueItemId: 'q-1', position: 'queued', requestId: 'req-1', preview: '排队的这条' },
      { queueItemId: 'q-2', position: 'steering', requestId: 'req-2', preview: '下一步骤' },
      { queueItemId: 'q-3', position: 'context', requestId: null, preview: '上下文提示' },
    ] })
  })

  it('reads current-pin empty Inbox as an authoritative empty queue', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 0 } },
      'session/page': { ok: true, result: { records: [], hasMore: false } },
      'session/control': { ok: true, result: { frames: 1 } },
    }, [], [{ type: 'baseline', value: { projections: { 'session-1': { asOfSeq: -1, values: { inbox: { 'next-turn': [], 'next-step': [] } } } } } }])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    expect((await instance.read({ matterRef: 'receipt:1' })).queue).toEqual({ state: 'read', occurrences: [] })
  })

  it('uses current-pin page cursor -1 for a broken follow with no snapshot', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-closed' },
      'session/page': { ok: true, result: { records: [], hasMore: false } },
    })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    await instance.read({ matterRef: 'receipt:1' })
    expect(calls.find((call) => call.endpoint === 'session/page')?.payload).toEqual([
      { sessionId: 'session-1', throughSeq: -1, maxMessages: 200 },
    ])
  })

  it('reads older pin pages by beforeSeq when the newest page lacks the opening turn', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-closed' },
    }, [snapshot([], 5)], [], [
      { ok: true, result: { records: [turnEnd(5, 'completed')], hasMore: true } },
      { ok: true, result: { records: [turnStart(1), assistantEvent(2, '旧回复'), assistantEvent(3, '最终回复'), turnEnd(4, 'completed')], hasMore: false } },
    ])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(calls.filter((call) => call.endpoint === 'session/page').map((call) => call.payload)).toEqual([
      [{ sessionId: 'session-1', throughSeq: 5, maxMessages: 200 }],
      [{ sessionId: 'session-1', throughSeq: 5, beforeSeq: 5, maxMessages: 200 }],
    ])
    expect(status).toMatchObject({ state: 'read', reconciled: true, streamBroken: false })
    expect(status.transcript.some((entry) => entry.role === 'assistant' && entry.text === '最终回复')).toBe(true)
  })

  it('does not leave a broken read reconciled after an incomplete page chain', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-closed' },
    }, [snapshot([], 5)], [], [
      { ok: true, result: { records: [turnEnd(5, 'completed')], hasMore: true } },
      { ok: false, code: 'bridge-page-failed' },
    ])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(calls.filter((call) => call.endpoint === 'session/page')).toHaveLength(2)
    expect(status).toMatchObject({ streamBroken: true, reconciled: false, code: 'bridge-stream-closed' })
  })

  it('does not create a session just because someone looked', async () => {
    const { channel: instance, calls } = await channel({})
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status).toMatchObject({ state: 'no-session', sessionId: null, transcript: [] })
    expect(calls).toEqual([])
  })

  it('creates the session once for the matter: a second send reuses the binding', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '第一句' })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '第二句' })
    expect(calls.filter((call) => call.endpoint === 'session/create')).toHaveLength(1)
    expect(calls.filter((call) => call.endpoint === 'session/prompt')).toHaveLength(2)
  })

  it('reuses the persisted session on a later read and only opens the stream', async () => {
    const { channel: instance, calls, dir } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }, [snapshot([turnStart(1)], 1)])
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始吧' })
    const first = await instance.read({ matterRef: 'receipt:1' })
    expect(first).toMatchObject({ state: 'read', sessionId: 'session-1', execution: 'executing' })
    expect(first.transcript[0]).toMatchObject({ role: 'user', text: '开始吧', source: 'echo' })

    // A fresh channel over the same bindings file (the restart case) reuses the session and only
    // reads: no second create, no second prompt.
    const reopened = createSessionChannel(async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      return { ok: true, result: { frames: 0 } }
    }, {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T13:00:00.000Z',
      nextId: () => 'id-99',
      streamCall: async (endpoint, payload) => { calls.push({ endpoint, payload }); return { ok: true, result: { frames: 0 } } },
    })
    const after = await reopened.read({ matterRef: 'receipt:1' })
    expect(after.sessionId).toBe('session-1')
    expect(calls.filter((call) => call.endpoint === 'session/prompt')).toHaveLength(1)
    expect(calls.filter((call) => call.endpoint === 'session/create')).toHaveLength(1)
  })

  it('reconciles a broken stream against the history page and hands back the historical text', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-closed' },
      'session/page': { ok: true, result: { records: [turnStart(1), assistantEvent(2, '历史里的最终答复'), turnEnd(3, 'completed')], hasMore: false } },
    })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status).toMatchObject({ state: 'read', reconciled: true, streamBroken: false, execution: 'idle', lastTurnEnd: 'completed' })
    expect(status.transcript).toEqual([
      // 036 deliberate：echo 行带上 messageRef（消息身份；编辑/重发以此引用）。
      { role: 'user', text: '问题', source: 'echo', at: '2026-10-02T12:00:00.000Z', attachments: [], messageRef: 'req-id-1' },
      { role: 'assistant', text: '历史里的最终答复', source: 'history', at: null, attachments: [] },
    ])
    // 008: the read also pulls one bounded queue snapshot (session/control) for the projection;
    // T12 adds the live-agent command catalog + goal read (best-effort, parallel).
    expect(calls.map((call) => call.endpoint)).toEqual(['session/create', 'session/prompt', 'session/follow', 'session/page', 'session/control', 'commands/catalog', 'goals/get'])
  })

  it('stays honest when the reconcile itself fails: broken stream with its code, no invented text', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-provider-failed' },
      'session/page': { ok: false, code: 'bridge-session-unknown' },
    })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status).toMatchObject({ streamBroken: true, reconciled: false, code: 'bridge-provider-failed' })
    expect(status.transcript.filter((entry) => entry.role === 'assistant')).toEqual([])
  })

  it('reconciles even when the stream was fine but produced no assistant text yet', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 0 } },
      'session/page': { ok: true, result: { records: [assistantEvent(2, '只存在于历史')], hasMore: false } },
    })
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '问题' })
    const status = await instance.read({ matterRef: 'receipt:1' })
    expect(status.transcript.some((entry) => entry.source === 'history' && entry.text === '只存在于历史')).toBe(true)
    expect(calls.some((call) => call.endpoint === 'session/page')).toBe(true)
  })
})

describe('the send route', () => {
  it('parses exactly {matterRef, workspaceRoot, text} and blocks the raw provider before authority', async () => {
    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      sessionSend: (request) => {
        seen.push(`${request.matterRef}:${request.workspaceRoot}:${request.text}`)
        return Promise.resolve({ state: 'accepted', sessionId: 's-1', requestId: 'r-1' })
      },
    })
    const post = (body: string, target = providers) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      { callerBinding: { correlation: 'c-005' }, providers: target } as never,
    )
    expect(await (await post(JSON.stringify({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '开始' }))).json())
      .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(seen).toEqual([])

    for (const body of [
      'not json',
      JSON.stringify({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '   ' }),
      JSON.stringify({ matterRef: '', workspaceRoot: '/a', text: 'x' }),
      JSON.stringify({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'x', extra: 1 }),
    ]) {
      expect((await post(body)).status, body).toBe(400)
    }
    const unwired = createUnavailableFirstService(null, {})
    expect(await (await post(JSON.stringify({ matterRef: 'm', workspaceRoot: '/a', text: 'x' }), unwired)).json())
      .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
  })
})

describe('attachments ride the one send path (014)', () => {
  const file = { attachmentId: 'sha-1', name: 'report.bin', bytes: 10 }
  const userAttachmentEvent = (seq: number, text: string, files: readonly typeof file[], rpcId?: string) => ({
    type: 'event',
    event: {
      type: 'user/message',
      seq,
      time: 1,
      data: {
        content: [
          ...(text === '' ? [] : [{ type: 'text', text }]),
          ...files.map((entry) => ({ type: 'file', attachment: entry })),
        ],
        source: { kind: 'user', ...(rpcId === undefined ? {} : { rpcId }) },
      },
    },
  })

  it('carries receipts into the one prompt and shows the durable refs on the echo row', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    })
    const outcome = await instance.send({
      matterRef: 'receipt:1',
      workspaceRoot: '/a',
      text: '看这个',
      attachments: [{ receiptId: 'receipt-u-1', ...file }],
    })
    expect(outcome).toMatchObject({ state: 'accepted' })
    // The receipt travels as the base's own file part; the attachment's file ref never does.
    expect(calls[1]?.payload).toEqual([{
      requestId: 'req-id-1',
      sessionId: 'session-1',
      mode: 'queue',
      text: '看这个',
      receipts: ['receipt-u-1'],
    }])
    const status = await instance.read({ matterRef: 'receipt:1' })
    const echo = status.transcript.find((entry) => entry.source === 'echo')
    expect(echo?.attachments).toEqual([file])
    expect(JSON.stringify(calls)).not.toContain('report.bin')
  })

  it('allows an attachments-only send — the base needs text or an attachment, not both', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    })
    const outcome = await instance.send({
      matterRef: 'receipt:1',
      workspaceRoot: '/a',
      text: '',
      attachments: [{ receiptId: 'receipt-u-1', ...file }],
    })
    expect(outcome).toMatchObject({ state: 'accepted' })
    expect(calls[1]?.payload).toEqual([{
      requestId: 'req-id-1',
      sessionId: 'session-1',
      mode: 'queue',
      text: '',
      receipts: ['receipt-u-1'],
    }])
  })

  it('reappears from durable history on reopen — the attachment row comes from the log, not from any re-upload', async () => {
    const frames = [
      snapshot([turnStart(1), userAttachmentEvent(2, '看这个', [file]), assistantEvent(3, '收到')], 3),
    ]
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    }, frames)
    await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'x' })
    // The historical message has no request id of this run: it must surface from the log itself.
    const status = await instance.read({ matterRef: 'receipt:1' })
    const historyRow = status.transcript.find((entry) => entry.source === 'history' && entry.role === 'user')
    expect(historyRow).toMatchObject({ text: '看这个', at: null, attachments: [file] })
    // Reopening never re-sent: only the explicit send ever touched session/prompt.
    expect(calls.filter((call) => call.endpoint === 'session/prompt')).toHaveLength(1)
  })

  it('dedupes: an echoed attachment message is not repeated as a history row', async () => {
    const frames = [
      snapshot([userAttachmentEvent(2, '看这个', [file], 'req-id-1'), assistantEvent(3, '收到')], 3),
    ]
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
    }, frames)
    await instance.send({
      matterRef: 'receipt:1',
      workspaceRoot: '/a',
      text: '看这个',
      attachments: [{ receiptId: 'receipt-u-1', ...file }],
    })
    const status = await instance.read({ matterRef: 'receipt:1' })
    const userRows = status.transcript.filter((entry) => entry.role === 'user')
    // Same request id on both sides: one message, one row — and it is the echo (this run's own act).
    expect(userRows).toHaveLength(1)
    expect(userRows[0]).toMatchObject({ source: 'echo', attachments: [file] })
  })

  it('ADR-0392: preserves readable paused/pending inputs on read(unavailable) when bindings.json is corrupt', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-session-unavail-pending-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const bindingsFile = join(dir, 'sessions', 'bindings.json')
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, '{corrupt-bindings', 'utf8')
    const { createPendingInputs } = await import('../src/main/session/pending-inputs.js')
    const { randomBytes } = await import('node:crypto')
    const pending = createPendingInputs({
      pendingDir: join(dir, 'pending'),
      now: () => '2026-10-02T12:00:00.000Z',
      nextId: () => 'p-1',
      randomKey: () => randomBytes(32),
    })
    pending.pause('matter-1')
    pending.enqueue('matter-1', '暂停期间的待继续输入')
    const instance = createSessionChannel(
      async () => ({ ok: false, code: 'unused' }),
      {
        bindingsFile,
        now: () => '2026-10-02T12:00:00.000Z',
        nextId: () => 'id-1',
        streamCall: async () => ({ ok: false, code: 'unused' }),
        pending,
      },
    )
    const status = await instance.read({ matterRef: 'matter-1' })
    expect(status.state).toBe('unavailable')
    expect(status.code).toBe('session-bindings-unreadable')
    expect(status.paused).toBe(true)
    expect(status.pending).toEqual([
      { itemId: 'pending-p-1', text: '暂停期间的待继续输入', state: 'pending', note: null, editable: true },
    ])
  })

  it('degrades cleanly when session/page throws BridgeCallError during read reconciliation (ADR-0426 D9)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-session-page-throw-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const bindingsFile = join(dir, 'sessions', 'bindings.json')
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, JSON.stringify({ 'matter-1': 'session-1' }), 'utf8')
    const instance = createSessionChannel(
      async (endpoint) => {
        if (endpoint === 'session/page') {
          throw Object.assign(new Error('page failed'), { code: 'bridge-page-unavailable' })
        }
        return { ok: false, code: 'unused' }
      },
      {
        bindingsFile,
        now: () => '2026-10-02T12:00:00.000Z',
        nextId: () => 'id-1',
        streamCall: async () => {
          throw Object.assign(new Error('follow failed'), { code: 'bridge-follow-unavailable' })
        },
      },
    )

    const status = await instance.read({ matterRef: 'matter-1' })
    expect(status).toMatchObject({
      state: 'read',
      sessionId: 'session-1',
      streamBroken: true,
      reconciled: false,
      code: 'bridge-follow-unavailable',
    })
  })

  it('forwards agentPreset (explicit or inferred from expert assignment prompt) to session/create and refuses without fallback when unknown (CR-SB-002)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-session-preset-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const bindingsFile = join(dir, 'sessions', 'bindings.json')
    const createPayloads: unknown[] = []

    const instance = createSessionChannel(
      async (endpoint, payload) => {
        if (endpoint === 'session/create') {
          createPayloads.push(payload)
          const p = (payload as readonly { readonly agentPreset?: string }[])[0]
          if (p?.agentPreset === 'agt-999') return { ok: false, code: 'bridge-agent-preset-unknown' }
          return { ok: true, result: { sessionId: 'sess-agt-001', agentPreset: p?.agentPreset } }
        }
        if (endpoint === 'session/prompt') {
          return { ok: true, result: { accepted: true } }
        }
        return { ok: false, code: 'unused' }
      },
      {
        bindingsFile,
        now: () => '2026-11-06T00:00:00.000Z',
        nextId: () => 'id-preset',
        streamCall: async () => ({ ok: false, code: 'unused' }),
      },
    )

    // Unknown preset refuses and does not create binding
    const refused = await instance.send({
      matterRef: 'matter-bad',
      workspaceRoot: '/w',
      text: 'hello',
      agentPreset: 'agt-999',
    })
    expect(refused).toEqual({ state: 'refused', code: 'bridge-agent-preset-unknown' })

    // Inferred from buildExpertAssignmentPrompt for AGT-001
    const accepted = await instance.send({
      matterRef: 'matter-agt-001',
      workspaceRoot: '/w',
      text: '请以「经营目标与资源统筹（衡远）」的岗位职责协助我：把GMV目标转为可执行的业务优先级和资源方案。（推荐挂载专属技能包 [agt-001]：ecommerce-quarterly-strategy）',
    })
    expect(accepted).toMatchObject({ state: 'accepted', sessionId: 'sess-agt-001' })
    expect(createPayloads[1]).toEqual([{ cwd: '/w', agentPreset: 'agt-001' }])

    // Even when user deletes the template suffix, Composer's [@preset:agt-008] tag preserves agentPreset and strips the tag from prompt text
    const edited = await instance.send({
      matterRef: 'matter-agt-008-edited',
      workspaceRoot: '/w',
      text: '[@preset:agt-008] 仅保留用户自定义问题，已删去模板后缀',
    })
    expect(edited).toMatchObject({ state: 'accepted', sessionId: 'sess-agt-001' })
    expect(createPayloads[2]).toEqual([{ cwd: '/w', agentPreset: 'agt-008' }])
  })

  it('preserves lastTurnError (e.g. MISSING_CREDENTIAL) when reconciling from session/page after a broken stream (cold-start §4.3)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-session-reconcile-err-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const bindingsFile = join(dir, 'sessions', 'bindings.json')
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, JSON.stringify({ 'matter-1': 'session-1' }), 'utf8')
    const instance = createSessionChannel(
      async (endpoint) => {
        if (endpoint === 'session/page') {
          return {
            ok: true,
            result: {
              hasMore: false,
              records: [
                turnStart(1),
                turnEndObject(2, {
                  kind: 'error',
                  error: { code: 'MISSING_CREDENTIAL', message: 'llm-deepseek: no API key for provider route "deepseek-official"' },
                }),
              ],
            },
          }
        }
        return { ok: false, code: 'unused' }
      },
      {
        bindingsFile,
        now: () => '2026-11-06T00:00:00.000Z',
        nextId: () => 'id-err',
        streamCall: async () => {
          throw Object.assign(new Error('stream broken'), { code: 'bridge-follow-unavailable' })
        },
      },
    )
    const status = await instance.read({ matterRef: 'matter-1' })
    expect(status.state).toBe('read')
    if (status.state === 'read') {
      expect(status.lastTurnEnd).toBe('error')
      expect(status.reply.error).toEqual({
        code: 'MISSING_CREDENTIAL',
        message: 'llm-deepseek: no API key for provider route "deepseek-official"',
      })
    }
  })
})

describe('batch C: session title, command outcomes and the web_fetch link card', () => {
  it('folds the durable session/title projection (newest wins; malformed rows stay unapplied)', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'session/title', seq: 2, time: 10, data: { title: '首个答复的标题', messageSeqs: [1], source: { kind: 'provider' } } } },
      { type: 'event', event: { type: 'session/title', seq: 4, time: 20, data: { title: '用户改的名', messageSeqs: [], source: { kind: 'user' } } } },
      { type: 'event', event: { type: 'session/title', seq: 5, time: 30, data: { title: '' } } },
    ])
    expect(fold.sessionTitle).toBe('用户改的名')

    const sanitized = foldSessionFrames([
      { type: 'event', event: { type: 'session/title', seq: 1, time: 10, data: { title: '帮我算利润\n<sage_context_bar>\n【EffectiveContext sha256:0123456789ab · sources:kb】\n</sage_context_bar>' } } },
    ])
    expect(sanitized.sessionTitle).toBe('帮我算利润')

    for (const [raw, expected] of [
      ['[devil:chaos-http-errors:hangup] test <s', '[devil:chaos-http-errors:hangup] test'],
      ['[devil:torture-long-stream] test <sage_c', '[devil:torture-long-stream] test'],
      ['售价 < 50 元分析', '售价 < 50 元分析'],
    ] as const) {
      const folded = foldSessionFrames([
        { type: 'event', event: { type: 'session/title', seq: 1, time: 10, data: { title: raw } } },
      ])
      expect(folded.sessionTitle).toBe(expected)
      expect(folded.sessionTitle).not.toContain('<sage_')
    }

    const onlyTag = foldSessionFrames([
      { type: 'event', event: { type: 'session/title', seq: 1, time: 10, data: { title: '保留原标题' } } },
      { type: 'event', event: { type: 'session/title', seq: 2, time: 20, data: { title: '<sage_context_bar>internal' } } },
    ])
    expect(onlyTag.sessionTitle).toBe('保留原标题')
  })

  it('folds command/done as the slash command outcome, never as a reply', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'command/done', seq: 2, time: 10, data: { commandId: 'cmd-1', kind: 'success', text: 'compressed to 1.2k tokens' } } },
      { type: 'event', event: { type: 'command/done', seq: 3, time: 20, data: { commandId: 'cmd-2', kind: 'error', text: '/goal refused' } } },
    ])
    expect(fold.lastCommand).toEqual({ kind: 'error', text: '/goal refused' })
    expect(fold.assistantText).toBeNull()
  })

  it('re-declares a web_fetch result as the typed link card from its own meta', () => {
    const fold = foldSessionFrames([
      { type: 'event', event: { type: 'tool/call', seq: 1, time: 0, data: { turn: 1, step: 1, callId: 'f1', name: 'web_fetch', arguments: { url: 'https://example.com/a' } } } },
      { type: 'event', event: { type: 'tool/result', seq: 2, time: 10, data: { turn: 1, step: 1, message: { callId: 'f1', isError: false, content: [{ type: 'text', text: '# Fetched body' }] }, meta: { url: 'https://example.com/a', statusCode: 200, truncated: false } } } },
    ])
    expect(fold.toolResults).toHaveLength(1)
    expect(fold.toolResults[0]!.type).toBe('link')
    expect(fold.toolResults[0]!.link).toEqual({ url: 'https://example.com/a', statusCode: 200 })
    expect(fold.toolResults[0]!.text).toBe('# Fetched body')
  })

  it('routes a /-prefixed send to commands/execute, never to session/prompt', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'commands/execute': { ok: true, result: { kind: 'success', text: 'done' } },
    })
    const outcome = await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '/compact' })
    expect(outcome).toMatchObject({ state: 'accepted', sessionId: 'session-1' })
    expect(calls.filter((call) => call.endpoint === 'session/prompt')).toHaveLength(0)
    expect(calls.filter((call) => call.endpoint === 'commands/execute')).toHaveLength(1)
  })

  it('keeps the command pairing id for the send request id that ran it (ADR-0576)', async () => {
    const { channel: instance } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'commands/execute': { ok: true, result: { kind: 'success', text: 'done', commandId: 'cmd-7' } },
    })
    const outcome = await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '/permission read-only', requestId: 'req-sage.x' })
    expect(outcome).toMatchObject({ state: 'accepted', requestId: 'req-sage.x' })
    expect(instance.commandOf?.('req-sage.x')).toBe('cmd-7')
    expect(instance.commandOf?.('req-other')).toBeUndefined()
  })

  it('refuses an unresolved command by name without sending anything to the model', async () => {
    const { channel: instance, calls } = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'commands/execute': { ok: false, code: 'bridge-command-unresolved' },
    })
    const outcome = await instance.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '/nope' })
    expect(outcome).toMatchObject({ state: 'refused', code: 'bridge-command-unresolved' })
    expect(calls.filter((call) => call.endpoint === 'session/prompt')).toHaveLength(0)
  })
})

describe('a named expert preset is validated against the live roster (A09)', () => {
  const roster = (presets: Array<{ id: string, isDefault: boolean, broken?: string }>) => () => ({
    kind: 'observed' as const,
    defaultPresetId: 'standard',
    presets,
  })

  it('refuses an unknown preset by name before any session is created', async () => {
    const h = await channel({}, [], [], [], { readRuntimeEffective: roster([{ id: 'standard', isDefault: true }]) })
    const outcome = await h.channel.send({ matterRef: 'matter:1', workspaceRoot: '/w', text: '[@preset:agt-999] 你好', agentPreset: 'agt-999' })
    expect(outcome).toEqual({ state: 'refused', code: 'expert-preset-unknown' })
    expect(h.calls.some((call) => call.endpoint === 'session/create')).toBe(false)
  })

  it('refuses a broken preset by name', async () => {
    const h = await channel({}, [], [], [], {
      readRuntimeEffective: roster([{ id: 'standard', isDefault: true }, { id: 'agt-001', isDefault: false, broken: 'missing inject service' }]),
    })
    const outcome = await h.channel.send({ matterRef: 'matter:1', workspaceRoot: '/w', text: '你好', agentPreset: 'agt-001' })
    expect(outcome).toEqual({ state: 'refused', code: 'expert-preset-broken' })
  })

  it('lets a known preset through to the host', async () => {
    const h = await channel({}, [], [], [], {
      readRuntimeEffective: roster([{ id: 'standard', isDefault: true }, { id: 'agt-001', isDefault: false }]),
    })
    const outcome = await h.channel.send({ matterRef: 'matter:1', workspaceRoot: '/w', text: '你好', agentPreset: 'agt-001' })
    // The harness has no bridge answer, so the create fails downstream — the point is that the
    // preset check itself did not refuse it.
    expect(outcome).not.toMatchObject({ code: 'expert-preset-unknown' })
    expect(outcome).not.toMatchObject({ code: 'expert-preset-broken' })
    expect(h.calls.some((call) => call.endpoint === 'session/create')).toBe(true)
  })
})

describe('per-preset routing chain at the send seam (A17)', () => {
  const chain = [
    { provider: 'deepseek', model: 'deepseek-reasoner' },
    { provider: 'deepseek', model: 'deepseek-chat' },
  ]

  it('moves to the next route only on a provider-level failure', async () => {
    let selectCalls = 0
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }
    // First route is unusable, the second is accepted.
    Object.defineProperty(answers, 'session/select-model', {
      get: () => (++selectCalls === 1 ? { ok: false, code: 'bridge-provider-failed' } : { ok: true, result: { selected: chain[1] } }),
      enumerable: true,
    })
    const h = await channel(answers, [], [], [], { routingChain: () => chain })
    await h.channel.send({ matterRef: 'matter:routing', workspaceRoot: '/w', text: '[ @preset:agt-001] 你好' })
    const selectPayloads = h.calls.filter((call) => call.endpoint === 'session/select-model')
    expect(selectPayloads).toHaveLength(2)
    expect(selectPayloads[0]?.payload[0]).toMatchObject({ sessionId: 'session-1', model: 'deepseek-reasoner' })
    expect(selectPayloads[1]?.payload[0]).toMatchObject({ sessionId: 'session-1', model: 'deepseek-chat' })
  })

  it('stops at the first route when the refusal is our own mistake, not a dead provider', async () => {
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
      'session/select-model': { ok: false, code: 'bridge-payload-invalid' },
    }
    const h = await channel(answers, [], [], [], { routingChain: () => chain })
    await h.channel.send({ matterRef: 'matter:routing', workspaceRoot: '/w', text: '[ @preset:agt-001] 你好' })
    expect(h.calls.filter((call) => call.endpoint === 'session/select-model')).toHaveLength(1)
  })

  it('accepts > 16,384-char (> 30 KB) prompts up to 65,536 chars and refuses over 65,536 chars', async () => {
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-long' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 1 } },
    }
    const h = await channel(answers, [], [], [])
    const largePrompt = '跨境运营深度诊断：'.repeat(2_000) // 18,000 chars, ~54 KB UTF-8
    expect(largePrompt.length).toBeGreaterThan(16_384)
    expect(largePrompt.length).toBeLessThanOrEqual(65_536)
    const okRes = await h.channel.send({ matterRef: 'matter:long', workspaceRoot: '/w', text: largePrompt })
    expect(okRes.state).toBe('accepted')

    const tooLongRes = await h.channel.send({ matterRef: 'matter:too-long', workspaceRoot: '/w', text: '长'.repeat(65_537) })
    expect(tooLongRes).toMatchObject({ state: 'refused', code: 'session-text-invalid' })
  })
})

describe('ADR-0670 T1 runtime model failover (session/select-model)', () => {
  const rules = [{
    preset: 'agt-001',
    primary: { provider: 'deepseek', model: 'deepseek-chat' },
    fallbacks: [
      { provider: 'relay-proxy', model: 'gpt-4o' },
      { provider: 'ollama-local', model: 'qwen2.5:7b' },
    ],
  }]
  const chain = resolveFailoverChain(rules, 'agt-001')

  it('fails over cloud → proxy → local Ollama on durable 429/5xx turn errors and dedupes repeated reads', async () => {
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/select-model': { ok: true, result: { selected: true } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: {} },
    }
    const frames: unknown[] = [
      snapshot([turnStart(1), turnEndObject(2, { kind: 'error', error: { code: 'RATE_LIMIT', message: '429 Too Many Requests', status: 429 } })], 2),
    ]
    const h = await channel(answers, frames, [], [], { routingChain: () => chain })
    await h.channel.send({ matterRef: 'matter:failover', workspaceRoot: '/w', text: '你好', agentPreset: 'agt-001' })
    const selectPayloads = () => h.calls.filter((call) => call.endpoint === 'session/select-model').map((call) => call.payload[0])
    expect(selectPayloads()).toEqual([
      { sessionId: 'session-1', provider: 'deepseek', model: 'deepseek-chat' },
    ])

    const firstRead = await h.channel.read({ matterRef: 'matter:failover' })
    expect(firstRead.state).toBe('read')
    expect(firstRead.reply).toMatchObject({ failed: true, error: { code: 'RATE_LIMIT', message: '429 Too Many Requests', status: 429 } })
    expect(selectPayloads()).toHaveLength(2)
    expect(selectPayloads()[1]).toMatchObject({ sessionId: 'session-1', provider: 'relay-proxy', model: 'gpt-4o' })

    // Re-reading the same durable failure must not re-select another route.
    await h.channel.read({ matterRef: 'matter:failover' })
    expect(selectPayloads()).toHaveLength(2)

    frames.splice(0, frames.length,
      snapshot([
        turnStart(1),
        turnEndObject(2, { kind: 'error', error: { code: 'RATE_LIMIT', message: '429 Too Many Requests', status: 429 } }),
        turnStart(3),
        turnEndObject(4, { kind: 'error', error: { code: 'SERVER', message: '503 Service Unavailable', status: 503 } }),
      ], 4))
    await h.channel.read({ matterRef: 'matter:failover' })
    expect(selectPayloads()).toHaveLength(3)
    expect(selectPayloads()[2]).toMatchObject({ sessionId: 'session-1', provider: 'ollama-local', model: 'qwen2.5:7b' })

    // The next send keeps the healthy local route without calling select-model again.
    await h.channel.send({ matterRef: 'matter:failover', workspaceRoot: '/w', text: '继续' })
    expect(selectPayloads()).toHaveLength(3)
  })

  it('advances the session route when session/prompt is refused with a provider-level failure before accepting', async () => {
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/select-model': { ok: true, result: { selected: true } },
      'session/prompt': { ok: false, code: 'llm/auth-failed' },
      'session/follow': { ok: true, result: {} },
    }
    const h = await channel(answers, [], [], [], { routingChain: () => chain })
    const first = await h.channel.send({ matterRef: 'matter:auth', workspaceRoot: '/w', text: '你好', agentPreset: 'agt-001' })
    expect(first).toEqual({ state: 'refused', code: 'llm/auth-failed' })
    const selectPayloads = () => h.calls.filter((call) => call.endpoint === 'session/select-model').map((call) => call.payload[0])
    expect(selectPayloads()).toEqual([
      { sessionId: 'session-1', provider: 'deepseek', model: 'deepseek-chat' },
      { sessionId: 'session-1', provider: 'relay-proxy', model: 'gpt-4o' },
    ])
    answers['session/prompt'] = { ok: true, result: { accepted: true } }
    const second = await h.channel.send({ matterRef: 'matter:auth', workspaceRoot: '/w', text: '重试' })
    expect(second.state).toBe('accepted')
    expect(selectPayloads()).toHaveLength(2)
  })

  it('reports live turn activity boundaries so long-turn power leases acquire and release', async () => {
    const observed: boolean[] = []
    const h = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 3 } },
    }, [turnStart(1), assistantEvent(2, 'working'), turnEnd(3, 'completed')])
    await h.channel.send({ matterRef: 'matter:turn-activity', workspaceRoot: '/w', text: 'hi' })
    await h.channel.followLive({
      matterRef: 'matter:turn-activity',
      signal: new AbortController().signal,
      onDelta: () => undefined,
      onTurnActive: (active) => { observed.push(active) },
    })
    expect(observed).toEqual([true, false])
  })

  it('does not mask caller mistakes such as context overflow with another route', async () => {
    const answers: Record<string, unknown> = {
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/select-model': { ok: true, result: { selected: true } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: {} },
    }
    const frames = [
      snapshot([turnStart(1), turnEndObject(2, { kind: 'error', error: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'request too long' } })], 2),
    ]
    const h = await channel(answers, frames, [], [], { routingChain: () => chain })
    await h.channel.send({ matterRef: 'matter:ctx', workspaceRoot: '/w', text: '你好', agentPreset: 'agt-001' })
    await h.channel.read({ matterRef: 'matter:ctx' })
    expect(h.calls.filter((call) => call.endpoint === 'session/select-model')).toHaveLength(1)
  })

  it('skips assistant-stream frames during durable read, accepts >512 durable frames, and clears streamBroken after batch-cap page reconcile (P0-1)', async () => {
    const mixedFrames: unknown[] = []
    for (let i = 0; i < 600; i += 1) {
      mixedFrames.push({ type: 'assistant-stream', index: i, chunk: { type: 'text-delta', text: 'd' } })
    }
    mixedFrames.push(snapshot([turnStart(1), assistantEvent(2, '完整回复'), turnEnd(3, 'completed')], 3))
    for (let i = 4; i <= 700; i += 1) {
      mixedFrames.push(turnStart(i))
    }
    const h = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: true, result: { frames: 698 } },
    }, mixedFrames)
    await h.channel.send({ matterRef: 'matter:p01', workspaceRoot: '/w', text: '长输出' })
    const readOk = await h.channel.read({ matterRef: 'matter:p01' })
    expect(readOk).toMatchObject({ state: 'read', streamBroken: false })
    expect(h.calls.find((call) => call.endpoint === 'session/follow')?.payload).toEqual([
      { sessionId: 'session-1', assistantStream: false },
    ])

    const overflow = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-stream-overflow' },
      'session/page': { ok: true, result: { records: [turnStart(1)], hasMore: false } },
    }, [turnStart(1)])
    await overflow.channel.send({ matterRef: 'matter:ovf', workspaceRoot: '/w', text: '工具流' })
    const reconciled = await overflow.channel.read({ matterRef: 'matter:ovf' })
    expect(reconciled).toMatchObject({ state: 'read', reconciled: true, streamBroken: false, code: null })

    const providerFail = await channel({
      'session/create': { ok: true, result: { sessionId: 'session-1' } },
      'session/prompt': { ok: true, result: { accepted: true } },
      'session/follow': { ok: false, code: 'bridge-provider-failed' },
      'session/page': { ok: true, result: { records: [turnStart(1)], hasMore: false } },
    }, [turnStart(1)])
    await providerFail.channel.send({ matterRef: 'matter:fail', workspaceRoot: '/w', text: '失败流' })
    const stillBroken = await providerFail.channel.read({ matterRef: 'matter:fail' })
    expect(stillBroken).toMatchObject({ state: 'read', reconciled: true, streamBroken: true, code: 'bridge-provider-failed' })
  })

  it('D95-05: returns refused instead of throwing when ensureSessionTracked throws before session/prompt', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-d95-05-send-'))
    const calls: string[] = []
    try {
      const ch = createSessionChannel(
        async (endpoint) => {
          calls.push(endpoint)
          if (endpoint === 'session/create') {
            throw Object.assign(new Error('bridge call did not answer in time'), { code: 'bridge-result-unknown' })
          }
          return { ok: true, result: { accepted: true } }
        },
        {
          bindingsFile: join(dir, 'bindings.json'),
          now: () => '2026-12-29T00:00:00.000Z',
          nextId: () => '1',
          streamCall: async () => ({ ok: true, result: { frames: 0 } }),
        },
      )
      const outcome = await ch.send({ matterRef: 'matter:new', workspaceRoot: '/w', text: 'first send' })
      expect(outcome).toEqual({ state: 'refused', code: 'bridge-result-unknown' })
      expect(calls).toEqual(['session/create'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
