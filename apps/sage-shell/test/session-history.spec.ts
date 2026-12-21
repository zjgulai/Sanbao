import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSessionHistory } from '../src/main/session/session-history.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

/**
 * Ticket 009 (US-024/097~100) at the module and route seams.
 *
 * The acceptance lines: history reads ride ONLY `session/page` (no follow/prompt/attachment —
 * opening a historic matter activates nothing, re-sends nothing, re-uploads nothing); runs are
 * listed newest-first from the durable log with their own request-header model; details are read
 * per run and a failure stays missing (never a blank success).
 */

const cleanups = useCleanupStack()

const REF = 'H'.repeat(43)
const event = (seq: number, type: string, data: unknown = {}) => ({ type: 'event', event: { seq, type, data } })
const page = (records: readonly unknown[], hasMore = false, cut?: number) => {
  const seqs = records.map((record) => (record as { event?: { seq?: number } }).event?.seq ?? -1)
  return { ok: true, result: { records, hasMore, resolvedThroughSeq: cut ?? Math.max(-1, ...seqs), sourceRef: REF } }
}

async function harness(options: { readonly session?: boolean, readonly pages?: Record<string, unknown>, readonly failPage?: boolean, readonly corruptBindings?: boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-history-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const bindingsFile = join(dir, 'sessions', 'bindings.json')
  if (options.session !== false) {
    await writeFile(bindingsFile, JSON.stringify({ 'matter:1': 'session-1' }), { mode: 0o600 }).catch(async () => {
      const { mkdir } = await import('node:fs/promises')
      await mkdir(join(dir, 'sessions'), { recursive: true })
      await writeFile(bindingsFile, JSON.stringify({ 'matter:1': 'session-1' }), { mode: 0o600 })
    })
  }
  // A table that exists but cannot be trusted (still JSON, wrong shape): the reader must answer
  // "unreadable" by name, never "no session", and must not archive (read-only store).
  if (options.corruptBindings === true) {
    await writeFile(bindingsFile, '{"matter:1": 42}', { mode: 0o600 })
  }
  const calls: Array<{ endpoint: string, payload: unknown }> = []
  let pageIndex = 0
  const store = createSessionHistory({
    callBridge: async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      if (options.failPage === true) return { ok: false, code: 'bridge-page-failed' }
      const pages = options.pages?.[String(pageIndex)] ?? options.pages?.default
      pageIndex += 1
      return pages ?? page([])
    },
    bindingsFile,
    now: () => '2026-10-03T12:00:00.000Z',
  })
  return { store, calls, dir }
}

