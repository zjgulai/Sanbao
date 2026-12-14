/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CommerceDiagnosticsCard } from '../../src/product/app/desktop/session/CommerceDiagnosticsCard.js'
import type { CommerceDiagnosticsDTO, DiagnosticAction } from '../../src/domain/evo-contracts.js'

const here = dirname(fileURLToPath(import.meta.url))
const componentPath = join(here, '..', '..', 'src', 'product', 'app', 'desktop', 'session', 'CommerceDiagnosticsCard.tsx')

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function render(diagnostics: CommerceDiagnosticsDTO, onInvoke?: (action: DiagnosticAction) => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(CommerceDiagnosticsCard, {
      diagnostics,
      ...(onInvoke === undefined ? {} : { onInvoke }),
    }))
  })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function diagnostics(overrides: Partial<CommerceDiagnosticsDTO['coreMetrics']> = {}): CommerceDiagnosticsDTO {
  return {
    coreMetrics: {
      sessions: { state: 'ok', value: 18420, periodLabel: '近 7 天' },
      conversionRatePct: { state: 'ok', value: 2.35, periodLabel: '近 7 天' },
      adSpend: { state: 'missing', periodLabel: '近 7 天' },
      roas: { state: 'missing', periodLabel: '近 7 天' },
      ...overrides,
    },
    derivedInsights: [
      { hypothesisId: 'h-1', statement: '结账流失可能与运费展示时机有关。' },
    ],
    actions: [{
      actionId: 'connect-ads',
      label: '重新接入广告账户',
      intent: 'connect_ads',
      availability: 'missing_connector',
      unavailableHint: '缺少广告连接器，无法执行',
      payload: {},
    }],
  }
}

function metricValueOf(node: HTMLElement, key: string): string {
  return node.querySelector(`[data-metric-key="${key}"] .commerce-metric-value`)?.textContent ?? ''
}

describe('UI-T16 (T-W3-02) — storefront diagnostics fact / inference split', () => {
  it('renders a missing ad spend as "-", never as 0, and keeps ROAS backend-issued', () => {
    const node = render(diagnostics())
    expect(metricValueOf(node, 'sessions')).toBe('18,420')
    expect(metricValueOf(node, 'conversionRatePct')).toBe('2.35%')
    expect(metricValueOf(node, 'adSpend')).toBe('-')
    expect(metricValueOf(node, 'roas')).toBe('-')
    expect(node.querySelector('[data-metric-key="adSpend"]')?.getAttribute('data-metric-state')).toBe('missing')
    expect(node.querySelector('[data-metric-key="adSpend"]')?.textContent).not.toContain('0')
    expect(metricValueOf(node, 'sessions')).not.toBe(metricValueOf(node, 'adSpend'))
  })

  it('keeps a real zero distinct from a missing value', () => {
    const node = render(diagnostics({
      adSpend: { state: 'ok', value: 0, currency: 'USD', periodLabel: '近 7 天' },
    }))
    expect(metricValueOf(node, 'adSpend')).toBe('0')
    expect(node.querySelector('[data-metric-key="adSpend"]')?.getAttribute('data-metric-state')).toBe('ok')
    expect(node.textContent).toContain('USD · 近 7 天')
  })

  it('physically separates model inference and keeps the action seam disabled with its hint', () => {
    const invoked: string[] = []
    const node = render(diagnostics(), (action) => { invoked.push(action.actionId) })
    const derived = node.querySelector('[data-model-inference="true"]')
    expect(derived).not.toBeNull()
    expect(derived!.textContent).toContain('模型推断')
    expect(derived!.textContent).toContain('非实测结论')
    const disabled = node.querySelector<HTMLButtonElement>('button.business-action-disabled')
    expect(disabled).not.toBeNull()
    expect(disabled!.disabled).toBe(true)
    disabled!.click()
    expect(invoked).toEqual([])
    expect(node.textContent).toContain('缺少广告连接器，无法执行')
  })

  it('contains no frontend ROI / margin arithmetic', () => {
    const source = readFileSync(componentPath, 'utf8')
    const metricLines = source.split('\n').filter((line) => {
      const trimmed = line.trimStart()
      return !trimmed.startsWith('*') && !trimmed.startsWith('//') && !trimmed.startsWith('/*')
        && /(?:roas|adSpend|sessions|conversionRatePct)/u.test(line)
    })
    expect(metricLines.length).toBeGreaterThan(0)
    for (const line of metricLines) {
      // No multiplication or division anywhere a metric is named: ROAS and margins are backend facts.
      expect(line).not.toMatch(/[*/]/u)
    }
    expect(source).not.toMatch(/毛利|grossMargin|gross_margin/iu)
  })
})
