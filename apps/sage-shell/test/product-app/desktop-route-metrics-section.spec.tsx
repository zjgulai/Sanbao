/** @vitest-environment jsdom */
/** ADR-0504: the route-usage line gains a failure-code line only when codes exist, and names the
 *  omitted kinds only when some were capped away — both branches asserted here, nothing else. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { DesktopRouteMetrics } from '../../src/product/app/desktop/settings/route-metrics-parsers.js'
import { RouteMetricsSection } from '../../src/product/app/desktop/settings/settings-route-metrics.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const bucket = (over: Partial<DesktopRouteMetrics['routes'][number]> = {}): DesktopRouteMetrics['routes'][number] => ({
  route: 'deepseek/deepseek-chat', turns: 6, turnsWithoutTokens: 0, failedTurns: 3,
  inputTokens: 100, outputTokens: 40, cacheReadTokens: 8, cacheWriteTokens: 2,
  failuresByCode: [], failureCodesOmitted: 0, ...over,
})

function render(routeMetrics?: DesktopRouteMetrics | null): string {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(RouteMetricsSection, { routeMetrics })) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container.textContent ?? ''
}

describe('route metrics section failure codes (ADR-0504)', () => {
  it('shows the code line and the omitted-kind suffix when both are present', () => {
    const text = render({ routes: [bucket({
      failuresByCode: [{ code: 'rate_limit', turns: 2 }, { code: 'overloaded', turns: 1 }], failureCodesOmitted: 2,
    })], unattributedTurns: 0 })
    expect(text).toContain('异常原因：rate_limit ×2 · overloaded ×1')
    expect(text).toContain('（另 2 种未列出）')
  })

  it('does not claim omitted kinds when none were capped away', () => {
    const text = render({ routes: [bucket({ failuresByCode: [{ code: 'rate_limit', turns: 2 }], failureCodesOmitted: 0 })], unattributedTurns: 0 })
    expect(text).toContain('异常原因：rate_limit ×2')
    expect(text).not.toContain('未列出')
  })

  it('renders no failure-code line when the route has no codes', () => {
    const text = render({ routes: [bucket()], unattributedTurns: 0 })
    expect(text).toContain('deepseek/deepseek-chat')
    expect(text).not.toContain('异常原因')
  })

  it('renders nothing when the slot is absent', () => {
    expect(render(null)).toBe('')
    expect(render(undefined)).toBe('')
  })
})
