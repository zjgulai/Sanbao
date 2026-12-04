/** @vitest-environment jsdom */
/** A16 (ADR-0501): the two user-facing halves of the experience loop — the failure clusters on
 *  the orchestration page and the proposal approval in 设置 › 记忆. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OrchestrationEvolutionSection } from '../../src/product/app/desktop/experts/orchestration-evolution-section.js'
import { MemoryPane } from '../../src/product/app/desktop/settings/settings-memory-pane.js'
import type { DesktopPlaybookRun } from '../../src/product/app/desktop/client/client.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

function mount(node: React.ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return { container }
}

function button(scope: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find((item) => item.getAttribute('aria-label') === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

const RUNS: readonly DesktopPlaybookRun[] = [{
  runRef: 'run:1', playbookRef: 'book-1', playbookName: '新品上架', stepCount: 2, startedAt: '2026-11-19T09:00:00.000Z',
  steps: [
    { ordinal: 1, instruction: '拉取竞品', expertRef: 'expert-1', status: 'failed', outputRef: null, reason: 'turn-timeout', startedAt: '2026-11-19T09:00:00.000Z', endedAt: '2026-11-19T09:05:00.000Z' },
    { ordinal: 2, instruction: '生成 Listing', expertRef: null, status: 'succeeded', outputRef: 'out:1', reason: null, startedAt: null, endedAt: null },
  ],
}]

describe('A16 orchestration failure clusters', () => {
  it('shows the cluster and creates a proposal from the edited draft', async () => {
    const calls: Array<{ body?: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined })
      return Response.json({ state: 'saved', entity: 'proposal', id: 'PROP-AAAAAAAA', savedAt: '2026-11-19T00:00:00.000Z' })
    }))
    const { container } = mount(createElement(OrchestrationEvolutionSection, { runs: RUNS }))
    const section = container.querySelector('[aria-label="失败汇总与改进建议"]')!
    expect(section.textContent).toContain('turn-timeout')
    expect(section.textContent).toContain('1 次')

    await act(async () => { button(section as HTMLElement, '生成提案 turn-timeout').click() })
    const draft = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="提案内容 turn-timeout"]')!
    expect(draft.value).toContain('问题「turn-timeout」')
    const edited = '超时先检查网络与模型路由，再重试该步骤。'
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(draft, edited)
    await act(async () => { draft.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { button(section as HTMLElement, '保存提案 turn-timeout').click() })

    expect(calls[0]?.body).toEqual({
      action: 'proposal-create',
      clusterKey: 'turn-timeout',
      content: edited,
      sampleRefs: ['run:1#1'],
    })
    expect(section.textContent).toContain('已存为改进建议')
  })

  it('says no failed steps when the retained runs carry none', () => {
    const { container } = mount(createElement(OrchestrationEvolutionSection, { runs: [] }))
    expect(container.textContent).toContain('运行记录里没有失败的步骤')
  })
})

const PROPOSALS = [
  {
    proposalId: 'PROP-AAAAAAAA', clusterKey: 'turn-timeout', content: '超时先检查网络与模型路由。',
    sampleRefs: ['run:1#1'], status: 'draft', regressionEvidenceRef: null, promotedMemoryId: null,
    createdAt: '2026-11-19T09:00:00.000Z', updatedAt: '2026-11-19T09:00:00.000Z',
  },
  {
    proposalId: 'PROP-BBBBBBBB', clusterKey: 'expert-not-found', content: '专家引用失效时先重建步骤。',
    sampleRefs: [], status: 'promoted', regressionEvidenceRef: 'docs/eval/runs/2026-11-19-task-12.json',
    promotedMemoryId: 'MEM-A1B2C3D4', createdAt: '2026-11-18T09:00:00.000Z', updatedAt: '2026-11-19T09:00:00.000Z',
  },
] as const

function stubMemoryFetch(proposals: unknown) {
  const calls: Array<{ body?: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') {
      return Response.json({
        state: 'read',
        items: [],
        settings: { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true },
        proposals,
        capturedAt: '2026-11-19T00:00:00.000Z',
      })
    }
    calls.push({ body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined })
    return Response.json({ state: 'saved', entity: 'proposal', id: 'PROP-AAAAAAAA', savedAt: '2026-11-19T00:00:00.000Z' })
  }))
  return calls
}

describe('A16 memory proposals', () => {
  it('shows drafts and promoted proposals with their evidence and linked lesson', async () => {
    stubMemoryFetch(PROPOSALS)
    const { container } = mount(createElement(MemoryPane))
    await act(async () => {})
    await act(async () => {})
    const section = container.querySelector('[aria-label="经验建议"]')!
    expect(section.textContent).toContain('超时先检查网络与模型路由。')
    expect(section.textContent).toContain('草案')
    expect(section.textContent).toContain('已晋级 → MEM-A1B2C3D4')
    expect(section.textContent).toContain('docs/eval/runs/2026-11-19-task-12.json')
  })

  it('promotes only after an evidence reference is entered, and discards with one click', async () => {
    const calls = stubMemoryFetch(PROPOSALS)
    const { container } = mount(createElement(MemoryPane))
    await act(async () => {})
    await act(async () => {})
    const section = container.querySelector('[aria-label="经验建议"]') as HTMLElement

    const promote = button(section, '批准晋级 PROP-AAAAAAAA')
    expect(promote.disabled).toBe(true)
    const input = container.querySelector<HTMLInputElement>('input[aria-label="回归证据 PROP-AAAAAAAA"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'docs/eval/runs/2026-11-19-task-12.json')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(button(section, '批准晋级 PROP-AAAAAAAA').disabled).toBe(false)
    await act(async () => { button(section, '批准晋级 PROP-AAAAAAAA').click() })
    expect(calls[0]?.body).toEqual({
      action: 'proposal-promote',
      proposalId: 'PROP-AAAAAAAA',
      regressionEvidenceRef: 'docs/eval/runs/2026-11-19-task-12.json',
    })

    // W5: 丢弃 arms first — the write only fires on the confirm click.
    await act(async () => { button(section, '丢弃提案 PROP-AAAAAAAA').click() })
    expect(calls).toHaveLength(1)
    await act(async () => { button(section, '确认丢弃提案 PROP-AAAAAAAA').click() })
    expect(calls[1]?.body).toEqual({ action: 'proposal-discard', proposalId: 'PROP-AAAAAAAA' })
  })

  it('names an unreadable proposal ledger instead of showing an empty list', async () => {
    stubMemoryFetch(null)
    const { container } = mount(createElement(MemoryPane))
    await act(async () => {})
    await act(async () => {})
    expect(container.querySelector('[aria-label="经验建议"]')?.textContent).toContain('建议列表暂时没加载出来')
  })
})
