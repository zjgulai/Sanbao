/** @vitest-environment jsdom */
/** T-W2-06 / UI-11: one operationId receipt, partial success keeps the effective object, a failed
 *  step offers single-step retry, and an unknown timeout only offers 核对结果. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LifecycleBoundaryLegend, OperationReceiptPanel } from '../../src/product/app/desktop/knowledge/operation-receipts-view.js'
import { parseOperationStepReceipts, summarizeOperationReceipts } from '../../src/product/app/desktop/knowledge/operation-receipts.js'
import type { OperationStepReceipt } from '../../src/domain/evo-contracts.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const receipt = (overrides: Partial<OperationStepReceipt>): OperationStepReceipt => ({
  operationId: 'op-1', stepKey: 'save_connection', state: 'succeeded', retryableSingleStep: false,
  ...overrides,
})

describe('T-W2-06 operation step receipts (UI-11)', () => {
  it('parses only the declared receipt shape and rejects malformed steps', () => {
    expect(parseOperationStepReceipts([
      { operationId: 'op-1', stepKey: 'save_connection', state: 'succeeded', retryableSingleStep: false },
      { operationId: 'op-1', stepKey: 'verify_auth', state: 'unknown_timeout', retryableSingleStep: false, reasonCode: 'auth-timeout' },
    ])).toHaveLength(2)
    expect(parseOperationStepReceipts([{ operationId: 'op-1', stepKey: 'nope', state: 'failed', retryableSingleStep: true }])).toBeNull()
    expect(parseOperationStepReceipts([{ operationId: '', stepKey: 'save_connection', state: 'failed', retryableSingleStep: true }])).toBeNull()
  })

  it('keeps partial success visible and offers retry only for the failed retryable step', async () => {
    const onRetryStep = vi.fn()
    const receipts = [
      receipt({ stepKey: 'save_connection', state: 'succeeded', retainedObjectSummary: '连接「Amazon Seller」已保存' }),
      receipt({ stepKey: 'register_kb', state: 'failed', retryableSingleStep: true, reasonCode: 'knowledge-store-unavailable' }),
    ]
    const container = await mount(createElement(OperationReceiptPanel, { receipts, onRetryStep, onReconcile: () => {} }))
    expect(container.textContent).toContain('部分成功')
    expect(container.textContent).toContain('已保留：连接「Amazon Seller」已保存')
    expect(container.textContent).toContain('这一步没有生效')
    const retry = container.querySelector<HTMLButtonElement>('button[aria-label="单步重试 登记知识库"]')
    expect(retry).not.toBeNull()
    await act(async () => { retry?.click() })
    expect(onRetryStep).toHaveBeenCalledTimes(1)
    expect(summarizeOperationReceipts(receipts).retryable).toHaveLength(1)
  })

  it('never offers a rebuild for an unknown timeout — only 核对结果', async () => {
    const onReconcile = vi.fn()
    const receipts = [
      receipt({ stepKey: 'save_connection', state: 'succeeded' }),
      receipt({ stepKey: 'verify_auth', state: 'unknown_timeout', retryableSingleStep: false, reasonCode: 'remote-revoke-unavailable' }),
    ]
    const container = await mount(createElement(OperationReceiptPanel, { receipts, onRetryStep: () => {}, onReconcile }))
    expect(container.textContent).toContain('结果未知')
    expect(container.querySelector('button[aria-label^="单步重试"]')).toBeNull()
    const reconcile = container.querySelector<HTMLButtonElement>('button[aria-label="核对结果 核对授权"]')
    expect(reconcile).not.toBeNull()
    await act(async () => { reconcile?.click() })
    expect(onReconcile).toHaveBeenCalledTimes(1)
  })

  it('is honest when the Host provides no steps and when operation ids disagree', async () => {
    const missing = await mount(createElement(OperationReceiptPanel, { receipts: null }))
    expect(missing.textContent).toContain('尚未提供分步回执')

    const inconsistent = await mount(createElement(OperationReceiptPanel, {
      receipts: [receipt({ operationId: 'op-1' }), receipt({ operationId: 'op-2' })],
    }))
    expect(inconsistent.textContent).toContain('操作编号不一致')
  })

  it('names the six lifecycle boundaries without presenting them as the same action', async () => {
    const container = await mount(createElement(LifecycleBoundaryLegend))
    for (const label of ['关闭面板', '停止后续步骤', '暂停访问', '移除连接', '解绑专家', '删除本地登记']) {
      expect(container.textContent).toContain(label)
    }
    expect(container.textContent).toContain('不影响远端资料或服务商侧数据')
  })
})
