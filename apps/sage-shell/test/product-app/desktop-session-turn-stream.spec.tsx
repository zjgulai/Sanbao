/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'
import type { DesktopTurnStream } from '../../src/product/app/desktop/session/session-turns.js'
import type { DesktopApprovals, DesktopClarifications } from '../../src/product/app/desktop/session/session.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function renderSession(overrides: Partial<DesktopSessionViewProps> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  const props = {
    title: '会话',
    execution: 'idle' as const,
    lastTurnEnd: 'completed' as const,
    paused: false,
    streamBroken: false,
    messages: [
      { role: 'user' as const, text: '查一下库存' },
      { role: 'assistant' as const, text: '库存充足' },
    ],
    messageEditableRefs: ['req-1', null],
    ...overrides,
  }
  act(() => { root.render(createElement(DesktopSessionView, props)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function visibleText(node: ParentNode): string {
  const clone = node.cloneNode(true) as HTMLElement
  for (const el of clone.querySelectorAll('[data-tech-detail]')) el.remove()
  return clone.textContent ?? ''
}

const TURNS: readonly DesktopTurnStream[] = [{
  runSeq: 10, turn: 1, startedAt: 100, endedAt: 200, endKind: 'completed', endError: null,
  partsTruncated: false,
  parts: [
    { kind: 'user', requestId: 'req-1', text: '查一下库存', files: [], seq: 9 },
    { kind: 'reasoning', turn: 1, step: 1, text: '需要先读表', interrupted: false, seq: 11 },
    { kind: 'tool', callId: 'call-1', name: 'read', file: 'stock.md', turn: 1, step: 1,
      state: 'done', startedAt: 110, endedAt: 120, added: null, removed: null, hunks: [],
      resultType: 'text', resultText: 'ok', seq: 12 },
    { kind: 'tool', callId: 'call-2', name: 'ask_user_question', file: null, turn: 1, step: 1,
      state: 'done', startedAt: 121, endedAt: 122, added: null, removed: null, hunks: [],
      resultType: null, resultText: null, seq: 13 },
    { kind: 'text', turn: 1, step: 1, text: '库存充足', interrupted: false, seq: 14 },
  ],
}]

const PENDING_APPROVAL: DesktopApprovals = {
  state: 'read', code: null,
  pending: [{ requestId: 'ap-1', toolName: 'write', callId: 'call-1', reason: '需要写文件', withdrawable: true }],
}

const PENDING_CLARIFICATION: DesktopClarifications = {
  state: 'read', code: null, deferred: [], receipts: [],
  pending: [{
    requestId: 'cl-1', run: { runSeq: 10, turn: 1 }, raisedAt: '2026-11-20T00:00:00Z',
    questions: [{
      questionId: 'q1', question: '选哪个仓库？', header: null, detail: null,
      options: [{ label: '华东', description: null }], multiSelect: false,
      intentKind: null, approveLabel: null,
    }],
  }],
}

describe('Phase B unified conversation assembly in DesktopSessionView (CUX-08 / W8-B)', () => {
  it('renders durable turn nodes in order without duplicating covered flat rows', () => {
    const node = renderSession({ turns: TURNS })
    expect(node.querySelectorAll('.user-message')).toHaveLength(1)
    expect(node.querySelectorAll('.assistant-message.sage-chat-answer')).toHaveLength(1)
    expect(node.querySelector('.reply-body')?.textContent).toBe('库存充足')
    const turnStatus = node.querySelector('.session-turn-status[data-turn="1"]')!
    expect(turnStatus).not.toBeNull()
    expect(turnStatus.querySelectorAll('.session-step-row')).toHaveLength(2)
    expect(turnStatus.querySelector('[data-step-ref="call-1"] .session-step-verb')?.textContent).toBe('查看资料')
    expect(turnStatus.querySelector('[data-step-ref="call-1"] [data-tech-detail="true"]')?.textContent).toContain('read · stock.md')
    expect(turnStatus.querySelector('.reasoning-block')?.textContent).toContain('需要先读表')
  })

  it('surfaces a pending approval in the single Action Dock and marks last turn status requires-action', () => {
    const node = renderSession({ turns: TURNS, approvals: PENDING_APPROVAL })
    expect(node.querySelector('.session-pending')).toBeNull()
    expect(node.querySelector('.session-turn-status')?.getAttribute('data-status')).toBe('requires-action')
    const dock = node.querySelector('.sage-action-dock[data-dock-kind="approval"]')
    expect(dock).not.toBeNull()
    expect(dock?.getAttribute('data-approval-tool')).toBe('write')
    expect(dock?.textContent).toContain('生成文件')
  })

  it('surfaces an unanchored approval in the Action Dock', () => {
    const node = renderSession({
      turns: TURNS,
      approvals: { ...PENDING_APPROVAL, pending: [{ requestId: 'ap-2', toolName: 'exec', callId: null, reason: null, withdrawable: false }] },
    })
    const dock = node.querySelector('.sage-action-dock[data-dock-kind="approval"]')
    expect(dock?.getAttribute('data-approval-tool')).toBe('exec')
    expect(dock?.textContent).toContain('处理数据')
  })

  it('surfaces a pending clarification in the Action Dock and marks turn status requires-action', () => {
    const node = renderSession({ turns: TURNS, clarifications: PENDING_CLARIFICATION })
    expect(node.querySelector('.session-turn-status')?.getAttribute('data-status')).toBe('requires-action')
    const dock = node.querySelector('.sage-action-dock[data-dock-kind="clarification"]')
    expect(dock?.textContent).toContain('选哪个仓库？')
  })

  it('keeps a clarification from another run reachable in the Action Dock', () => {
    const node = renderSession({
      turns: TURNS,
      clarifications: {
        ...PENDING_CLARIFICATION,
        pending: [{ ...PENDING_CLARIFICATION.pending[0]!, run: { runSeq: 999, turn: 9 } }],
      },
    })
    expect(node.querySelector('.sage-action-dock[data-dock-kind="clarification"]')?.textContent).toContain('选哪个仓库？')
  })

  it('renders an uncovered echo after the turns instead of dropping it', () => {
    const node = renderSession({
      turns: TURNS,
      messages: [
        { role: 'user' as const, text: '查一下库存' },
        { role: 'assistant' as const, text: '库存充足' },
        { role: 'user' as const, text: '再查一下领英' },
      ],
      messageEditableRefs: ['req-1', null, 'req-2'],
    })
    const bubbles = node.querySelectorAll('.user-message')
    expect(bubbles).toHaveLength(2)
    expect(bubbles[1]?.textContent).toContain('再查一下领英')
    const status = node.querySelector('[data-node-kind="turn-status"]')!
    const lastBubble = bubbles[bubbles.length - 1]!
    expect(status.compareDocumentPosition(lastBubble) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('prepends an uncovered echo the log clock proves older than the turn window', () => {
    const node = renderSession({
      turns: TURNS,
      messages: [
        { role: 'user' as const, text: '窗口之前的提问', at: '1970-01-01T00:00:00.000Z' },
        { role: 'user' as const, text: '查一下库存' },
        { role: 'assistant' as const, text: '库存充足' },
        { role: 'user' as const, text: '再查一下领英' },
      ],
      messageEditableRefs: ['req-old', 'req-1', null, 'req-2'],
    })
    const status = node.querySelector('[data-node-kind="turn-status"]')!
    const bubbles = [...node.querySelectorAll('.user-message')]
    expect(bubbles).toHaveLength(3)
    expect(bubbles[0]!.textContent).toContain('窗口之前的提问')
    expect(status.compareDocumentPosition(bubbles[0]!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    expect(bubbles[2]!.textContent).toContain('再查一下领英')
    expect(status.compareDocumentPosition(bubbles[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('falls back to the flat transcript when turns are absent or empty', () => {
    const absent = renderSession()
    expect(absent.querySelector('[data-node-kind="turn-status"]')).toBeNull()
    expect(absent.querySelectorAll('.user-message')).toHaveLength(1)
    expect(absent.querySelectorAll('.assistant-message')).toHaveLength(1)
    const empty = renderSession({ turns: [] })
    expect(empty.querySelector('[data-node-kind="turn-status"]')).toBeNull()
    expect(empty.querySelector('.reply-body')?.textContent).toBe('库存充足')
  })

  it('keeps cold-loaded historical lapsed facts in the tail while pending waits sit in the Action Dock', () => {
    const node = renderSession({
      turns: TURNS,
      approvals: {
        ...PENDING_APPROVAL,
        lapsed: [{ requestId: 'ap-0', toolName: 'exec', callId: null, reason: null, withdrawable: false, lapse: 'gone' }],
      },
    })
    expect(node.querySelector('.sage-action-dock')?.getAttribute('data-approval-tool')).toBe('write')
    expect(node.querySelector('.conversation-tail')?.textContent).toContain('已失效')
  })

  it('keeps engineering names and diff counts out of the default DOM (X-C02, ADR-0546 §6.3)', () => {
    const engineeringTurns: readonly DesktopTurnStream[] = [{
      runSeq: 20, turn: 2, startedAt: 300, endedAt: 400, endKind: 'completed', endError: null,
      partsTruncated: false,
      parts: [
        { kind: 'user', requestId: 'req-2', text: '改一下标题', files: [], seq: 19 },
        { kind: 'tool', callId: 'call-3', name: 'bash', file: 'run.sh', turn: 2, step: 1,
          state: 'running', startedAt: 310, endedAt: null, added: null, removed: null, hunks: [],
          resultType: null, resultText: null, seq: 20 },
        { kind: 'tool', callId: 'call-4', name: 'apply_patch', file: 'listing.csv', turn: 2, step: 2,
          state: 'done', startedAt: 320, endedAt: 330, added: 12, removed: 4, hunks: [],
          resultType: null, resultText: null, seq: 21 },
      ],
    }]
    const node = renderSession({ turns: engineeringTurns })
    const defaultText = visibleText(node.querySelector('.session-turn-status')!)
    expect(defaultText).not.toContain('bash')
    expect(defaultText).not.toContain('apply_patch')
    expect(defaultText).not.toContain('+12')
    expect(defaultText).not.toContain('-4')
    expect(defaultText).not.toContain('tokens')
    expect(defaultText).toContain('处理数据')
    expect(defaultText).toContain('修改文件')
    expect(defaultText).toContain('进行中')
    expect(defaultText).toContain('完成')
    expect(node.querySelector('[data-step-ref="call-3"] [data-tech-detail="true"]')?.textContent).toContain('bash')
    expect(node.querySelector('[data-step-ref="call-4"] [data-tech-detail="true"]')?.textContent).toContain('+12 -4')
  })
})
