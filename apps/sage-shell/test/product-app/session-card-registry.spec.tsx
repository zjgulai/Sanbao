/** @vitest-environment jsdom */
/** X-C06 (ADR-0546 §4.4): the card registry. Every registered kind gets a component
 *  test; the unknown-kind branch renders nothing and never the raw JSON (C10's honest
 *  absence). Keys and copy come from the assembly (X-C05) — the registry only maps. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { assembleConversation, type ConversationNode } from '../../src/product/app/desktop/session/session-assembly.js'
import { renderConversationNodes, renderNode, type RenderNodeContext } from '../../src/product/app/desktop/session/session-card-registry.js'
import { SessionArtifactCard, SessionArtifactGroup } from '../../src/product/app/desktop/session/session-artifact-card.js'
import { SessionTurnStatus } from '../../src/product/app/desktop/session/session-turn-status.js'
import { SessionReceiptLine } from '../../src/product/app/desktop/session/session-receipt-line.js'
import { SessionFailureCard } from '../../src/product/app/desktop/session/session-failure-card.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function render(element: React.ReactNode): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const TURNS = [{
  runSeq: 1, turn: 1, startedAt: 1_000, endedAt: 4_000, endKind: 'completed', endError: null,
  partsTruncated: false,
  parts: [
    { kind: 'user' as const, requestId: 'req-1', text: '查库存', files: [], seq: 0 },
    { kind: 'tool' as const, callId: 'c1', name: 'bash', file: 'run.sh', turn: 1, step: 1,
      state: 'done' as const, startedAt: 1_100, endedAt: 1_200, added: null, removed: null, hunks: [],
      resultType: null, resultText: null, seq: 1 },
    { kind: 'text' as const, turn: 1, step: 2, text: '库存充足。', interrupted: false, seq: 2 },
  ],
}]

describe('turn-status card', () => {
  it('completed headline collapses the stats; steps live in the disclosure', () => {
    const nodes = assembleConversation({ executing: false, turns: TURNS })
    const status = nodes.find((node) => node.kind === 'turn-status')
    const node = render(createElement(SessionTurnStatus, { node: status! }))
    expect(node.querySelector('.session-turn-headline')?.textContent).toContain('已完成')
    expect(node.querySelector('.session-turn-headline')?.textContent).not.toContain('查阅 0')
    const steps = node.querySelector<HTMLElement>('.session-turn-steps')
    expect(steps?.querySelectorAll('.session-step-row')).toHaveLength(1)
    // Steps are collapsed by default — content is real, collapse is presentation.
    expect(steps?.querySelector('.session-step-row')?.textContent).toContain('处理数据')
    expect(steps?.getAttribute('open')).toBeNull()
  })
  it('running headline names the live verb; no steps means no disclosure', () => {
    const nodes = assembleConversation({
      executing: true,
      turns: [{
        ...TURNS[0]!, endKind: null, endedAt: null,
        parts: [
          { kind: 'user', requestId: 'req-1', text: '查库存', files: [], seq: 0 },
          { kind: 'tool', callId: 'c1', name: 'read', file: '/tmp/stock.csv', turn: 1, step: 1,
            state: 'running', startedAt: 1_100, endedAt: null, added: null, removed: null, hunks: [],
            resultType: null, resultText: null, seq: 1 },
        ],
      }],
    })
    const status = nodes.find((node) => node.kind === 'turn-status')
    const node = render(createElement(SessionTurnStatus, { node: status! }))
    expect(node.querySelector('.session-turn-headline')?.textContent).toBe('正在查看资料：stock.csv')
    expect(node.querySelector('.session-turn-steps')).not.toBeNull()
  })
})

describe('receipt line', () => {
  it('renders the settled wording; requestId rides data-*, never the text', () => {
    const nodes = assembleConversation({
      executing: false, turns: TURNS,
      approvalReceipts: [{ requestId: 'ap-9', outcome: 'allowed-once', submittedAt: '2026-11-28T00:00:00Z', verifyOnly: false }],
    })
    const receipt = nodes.find((node) => node.kind === 'receipt')
    const node = render(createElement(SessionReceiptLine, { node: receipt! }))
    expect(node.querySelector('.session-receipt-text')?.textContent).toContain('允许这一次')
    expect(node.querySelector('.session-receipt-line')?.getAttribute('data-request-id')).toBe('ap-9')
    expect(node.textContent).not.toContain('ap-9')
  })
})

describe('failure card', () => {
  it('retry only with the wire action; actions call back through the registry consumer', () => {
    const nodes = assembleConversation({
      executing: false, replyActions: ['retry'],
      turns: [{ ...TURNS[0]!, endKind: 'error', endedAt: 2_000 }],
    })
    const failure = nodes.find((node) => node.kind === 'failure')
    const node = render(createElement(SessionFailureCard, {
      node: failure!,
      onAction: (action) => { node.dataset.lastAction = action },
    }))
    expect(node.querySelectorAll('.session-failure-actions button')).toHaveLength(2)
    const retry = node.querySelector<HTMLButtonElement>('button[data-failure-action="retry"]')
    retry?.click()
    expect(node.dataset.lastAction).toBe('retry')
  })
  it('without retry action only 去设置 shows', () => {
    const nodes = assembleConversation({
      executing: false,
      turns: [{ ...TURNS[0]!, endKind: 'error', endedAt: 2_000 }],
    })
    const failure = nodes.find((node) => node.kind === 'failure')
    const node = render(createElement(SessionFailureCard, { node: failure! }))
    expect(node.querySelectorAll('.session-failure-actions button')).toHaveLength(1)
    expect(node.querySelector('button[data-failure-action="open-settings"]')?.textContent).toBe('去设置')
    expect(node.querySelectorAll('button[data-failure-action="retry"]')).toHaveLength(0)
  })
})

describe('registry dispatch', () => {
  const ctx: RenderNodeContext = {
    renderUser: (node) => createElement('div', { className: 'user-stub' }, node.text),
    renderAnswer: (node) => createElement('div', { className: 'answer-stub' }, node.markdown),
  }

  it('dispatches every kind through renderNode', () => {
    const nodes = assembleConversation({
      executing: false,
      turns: TURNS,
      artifacts: [{ artifactId: 'a-1', name: '汇总表.csv', kind: 'csv', bytes: 1536, state: 'ready' }],
      parallelSubRuns: {
        state: 'read',
        parentSessionId: 'sess-1',
        subRuns: [{ sessionId: 'sub-1', toolCallId: 'call_1', state: 'completed', excerpt: '完成' }],
      },
      deliveryAcceptance: {
        matterRef: 'm-1',
        summary: '待确认 1 份',
        verdict: 'pending',
        items: [{ name: '汇总表.csv', state: 'ready' }],
      },
      reviewReport: {
        report: {
          reportId: 'rep-1',
          matterId: 'm-1',
          artifactId: null,
          verdict: '通过',
          expertIds: [],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        findings: [],
      },
      modelQueue: { state: 'read', verdict: 'waiting', retries: [], verifyOnly: true, reason: null },
      commandResult: { command: '/help', title: '帮助', body: '指令列表', status: 'info' },
      approvalReceipts: [{ requestId: 'ap-9', outcome: 'allowed-once', submittedAt: '2026-11-28T08:30:00Z', verifyOnly: false }],
      suggestions: ['继续排查'],
      historyGap: { beforeSeq: 12, hiddenCount: 4 },
    })
    const richCtx: RenderNodeContext = {
      ...ctx,
      onSelectSuggestion: () => {},
      onLoadEarlierHistory: () => {},
    }
    for (const node of nodes) {
      const out = renderNode(node, richCtx)
      expect(out, `${node.kind} must produce a card`).not.toBeNull()
    }
  })

  it('CUX-04: disables absent artifact open buttons and collapses >3 artifact cards', () => {
    const absentNode: Extract<ConversationNode, { kind: 'artifact' }> = {
      kind: 'artifact',
      key: 'a:missing',
      turn: 1,
      artifactRef: 'a:missing',
      title: '丢失报告.pdf',
      artifactType: 'pdf',
      state: 'absent',
      bytes: null,
      summary: null,
      techDetail: '/tmp/missing.pdf',
    }
    const absentEl = render(createElement(SessionArtifactCard, {
      node: absentNode,
      onPreview: () => {},
      onOpen: () => {},
    }))
    expect(absentEl.textContent).toContain('文件已不在原位置')
    expect(absentEl.querySelector<HTMLButtonElement>('button[aria-label="预览 丢失报告.pdf"]')?.disabled).toBe(true)
    expect(absentEl.querySelector<HTMLButtonElement>('button[aria-label="打开 丢失报告.pdf"]')?.disabled).toBe(true)

    const manyArtifacts: Extract<ConversationNode, { kind: 'artifact' }>[] = [1, 2, 3, 4].map((index) => ({
      kind: 'artifact',
      key: `a:${String(index)}`,
      turn: 1,
      artifactRef: `a:${String(index)}`,
      title: `成果_${String(index)}.csv`,
      artifactType: 'csv',
      state: 'ready',
      bytes: 1024,
      summary: '1 KB',
      techDetail: null,
    }))
    const groupEl = render(createElement(SessionArtifactGroup, { nodes: manyArtifacts }))
    expect(groupEl.querySelectorAll('.sage-artifact-card')).toHaveLength(3)
    const toggle = groupEl.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')
    expect(toggle?.textContent).toContain('展开其余 1 份')
    act(() => { toggle!.click() })
    expect(groupEl.querySelectorAll('.sage-artifact-card')).toHaveLength(4)

    const nodesRendered = renderConversationNodes(manyArtifacts)
    const wrappedEl = render(createElement('div', null, ...nodesRendered))
    expect(wrappedEl.querySelectorAll('[data-artifact-group="true"]')).toHaveLength(1)
  })

  it('CUX-04: renders formatted HH:mm + withdraw on receipt and tech-detail on failure & step-0 reasoning', () => {
    const nodes = assembleConversation({
      executing: true,
      turns: [{
        ...TURNS[0]!,
        endKind: null,
        endedAt: null,
        parts: [
          { kind: 'reasoning', turn: 1, step: 0, text: '先检查库存表格', interrupted: false, seq: 1 },
          { kind: 'tool', callId: 'c1', name: 'bash', file: 'run.sh', turn: 1, step: 1,
            state: 'running', startedAt: 1_100, endedAt: null, added: 2, removed: 1, hunks: [],
            resultType: null, resultText: null, seq: 2 },
        ],
      }],
    })
    const status = nodes.find((item) => item.kind === 'turn-status') as Extract<ConversationNode, { kind: 'turn-status' }>
    const statusEl = render(createElement(SessionTurnStatus, { node: status }))
    expect(statusEl.querySelector('[data-executing="true"]')).not.toBeNull()
    expect(statusEl.querySelector('.sage-status-dot')).not.toBeNull()
    expect(statusEl.querySelector('.session-step-reasoning')).not.toBeNull()

    const withdraw = vi.fn()
    const receiptEl = render(createElement(SessionReceiptLine, {
      node: {
        kind: 'receipt',
        key: 'r:ap-12',
        turn: 1,
        subject: 'approval',
        text: '允许这一次 · 已执行',
        at: '2026-12-01T08:05:00Z',
        withdrawable: true,
        requestId: 'ap-12',
      },
      onWithdraw: withdraw,
    }))
    expect(receiptEl.querySelector('.sage-receipt-time')?.textContent).toMatch(/^\d{2}:\d{2}$/u)
    act(() => { receiptEl.querySelector<HTMLButtonElement>('button[aria-label="撤回授权确认"]')?.click() })
    expect(withdraw).toHaveBeenCalledWith('ap-12')

    const failureEl = render(createElement(SessionFailureCard, {
      node: {
        kind: 'failure',
        key: 'failure:1:1',
        turn: 1,
        copy: { title: '这一步没有完成', body: '可以稍后重试，或查看技术详情', action: '重试' },
        actions: ['open-settings'],
        techDetail: 'ECONNRESET raw trace',
      },
    }))
    expect(failureEl.querySelector('.sage-failure-card [data-tech-detail="true"]')?.textContent).toContain('ECONNRESET raw trace')
  })

  it('unknown kind renders nothing and never JSON', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const forged = { kind: 'mystery-kind', key: 'x', text: '{"leak":true}' } as unknown as Parameters<typeof renderNode>[0]
    const out = renderNode(forged, ctx)
    expect(out).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mystery-kind'))
    warn.mockRestore()
  })
})
