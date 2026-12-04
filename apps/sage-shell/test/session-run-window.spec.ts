import { describe, expect, it, vi } from 'vitest'

import { displayRunWindows, runWindows } from '../src/main/session/session-run-window.js'

const REF = 'C'.repeat(43)
const start = (seq: number, turn: number) => ({ type: 'event', event: { seq, type: 'turn/start', data: { turn } } })
const end = (seq: number, turn: number) => ({ type: 'event', event: { seq, type: 'turn/end', data: { turn, reason: { kind: 'completed' } } } })
const reply = (seq: number, turn: number) => ({
  type: 'event',
  event: { seq, type: 'assistant/message', data: { turn, message: { content: [{ type: 'text', text: 'ok' }] } } },
})
const page = (records: readonly unknown[], hasMore: boolean, cut: number) => ({
  ok: true,
  result: { records, hasMore, resolvedThroughSeq: cut, sourceRef: REF },
})

describe('the shared run window', () => {
  it('drops an incomplete leading run and keeps one window per turn start', () => {
    const events = [
      { seq: 3, type: 'assistant/message', data: { turn: 1 } },
      { seq: 4, type: 'turn/start', data: { turn: 2 } },
      { seq: 5, type: 'assistant/message', data: { turn: 2 } },
      { seq: 6, type: 'turn/start', data: { turn: 3 } },
      { seq: 7, type: 'turn/end', data: { turn: 3 } },
    ] as const
    const windows = runWindows(events)
    expect(windows.map((window) => window.runSeq)).toEqual([4, 6])
    expect(windows[0]?.events.map((entry) => entry.seq)).toEqual([4, 5])
    expect(windows[1]?.events.map((entry) => entry.seq)).toEqual([6, 7])
  })

  it('shows the newest 50 runs and cursors at the oldest displayed run, not the page start', () => {
    const events: Array<{ seq: number, type: string, data: Record<string, unknown> }> = []
    for (let index = 0; index < 51; index += 1) {
      events.push({ seq: index * 4, type: 'turn/start', data: { turn: index + 1 } })
      events.push({ seq: index * 4 + 2, type: 'turn/end', data: { turn: index + 1 } })
    }
    const shown = displayRunWindows(runWindows(events), 50)
    expect(shown.windows).toHaveLength(50)
    expect(shown.windows[0]?.runSeq).toBe(200)
    expect(shown.windows.at(-1)?.runSeq).toBe(4)
    expect(shown.nextBeforeSeq).toBe(4)
    expect(shown.hasMore).toBe(true)
  })

  it('reconstructs one target run that spans three pages of the pinned page method', async () => {
    const { readTargetRun } = await import('../src/main/session/session-run-window.js')
    const callBridge = vi.fn()
      .mockResolvedValueOnce(page([reply(10, 1), reply(11, 1), reply(12, 1)], true, 20))
      .mockResolvedValueOnce(page([reply(7, 1), reply(8, 1), reply(9, 1)], true, 20))
      .mockResolvedValueOnce(page([start(3, 1), reply(4, 1), reply(5, 1), start(6, 1)], false, 20))
    const outcome = await readTargetRun({ callBridge }, {
      sessionId: 'session-1', maxMessages: 200,
      targetRunSeq: 6, upperBound: 13,
      source: { throughSeq: 20, sourceRef: REF },
    })
    expect(outcome).toMatchObject({ ok: true, runSeq: 6 })
    if (!outcome.ok) return
    expect(outcome.events.map((entry) => entry.seq)).toEqual([6, 7, 8, 9, 10, 11, 12])
    expect(callBridge.mock.calls.map(([_, payload]) => (payload as readonly Record<string, unknown>[])[0]?.beforeSeq))
      .toEqual([13, 10, 7])
  })

  it('keeps a target missing or ambiguous instead of inventing a window', async () => {
    const { readTargetRun } = await import('../src/main/session/session-run-window.js')
    const missing = vi.fn().mockResolvedValueOnce(page([reply(7, 1), reply(8, 1)], false, 20))
    expect(await readTargetRun({ callBridge: missing }, {
      sessionId: 'session-1', maxMessages: 200,
      targetRunSeq: 6, upperBound: 13, source: { throughSeq: 20, sourceRef: REF },
    })).toEqual({ ok: false, code: 'run-window-target-missing' })
    // A second turn/start inside [target, upper) means the cached boundary is stale.
    const ambiguous = vi.fn().mockResolvedValueOnce(page([start(6, 1), start(8, 2)], true, 20))
      .mockResolvedValueOnce(page([start(3, 1), start(6, 1)], false, 20))
    expect(await readTargetRun({ callBridge: ambiguous }, {
      sessionId: 'session-1', maxMessages: 200,
      targetRunSeq: 6, upperBound: 13, source: { throughSeq: 20, sourceRef: REF },
    })).toEqual({ ok: false, code: 'run-window-target-ambiguous' })
    // A target at or above its own upper bound is a caller error, refused before any read.
    const outOfRange = vi.fn()
    expect(await readTargetRun({ callBridge: outOfRange }, {
      sessionId: 'session-1', maxMessages: 200,
      targetRunSeq: 13, upperBound: 13, source: { throughSeq: 20, sourceRef: REF },
    })).toEqual({ ok: false, code: 'run-window-target-invalid' })
    expect(outOfRange).not.toHaveBeenCalled()
  })

  it('reads pages only until one more than the display size is known', async () => {
    const { readRunList } = await import('../src/main/session/session-run-window.js')
    const records: unknown[] = []
    for (let index = 0; index < 51; index += 1) {
      records.push(start(index * 4, index + 1), end(index * 4 + 2, index + 1))
    }
    const callBridge = vi.fn().mockResolvedValueOnce(page(records, true, 205))
    const outcome = await readRunList({ callBridge }, { sessionId: 'session-1', maxMessages: 200 })
    expect(callBridge).toHaveBeenCalledTimes(1)
    expect(outcome).toMatchObject({ ok: true, nextBeforeSeq: 4, hasMore: true, resolvedThroughSeq: 205, sourceRef: REF })
    if (!outcome.ok) return
    expect(outcome.windows).toHaveLength(50)
  })
})
