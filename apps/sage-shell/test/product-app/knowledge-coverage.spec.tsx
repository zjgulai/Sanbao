/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { KnowledgeCoverageSection, type KnowledgeCoverageView } from '../../src/product/app/desktop/session/KnowledgeCoverageSection.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const COVERAGE: KnowledgeCoverageView = {
  queries: [
    { queryId: 'q1', libraryLabel: '内容审核规则库 v0.3', state: 'hit', hitCount: 3 },
    { queryId: 'q2', libraryLabel: '飞书 · 产品合规讨论区', state: 'partial' },
    { queryId: 'q3', libraryLabel: 'Amazon 医疗宣称政策', state: 'timeout' },
    { queryId: 'q4', libraryLabel: '未授权知识库', state: 'refused' },
    { queryId: 'q5', libraryLabel: '空结果知识库', state: 'no_hit' },
  ],
  sources: [
    { refId: 's1', label: '本地规则库卡 12', kind: 'verified_local' },
    { refId: 's2', label: 'Amazon 政策页', kind: 'external', url: 'https://sellercentral.amazon.com/help' },
  ],
  skills: [
    { skillId: 'sk1', label: '主图医疗宣称核查', state: 'loaded' },
    { skillId: 'sk2', label: 'OCR 禁词比对', state: 'supplemented' },
    { skillId: 'sk3', label: '类目禁词同步', state: 'unknown' },
  ],
}

function render(coverage: KnowledgeCoverageView, onOpenExternal?: (url: string) => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(KnowledgeCoverageSection, {
      coverage,
      ...(onOpenExternal === undefined ? {} : { onOpenExternal }),
    }))
  })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('UI-10 (T-W3-03) — knowledge query coverage', () => {
  it('renders every query state with the real coverage summary and no silent workspace fallback', () => {
    const node = render(COVERAGE)
    expect(node.textContent).toContain('已查 5 项 · 存在覆盖缺口')
    expect(node.textContent).toContain('未静默回退全工作区')
    expect(node.querySelector('[data-query-state="hit"]')?.textContent).toContain('有命中')
    expect(node.querySelector('[data-query-state="hit"]')?.textContent).toContain('搜索命中 3 条')
    expect(node.querySelector('[data-query-state="partial"]')?.textContent).toContain('部分结果')
    expect(node.querySelector('[data-query-state="timeout"]')?.textContent).toContain('超时')
    expect(node.querySelector('[data-query-state="refused"]')?.textContent).toContain('已拒绝')
    expect(node.querySelector('[data-query-state="no_hit"]')?.textContent).toContain('无命中')
  })

  it('grades sources: verified local source versus external link', async () => {
    const opened: string[] = []
    const node = render(COVERAGE, (url) => { opened.push(url) })
    expect(node.querySelector('[data-source-kind="verified_local"]')?.textContent).toContain('本地规则库卡 12')
    const external = node.querySelector<HTMLButtonElement>('button[data-source-kind="external"]')
    expect(external?.textContent).toContain('Amazon 政策页')
    await act(async () => { external!.click() })
    expect(opened).toEqual(['https://sellercentral.amazon.com/help'])
  })

  it('names the skills that were really loaded, supplied, or unknown', () => {
    const node = render(COVERAGE)
    expect(node.textContent).toContain('主图医疗宣称核查 · 已加载')
    expect(node.textContent).toContain('OCR 禁词比对 · 专家按需补充')
    expect(node.textContent).toContain('类目禁词同步 · 状态未知')
    expect(node.querySelector('[data-skill-state="unknown"]')).not.toBeNull()
  })

  it('states an empty query set instead of implying coverage', () => {
    const node = render({ queries: [], sources: [], skills: [] })
    expect(node.textContent).toContain('本次没有知识库查询记录')
    expect(node.textContent).toContain('覆盖完整')
    expect(node.textContent).toContain('未补充技能')
  })
})