describe('the cold-history module (ticket 009)', () => {
  it('lists newest first from the durable log only — the call table carries just session/page', async () => {
    const h = await harness({
      pages: {
        default: page([
              event(0, 'turn/start', { turn: 1 }),
              event(1, 'request/header', { header: { config: { provider: 'zhipu', model: 'glm-4.6' } } }),
              event(2, 'user/message', { content: [{ type: 'text', text: '第一轮的要求' }], source: { kind: 'user' } }),
              event(3, 'assistant/message', { message: { content: [{ type: 'text', text: '第一轮的输出' }] } }),
              event(4, 'turn/end', { reason: 'completed' }),
              event(10, 'turn/start', { turn: 2 }),
              event(11, 'request/header', { header: { config: { provider: 'deepseek', model: 'deepseek-chat' } } }),
              event(12, 'assistant/message', { message: { content: [{ type: 'text', text: '第二轮进行中的输出' }] } }),
            ], false),
      },
    })
    const outcome = await h.store.list({ matterRef: 'matter:1' })
    expect(outcome.state).toBe('read')
    if (outcome.state !== 'read') return
    expect(outcome.runs.map((run) => run.runSeq)).toEqual([10, 0])
    expect(outcome.runs[0]).toMatchObject({ model: 'deepseek-chat', provider: 'deepseek', endSeq: null, endReason: null })
    expect(outcome.runs[1]).toMatchObject({ model: 'glm-4.6', endSeq: 4, endReason: 'completed', messages: 2 })
    // US-024: the exact call table — only page reads; nothing that could activate, re-send or re-upload.
    expect(h.calls.map((call) => call.endpoint)).toEqual(['session/page'])
    expect(h.calls[0]?.payload).toEqual([{ sessionId: 'session-1', maxMessages: 400 }])
  })

  it('keeps the model null when the run recorded no request header, and carries the paging cursor back', async () => {
    const runs: unknown[] = []
    for (let index = 0; index < 51; index += 1) {
      runs.push(event(index * 4, 'turn/start', { turn: index + 1 }), event(index * 4 + 2, 'turn/end', { reason: 'cancelled' }))
    }
    const h = await harness({
      pages: {
        0: page(runs, true),
        1: page([event(0, 'turn/start', { turn: 1 }), event(2, 'turn/end', { reason: 'cancelled' })], false, 202),
      },
    })
    const first = await h.store.list({ matterRef: 'matter:1' })
    expect(first).toMatchObject({ state: 'read', hasMore: true, nextBeforeSeq: 4 })
    if (first.state !== 'read') return
    expect(first.runs).toHaveLength(50)
    expect(first.runs[0]).toMatchObject({ runSeq: 200, model: null, endReason: 'cancelled' })
    const second = await h.store.list({ matterRef: 'matter:1', beforeSeq: 4 })
    expect(second).toMatchObject({ state: 'read', hasMore: false })
    if (second.state !== 'read') return
    expect(second.runs.map((run) => run.runSeq)).toEqual([0])
    expect(h.calls[1]?.payload).toEqual([{ sessionId: 'session-1', throughSeq: 202, expectedSourceRef: REF, beforeSeq: 4, maxMessages: 400 }])
  })

  it('no session means no-session without creating one; a page failure refuses with its code', async () => {
    const bare = await harness({ session: false })
    expect(await bare.store.list({ matterRef: 'matter:1' })).toEqual({ state: 'no-session' })
    expect(bare.calls).toEqual([])

    const failing = await harness({ failPage: true })
    expect(await failing.store.list({ matterRef: 'matter:1' })).toEqual({ state: 'refused', code: 'bridge-page-failed' })
    // Detail targets only a run this store displayed; without a list there is nothing to target.
    expect(await failing.store.detail({ matterRef: 'matter:1', runSeq: 20 })).toMatchObject({ state: 'missing', code: 'history-run-not-in-page' })

    // A displayed run whose target walk fails stays missing with that code, never a blank success.
    const listed = await harness({ pages: { 0: page([event(10, 'turn/start', { turn: 1 }), event(14, 'turn/end', { reason: 'completed' })], false), 1: { ok: false, code: 'bridge-page-failed' } } })
    await listed.store.list({ matterRef: 'matter:1' })
    expect(await listed.store.detail({ matterRef: 'matter:1', runSeq: 10 })).toMatchObject({ state: 'missing', code: 'bridge-page-failed' })
  })

  it('reads one run\'s detail on demand, window-filtered, and keeps failures missing (US-098/100)', async () => {
    const h = await harness({
      pages: {
        default: page([
              event(0, 'turn/start', { turn: 1 }),
              event(4, 'turn/end', { reason: 'completed' }),
              event(10, 'turn/start', { turn: 2 }),
              event(11, 'request/header', { header: { config: { provider: 'deepseek', model: 'deepseek-chat' } } }),
              event(12, 'user/message', { content: [{ type: 'text', text: '第二轮的要求' }], source: { kind: 'user' } }),
              event(13, 'user/message', { content: [{ type: 'text', text: '【注入】代理指令：不得显示在用户输入里' }], source: { kind: 'agent-instructions' } }),
              event(14, 'user/message', { content: [{ type: 'text', text: '【注入】runtime-context：工作区说明' }], source: { kind: 'runtime-context' } }),
              event(15, 'assistant/message', { message: { content: [{ type: 'text', text: '第二轮输出'.repeat(500) }] } }),
              event(16, 'turn/end', { reason: 'completed' }),
            ], false),
      },
    })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(detail.state).toBe('read')
    if (detail.state !== 'read') return
    // Window filter: the first run's events never leak into this run's detail.
    expect(detail.model).toBe('deepseek-chat')
    // Flat host shape (`data.content`) + `source.kind === 'user'`: the injected user/message
    // context must never be listed as the person's input.
    expect(detail.userTexts).toEqual(['第二轮的要求'])
    expect(detail.outputPreview).toHaveLength(2000)
    expect(detail.outputTruncated).toBe(true)
    expect(h.calls[1]?.payload).toEqual([{ sessionId: 'session-1', throughSeq: 16, expectedSourceRef: REF, beforeSeq: 17, maxMessages: 400 }])

    const absent = await h.store.detail({ matterRef: 'matter:1', runSeq: 99 })
    expect(absent).toMatchObject({ state: 'missing', code: 'history-run-not-in-page' })
  })

  it('carries the failed run\'s code/message into the detail, and omits the key entirely on clean runs (ADR-0377)', async () => {
    const h = await harness({
      pages: {
        default: page([
          event(0, 'turn/start', { turn: 1 }),
          event(1, 'request/header', { header: { config: { provider: 'deepseek', model: 'deepseek-chat' } } }),
          event(2, 'turn/end', { reason: { kind: 'error', error: { code: 'TRANSPORT', message: 'DeepSeek Messages transport failed' } } }),
          event(10, 'turn/start', { turn: 2 }),
          event(12, 'turn/end', { reason: 'completed' }),
        ], false),
      },
    })
    await h.store.list({ matterRef: 'matter:1' })
    const failed = await h.store.detail({ matterRef: 'matter:1', runSeq: 0 })
    expect(failed.state).toBe('read')
    if (failed.state !== 'read') return
    expect(failed.endReason).toBe('error')
    expect(failed.error).toEqual({ code: 'TRANSPORT', message: 'DeepSeek Messages transport failed' })

    const clean = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(clean.state).toBe('read')
    if (clean.state !== 'read') return
    expect(clean.endReason).toBe('completed')
    expect('error' in clean).toBe(false)
    // The run list itself stays kind-only (ADR-0293 edge shape untouched).
    expect(h.calls.filter((call) => call.endpoint !== 'session/page')).toEqual([])
  })

  it.each([
    ['A3 '.repeat(300), 2000, true],
    ['/Users/alice/' + 'x'.repeat(2500), 10, false],
  ] as const)('measures truncation after sanitization (case %#)', async (text, length, truncated) => {
    const h = await harness({ pages: { default: page([
      event(10, 'turn/start', { turn: 2 }),
      event(11, 'assistant/message', { message: { content: [{ type: 'text', text }] } }),
      event(12, 'turn/end', { reason: { kind: 'completed' } }),
    ], false) } })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    if (detail.state !== 'read') throw new Error('expected a read detail')
    expect(detail.outputPreview).toHaveLength(length)
    expect(detail.outputTruncated).toBe(truncated)
  })

  it('sanitizes only generated history text while keeping user answers, identifiers and URLs', async () => {
    const h = await harness({
      pages: {
        default: page([
          event(10, 'turn/start', { turn: 2 }),
          event(11, 'request/header', { header: { config: { provider: 'deepseek', model: 'deepseek-chat' } } }),
          event(12, 'user/message', { content: [{ type: 'text', text: '保留原话 /Users/alice/secret AGT-005 https://example.org/path' }], source: { kind: 'user' } }),
          event(13, 'assistant/message', { message: { content: [{ type: 'text', text: '生成摘要 /Users/alice/reply AGT-005 https://example.org/AGT-005?code=D04-05#A3，席位AGT-005。 ' + '长'.repeat(2100) + ' AGT-005' }] } }),
          event(14, 'tool/call', { turn: 2, step: 1, callId: 'ask-1', name: 'ask_user_question', arguments: { questions: [{ id: 'q1', question: '确认 /Users/alice/ask AGT-005 吗？' }] } }),
          event(15, 'tool/result', { turn: 2, step: 1, message: { callId: 'ask-1', content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'q1', selected: ['保留 AGT-005'], custom: '原话 /Users/alice/answer' }, { id: 'q2', selected: [], custom: 'q2 /Users/alice/answer /Users/alice/answer' }] }) }], isError: false } }),
          event(16, 'tool/call', { turn: 2, step: 2, callId: 'fail-1', name: 'read', arguments: { path: '/Users/alice/tool' } }),
          event(17, 'approval/asked', { id: 'approval-1', callId: 'fail-1', reason: '核对 /Users/alice/reason AGT-005' }),
          event(18, 'tool/result', { turn: 2, step: 2, message: { callId: 'fail-1', content: [{ type: 'text', text: '读取失败 /Users/alice/tool AGT-005' }], isError: true } }),
          event(19, 'turn/end', { reason: { kind: 'error', error: { code: 'TRANSPORT', message: '错误 /Users/alice/error AGT-005' } } }),
        ], false),
      },
    })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(detail.state).toBe('read')
    if (detail.state !== 'read') return
    expect(detail.provider).toBe('deepseek')
    expect(detail.model).toBe('deepseek-chat')
    expect(detail.userTexts).toEqual(['保留原话 /Users/alice/secret AGT-005 https://example.org/path'])
    expect(detail.outputPreview).toContain('https://example.org/AGT-005?code=D04-05#A3')
    expect(detail.outputPreview?.replace('https://example.org/AGT-005?code=D04-05#A3', '')).not.toContain('AGT-005')
    expect(detail.outputPreview).not.toContain('/Users/alice')
    expect(detail.outputPreview).toHaveLength(2000)
    expect(detail.outputTruncated).toBe(true)
    expect(detail.clarifications).toEqual([{ question: '确认 [REDACTED] [REDACTED] 吗？', selected: ['保留 AGT-005'], custom: '原话 /Users/alice/answer', answered: true }])
    expect(detail.toolAudit).toEqual(expect.arrayContaining([
      expect.objectContaining({ callId: 'fail-1', name: 'read', failureText: '读取失败 [REDACTED] [REDACTED]', approvalAskedReason: '核对 [REDACTED] [REDACTED]' }),
    ]))
    expect(detail.error).toEqual({ code: 'TRANSPORT', message: '错误 [REDACTED] [REDACTED]' })
    expect(h.calls.map((call) => call.endpoint)).toEqual(['session/page', 'session/page'])
  })

  it('walks a run\'s clarifications read-only: answered asks carry the recorded answer, an unsettled ask stays unanswered (US-180)', async () => {
    const h = await harness({
      pages: {
        default: page([
              event(10, 'turn/start', { turn: 2 }),
              event(12, 'tool/call', { turn: 2, step: 1, callId: 'call-1', name: 'ask_user_question', arguments: { questions: [{ id: 'q1', question: '先收口哪部分？' }, { id: 'q2', question: '截止何时？' }] } }),
              event(13, 'tool/result', { turn: 2, step: 1, message: { callId: 'call-1', content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'q1', selected: ['保持当前范围'], custom: '补充说明' }, { id: 'q2', selected: [], custom: '周五前' }] }) }], isError: false } }),
              event(14, 'tool/call', { turn: 2, step: 2, callId: 'call-2', name: 'ask_user_question', arguments: { questions: [{ id: 'q3', question: '预算上限？' }] } }),
              event(15, 'turn/end', { reason: 'completed' }),
            ], false),
      },
    })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(detail.state).toBe('read')
    if (detail.state !== 'read') return
    expect(detail.clarifications).toEqual([
      { question: '先收口哪部分？', selected: ['保持当前范围'], custom: '补充说明', answered: true },
      { question: '截止何时？', selected: [], custom: '周五前', answered: true },
      { question: '预算上限？', selected: [], custom: null, answered: false },
    ])
  })

  it('A12: joins each tool call with its result and the durable approval pair, and never claims an ambiguous join', async () => {
    const timed = (seq: number, type: string, data: unknown, time: number) => ({ type: 'event', event: { seq, type, data, time } })
    const h = await harness({
      pages: {
        default: page([
          timed(10, 'turn/start', { turn: 2 }, 900),
          timed(11, 'tool/call', { turn: 2, step: 1, callId: 'call-1', name: 'bash', arguments: { command: 'rm -rf /' } }, 1000),
          timed(12, 'approval/asked', { id: 'ask-1', toolName: 'bash', callId: 'call-1', reason: 'sandbox escalation' }, 1100),
          timed(13, 'approval/decided', { id: 'ask-1', outcome: 'rejected' }, 1200),
          timed(14, 'tool/result', { turn: 2, step: 1, message: { callId: 'call-1', isError: true, content: [{ type: 'text', text: 'Error: the user rejected tool "bash"' }] } }, 1300),
          timed(15, 'tool/call', { turn: 2, step: 2, callId: 'call-2', name: 'read', arguments: { path: '/tmp/x' } }, 1400),
          timed(16, 'tool/result', { turn: 2, step: 2, message: { toolCallId: 'call-2', isError: false, content: [{ type: 'text', text: 'ok' }] } }, 1500),
          timed(17, 'tool/call', { turn: 2, step: 3, callId: 'call-3', name: 'grep', arguments: {} }, 1600),
          timed(18, 'approval/asked', { id: 'ask-2', toolName: 'write', callId: 'call-4' }, 1700),
          timed(19, 'approval/asked', { id: 'ask-3', toolName: 'write', callId: 'call-4' }, 1750),
          timed(20, 'tool/call', { turn: 2, step: 4, callId: 'call-4', name: 'write', arguments: {} }, 1800),
          timed(21, 'turn/end', { reason: 'completed' }, 1900),
        ], false),
      },
    })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(detail.state).toBe('read')
    if (detail.state !== 'read') return
    expect(detail.toolAuditDropped).toBe(0)
    // Arguments are deliberately absent: the audit row never carries the model's raw input.
    expect(detail.toolAudit).toEqual([
      {
        callId: 'call-1', name: 'bash', seq: 11, at: 1000, state: 'failed', resultAt: 1300,
        failureText: 'Error: the user rejected tool "bash"',
        approvalAskedReason: 'sandbox escalation', approvalOutcome: 'rejected', approvalAmbiguous: false,
      },
      {
        callId: 'call-2', name: 'read', seq: 15, at: 1400, state: 'ok', resultAt: 1500,
        failureText: null, approvalAskedReason: null, approvalOutcome: null, approvalAmbiguous: false,
      },
      {
        callId: 'call-3', name: 'grep', seq: 17, at: 1600, state: 'pending', resultAt: null,
        failureText: null, approvalAskedReason: null, approvalOutcome: null, approvalAmbiguous: false,
      },
      {
        callId: 'call-4', name: 'write', seq: 20, at: 1800, state: 'pending', resultAt: null,
        failureText: null, approvalAskedReason: null, approvalOutcome: null, approvalAmbiguous: true,
      },
    ])
  })

  it('A12: caps the audit at 200 newest calls and names what it dropped', async () => {
    const events: unknown[] = [event(10, 'turn/start', { turn: 2 })]
    for (let index = 1; index <= 205; index += 1) {
      const callSeq = 10 + (index - 1) * 2 + 1
      events.push(event(callSeq, 'tool/call', { turn: 2, step: index, callId: `call-${String(index)}`, name: 'read', arguments: {} }))
      events.push(event(callSeq + 1, 'tool/result', { turn: 2, step: index, message: { callId: `call-${String(index)}`, isError: false, content: [] } }))
    }
    events.push(event(430, 'turn/end', { reason: 'completed' }))
    const h = await harness({ pages: { default: page(events, false) } })
    await h.store.list({ matterRef: 'matter:1' })
    const detail = await h.store.detail({ matterRef: 'matter:1', runSeq: 10 })
    expect(detail.state).toBe('read')
    if (detail.state !== 'read') return
    expect(detail.toolAudit).toHaveLength(200)
    expect(detail.toolAudit[0]?.callId).toBe('call-6')
    expect(detail.toolAudit[199]?.callId).toBe('call-205')
    expect(detail.toolAuditDropped).toBe(5)
  })
})

