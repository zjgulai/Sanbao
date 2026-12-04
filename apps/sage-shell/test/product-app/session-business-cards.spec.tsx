/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DeliveryAcceptanceCard } from '../../src/product/app/desktop/session/delivery-acceptance-card.js'
import { ReviewReportsSection } from '../../src/product/app/desktop/session/review-reports-section.js'
import { SessionEmptyState, type SessionEmptyTemplate } from '../../src/product/app/desktop/session/session-empty-state.js'
import { SessionSuggestions } from '../../src/product/app/desktop/session/session-suggestions.js'
import type { DesktopArtifacts, DesktopReviews } from '../../src/product/app/desktop/client/client.js'

const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(element)
  })
  mounted.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

function visibleText(node: ParentNode): string {
  const clone = node.cloneNode(true) as HTMLElement
  for (const el of clone.querySelectorAll('[data-tech-detail]')) el.remove()
  return clone.textContent ?? ''
}

const SAMPLE_ARTIFACTS: DesktopArtifacts = {
  state: 'read',
  cards: [
    { artifactId: 'art-1', name: '德国站合规报告.md', kind: 'markdown', bytes: 1024, state: 'ready' },
    { artifactId: 'art-2', name: '售价利润表.csv', kind: 'csv', bytes: 2048, state: 'ready' },
  ],
  preview: { state: 'closed' },
}

const SAMPLE_REVIEWS: DesktopReviews = {
  state: 'read',
  capturedAt: '2026-12-01T08:15:00Z',
  reports: [{
    reportId: 'rep-1',
    matterId: 'matter:one',
    artifactId: 'art-secret-42',
    verdict: '需修订 1 处',
    expertIds: ['exp-compliance'],
    createdAt: '2026-12-01T08:15:00Z',
    updatedAt: '2026-12-01T08:15:00Z',
  }],
  findings: [{
    findingId: 'f-1',
    reportId: 'rep-1',
    category: '包装说明',
    severity: 'high',
    quote: '未标注回收标识',
    suggestion: '补充德国包装法回收标识',
    basis: '德国包装法',
    status: 'pending',
    appliedAt: null,
    dismissedAt: null,
    createdAt: '2026-12-01T08:15:00Z',
    updatedAt: '2026-12-01T08:15:00Z',
  }],
}

