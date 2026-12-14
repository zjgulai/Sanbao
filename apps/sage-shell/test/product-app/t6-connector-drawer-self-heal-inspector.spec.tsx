/** @vitest-environment jsdom */
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectorDrawer } from '../../src/product/app/desktop/extensions/connector-drawer.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function makeServer(overrides: Partial<DesktopMcpServer> = {}): DesktopMcpServer {
  return {
    id: 'mcp-client-amazon-eu',
    serverName: 'amazon-eu',
    connectorType: 'amazon-seller',
    accountId: 'eu-store-1',
    verifiedAccountSummary: 'EU Main Account',
    authState: 'authorized',
    permissionTier: 'read_only',
    transport: 'streamable-http',
    state: 'mounted',
    tools: ['mcp__amazon_eu__list_orders', 'mcp__amazon_eu__update_bid'],
    displayName: 'Amazon 欧洲站',
    boundKnowledgeBaseIds: [],
    ...overrides,
  }
}

describe('T6-4 connector drawer effective toolset inspector + self-heal error paths', () => {
  it('renders the live effective toolset inspector in the connector drawer alongside the tool list', () => {
    const dom = mountElement(createElement(ConnectorDrawer, {
      server: makeServer({
        tools: ['mcp__kb_agent_qa__kb_search', 'mcp__kb_agent_qa__kb_ingest_propose'],
        allowFeedbackWithReadonly: true,
      }),
      onClose: vi.fn(),
    }))
    const inspector = dom.querySelector('.sage-effective-toolset-inspector')
    expect(inspector).not.toBeNull()
    expect(inspector?.textContent).toContain('生效工具 2')
    expect(inspector?.textContent).toContain('免审直通 1')
    expect(inspector?.textContent).toContain('需人工确认 1')
    expect(dom.querySelectorAll('.extension-tool-list [data-tool-name]')).toHaveLength(2)
  })

  it('maps probe failures into the 8-class self-heal card and re-runs the real probe on recheck', async () => {
    const onProbe = vi.fn(async () => ({ ok: false, durationMs: 12, message: 'spawn uvx ENOENT runtime_missing' }))
    const dom = mountElement(createElement(ConnectorDrawer, {
      server: makeServer(),
      onClose: vi.fn(),
      onProbe,
    }))
    expect(dom.querySelector('[aria-label="连接异常自愈诊断"]')).toBeNull()
    const probeBtn = Array.from(dom.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === '测试连接 amazon-eu')
    expect(probeBtn).not.toBeNull()
    await act(async () => {
      probeBtn!.click()
      await Promise.resolve()
    })
    const card = dom.querySelector<HTMLElement>('[aria-label="连接异常自愈诊断"]')
    expect(card).not.toBeNull()
    expect(card?.getAttribute('data-diagnostic-category')).toBe('runtime_missing')
    expect(card?.textContent).toContain('本地运行环境缺失')
    expect(card?.querySelector('[data-tech-detail="true"]')?.textContent).toContain('spawn uvx ENOENT')

    const recheck = dom.querySelector<HTMLButtonElement>('button[aria-label="重新检测连接状态"]')
    expect(recheck).not.toBeNull()
    await act(async () => {
      recheck!.click()
      await Promise.resolve()
    })
    expect(onProbe).toHaveBeenCalledTimes(2)
  })

  it('shows the self-heal card for reauth/unavailable state before any probe and keeps dirty Esc interception', () => {
    const onProbe = vi.fn(async () => ({ ok: true, durationMs: 5 }))
    const reauth = mountElement(createElement(ConnectorDrawer, {
      server: makeServer({ authState: 'reauth_required', state: 'saved-no-tools', tools: [] }),
      onClose: vi.fn(),
      onProbe,
    }))
    const reauthCard = reauth.querySelector<HTMLElement>('[aria-label="连接异常自愈诊断"]')
    expect(reauthCard?.getAttribute('data-diagnostic-category')).toBe('auth_expired')
    expect(reauthCard?.textContent).toContain('凭证过期或未授权')

    const onClose = vi.fn()
    const dirtyDom = mountElement(createElement(ConnectorDrawer, {
      server: makeServer({ state: 'saved-no-tools', tools: [], authState: 'authorized' }),
      onClose,
      isDirty: true,
    }))
    expect(dirtyDom.querySelector('[aria-label="连接异常自愈诊断"]')?.getAttribute('data-diagnostic-category')).toBe('manifest_unreachable')
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(dirtyDom.querySelector('.sg-dirty-close-bar')?.textContent).toContain('当前更改尚未保存')
  })
})
