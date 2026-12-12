/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyExternalQueryPreview, previewDesktopExternalKnowledge, type ExternalQueryPreviewOutcome } from '../../src/product/app/desktop/client/external-query-preview.js'
import { ExternalQueryPreview } from '../../src/product/app/desktop/knowledge/mcp-query-preview.js'
import { ExternalKnowledgeBaseDetail } from '../../src/product/app/desktop/knowledge/external-kb-detail.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client-readout-parsers.js'

const cleanups: Array<() => void> = []
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mount(preview: (input: { readonly baseId: string; readonly query: string }) => Promise<ExternalQueryPreviewOutcome>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(ExternalQueryPreview, { baseId: 'kb-1', preview })) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

async function runPreview(container: HTMLElement): Promise<void> {
  const button = container.querySelector<HTMLButtonElement>('button[aria-label="查询预览"]')!
  await act(async () => { button.click(); await Promise.resolve() })
}

describe('T-W2-03: controlled external query preview', () => {
  it('stays idle on mount and only queries after the explicit button', async () => {
    const preview = vi.fn(async () => ({
      state: 'hit' as const,
      total: 1,
      items: [{ docId: 'doc-1', title: '政策原文', excerpt: '……' }],
    }))
    const container = mount(preview)
    expect(preview).not.toHaveBeenCalled()
    expect(container.textContent).toContain('尚未发起查询')
    await runPreview(container)
    expect(preview).toHaveBeenCalledWith({ baseId: 'kb-1', query: '' })
    expect(container.querySelector('[data-preview-state="hit"]')).not.toBeNull()
    expect(container.textContent).toContain('有命中 · 1 条')
    expect(container.textContent).toContain('政策原文')
  })

  it.each([
    ['empty', { state: 'empty' as const }, '无命中'],
    ['partial', { state: 'partial' as const, total: 1, items: [{ docId: 'd', title: 't', excerpt: 'e' }], reason: 'server-partial' }, '部分结果 · 1 条'],
    ['denied', { state: 'denied' as const, reason: 'no-permission' }, '无权限'],
    ['timeout', { state: 'timeout' as const, reason: 'deadline' }, '超时'],
    ['unknown', { state: 'unknown' as const, reason: 'mcp-preview-unavailable' }, '未知'],
  ])('renders the %s state distinctly', async (state, outcome, copy) => {
    const container = mount(async () => outcome)
    await runPreview(container)
    const region = container.querySelector(`[data-preview-state="${state}"]`)
    expect(region).not.toBeNull()
    expect(region?.textContent).toContain(copy)
  })

  it('classifies malformed wire data as unknown, never as an empty hit', () => {
    expect(classifyExternalQueryPreview(null)).toEqual({ state: 'unknown', reason: 'mcp-preview-malformed' })
    expect(classifyExternalQueryPreview({ state: 'hit', items: 'not-an-array' }))
      .toEqual({ state: 'unknown', reason: 'mcp-preview-malformed' })
  })

  it('negative control: the preview request carries only baseId and query, never usageProtocol', async () => {
    const fetchMock = vi.fn(async () => Response.json({ state: 'empty' }))
    vi.stubGlobal('fetch', fetchMock)
    const outcome = await previewDesktopExternalKnowledge({ baseId: 'kb-1', query: '退货' })
    expect(outcome).toEqual({ state: 'empty' })
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(call[0]).toBe('/.sage/cloud-commerce')
    const body = JSON.parse(String(call[1].body)) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['action', 'baseId', 'query'])
    expect(body).toEqual({ action: 'knowledge-query-preview', baseId: 'kb-1', query: '退货' })
  })

  it('external detail writes 未知 for the document count and keeps the removal reason', () => {
    const base: DesktopKnowledgeBase = {
      baseId: 'kb-1', name: '外部库', kind: 'mcp', scope: 'user', workspaceRefs: [],
      documentCount: 0, updatedAt: '2026-12-12T00:00:00.000Z', path: 'mcp://amazon-seller-a',
      mcpBinding: {
        mcpServerName: 'amazon-seller-a',
        usageProtocol: '优先检索政策文档',
        unavailableFallbackText: '',
        ownershipScope: 'business_scenario',
        sourceRange: {
          connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          rangeMode: 'scoped_containers',
          containerRefs: [{ externalId: 'doc-policy', isDynamicContainer: true }],
          validationState: 'stale',
        },
        connectorRemoved: true,
        connectorRemovedReason: 'connector-removed',
      },
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(ExternalKnowledgeBaseDetail, { base })) })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    expect(container.textContent).toContain('文档数')
    expect(container.textContent).toContain('未知')
    expect(container.textContent).toContain('业务场景')
    expect(container.textContent).toContain('指定文档或容器 · 1 项')
    expect(container.textContent).toContain('失效')
    expect(container.textContent).toContain('连接已移除（连接已被删除）')
    expect(container.textContent).toContain('动态容器 · 按需查询，不自动同步')
  })
})
