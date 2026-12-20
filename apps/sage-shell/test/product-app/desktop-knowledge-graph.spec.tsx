/** @vitest-environment jsdom */
/** Figma S042 知识图谱: the graph tab renders ONLY what `/.sage/knowledge/graph` answers —
 *  entity/type counts, the validity toggle, the SVG canvas and the detail panel. A
 *  malformed or unavailable projection paints the named state, never a fabricated graph. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { KnowledgeGraphView } from '../../src/product/app/desktop/knowledge/knowledge-graph-view.js'
import { parseKnowledgeGraph } from '../../src/product/app/desktop/knowledge/graph-directory.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  vi.unstubAllGlobals()
})

const projection = {
  entities: [
    {
      entityId: 'GENT-AAAAAAAA', type: 'regulation', title: 'WEEE 注册',
      summary: '德国市场电器回收注册要求', status: 'current',
      facts: [
        { text: '注册周期 4–6 周', source: '官网公告 2026-01', at: '2026-01-01T00:00:00.000Z', status: 'current' },
        { text: '旧口径约 8 周', source: '内部笔记', at: '2025-06-01T00:00:00.000Z', status: 'superseded' },
      ],
    },
    {
      entityId: 'GENT-BBBBBBBB', type: 'market', title: '德国市场',
      summary: null, status: 'current', facts: [],
    },
    {
      entityId: 'GENT-CCCCCCCC', type: 'competitor', title: '竞品 A · Brand K',
      summary: null, status: 'superseded', facts: [],
    },
  ],
  edges: [
    { edgeId: 'GEDG-AAAAAAAA', fromId: 'GENT-AAAAAAAA', toId: 'GENT-BBBBBBBB', kind: 'belongs-to', createdAt: '2026-01-01T00:00:00.000Z' },
  ],
  expertNodes: [
    { nodeId: 'expert:AGT-044', family: 'expert', expertId: 'AGT-044', alias: '安界', title: '合规审核', origin: 'builtin' },
    { nodeId: 'expert:USR-TEST0001', family: 'expert', expertId: 'USR-TEST0001', alias: '自定义员', title: '自定义角色', origin: 'custom' },
  ],
  collaborationEdges: [
    { fromId: 'expert:AGT-044', toId: 'expert:USR-TEST0001', kind: 'collaborates', count: 2, lastSeenAt: '2026-01-02T00:00:00.000Z', sources: ['flow-run'] },
  ],
  capturedAt: '2026-01-03T00:00:00.000Z',
}

async function mountWith(body: unknown): Promise<HTMLElement> {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(KnowledgeGraphView)) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('knowledge graph view (S042)', () => {
  it('renders counts, filters and canvas nodes from the real projection', async () => {
    const container = await mountWith(projection)
    expect(container.querySelector('input[aria-label="搜索实体"]')).not.toBeNull()
    expect(container.textContent).toContain('4 个实体')
    expect(container.textContent).not.toContain('只读 · 首期')
    expect(container.querySelector('.knowledge-graph-readonly')).toBeNull()
    expect(container.textContent).toContain('法规 1')
    expect(container.textContent).toContain('市场 1')
    // The superseded entity is hidden until the validity toggle is on (its full title
    // only lives in the node's aria-label — the visible sub-label truncates at 8 chars).
    expect(container.querySelector('[aria-label*="竞品 A · Brand K"]')).toBeNull()
    const nodes = container.querySelectorAll('.kg-node')
    // 2 current business entities + 2 expert nodes = 4 visible nodes.
    expect(nodes.length).toBe(4)
    expect(container.querySelectorAll('.kg-edge-business').length).toBe(1)
    expect(container.querySelectorAll('.kg-edge-collab').length).toBe(1)
  })

  it('reveals superseded facts under the validity toggle and shows the detail panel', async () => {
    const container = await mountWith(projection)
    const toggle = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('包含已被取代'))
    expect(toggle).not.toBeUndefined()
    await act(async () => { toggle!.click() })
    expect(container.querySelector('[aria-label*="竞品 A · Brand K"]')).not.toBeNull()
    // Select the WEEE entity node.
    const node = [...container.querySelectorAll<SVGGElement>('.kg-node')]
      .find((candidate) => candidate.getAttribute('aria-label')?.includes('WEEE 注册'))
    expect(node).not.toBeUndefined()
    await act(async () => { node!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(container.querySelector('.knowledge-graph-detail')?.getAttribute('data-selected-node-id')).toBe('GENT-AAAAAAAA')
    expect(container.textContent).toContain('关联节点 · 1')
    expect(container.textContent).toContain('注册周期 4–6 周')
    expect(container.textContent).toContain('官网公告 2026-01')
    expect(container.textContent).toContain('旧口径约 8 周')
    expect(container.textContent).toContain('属于 → 德国市场')
    // Clicking the related link in the right-hand detail panel syncs selection to the target node.
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="查看关联节点 德国市场"]')!.click() })
    expect(container.querySelector('.knowledge-graph-detail')?.getAttribute('data-selected-node-id')).toBe('GENT-BBBBBBBB')
  })

  it('shows the expert detail with computed collaboration links', async () => {
    const container = await mountWith(projection)
    const node = [...container.querySelectorAll<SVGGElement>('.kg-node')]
      .find((candidate) => candidate.getAttribute('aria-label')?.includes('安界'))
    await act(async () => { node!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(container.textContent).toContain('合规审核')
    expect(container.textContent).toContain('内置专家')
    expect(container.textContent).toContain('协作 → 自定义员（2 次）')
  })

  it('paints the named unavailable state on a malformed projection', async () => {
    const container = await mountWith({ state: 'read', entities: 'bogus' })
    expect(container.textContent).toContain('知识图谱暂时读不出来')
    expect(container.querySelector('svg')).toBeNull()
  })

  it('creates a business entity via POST /.sage/knowledge/graph and supports canvas zoom (S6)', async () => {
    const postBodies: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'POST') {
        postBodies.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ state: 'saved', entity: 'entity', id: 'GENT-NEW00001' }), { status: 200 })
      }
      return new Response(JSON.stringify(projection), { status: 200 })
    }))
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(KnowledgeGraphView)) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })

    const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="放大图谱"]')!
    await act(async () => { zoomIn.click() })
    expect(container.querySelector('button[aria-label="重置图谱缩放"]')?.textContent).toBe('125%')

    const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="新增图谱实体"]')!
    await act(async () => { addBtn.click() })
    const titleInput = container.querySelector<HTMLInputElement>('input[aria-label="新增实体名称"]')!
    const factInput = container.querySelector<HTMLInputElement>('input[aria-label="新增实体事实"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(titleInput, '法国站 EPR')
    act(() => { titleInput.dispatchEvent(new Event('input', { bubbles: true })) })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(factInput, '包装法回收申报必填')
    act(() => { factInput.dispatchEvent(new Event('input', { bubbles: true })) })
    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存图谱实体"]')!
    await act(async () => { saveBtn.click() })
    expect(postBodies).toEqual([{
      action: 'entity-create',
      type: 'market',
      title: '法国站 EPR',
      facts: [{ text: '包装法回收申报必填', status: 'current' }],
    }])
  })

  it('supports entity-update, edge-create, edge-remove, and entity-remove with in-use refusal (E2E-08)', async () => {
    const postBodies: Array<Record<string, unknown>> = []
    let blockedRemove = true
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        postBodies.push(body)
        if (body.action === 'entity-remove' && blockedRemove) {
          blockedRemove = false
          return new Response(JSON.stringify({ state: 'rejected', code: 'entity-in-use', message: '该实体仍被关系引用，请先删除相关边。' }), { status: 200 })
        }
        return new Response(JSON.stringify({ state: 'saved', entity: 'entity', id: 'GEDG-NEW00001' }), { status: 200 })
      }
      return new Response(JSON.stringify(projection), { status: 200 })
    }))

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(KnowledgeGraphView)) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })

    // 1. Select WEEE entity and test entity-update
    const node = [...container.querySelectorAll<SVGGElement>('.kg-node')]
      .find((candidate) => candidate.getAttribute('aria-label')?.includes('WEEE 注册'))!
    await act(async () => { node.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="编辑图谱实体"]')!.click() })

    const titleInput = container.querySelector<HTMLInputElement>('input[aria-label="编辑实体名称"]')!
    const summaryInput = container.querySelector<HTMLInputElement>('input[aria-label="编辑实体摘要"]')!
    const newFactInput = container.querySelector<HTMLInputElement>('input[aria-label="新增一条实体事实"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(titleInput, 'WEEE 2026 注册')
    act(() => { titleInput.dispatchEvent(new Event('input', { bubbles: true })) })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(summaryInput, '已更新回收阈值')
    act(() => { summaryInput.dispatchEvent(new Event('input', { bubbles: true })) })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(newFactInput, '新增年度续费提醒')
    act(() => { newFactInput.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="切换事实状态 1"]')!.click() })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="保存实体修改"]')!.click() })

    expect(postBodies[0]).toMatchObject({
      action: 'entity-update',
      entityId: 'GENT-AAAAAAAA',
      title: 'WEEE 2026 注册',
      summary: '已更新回收阈值',
      facts: [
        { text: '注册周期 4–6 周', status: 'superseded' },
        { text: '旧口径约 8 周', status: 'superseded' },
        { text: '新增年度续费提醒', status: 'current' },
      ],
    })

    // 2. Test edge-create via toolbar form (sending edgeKind)
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="新增图谱关系"]')!.click() })
    const kindSelect = container.querySelector<HTMLSelectElement>('select[aria-label="关系类型"]')!
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(kindSelect, 'requires')
    act(() => { kindSelect.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="保存图谱关系"]')!.click() })

    expect(postBodies[1]).toEqual({
      action: 'edge-create',
      fromId: 'GENT-AAAAAAAA',
      toId: 'GENT-BBBBBBBB',
      edgeKind: 'requires',
    })

    // 3. Test edge-remove from detail panel
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="解除关系 属于 德国市场"]')!.click() })
    expect(postBodies[2]).toEqual({ action: 'edge-remove', edgeId: 'GEDG-AAAAAAAA' })

    // 4. Test entity-remove refusal feedback followed by confirmed deletion
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="删除图谱实体"]')!.click() })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="确认删除图谱实体"]')!.click() })
    expect(postBodies[3]).toEqual({ action: 'entity-remove', entityId: 'GENT-AAAAAAAA' })
    expect(container.querySelector('.knowledge-graph-detail [role="status"]')?.textContent).toContain('仍被关系引用')

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="删除图谱实体"]')!.click() })
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="确认删除图谱实体"]')!.click() })
    expect(postBodies[4]).toEqual({ action: 'entity-remove', entityId: 'GENT-AAAAAAAA' })
    expect(container.querySelector('.knowledge-graph-detail')?.textContent).toContain('选择一个实体查看事实')
  })
})

describe('parseKnowledgeGraph', () => {
  it('parses a well-formed projection', () => {
    const parsed = parseKnowledgeGraph(projection)
    expect(parsed.state).toBe('read')
    if (parsed.state === 'read') {
      expect(parsed.entities).toHaveLength(3)
      expect(parsed.expertNodes).toHaveLength(2)
    }
  })
  it('rejects malformed rows instead of half-parsing', () => {
    expect(parseKnowledgeGraph(null).state).toBe('unavailable')
    expect(parseKnowledgeGraph({ entities: [{}] }).state).toBe('unavailable')
    expect(parseKnowledgeGraph({
      ...projection,
      collaborationEdges: [{ fromId: 'a', toId: 'b', kind: 'bogus', count: 1, lastSeenAt: 'x', sources: [] }],
    }).state).toBe('unavailable')
    expect(parseKnowledgeGraph({ state: 'unavailable', code: 'knowledge-graph-unavailable' }))
      .toEqual({ state: 'unavailable', code: 'knowledge-graph-unavailable' })
  })
})
