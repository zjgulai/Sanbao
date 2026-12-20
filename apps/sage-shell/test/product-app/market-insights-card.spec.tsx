/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MarketInsightsCard } from '../../src/product/app/desktop/session/MarketInsightsCard.js'
import type { MarketInsightItemDTO } from '../../src/domain/evo-contracts.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const ITEMS: readonly MarketInsightItemDTO[] = [
  {
    insightId: 'i-high',
    evidenceLevel: 'high_confidence',
    claimText: '夜间静音档位是德国卧室场景的核心决策点。',
    occurrenceRefs: [{ docId: 'doc-1', docTitle: 'Amazon.de 评论摘要', revisionId: 'rev-1', lineRange: [12, 18], excerpt: '68% 的五星评价提及夜间静音。' }],
  },
  {
    insightId: 'i-cases',
    evidenceLevel: 'supported_by_cases',
    caseCount: 4,
    claimText: '替换滤芯订阅折扣可提升首年复购。',
    occurrenceRefs: [{ docId: 'doc-2', docTitle: 'DTC 案例库', lineRange: [3, 9], excerpt: '4 家独立站复购率提升 11%–16%。' }],
  },
  {
    insightId: 'i-spec',
    evidenceLevel: 'speculative',
    claimText: '银色拉丝外观可能在高端家居渠道溢价更高。',
    occurrenceRefs: [{ docId: 'doc-9', docTitle: '未加载的区域报告', excerpt: '（材料尚未载入）' }],
  },
  {
    insightId: 'i-conflict',
    evidenceLevel: 'conflict',
    claimText: 'H13 与 H14 滤网退货率结论冲突。',
    conflictingClaims: ['行业简报：H14 退货率高出约 3.1%。', '店铺导出：H14 退货率 1.8%，低于 H13 的 2.4%。'],
    occurrenceRefs: [{ docId: 'doc-3', docTitle: '冲突抓取对照', excerpt: '样本口径未对齐。' }],
  },
]

function render(items: readonly MarketInsightItemDTO[], options: {
  readonly visibleDocIds?: ReadonlySet<string>
  readonly onOpenDocument?: (docId: string) => void
} = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(MarketInsightsCard, {
      items,
      ...(options.visibleDocIds === undefined ? {} : { visibleDocIds: options.visibleDocIds }),
      ...(options.onOpenDocument === undefined ? {} : { onOpenDocument: options.onOpenDocument }),
    }))
  })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('UI-T17 (T-W3-02) — market insight four-level evidence isolation', () => {
  it('renders each evidence level with its own mark and the real case count', () => {
    const node = render(ITEMS)
    expect(node.querySelector('[data-evidence-level="high_confidence"]')?.getAttribute('data-tone')).toBe('success')
    expect(node.querySelector('[data-evidence-level="supported_by_cases"]')?.textContent).toContain('N=4')
    expect(node.querySelector('[data-evidence-level="speculative"]')?.textContent).toContain('经验推测')
    expect(node.querySelector('[data-evidence-level="speculative"]')?.textContent).toContain('尚无实证抓取支撑')
    expect(node.querySelector('[data-evidence-level="conflict"]')?.textContent).toContain('来源结论冲突')
    expect(node.querySelector('[data-evidence-level="conflict"]')?.getAttribute('data-tone')).toBe('danger')
    const sides = node.querySelectorAll('[data-conflict-side]')
    expect(sides).toHaveLength(2)
    expect(sides[0]?.textContent).toContain('H14 退货率高出约 3.1%')
    expect(sides[1]?.textContent).toContain('1.8%')
  })

  it('never invents N when caseCount is absent', () => {
    const node = render([{ ...ITEMS[1]!, caseCount: undefined }])
    expect(node.textContent).toContain('N 未注明')
    expect(node.textContent).not.toContain('N=0')
  })

  it('highlights the matching source card when an occurrence ref is clicked', async () => {
    const node = render(ITEMS, { visibleDocIds: new Set(['doc-1', 'doc-2', 'doc-3']) })
    const chip = node.querySelector<HTMLButtonElement>('button.market-ref-chip[data-ref-key="doc-1:rev-1:12-18"]')
    expect(chip).not.toBeNull()
    await act(async () => { chip!.click() })
    expect(node.querySelector('.market-ref-card[data-ref-key="doc-1:rev-1:12-18"]')?.getAttribute('data-active')).toBe('true')
  })

  it('degrades an out-of-view source to a visible 查看原文档 entry, never a silent failure', async () => {
    const opened: string[] = []
    const node = render(ITEMS, {
      visibleDocIds: new Set(['doc-1', 'doc-2', 'doc-3']),
      onOpenDocument: (docId) => { opened.push(docId) },
    })
    const outside = node.querySelector<HTMLButtonElement>('button[data-ref-outside="true"]')
    expect(outside).not.toBeNull()
    expect(outside!.textContent).toContain('查看原文档')
    expect(outside!.disabled).toBe(false)
    await act(async () => { outside!.click() })
    expect(opened).toEqual(['doc-9'])
    expect(node.textContent).toContain('视窗外')
  })

  it('names a missing conflict body instead of rendering an empty comparison', () => {
    const node = render([{ ...ITEMS[3]!, conflictingClaims: undefined }])
    expect(node.textContent).toContain('来源结论冲突内容尚未载入')
  })
})