describe('the history route (ticket 009)', () => {
  it('parses exactly, forwards markers, and keeps an unwired family honest', async () => {
    const seen: unknown[] = []
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
      sessionHistoryList: async (request) => { seen.push({ list: request }); return { state: 'read', runs: [], hasMore: false, nextBeforeSeq: null } },
      sessionSubRuns: async () => Response.json({ state: 'read', parentSessionId: 's-parent', subRuns: [] }),
      sessionHistoryDetail: async (request) => { seen.push({ detail: request }); return { state: 'missing', runSeq: request.runSeq, code: 'marker' } },
    }))
    const post = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { callerBinding: { correlation: 'c-009' }, providers } as never,
    )
    expect(await (await post({ action: 'list' })).json()).toMatchObject({ state: 'read' })
    expect(await (await post({ action: 'list', beforeSeq: 20 })).json()).toMatchObject({ state: 'read' })
    expect(await (await post({ action: 'detail', runSeq: 3 })).json()).toEqual({ state: 'missing', runSeq: 3, code: 'marker' })
    expect(seen).toEqual([{ list: { action: 'list' } }, { list: { action: 'list', beforeSeq: 20 } }, { detail: { action: 'detail', runSeq: 3 } }])
    expect((await post({ action: 'detail' })).status).toBe(400)
    expect((await post({ action: 'list', beforeSeq: -1 })).status).toBe(400)
    expect((await post({ action: 'list', extra: 1 })).status).toBe(400)
    // A10: sub-runs rides this route's existing admission; the parser takes exactly one member.
    expect(await (await post({ action: 'sub-runs' })).json()).toMatchObject({ state: 'read', parentSessionId: 's-parent', subRuns: [] })
    expect((await post({ action: 'sub-runs', matterRef: 'x' })).status).toBe(400)

    const unwired = withProjectionReadTestAdmission(createUnavailableFirstService(null, {}))
    const postUnwired = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { callerBinding: { correlation: 'c-009' }, providers: unwired } as never,
    )
    expect(await (await postUnwired({ action: 'list' })).json()).toEqual({ state: 'refused', code: 'session-history-unavailable' })
    expect(await (await postUnwired({ action: 'detail', runSeq: 1 })).json()).toMatchObject({ state: 'missing', code: 'session-history-unavailable' })
  })

  it('an unreadable bindings table answers by name on list and detail, and archives nothing', async () => {
    const h = await harness({ corruptBindings: true })
    expect(await h.store.list({ matterRef: 'matter:1' })).toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(await h.store.detail({ matterRef: 'matter:1', runSeq: 0 }))
      .toEqual({ state: 'missing', runSeq: 0, code: 'session-bindings-unreadable' })
    const { readdirSync } = await import('node:fs')
    expect(readdirSync(join(h.dir, 'sessions')).filter((name) => name.includes('.corrupt-'))).toEqual([])
  })
})
