/** @vitest-environment jsdom */
/** X-C04 (ADR-0546 §6.3): the session-layer default-view banned-word gate. Five real
 *  states render through the same DesktopSessionView the product mounts; every visible
 *  text node outside a `[data-tech-detail]` subtree must speak business copy — no raw
 *  tool names, no KV/cache/tokens, no session ids or receipt numbers. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'
import { ClarificationPendingCard, ModelQueueCard } from '../../src/product/app/desktop/session/session-control-sections.js'
import { UserMessageItem } from '../../src/product/app/desktop/session/session-message-items.js'
import { SessionParallelSubRunsCard } from '../../src/product/app/desktop/session/session-parallel-subruns.js'
import { SessionReplyActions } from '../../src/product/app/desktop/session/session-reply-actions.js'
import { SessionHistoryBanner } from '../../src/product/app/desktop/session/session-history-banner.js'
import type { DesktopTurnStream } from '../../src/product/app/desktop/session/session-turns.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function renderSession(overrides: Partial<DesktopSessionViewProps> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  const props: DesktopSessionViewProps = {
    title: '校核事项',
    execution: 'idle',
    lastTurnEnd: null,
    paused: false,
    streamBroken: false,
    messages: [],
    ...overrides,
  }
  act(() => { root.render(createElement(DesktopSessionView, props)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

/** §6.3 banned words, plus the machine shapes the copy-voice file rules already reject.
 *  Word-boundary for ascii tokens so camelCase identifiers never match. */
const SESSION_BANNED = [
  /\bbash\b/u, /\bapply_patch\b/u, /\btool\b/u, /\btoken(s)?\b/u, /\bKV\b/u, /\bCache\b/u,
  /\bsessionId\b/u, /\bcallId\b/u, /\brunSeq\b/u, /遥测/u, /KV Cache/u, /缓存命中/u,
  /会话 ?ID/u, /\/dream/u,
  /\brequestId\b/u, /有效上下文指纹/u, /候选产物/u, /\bunsent\b/u, /\btoolCallId\b/u, /\bprovider\b/u,
  /回执\s+[a-z0-9:-]{6,}/iu, /记录号\s+[a-z0-9:-]{4,}/iu,
]

const BANNED_CHAR_ICONS = /[⑂⋯▾▸‹›↓↑×]/u

function visibleText(node: ParentNode): string {
  const clone = node.cloneNode(true) as HTMLElement
  for (const detail of clone.querySelectorAll('[data-tech-detail]')) detail.remove()
  return clone.textContent ?? ''
}

const TOOL_TURN: DesktopTurnStream = {
  runSeq: 1, turn: 1, startedAt: 100, endedAt: 200, endKind: 'completed', endError: null,
  partsTruncated: false,
  parts: [
    { kind: 'user', requestId: 'req-1', text: '查一下库存', files: [], seq: 0 },
    { kind: 'tool', callId: 'call-1', name: 'bash', file: 'run.sh', turn: 1, step: 1,
      state: 'done', startedAt: 110, endedAt: 120, added: 3, removed: 1, hunks: [],
      resultType: null, resultText: null, seq: 1 },
    { kind: 'tool', callId: 'call-2', name: 'apply_patch', file: 'listing.csv', turn: 1, step: 2,
      state: 'running', startedAt: 121, endedAt: null, added: null, removed: null, hunks: [],
      resultType: null, resultText: null, seq: 2 },
    { kind: 'text', turn: 1, step: 3, text: '库存数据已核对完毕。', interrupted: false, seq: 3 },
  ],
}

const FAILED_TURN: DesktopTurnStream = {
  runSeq: 2, turn: 1, startedAt: 100, endedAt: 200, endKind: 'error', endError: null,
  partsTruncated: false,
  parts: [
    { kind: 'user', requestId: 'req-2', text: '重试一次', files: [], seq: 0 },
    { kind: 'tool', callId: 'call-3', name: 'web_search', file: null, turn: 1, step: 1,
      state: 'failed', startedAt: 110, endedAt: 120, added: null, removed: null, hunks: [],
      resultType: null, resultText: null, seq: 1 },
  ],
}

