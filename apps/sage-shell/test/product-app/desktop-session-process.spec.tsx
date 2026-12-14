/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { groupProcessResults, groupResultsByTurn, ProcessResults, ProcessTrajectory, ProcessTurnDetails, processToolAction, processToolMeta } from '../../src/product/app/desktop/session/session-process.js'
import type { DesktopToolResult, DesktopToolResults, DesktopTurnProcess } from '../../src/product/app/desktop/session/session.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function result(resultId: string, tool: string, turn: number | null = 1, title = tool): DesktopToolResult {
  return { resultId, tool, title, at: '', turn, state: 'read', fields: [{ kind: 'text', text: 'OK' }] }
}

function render(node: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('A1 process assembly — tool class folding', () => {
  it('maps known tool names to classes and keeps unknown names in 其他 with the raw name', () => {
    expect(processToolMeta('bash').cls).toBe('shell')
    expect(processToolMeta('web_fetch').cls).toBe('search')
    expect(processToolMeta('ask_user_question').cls).toBe('question')
    expect(processToolMeta('grep').cls).toBe('file')
    expect(processToolMeta('mystery_tool').cls).toBe('other')
  })

  it('groups results in fixed class order and preserves fold order inside a group', () => {
    const groups = groupProcessResults([
      result('r1', 'web_fetch'), result('r2', 'bash'), result('r3', 'bash'),
      result('r4', 'unknown_x'), result('r5', 'ask_user_question'),
    ])
    expect(groups.map((group) => group.cls)).toEqual(['shell', 'search', 'question', 'other'])
    expect(groups[0]?.items.map((item) => item.resultId)).toEqual(['r2', 'r3'])
    expect(groups[3]?.label).toBe('其他')
  })
})

describe('A2 process assembly — turn grouping', () => {
  it('groups by the fold turn stamp in first-seen order and summarizes classes per turn', () => {
    const groups = groupResultsByTurn([
      result('r1', 'bash', 1), result('r2', 'web_fetch', 2), result('r3', 'bash', 1),
      result('r4', 'mystery', null),
    ])
    expect(groups.map((group) => group.turn)).toEqual([1, 2, null])
    expect(groups[0]?.label).toBe('第 1 回合')
    expect(groups[0]?.count).toBe(2)
    // B2 (ADR-0491 D8): the summary speaks actions — 处理数据/检索网页, not the class nouns.
    expect(groups[0]?.classSummary).toBe('处理数据×2')
    expect(groups[1]?.classSummary).toBe('检索网页×1')
    expect(groups[2]?.label).toBe('回合未记录')
    expect(groups[2]?.classes[0]?.cls).toBe('other')
    expect(groups[2]?.classSummary).toBe('其他工具×1')
  })

  it('quotes duration and steps only for the turn the turn-process projection describes', () => {
    const turnProcess = { turn: 2, durationMs: 303_000, endedAt: null, iterations: 27, retries: 0, fileWrites: [] } as DesktopTurnProcess
    const groups = groupResultsByTurn([result('r1', 'bash', 1), result('r2', 'bash', 2)], {
      turn: turnProcess.turn, durationMs: turnProcess.durationMs, iterations: turnProcess.iterations,
    })
    expect(groups[0]?.stats).toBeNull()
    expect(groups[1]?.stats).toBe('耗时 5m3s · 27 步')
  })
})

describe('A1+A2 process assembly — conversation tail groups', () => {
  const toolResults: DesktopToolResults = { state: 'read', results: [
    result('r1', 'bash', 1), result('r2', 'bash', 1), result('r3', 'web_search', 1),
    result('r4', 'bash', 2),
  ] }

  it('renders one collapsed disclosure per turn with honest counts and class summary', () => {
    const node = render(createElement(ProcessResults, { toolResults }))
    const section = node.querySelector('[aria-label="工具结果"]')
    expect(section?.textContent).toContain('工具结果（4）')
    const turns = node.querySelectorAll('details.process-turn')
    expect(turns).toHaveLength(2)
    expect(turns[0]?.getAttribute('data-process-turn')).toBe('1')
    expect(turns[0]?.hasAttribute('open')).toBe(false)
    expect(turns[0]?.querySelector('summary')?.textContent).toContain('第 1 回合 · 处理了 3 项')
    expect(turns[0]?.querySelector('summary')?.textContent).toContain('处理数据×2 · 检索网页×1')
    expect(turns[1]?.querySelector('summary')?.textContent).toContain('第 2 回合 · 处理了 1 项')
    // B2: item heads name the action, not the tool — the raw name stays in data-process-tool.
    expect(turns[0]?.querySelector('[data-process-tool="bash"] .tool-result-head')?.textContent).toBe('处理数据')
    expect(turns[0]?.querySelector('[data-process-tool="web_search"] .tool-result-head')?.textContent).toBe('检索网页')
    // Members stay in the DOM inside the disclosure — content is real, collapse is presentation.
    expect(node.textContent).toContain('OK')
  })

  it('keeps an unknown tool’s raw name as its head — no action is invented', () => {
    const node = render(createElement(ProcessResults, {
      toolResults: { state: 'read', results: [result('r9', 'mystery_tool', 1)] },
    }))
    expect(node.querySelector('[data-process-tool="mystery_tool"] .tool-result-head')?.textContent).toBe('mystery_tool')
    expect(processToolAction('mystery_tool')).toBeNull()
  })

  it('renders the compact inline form without a turn label (B2 reply-attached disclosure)', () => {
    const [group] = groupResultsByTurn(toolResults.results)
    expect(group).toBeDefined()
    const node = render(createElement(ProcessTurnDetails, { group: group!, compact: true }))
    const details = node.querySelector('details.process-turn.process-turn-inline')
    expect(details).not.toBeNull()
    expect(details?.querySelector('summary')?.textContent).toContain('处理了 3 项')
    expect(details?.querySelector('summary')?.textContent).not.toContain('第 1 回合')
    expect(details?.querySelector('summary')?.textContent).toContain('处理数据×2 · 检索网页×1')
  })

  it('excludeTurns keeps an inlined turn out of the tail section (B2)', () => {
    const node = render(createElement(ProcessResults, { toolResults, excludeTurns: [2] }))
    const turns = node.querySelectorAll('details.process-turn')
    expect(turns).toHaveLength(1)
    expect(turns[0]?.getAttribute('data-process-turn')).toBe('1')
    expect(node.querySelector('[aria-label="工具结果"] strong')?.textContent).toBe('工具结果（3）')
    // Excluding every turn renders nothing — the inline copy owns the facts.
    const bare = render(createElement(ProcessResults, { toolResults, excludeTurns: [1, 2] }))
    expect(bare.querySelector('[aria-label="工具结果"]')).toBeNull()
  })

  it('opens the turn groups while executing and shows live step stats on the active turn', () => {
    const turnProcess = { turn: 2, durationMs: null, endedAt: null, iterations: 5, retries: 0, fileWrites: [] } as DesktopTurnProcess
    const live = render(createElement(ProcessResults, { toolResults, turnProcess, live: true }))
    const turns = live.querySelectorAll('details.process-turn[open]')
    expect(turns).toHaveLength(2)
    expect(turns[1]?.textContent).toContain('5 步')
    expect(turns[0]?.textContent).not.toContain('步')
  })

  it('names an unavailable read with its reason instead of rendering emptiness', () => {
    const node = render(createElement(ProcessResults, {
      toolResults: { state: 'unavailable', reason: 'tool-results-provider-unavailable' },
    }))
    expect(node.textContent).toContain('工具结果暂时读不出来——不据此断言无结果。')
    expect(node.querySelector('details.process-turn')).toBeNull()
  })

  it('renders nothing for a verified-empty read', () => {
    const node = render(createElement(ProcessResults, { toolResults: { state: 'read', results: [] } }))
    expect(node.querySelector('[aria-label="工具结果"]')).toBeNull()
    expect(node.textContent).toBe('')
  })
})

describe('A1+A2 process assembly — 进度 trajectory view', () => {
  it('renders every turn and class flat with all items visible — the whole real record', () => {
    const node = render(createElement(ProcessTrajectory, {
      toolResults: { state: 'read', results: [result('r1', 'bash', 1), result('r2', 'web_fetch', 1)] },
    }))
    const trajectory = node.querySelector('.process-trajectory')
    expect(trajectory).not.toBeNull()
    expect(node.querySelectorAll('.process-trajectory-turn')).toHaveLength(1)
    expect(node.querySelectorAll('.process-trajectory li.tool-result-row')).toHaveLength(2)
    expect(node.querySelector('.process-trajectory details')).toBeNull()
    expect(node.textContent).toContain('第 1 回合 · 处理了 2 项')
  })

  it('states verified-empty honestly and names unavailable reads', () => {
    const empty = render(createElement(ProcessTrajectory, { toolResults: { state: 'read', results: [] } }))
    expect(empty.textContent).toContain('本会话暂无工具执行记录')
    const down = render(createElement(ProcessTrajectory, {
      toolResults: { state: 'unavailable', reason: 'x' },
    }))
    expect(down.textContent).toContain('工具结果暂时读不出来——不据此断言无结果。')
  })
})

describe('UI-T14 — fallback fields render a collapsed diagnostic, never a blank card', () => {
  it('keeps the row, names the degradation and folds the sanitized detail by default', () => {
    const toolResults: DesktopToolResults = {
      state: 'read',
      results: [{
        resultId: 'r1', tool: 'erp', title: '仓库回传', at: '', turn: 1, state: 'read',
        fields: [{ kind: 'fallback', code: 'tool-result-shape-fallback', techDetail: '表格行含多余单元格 · kind=table' }],
      }],
    }
    const node = render(createElement(ProcessResults, { toolResults }))
    expect(node.textContent).toContain('仓库回传')
    expect(node.textContent).toContain('这部分结果结构与预期不符，已降级展示（内容未丢弃）。')
    const details = node.querySelector<HTMLDetailsElement>('details.sage-tech-detail-flat')
    expect(details).not.toBeNull()
    expect(details!.dataset.techDetail).toBe('true')
    expect(details!.open).toBe(false)
    expect(details!.textContent).toContain('表格行含多余单元格')
    expect(node.querySelector('[data-reason="tool-result-shape-fallback"]')).not.toBeNull()
  })
})
