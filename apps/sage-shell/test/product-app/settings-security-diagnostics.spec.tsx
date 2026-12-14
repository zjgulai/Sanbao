/** @vitest-environment jsdom */
/** T-W2-06 / UI-12: the tools directory names the global-registration ≠ task-executable
 *  boundary, and the security pane shows the real grant scope plus the real revoke result. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import { SettingsSandboxCompanionsSection } from '../../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'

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

describe('T-W2-06 settings security surfaces', () => {
  it('says global registration is not current-task executability and marks each tool source', async () => {
    const container = await mount(createElement(ToolsCatalogPane, {
      toolsCatalog: {
        state: 'read', grantsState: 'read',
        entries: [
          { name: 'bash', description: '本机命令', source: 'shared', parameterNames: ['cmd'], requiredParameters: ['cmd'], connectorId: null, connectorGrants: null },
          { name: 'mcp__amazon__search', description: '站内搜索', source: 'mcp', parameterNames: ['q'], requiredParameters: ['q'], connectorId: 'amazon-seller', connectorGrants: 1 },
        ],
      },
    }))
    expect(container.querySelector('[data-tool-executability="not-implied"]')?.textContent).toContain('全局已注册 ≠ 当前任务可执行')
    const rows = [...container.querySelectorAll('[data-tool-source]')]
    expect(rows.map((row) => row.getAttribute('data-tool-source'))).toEqual(['shared', 'mcp'])
    expect(rows[0]?.textContent).toContain('系统内置')
    expect(rows[1]?.textContent).toContain('仅在该任务范围内可执行')
  })

  it('shows the real grant scope and the real revoke result', async () => {
    const onRevoke = vi.fn(async () => ({ ok: true, receiptState: 'unknown' }))
    const container = await mount(createElement(SettingsSandboxCompanionsSection, {
      activeApprovalGrants: [{
        grantId: 'g-1', scope: 'connector', ref: 'amazon-seller', allowedOnce: false,
        expiresAt: null, createdAt: '2026-12-01T00:00:00.000Z',
      }],
      onRevokeApprovalGrant: onRevoke,
    }))
    const row = container.querySelector('[data-grant-scope="connector"]')
    expect(row?.textContent).toContain('连接器 · amazon-seller')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="撤销授权 amazon-seller"]')?.click()
    })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(onRevoke).toHaveBeenCalledWith('g-1')
    const note = container.querySelector('[data-revoke-result]')
    expect(note?.getAttribute('data-revoke-result')).toBe('unknown')
    expect(note?.textContent).toContain('待核对')
  })
})