function expectNoBannedWords(node: HTMLElement, label: string): void {
  const text = visibleText(node)
  const hits = SESSION_BANNED.filter((pattern) => pattern.test(text))
  expect(hits.map((pattern) => pattern.source), `${label}: banned words in default view — got ${JSON.stringify(text.slice(0, 200))}`).toEqual([])
}

describe('session default-view banned-word gate (X-C04, ADR-0546 §6.3)', () => {
  it('running with tool parts speaks verbs only', () => {
    const node = renderSession({ execution: 'executing', messages: [], turns: [TOOL_TURN] })
    expectNoBannedWords(node, 'running state')
    expect(node.textContent).toContain('处理数据')
    expect(node.textContent).toContain('修改文件')
  })

  it('completed with a reply and settled facts is clean', () => {
    const node = renderSession({
      execution: 'idle',
      messages: [
        { role: 'user', text: '查一下库存' },
        { role: 'assistant', text: '库存数据已核对完毕。' },
      ],
      turns: [TOOL_TURN],
    })
    expectNoBannedWords(node, 'completed state')
  })

  it('waiting for approval names the verb, not the tool', () => {
    const node = renderSession({
      execution: 'executing',
      messages: [],
      turns: [TOOL_TURN],
      approvals: { state: 'read', code: null, at: null, lapsed: [], receipts: [], pending: [{ requestId: 'approval:1', toolName: 'apply_patch', callId: 'call-2', reason: '需要写入 listing.csv', withdrawable: true, raisedAt: '2026-11-28T00:00:00Z' }] },
    })
    expectNoBannedWords(node, 'approval state')
  })

  it('failed turn shows one named failure, not the raw message twice', () => {
    const node = renderSession({
      execution: 'idle',
      lastTurnEnd: 'error',
      messages: [],
      turns: [FAILED_TURN],
      replyError: { code: 'TIMEOUT', message: 'upstream timeout after 30s' },
    })
    expectNoBannedWords(node, 'failed state')
    // The raw machine message must not reach the default view anywhere.
    expect(visibleText(node)).not.toContain('upstream timeout after 30s')
    // Exactly one named failure home in the transcript (the tail card); the turn row
    // carries only the pointer sentence.
    expect(node.querySelectorAll('.turn-failure-note')).toHaveLength(1)
  })

  it('empty state greets without engineering words', () => {
    const node = renderSession({ execution: 'idle', messages: [] })
    expectNoBannedWords(node, 'empty state')
    expect(node.querySelector('.session-empty')?.textContent).toContain('你好')
  })

  it('stream-broken fallback (flat transcript) stays clean', () => {
    const node = renderSession({
      execution: 'idle',
      streamBroken: true,
      messages: [
        { role: 'user', text: '查一下库存' },
        { role: 'assistant', text: '库存数据已核对完毕。' },
      ],
    })
    expectNoBannedWords(node, 'stream-broken state')
  })

  it('CUX-03: hides ModelQueue provider/failureCode and preserves primary CTA in ClarificationPendingCard', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    act(() => {
      root.render(createElement('div', null,
        createElement(ModelQueueCard, {
          queue: {
            state: 'read',
            verdict: 'retrying',
            verifyOnly: false,
            reason: 'rate-limit-window',
            retries: [{
              retryId: 'r-1', provider: 'provider:local', failureCode: 'rate-limited',
              attempt: 2, maxAttempts: 3, delayMs: 5000, started: false,
            }],
          },
        }),
        createElement(ClarificationPendingCard, {
          card: {
            requestId: 'clar-1',
            raisedAt: '2026-12-01T00:00:00Z',
            run: null,
            questions: [{
              questionId: 'q1',
              question: '目标站点？',
              header: null,
              detail: null,
              options: [{ label: '美国站', description: null }],
              multiSelect: false,
              intentKind: null,
              approveLabel: null,
            }],
          },
          onAnswer: async () => ({ ok: true, code: null, receiptState: 'accepted' }),
        }),
      ))
    })
    mounted.push(() => { act(() => root.unmount()); host.remove() })

    expectNoBannedWords(host, 'model-queue & clarification cards')
    const defaultText = visibleText(host)
    expect(defaultText).toContain('模型响应较慢，正在自动重连')
    expect(defaultText).not.toContain('provider:local')
    expect(defaultText).not.toContain('rate-limited')
    expect(defaultText).not.toContain('rate-limit-window')
    expect(host.querySelector('[data-tech-detail]')?.textContent).toContain('provider:local')
    expect(host.querySelector('[data-tech-detail]')?.textContent).toContain('rate-limited')
    expect(host.querySelector('.clarification-footer button.primary-button')?.textContent).toBe('发送答案')
  })

  it('CUX-03: cleans UserMessageItem unsent/fingerprint leaks and SessionReplyActions char icons', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('side')) return Response.json({ state: 'created', item: { sideChatId: 'side-secret-9', sessionId: 'sess-9', atSeq: 1, createdAt: '2026-12-01T00:00:00Z', execution: 'idle', lastTurnEnd: null } })
      return Response.json({ state: 'accepted', requestId: 'req-secret-999' })
    }))
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    let latestNote = ''
    const renderActionsAndUser = (menuOpen: boolean) => {
      root.render(createElement('div', null,
        createElement(UserMessageItem, {
          text: '请核对价格\n<sage_context_bar>\n【EffectiveContext sha256:abcdef012345 · sources:workspace,memory:m1】\n</sage_context_bar>',
          messageRef: 'msg-1',
          initialRecord: {
            editId: 'edit-9',
            messageRef: 'msg-1',
            originalText: '请核对价格',
            activeVersion: 1,
            versions: [{ version: 1, text: '修订价格', savedAt: '2026-12-01T00:00:00Z', requestId: 'req-edit-9', submission: 'unsent', submittedAt: null, code: null }],
          },
        }),
        createElement(SessionReplyActions, {
          text: '建议先核对利润表。',
          matterRef: 'matter:one',
          sessionId: 'sess-1',
          forkTurn: 0,
          flagControls: false,
          assistantTurn: 0,
          assistantFlagged: false,
          onToggleAssistantFlag: () => {},
          menuOpen,
          onMenuOpenChange: () => {},
          note: latestNote,
          onNote: (next) => {
            latestNote = next
            act(() => renderActionsAndUser(menuOpen))
          },
          feedbackRequestId: null,
          onFeedbackRequestId: () => {},
        }),
      ))
    }
    act(() => { renderActionsAndUser(true) })
    mounted.push(() => { act(() => root.unmount()); host.remove() })

    expectNoBannedWords(host, 'user message & reply actions initial')
    expect(visibleText(host)).toContain('未发送')
    expect(visibleText(host)).not.toMatch(BANNED_CHAR_ICONS)
    expect(host.querySelector('button[aria-label="从回复新建侧聊"] svg')).not.toBeNull()
    expect(host.querySelector('button[aria-label="更多回复操作"] svg')).not.toBeNull()

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="评价回复"]')?.click()
    })
    expectNoBannedWords(host, 'after feedback vote')
    expect(latestNote).not.toContain('req-secret-999')

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="从回复新建侧聊"]')?.click()
    })
    expectNoBannedWords(host, 'after side chat fork')
    expect(latestNote).not.toContain('side-secret-9')
  })

  it('CUX-04: hides machine toolCallId and sessionId in SessionParallelSubRunsCard default view', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    act(() => {
      root.render(createElement(SessionParallelSubRunsCard, {
        sessionId: 'sess-main',
        executing: false,
        initialSubRuns: {
          state: 'read',
          parentSessionId: 'sess-main',
          subRuns: [{ sessionId: 'sub-secret-88', toolCallId: 'call_secret_77', state: 'running', excerpt: '正在检索欧洲站点法规' }],
        },
      }))
    })
    mounted.push(() => { act(() => root.unmount()); host.remove() })

    expectNoBannedWords(host, 'parallel subruns default view')
    const defaultText = visibleText(host)
    expect(defaultText).toContain('并行子任务 #1')
    expect(defaultText).not.toContain('call_secret_77')
    expect(defaultText).not.toContain('sub-secret-88')
    expect(host.querySelector('[data-tech-detail]')?.textContent).toContain('call_secret_77')
  })

  it('CUX-08: enforces 8-state copy honesty and zero character icons across session surfaces', () => {
    const states: readonly DesktopSessionViewProps[] = [
      { title: '1', execution: 'executing', lastTurnEnd: null, paused: false, streamBroken: false, messages: [], turns: [{ ...TOOL_TURN, endKind: null, endedAt: null }] },
      { title: '2', execution: 'idle', lastTurnEnd: null, paused: true, streamBroken: false, messages: [], turns: [TOOL_TURN] },
      { title: '3', execution: 'idle', lastTurnEnd: 'completed', paused: false, streamBroken: false, messages: [{ role: 'assistant', text: '完成汇报' }], turns: [TOOL_TURN] },
      {
        title: '4', execution: 'executing', lastTurnEnd: null, paused: false, streamBroken: false, messages: [],
        turns: [{ ...TOOL_TURN, endKind: null, endedAt: null }],
        approvals: { state: 'read', code: null, pending: [{ requestId: 'a-1', toolName: 'write', callId: 'call-2', reason: '保存报表', withdrawable: true }] },
      },
      {
        title: '5', execution: 'executing', lastTurnEnd: null, paused: false, streamBroken: false, messages: [],
        turns: [{ ...TOOL_TURN, endKind: null, endedAt: null }],
        clarifications: { state: 'read', code: null, deferred: [], receipts: [], pending: [{ requestId: 'c-1', run: { runSeq: 1, turn: 1 }, raisedAt: '2026-12-01T00:00:00Z', questions: [{ questionId: 'q1', question: '确认站点', header: null, detail: null, options: [{ label: '德国站', description: null }], multiSelect: false, intentKind: null, approveLabel: null }] }] },
      },
      { title: '6', execution: 'idle', lastTurnEnd: 'error', paused: false, streamBroken: false, messages: [], turns: [FAILED_TURN], replyError: { code: 'TIMEOUT', message: 'timeout' } },
      { title: '7', execution: 'idle', lastTurnEnd: 'aborted', paused: false, streamBroken: false, messages: [], turns: [{ ...TOOL_TURN, endKind: 'stopped', endedAt: 200 }] },
      { title: '8', execution: 'idle', lastTurnEnd: null, paused: false, streamBroken: true, messages: [{ role: 'user', text: '继续' }] },
    ]
    for (const [idx, props] of states.entries()) {
      const node = renderSession(props)
      expectNoBannedWords(node, `state-${String(idx + 1)}`)
      expect(visibleText(node)).not.toMatch(BANNED_CHAR_ICONS)
    }

    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const bannerHost = document.createElement('div')
    document.body.append(bannerHost)
    const root = createRoot(bannerHost)
    act(() => {
      root.render(createElement(SessionHistoryBanner, { turnsCount: 14, forceShow: true }))
    })
    mounted.push(() => { act(() => root.unmount()); bannerHost.remove() })
    expect(visibleText(bannerHost)).not.toMatch(BANNED_CHAR_ICONS)
    expect(bannerHost.querySelector('button[aria-label="加载更早对话记录"] svg')).not.toBeNull()
  })
})
