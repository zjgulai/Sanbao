/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ContentReviewCard } from '../../src/product/app/desktop/session/review-reports-section.js'
import type { ContentReviewReportDTO, ReviewProposal } from '../../src/domain/evo-contracts.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const PROPOSAL: ReviewProposal = {
  proposalId: 'p1',
  occurrenceRef: {
    filePath: 'listing.md',
    revisionId: 'rev_882a77c1',
    startLine: 3,
    endLine: 3,
    exactQuote: '运费 $49',
  },
  replacementText: '运费 $59',
  ruleCitation: '定价规范 3.2',
}

function report(overrides: Partial<ContentReviewReportDTO> = {}): ContentReviewReportDTO {
  return {
    baselinePackageRevisionId: 'rev_882a77c1',
    coverageState: 'complete',
    riskSummary: 'no_known_risk',
    operationState: 'idle',
    proposals: [PROPOSAL],
    ...overrides,
  }
}

function render(node: ReturnType<typeof createElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('UI-T18 (T-W3-03) — content review anti-false-positive', () => {
  it('shows the green mark only for complete coverage AND no known risk', () => {
    const clear = render(createElement(ContentReviewCard, { report: report() }))
    expect(clear.querySelector('[data-review-clear="true"]')).not.toBeNull()
    expect(clear.querySelector('.content-review-risk-clear')).not.toBeNull()
    expect(clear.textContent).toContain('未发现已知风险')

    const partial = render(createElement(ContentReviewCard, { report: report({ coverageState: 'partial' }) }))
    expect(partial.querySelector('[data-review-clear="false"]')).not.toBeNull()
    expect(partial.querySelector('.content-review-risk-clear')).toBeNull()
    expect(partial.textContent).toContain('已检查范围内未发现')
    expect(partial.textContent).not.toContain('审核通过')
  })

  it('keeps 采用全部 amber when HTTP 200 carries no newPackageRevisionId', async () => {
    const onApplyAll = vi.fn(async (current: ContentReviewReportDTO): Promise<ContentReviewReportDTO> => ({
      ...current,
      operationState: 'saved_pending_recheck',
    }))
    const node = render(createElement(ContentReviewCard, { report: report(), onApplyAll }))
    const button = node.querySelector<HTMLButtonElement>('button.primary-button')
    expect(button).not.toBeNull()
    await act(async () => { button!.click() })
    expect(onApplyAll).toHaveBeenCalledTimes(1)
    const card = node.querySelector('[data-review-operation]')
    expect(card?.getAttribute('data-review-operation')).toBe('awaiting_revision_receipt')
    expect(card?.textContent).toContain('状态待核定')
    expect(card?.textContent).toContain('没有版本回执')
    expect(card?.textContent).not.toContain('已保存 · 待复核')
  })

  it('turns green only after the remote revision receipt arrives', async () => {
    const onApplyAll = vi.fn(async (current: ContentReviewReportDTO): Promise<ContentReviewReportDTO> => ({
      ...current,
      operationState: 'saved_pending_recheck',
      newPackageRevisionId: 'rev_new_0091',
    }))
    const node = render(createElement(ContentReviewCard, { report: report(), onApplyAll }))
    await act(async () => { (node.querySelector('button.primary-button') as HTMLButtonElement).click() })
    expect(node.querySelector('[data-review-operation]')?.getAttribute('data-review-operation')).toBe('saved_pending_recheck')
    expect(node.textContent).toContain('已保存 · 待复核')
    expect(node.querySelector('details.sage-tech-detail-flat')?.textContent).toContain('rev_new_0091')
  })

  it('previews the line-range application without touching the same literal elsewhere', () => {
    const node = render(createElement(ContentReviewCard, {
      report: report(),
      baselineDocument: { filePath: 'listing.md', revisionId: 'rev_882a77c1', content: '标题\n运费 $49\n运费 $49\n结尾' },
    }))
    const preview = node.querySelector('pre.content-review-preview')
    expect(preview?.textContent).toBe('标题\n运费 $49\n运费 $59\n结尾')
    expect(node.textContent).toContain('已按行号应用 1 处')
  })
})
