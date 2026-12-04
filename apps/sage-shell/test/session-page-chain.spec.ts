import { describe, expect, it, vi } from 'vitest'

import { readSessionPages } from '../src/main/session/session-page-chain.js'

const event = (seq: number, type = 'turn/start', data: Record<string, unknown> = { turn: 1 }) => ({
  type: 'event',
  event: { seq, type, data },
})

const REF = 'A'.repeat(43)
const page = (records: readonly unknown[], hasMore: boolean, cut: number, ref = REF) => ({
  ok: true,
  result: { records, hasMore, resolvedThroughSeq: cut, sourceRef: ref },
})

describe('the fixed-source session page chain', () => {
  it('opens with an omitted cut and returns the merged events plus the private source', async () => {
    const callBridge = vi.fn(async () => page([event(0), event(1)], false, 1))
    const outcome = await readSessionPages({ callBridge }, { sessionId: 'session-1', maxMessages: 200 })
    expect(outcome).toEqual({
      ok: true,
      events: [event(0).event, event(1).event],
      resolvedThroughSeq: 1,
      sourceRef: REF,
      hasMore: false,
    })
    expect(callBridge).toHaveBeenCalledWith('session/page', [{ sessionId: 'session-1', maxMessages: 200 }])
  })

  it('continues with the fixed cut, the source ref and a strictly older beforeSeq', async () => {
    const callBridge = vi.fn()
      .mockResolvedValueOnce(page([event(5), event(6), event(7)], true, 9))
      .mockResolvedValueOnce(page([event(3), event(4)], false, 9))
    const outcome = await readSessionPages({ callBridge }, { sessionId: 'session-1', maxMessages: 200 })
    expect(outcome).toMatchObject({ ok: true, hasMore: false, resolvedThroughSeq: 9, sourceRef: REF })
    if (!outcome.ok) return
    expect(outcome.events.map((entry) => entry.seq)).toEqual([3, 4, 5, 6, 7])
    expect(callBridge.mock.calls[1]).toEqual(['session/page', [{
      sessionId: 'session-1', throughSeq: 9, expectedSourceRef: REF, beforeSeq: 5, maxMessages: 200,
    }]])
  })

  it('refuses every shape that could turn an incomplete walk into a negative conclusion', async () => {
    const run = (answers: readonly unknown[]) => {
      const callBridge = vi.fn()
      for (const answer of answers) callBridge.mockResolvedValueOnce(answer)
      return readSessionPages({ callBridge }, { sessionId: 'session-1', maxMessages: 200 })
    }
    // The same seq with different bytes across pages is a conflict, not a merge.
    expect(await run([
      page([event(5), event(6)], true, 9),
      page([event(5, 'turn/end')], false, 9),
    ])).toEqual({ ok: false, code: 'session-page-chain-duplicate-conflict' })
    // A page claiming more without any record cannot move the cursor.
    expect(await run([page([], true, 9)])).toEqual({ ok: false, code: 'session-page-chain-no-progress' })
    // Reaching seq 0 with hasMore means older history is unreachable, not absent.
    expect(await run([page([event(0)], true, 9)])).toEqual({ ok: false, code: 'session-page-chain-start-reached' })
    // Cut or source drift between pages invalidates the whole walk.
    expect(await run([page([event(5)], true, 9), page([event(3)], false, 9, 'B'.repeat(43))]))
      .toEqual({ ok: false, code: 'session-page-chain-source-drift' })
    expect(await run([page([event(5)], true, 9), page([event(3)], false, 11)]))
      .toEqual({ ok: false, code: 'session-page-chain-source-drift' })
    // An eight-page walk that still has more is unavailable, never partial evidence.
    const endless = Array.from({ length: 8 }, (_, index) => page([event(100 - index)], true, 200))
    expect(await run(endless)).toEqual({ ok: false, code: 'session-page-chain-budget' })
    // Non-monotonic or malformed records are refused before they reach a fold.
    expect(await run([page([event(2), event(1)], false, 9)])).toEqual({ ok: false, code: 'session-page-chain-not-ascending' })
    expect(await run([{ ok: true, result: { records: [{ type: 'chunk' }], hasMore: false, resolvedThroughSeq: 9, sourceRef: REF } }]))
      .toEqual({ ok: false, code: 'session-page-chain-unrecognised' })
    // A provider refusal keeps its own code.
    expect(await run([{ ok: false, code: 'bridge-session-page-source-mismatch' }]))
      .toEqual({ ok: false, code: 'bridge-session-page-source-mismatch' })
  })

  it('opens at a fixed source when the caller already holds one (target window)', async () => {
    const callBridge = vi.fn().mockResolvedValueOnce(page([event(3), event(4)], false, 9))
    const outcome = await readSessionPages({ callBridge }, {
      sessionId: 'session-1', maxMessages: 200,
      source: { throughSeq: 9, sourceRef: REF },
      beforeSeq: 5,
    })
    expect(outcome).toMatchObject({ ok: true, resolvedThroughSeq: 9, sourceRef: REF })
    expect(callBridge).toHaveBeenCalledWith('session/page', [{
      sessionId: 'session-1', throughSeq: 9, expectedSourceRef: REF, beforeSeq: 5, maxMessages: 200,
    }])
    // First-page drift against the caller's cached source refuses the whole walk.
    const drifting = vi.fn().mockResolvedValueOnce(page([event(3)], false, 10))
    expect(await readSessionPages({ callBridge: drifting }, {
      sessionId: 'session-1', maxMessages: 200,
      source: { throughSeq: 9, sourceRef: REF },
      beforeSeq: 5,
    })).toEqual({ ok: false, code: 'session-page-chain-source-drift' })
  })

  it('stops early once the caller is satisfied and reports that more may exist', async () => {
    const callBridge = vi.fn().mockResolvedValueOnce(page([event(5), event(6)], true, 9))
    const outcome = await readSessionPages({ callBridge }, {
      sessionId: 'session-1', maxMessages: 200,
      satisfied: (events) => events.length >= 2,
    })
    expect(outcome).toMatchObject({ ok: true, hasMore: true })
    expect(callBridge).toHaveBeenCalledTimes(1)
  })
})
