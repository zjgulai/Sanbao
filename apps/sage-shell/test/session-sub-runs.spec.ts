import { describe, expect, it } from 'vitest'

import { readSubRuns } from '../src/main/session/session-sub-runs.js'

/**
 * A10: a child is discoverable only through the parent's `subagent` tool result, and readable only
 * because the host now serves a child's own page. These cases pin all four states a sub-run can be
 * in, plus the "parent unreadable" answer that must never read as "no children".
 */

const record = (seq: number, type: string, data: unknown) => ({ type: 'event', event: { seq, type, data } })
const page = (records: unknown[], hasMore = false) => ({ ok: true, result: { records, hasMore } })

const completed = (text: string) => [
  record(1, 'turn/start', { turn: 1 }),
  record(2, 'assistant/message', { message: { content: [{ type: 'text', text }] } }),
  record(3, 'turn/end', { reason: { kind: 'completed' } }),
]

const spawned = (callId: string, subagentId: string) => [
  record(1, 'tool/call', { callId, name: 'subagent' }),
  record(2, 'tool/result', { message: { toolCallId: callId, content: [{ type: 'text', text: JSON.stringify({ kind: 'activation', subagentId }) }] } }),
]

function bridge(pages: Record<string, unknown[]>) {
  const calls: string[] = []
  return {
    calls,
    callBridge: async (endpoint: string, payload: readonly unknown[]) => {
      calls.push(endpoint)
      const sessionId = (payload[0] as { sessionId?: string }).sessionId ?? ''
      const records = pages[sessionId]
      return records === undefined ? { ok: false, code: 'session/not-found' } : page(records)
    },
  }
}

describe('reading subagent children (A10)', () => {
  it('finds the child named by the parent tool result and reads its own page', async () => {
    const b = bridge({ 's-parent': spawned('call-1', 's-child'), 's-child': completed('子任务完成：已核对 12 个 SKU') })
    const read = await readSubRuns(b.callBridge as never, 's-parent')
    expect(read).toEqual({
      state: 'read',
      parentSessionId: 's-parent',
      subRuns: [{ sessionId: 's-child', toolCallId: 'call-1', state: 'completed', excerpt: '子任务完成：已核对 12 个 SKU' }],
    })
  })

  it('answers an empty list when the parent never delegated', async () => {
    const b = bridge({ 's-parent': completed('直接回答') })
    expect(await readSubRuns(b.callBridge as never, 's-parent')).toEqual({ state: 'read', parentSessionId: 's-parent', subRuns: [] })
  })

  it('names an unreadable child instead of dropping it', async () => {
    const b = bridge({ 's-parent': spawned('call-1', 's-gone') })
    const read = await readSubRuns(b.callBridge as never, 's-parent')
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.subRuns).toEqual([{ sessionId: 's-gone', toolCallId: 'call-1', state: 'unreadable', excerpt: null }])
  })

  it('reports a child still running and one that failed', async () => {
    const running = [record(1, 'turn/start', { turn: 1 })]
    const failed = [record(1, 'turn/end', { reason: { kind: 'error' } })]
    const b = bridge({
      's-parent': [
        ...spawned('call-1', 's-running'),
        record(3, 'tool/call', { callId: 'call-2', name: 'subagent' }),
        record(4, 'tool/result', { message: { toolCallId: 'call-2', content: [{ type: 'text', text: '{"kind":"activation","subagentId":"s-failed"}' }] } }),
      ],
      's-running': running,
      's-failed': failed,
    })
    const read = await readSubRuns(b.callBridge as never, 's-parent')
    if (read.state !== 'read') throw new Error('expected a read')
    expect(read.subRuns.map((run) => run.state)).toEqual(['running', 'failed'])
  })

  it('never reads an unreadable parent as "no children"', async () => {
    const b = bridge({})
    expect(await readSubRuns(b.callBridge as never, 's-missing')).toEqual({ state: 'unavailable', code: 'sub-runs-parent-unreadable' })
  })
})
