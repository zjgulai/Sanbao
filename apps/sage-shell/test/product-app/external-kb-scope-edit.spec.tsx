/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExternalKbScopeEdit } from '../../src/product/app/desktop/knowledge/external-kb-scope-edit.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client-readout-parsers.js'

/**
 * T-W6-02: the deferred external-base ownership/range edit entry.
 *
 * It reuses the registered binding's connection id (never mints one), the five-state range
 * machine, and the existing `mcp-base-update` write. A widening change states that it only affects
 * future tasks; saving without a range instance honestly sends only the ownership change.
 */

const cleanups: Array<() => void> = []
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

const CONNECTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function base(overrides: Partial<DesktopKnowledgeBase> = {}): DesktopKnowledgeBase {
  return {
    baseId: 'kb-1',
    name: '广告知识库',
    kind: 'mcp',
    scope: 'user',
    workspaceRefs: [],
    documentCount: 0,
    updatedAt: '2026-12-12T00:00:00.000Z',
    path: '/kb/kb-1',
    mcpBinding: {
      mcpServerName: 'amazon-ads-a',
      usageProtocol: '',
      unavailableFallbackText: '',
      ownershipScope: 'personal',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'doc-old', label: '旧文档', isDynamicContainer: false }],
        validationState: 'verified',
      },
    },
    ...overrides,
  }
}

function mount(extra: Partial<Parameters<typeof ExternalKbScopeEdit>[0]> = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(ExternalKbScopeEdit, { base: base(), onClose: () => {}, ...extra }))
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

function stubSave(): unknown[] {
  const posts: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/.sage/knowledge/bases' && init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)))
      return Response.json({ state: 'saved', baseId: 'kb-1', savedAt: '2026-12-12T00:00:00.000Z' })
    }
    return Response.json({ state: 'unavailable' })
  }))
  return posts
}

describe('T-W6-02 — external base ownership and range edit', () => {
  it('saves a widened scope with the registered connection id and the future-only notice', async () => {
    const posts = stubSave()
    const saved = vi.fn()
    mount({ onSaved: saved })

    act(() => { document.querySelector<HTMLInputElement>('input[type="radio"][name="edit-kb-ownership"][value="business_domain"]')!.click() })
    setValue(document.querySelector<HTMLInputElement>('input[aria-label="外部文档或容器 ID"]')!, 'doc-new')
    act(() => { control('添加外部范围').click() })
    expect(document.body.textContent).toContain('已加入范围')
    expect(document.body.textContent).toContain('范围已扩大：仅对后续新任务生效，不影响进行中任务。')
    expect(document.querySelector('[data-validation-state="pending"]')).not.toBeNull()

    await act(async () => { control('保存归属与范围').click(); await Promise.resolve() })
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      kind: 'mcp-base-update',
      baseId: 'kb-1',
      ownershipScope: 'business_domain',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        containerRefs: [
          { externalId: 'doc-old', label: '旧文档', isDynamicContainer: false },
          { externalId: 'doc-new', isDynamicContainer: false },
        ],
        validationState: 'pending',
      },
    })
    expect(saved).toHaveBeenCalledTimes(1)
  })

  it('accepts a server-verified range through the injected validation seam', async () => {
    const posts = stubSave()
    const validateRange = vi.fn(async () => ({ state: 'verified' as const }))
    mount({ validateRange })
    setValue(document.querySelector<HTMLInputElement>('input[aria-label="外部文档或容器 ID"]')!, 'doc-new')
    act(() => { control('添加外部范围').click() })
    await act(async () => { control('校验范围').click(); await Promise.resolve() })
    expect(validateRange).toHaveBeenCalledWith(expect.objectContaining({
      connectionId: CONNECTION_ID,
      validationState: 'pending',
    }))
    expect(document.querySelector('[data-validation-state="verified"]')).not.toBeNull()
    await act(async () => { control('保存归属与范围').click(); await Promise.resolve() })
    expect(posts[0]).toMatchObject({ sourceRange: { validationState: 'verified' } })
  })

  it('saves ownership alone when the binding has no range instance, and never mints a connection id', async () => {
    const posts = stubSave()
    const withoutRange = base()
    const binding = withoutRange.mcpBinding!
    mount({ base: { ...withoutRange, mcpBinding: { ...binding, sourceRange: undefined } } })
    expect(document.body.textContent).toContain('该连接尚未生成实例标识，暂不能声明资料范围')
    act(() => { document.querySelector<HTMLInputElement>('input[type="radio"][name="edit-kb-ownership"][value="company"]')!.click() })
    await act(async () => { control('保存归属与范围').click(); await Promise.resolve() })
    expect(posts[0]).toEqual({ kind: 'mcp-base-update', baseId: 'kb-1', ownershipScope: 'company' })
  })

  it('blocks an empty scoped range instead of silently saving a whole-connection query', async () => {
    const posts = stubSave()
    mount({ base: { ...base(), mcpBinding: { ...base().mcpBinding!, sourceRange: { connectionId: CONNECTION_ID, rangeMode: 'scoped_containers', containerRefs: [], validationState: 'verified' } } } })
    await act(async () => { control('保存归属与范围').click(); await Promise.resolve() })
    expect(posts).toEqual([])
    expect(document.body.textContent).toContain('指定文档或容器至少需要一项')
  })
})
