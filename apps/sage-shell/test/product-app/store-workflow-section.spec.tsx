/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StoreWorkflowSection } from '../../src/product/app/desktop/extensions/store-workflow-section.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => { dispose() })
  vi.unstubAllGlobals()
})

async function render(reply: unknown) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(reply)))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(StoreWorkflowSection, {}))
    await Promise.resolve()
  })
  mounted.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('用户情绪分析 section availability', () => {
  it('stays usable when the run history cannot be read, which is not a connection problem', async () => {
    const container = await render({ state: 'refused', code: 'cloud-response-invalid' })
    expect(container.querySelector('[data-reason]')).toBeNull()
    expect(container.querySelector('[aria-label="Amazon 商品链接或 ASIN"]')).not.toBeNull()
  })

  it('stays usable when the account has runs that are not delivered', async () => {
    const queued = { run_id: 'R000000001', workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
      state: 'queued', finished_at: null, deliverables: [] }
    const container = await render({ state: 'read', data: [queued] })
    expect(container.querySelector('[data-reason]')).toBeNull()
    expect(container.querySelector('[aria-label="Amazon 商品链接或 ASIN"]')).not.toBeNull()
  })

  it('shows the reconnect state for real connection and sign-in refusals', async () => {
    for (const code of ['cloud-not-configured', 'cloud-signed-out', 'cloud-unreachable', 'store-account-unavailable',
      'store-account-selection-required']) {
      const container = await render({ state: 'refused', code })
      expect(container.querySelector(`[data-reason="${code}"]`)).not.toBeNull()
      expect(container.querySelector('[aria-label="Amazon 商品链接或 ASIN"]')).toBeNull()
    }
  })

  it('treats Sage-2.0 sign-in and account refusals as connection problems', async () => {
    for (const code of ['desktop-token-expired', 'desktop-token-unknown-key', 'desktop-account-not-linked',
      'desktop-jwks-unavailable', 'ACCOUNT_UNAVAILABLE', 'ACCOUNT_REQUIRED']) {
      const container = await render({ state: 'refused', code })
      expect(container.querySelector(`[data-reason="${code}"]`), code).not.toBeNull()
      expect(container.querySelector('[aria-label="Amazon 商品链接或 ASIN"]'), code).toBeNull()
      expect(container.textContent, code).not.toContain('这次操作没成功')
    }
    for (const code of ['desktop-request-invalid', 'desktop-order-not-found', 'desktop-method-not-allowed']) {
      const container = await render({ state: 'refused', code })
      expect(container.querySelector('[data-reason]'), code).toBeNull()
      expect(container.querySelector('[aria-label="Amazon 商品链接或 ASIN"]'), code).not.toBeNull()
    }
    const expired = await render({ state: 'refused', code: 'desktop-token-expired' })
    expect(expired.textContent).toContain('登录状态已失效，请重新登录 Sage 账号')
    expect(expired.textContent).toContain('登录已失效，请重新登录 Sage 账号')
  })
})
