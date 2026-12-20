/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CreateMcpKnowledgeDialog } from '../../src/product/app/desktop/knowledge/mcp-kb-create-dialog.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'

const cleanups: Array<() => void> = []
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

const CONNECTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const server: DesktopMcpServer = {
  id: 'mcp-client-amazon-seller-a',
  serverName: 'amazon-seller-a',
  connectionId: CONNECTION_ID,
  connectorType: 'amazon-seller',
  accountId: 'store-a',
  transport: 'streamable-http',
  state: 'mounted',
  tools: [],
  displayName: 'Amazon 店铺 A',
}

function mountDialog(extra: Partial<Parameters<typeof CreateMcpKnowledgeDialog>[0]> = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(CreateMcpKnowledgeDialog, {
      workspaces: [],
      mcpServers: [server],
      onClose: () => {},
      ...extra,
    }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function control(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll('button')).find((item) =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `control ${label}`).toBeDefined()
  return found as HTMLButtonElement
}

function setValue(element: HTMLInputElement | HTMLSelectElement, value: string): void {
  Object.getOwnPropertyDescriptor(element.constructor.prototype, 'value')!.set!.call(element, value)
  act(() => { element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
}

describe('T-W2-03: 39b ownership and range are physically separate', () => {
  it('defaults to personal ownership + entire connection and sends a stable connectionId', async () => {
    const posts: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/.sage/knowledge/bases' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', baseId: 'kb-new', savedAt: '2026-12-12T00:00:00.000Z' })
      }
      return Response.json({ state: 'unavailable' })
    }))
    mountDialog()
    await act(async () => { control('确认创建外部知识库').click(); await Promise.resolve() })
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      kind: 'mcp-base-create',
      name: 'Amazon 店铺 A',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'personal',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
  })

  it('blocks an unverified scoped range, then accepts it after server validation', async () => {
    const posts: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/.sage/knowledge/bases' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', baseId: 'kb-new', savedAt: '2026-12-12T00:00:00.000Z' })
      }
      return Response.json({ state: 'unavailable' })
    }))
    const validateRange = vi.fn(async () => ({ state: 'verified' as const }))
    mountDialog({ validateRange })

    const ownerRadio = document.querySelector<HTMLInputElement>('input[type="radio"][name="mcp-kb-ownership"][value="business_domain"]')!
    act(() => { ownerRadio.click() })
    act(() => { (document.querySelector<HTMLInputElement>('input[aria-label="指定文档或容器"]')!).click() })
    expect(control('确认创建外部知识库').disabled).toBe(true)
    expect(document.body.textContent).toContain('至少填写一个外部文档或容器 ID')

    setValue(document.querySelector<HTMLInputElement>('input[aria-label="外部文档或容器 ID"]')!, 'folder-listings')
    act(() => { (document.querySelector<HTMLInputElement>('input[aria-label="动态容器"]')!).click() })
    act(() => { control('添加外部范围').click() })
    expect(document.body.textContent).toContain('动态容器 · 按需查询，不自动同步')
    expect(control('确认创建外部知识库').disabled).toBe(true)

    await act(async () => { control('校验范围').click(); await Promise.resolve() })
    expect(validateRange).toHaveBeenCalledWith(expect.objectContaining({
      connectionId: CONNECTION_ID,
      rangeMode: 'scoped_containers',
      validationState: 'pending',
    }))
    expect(document.querySelector('[data-validation-state="verified"]')).not.toBeNull()
    expect(control('确认创建外部知识库').disabled).toBe(false)

    await act(async () => { control('确认创建外部知识库').click(); await Promise.resolve() })
    expect(posts[0]).toMatchObject({
      ownershipScope: 'business_domain',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'folder-listings', isDynamicContainer: true }],
        validationState: 'verified',
      },
    })
  })

  it('multi-selects resource-tree nodes in Mode A and exposes 640px/14px modal geometry', async () => {
    const readResourceTree = vi.fn(async () => ({
      state: 'read' as const,
      nodes: [
        { externalId: 'doc-policy', label: '政策文档', isDynamicContainer: false },
        { externalId: 'dir-epr', label: 'EPR 目录', isDynamicContainer: true },
      ],
    }))
    mountDialog({ readResourceTree })
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.getAttribute('data-modal-size')).toBe('640')
    expect(dialog.style.boxSizing).toBe('border-box')
    expect(dialog.style.maxWidth).toBe('640px')
    expect(dialog.style.overflow).toBe('hidden')
    expect(dialog.style.padding).toBe('0px')
    expect(dialog.style.borderRadius).toBe('14px')
    const modalBody = dialog.querySelector<HTMLElement>('[data-modal-body="true"]')!
    expect(modalBody).not.toBeNull()
    expect(modalBody.style.overflowY).toBe('auto')
    act(() => { (document.querySelector<HTMLInputElement>('input[aria-label="指定文档或容器"]')!).click() })
    await act(async () => { control('从资源树选择').click(); await Promise.resolve() })
    expect(readResourceTree).toHaveBeenCalledWith(CONNECTION_ID)
    act(() => { document.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="选择资源 政策文档"]')!.click() })
    act(() => { document.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="选择资源 EPR 目录"]')!.click() })
    const selectedText = document.querySelector('ul[aria-label="已选外部范围"]')?.textContent ?? ''
    expect(selectedText).toContain('政策文档')
    expect(selectedText).toContain('EPR 目录')
  })
})