describe('CUX-06 business cards, follow-up suggestions, and empty state', () => {
  it('upgrades DeliveryAcceptanceCard to Level 2 seller copy and enforces deliverableContract without blocking reject', () => {
    const domDefault = mountElement(createElement(DeliveryAcceptanceCard, {
      matterRef: 'matter:one',
      artifacts: SAMPLE_ARTIFACTS,
    }))
    const sectionDefault = domDefault.querySelector('.delivery-card')!
    expect(sectionDefault.className).toContain('sage-chat-card-l2')
    expect(sectionDefault.className).toContain('sage-delivery-card')
    expect(visibleText(domDefault)).toContain('待您验收的成果')
    expect(visibleText(domDefault)).toContain('2 份成果')
    expect(visibleText(domDefault)).not.toContain('候选产物')
    expect(sectionDefault.querySelectorAll('button')).toHaveLength(4)
    expect(sectionDefault.querySelector('button.primary-button')?.textContent).toBe('验收通过')

    const domIncomplete = mountElement(createElement(DeliveryAcceptanceCard, {
      matterRef: 'matter:one',
      artifacts: SAMPLE_ARTIFACTS,
      deliverableContract: {
        items: [
          { label: '德国站退货归因明细', satisfied: true, required: true },
          { label: 'FBA 头程费用核算表', satisfied: false, required: true },
        ],
      },
    }))
    expect(visibleText(domIncomplete)).toContain('不完整')
    const acceptBtn = domIncomplete.querySelector<HTMLButtonElement>('button[aria-label="验收通过 德国站合规报告.md"]')!
    const rejectBtn = domIncomplete.querySelector<HTMLButtonElement>('button[aria-label="退回修改 德国站合规报告.md"]')!
    expect(acceptBtn.disabled).toBe(true)
    expect(rejectBtn.disabled).toBe(false)
  })

  it('upgrades ReviewReportsSection to Level 2 + eye icon and folds artifactId into tech detail', () => {
    const dom = mountElement(createElement(ReviewReportsSection, {
      matterRef: 'matter:one',
      reviews: SAMPLE_REVIEWS,
    }))
    const report = dom.querySelector('.review-report')!
    expect(report.className).toContain('sage-chat-card-l2')
    expect(report.className).toContain('sage-review-card')
    expect(report.querySelector('header h3 svg')).not.toBeNull()
    expect(visibleText(dom)).not.toContain('art-secret-42')
    expect(dom.querySelector('[data-tech-detail="true"]')?.textContent).toContain('art-secret-42')
  })

  it('mounts SessionSuggestions silently when off/incomplete and preserves non-empty composer draft', () => {
    expect(mountElement(createElement(SessionSuggestions, {
      items: ['继续查看差评明细'],
      disabledByPreference: true,
      onSelectSuggestion: vi.fn(),
    })).querySelector('[data-node-kind="suggestions"]')).toBeNull()

    expect(mountElement(createElement(SessionSuggestions, {
      items: ['继续查看差评明细'],
      incomplete: true,
      onSelectSuggestion: vi.fn(),
    })).querySelector('[data-node-kind="suggestions"]')).toBeNull()

    expect(mountElement(createElement(SessionSuggestions, {
      items: [],
      onSelectSuggestion: vi.fn(),
    })).querySelector('[data-node-kind="suggestions"]')).toBeNull()

    const onSelect = vi.fn()
    const domEmptyDraft = mountElement(createElement(SessionSuggestions, {
      items: ['核对德国站最近三十天的退货结构并且补充完整成本核算清单表格说明', '导出 SKU 利润表', '生成改进计划', '第四条被截断'],
      currentDraft: '',
      onSelectSuggestion: onSelect,
    }))
    const chips = domEmptyDraft.querySelectorAll<HTMLButtonElement>('.sage-suggestion-chip')
    expect(chips).toHaveLength(3)
    expect(chips[0]!.textContent!.length).toBeLessThanOrEqual(24)
    act(() => {
      chips[1]?.click()
    })
    expect(onSelect).toHaveBeenCalledWith('导出 SKU 利润表')

    const onSelectBlocked = vi.fn()
    const onDraftPreserved = vi.fn()
    const domNonEmpty = mountElement(createElement(SessionSuggestions, {
      items: ['导出 SKU 利润表'],
      currentDraft: '我自己的提问内容',
      onSelectSuggestion: onSelectBlocked,
      onDraftPreserved,
    }))
    act(() => {
      domNonEmpty.querySelector<HTMLButtonElement>('.sage-suggestion-chip')?.click()
    })
    expect(onSelectBlocked).not.toHaveBeenCalled()
    expect(onDraftPreserved).toHaveBeenCalledWith('导出 SKU 利润表')
    expect(visibleText(domNonEmpty)).toContain('未覆盖原有输入')
  })

  it('renders honest SessionEmptyState without fake templates or retired placeholder copy', () => {
    const emptyDom = mountElement(createElement(SessionEmptyState, {
      expertLabel: '合规顾问',
      templates: [],
    }))
    expect(visibleText(emptyDom)).toContain('你好')
    expect(visibleText(emptyDom)).toContain('合规顾问')
    expect(visibleText(emptyDom)).not.toContain('当前会话尚无可读消息')
    expect(emptyDom.querySelectorAll('.suggestion-card')).toHaveLength(0)

    const templates: readonly SessionEmptyTemplate[] = Array.from({ length: 7 }, (_, index) => ({
      id: `tpl-${String(index + 1)}`,
      title: `常用模板 ${String(index + 1)}`,
      description: '真实专家目录场景',
      prompt: `执行模板 ${String(index + 1)}`,
    }))
    const onSelectTemplate = vi.fn()
    const tplDom = mountElement(createElement(SessionEmptyState, {
      templates,
      onSelectTemplate,
    }))
    const cards = tplDom.querySelectorAll<HTMLButtonElement>('button.suggestion-card')
    expect(cards).toHaveLength(6)
    act(() => {
      cards[0]?.click()
    })
    expect(onSelectTemplate).toHaveBeenCalledWith(templates[0])
  })
})
