/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectorDrawer, connectorStateFacts } from '../../src/product/app/desktop/extensions/connector-drawer.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'

const cleanups: Array<() => void> = []
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function server(overrides: Partial<DesktopMcpServer> = {}): DesktopMcpServer {
  return {
    id: 'mcp-client-amazon-seller-a',
    serverName: 'amazon-seller-a',
    connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    connectorType: 'amazon-seller',
    accountId: 'store-a',
    verifiedAccountSummary: null,
    authState: 'authorized',
    permissionTier: 'read_only',
    transport: 'streamable-http',
    state: 'mounted',
    tools: ['list_orders', 'get_inventory'],
    displayName: 'Amazon 店铺 A',
    boundKnowledgeBaseIds: ['kb-a', 'kb-b'],
    affectedExpertIds: ['AGT-021', 'AGT-022'],
    affectedWorkflowSlugs: [],
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  }
}

function mount(props: Parameters<typeof ConnectorDrawer>[0]) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(ConnectorDrawer, props)) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((item) =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

describe('T-W2-02: connector five-state separation', () => {
  it('keeps configuration, authorization and runtime as separate facts', () => {
    expect(connectorStateFacts(server()).config).toBe('已保存')
    expect(connectorStateFacts(server()).auth).toBe('已授权')
    expect(connectorStateFacts(server()).runtime).toBe('运行已验证')

    expect(connectorStateFacts(server({ state: 'saved' })).config).toBe('待重启生效')
    expect(connectorStateFacts(server({ state: 'saved-no-tools' })).runtime).toBe('当前不可用')
    expect(connectorStateFacts(server({ authState: 'reauth_required' })).attention).toBe('reauth')
    expect(connectorStateFacts(server({ state: 'saved-no-tools' })).attention).toBe('unavailable')
  })
})

describe('T-W2-02: 400px four-segment drawer', () => {
  it('renders the account/credential, tools, full knowledge list and folded diagnostics segments', () => {
    const container = mount({ server: server(), onClose: () => {} })
    expect(container.querySelector('section[role="dialog"][aria-label="连接详情"]')).not.toBeNull()
    expect(container.textContent).toContain('账号与授权凭据状态')
    expect(container.textContent).toContain('暴露工具')
    expect(container.textContent).toContain('关联知识库')
    expect(container.textContent).toContain('最近操作与诊断')
    expect(container.textContent).toContain('已核验账号')
    expect(container.textContent).toContain('未知')
    expect(container.textContent).toContain('list_orders')
    expect(container.textContent).toContain('kb-a')
    expect(container.textContent).toContain('kb-b')
    expect(container.querySelector('details.sage-tech-detail-flat')?.textContent)
      .toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
  })

  it('lists the revocation impact surface before the destructive confirm', () => {
    const container = mount({ server: server(), onClose: () => {} })
    act(() => { button(container, '撤销连接 amazon-seller-a').click() })
    const dialog = document.querySelector('[role="alertdialog"]')
    expect(dialog?.textContent).toContain('AGT-021')
    expect(dialog?.textContent).toContain('AGT-022')
    expect(dialog?.textContent).toContain('受影响工作流：无')
  })

  it('reports remote revocation as pending instead of a fake success', async () => {
    const onRevoke = vi.fn(async () => ({
      kind: 'revoked' as const,
      serverName: 'amazon-seller-a',
      remote: 'unavailable' as const,
      local: 'cleared' as const,
      code: 'remote-revoke-unavailable',
    }))
    const container = mount({ server: server(), onClose: () => {}, onRevoke })
    act(() => { button(container, '撤销连接 amazon-seller-a').click() })
    const confirm = Array.from(document.querySelectorAll('button')).find((item) => item.getAttribute('aria-label') === '确认撤销') as HTMLButtonElement
    await act(async () => { confirm.click(); await Promise.resolve() })
    expect(onRevoke).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('结果待核对')
    const notice = container.querySelector('[data-reason="remote-revoke-unavailable"]')
    expect(notice).not.toBeNull()
  })

  it('negative control: a refused revoke never renders a success sentence', async () => {
    const onRevoke = vi.fn(async () => ({ kind: 'refused' as const, code: 'mcp-credential-unset-failed' }))
    const container = mount({ server: server(), onClose: () => {}, onRevoke })
    act(() => { button(container, '撤销连接 amazon-seller-a').click() })
    const confirm = Array.from(document.querySelectorAll('button')).find((item) => item.getAttribute('aria-label') === '确认撤销') as HTMLButtonElement
    await act(async () => { confirm.click(); await Promise.resolve() })
    expect(container.textContent).not.toContain('已撤销本机授权')
    expect(container.querySelector('[data-reason="mcp-credential-unset-failed"]')).not.toBeNull()
  })
})
