/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopMatterList, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'
import { sidebarMatterGroups } from '../../src/product/app/desktop/desktop-sidebar-shell.js'

/** Frame 03 sidebar tree: the 工作区 section renders the matterList projection as
 *  workspace groups with matter rows, an 展开显示 · 另 N 个 expander past three rows, and a
 *  未关联工作区 bucket for matters without a workspace link. These specs pin the grouping
 *  rules and the row→context/select handoff; the fallback (matter list unread) keeps the
 *  single bound-workspace row. */

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const settle = async () => { await act(async () => { await Promise.resolve() }) }

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  itemId: `matter:${id}`, matterRef: `matter:${id}`, title: `事项 ${id}`,
  partition: 'in-progress' as const, triggers: [], acceptanceCandidateCount: 0,
  lifecycle: 'active' as const, updatedAt: '2026-11-06T00:00:00.000Z',
  workspaceRef: 'workspace:one', workspaceTitle: '工作区一', ...extra,
})
const matterList = (items: readonly unknown[]): DesktopMatterList => ({
  state: 'read', code: null, items: items as never,
  counts: { action: 0, inProgress: items.length, acceptance: 0 },
})

async function mount(list?: DesktopMatterList, workspaces?: unknown) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const payload = { ...desktopSessionPayload(), matter: null, ...(workspaces === undefined ? {} : { workspaces }) }
  const readState = async (): Promise<DesktopRead> => classifyDesktopState({
    ...payload,
    ...(list === undefined ? {} : { matterList: list }),
  })
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  await settle()
  return container
}
const sidebar = (container: HTMLElement) => container.querySelector<HTMLElement>('.product-sidebar')
const button = (container: HTMLElement, label: string) =>
  [...(sidebar(container)?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    .find(node => node.getAttribute('aria-label') === label || node.textContent?.trim() === label) ?? null

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('sidebarMatterGroups', () => {
  it('groups active matters by workspace and buckets the unlinked ones', () => {
    const groups = sidebarMatterGroups([
      item('a'), item('b', { workspaceRef: 'workspace:two', workspaceTitle: '工作区二' }),
      item('c', { workspaceRef: null, workspaceTitle: null }),
      item('d', { lifecycle: 'archived' }),
    ] as never)
    expect(groups.map(group => group.label)).toEqual(['工作区一', '工作区二', '未关联工作区'])
    expect(groups[0]?.items.map(entry => entry.itemId)).toEqual(['matter:a'])
    expect(groups[2]?.items.map(entry => entry.itemId)).toEqual(['matter:c'])
  })

  it('attaches the saved icon and colour from the workspace projection', () => {
    const groups = sidebarMatterGroups([
      item('a'), item('c', { workspaceRef: null, workspaceTitle: null }),
    ] as never, [
      { workspaceId: 'workspace:one', icon: '星标', color: '橙' },
    ])
    expect(groups[0]?.icon).toBe('星标')
    expect(groups[0]?.color).toBe('橙')
    expect(groups[1]?.icon).toBeUndefined()
    expect(groups[1]?.color).toBeUndefined()
  })
})

describe('sidebar workspace tree', () => {
  it('renders the 全部 section with workspace rows and matter rows', async () => {
    const container = await mount(matterList([item('a'), item('b', { workspaceRef: 'workspace:two', workspaceTitle: '工作区二' })]))
    const tree = sidebar(container)
    expect(tree?.textContent).toContain('全部')
    expect(tree?.querySelectorAll('.sidebar-tree-workspace')).toHaveLength(2)
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(2)
    expect(button(container, '工作区 工作区一')).not.toBeNull()
    expect(button(container, '事项 a')).not.toBeNull()
  })

  it('draws the saved workspace icon and colour on the group row only', async () => {
    const base = desktopSessionPayload().workspaces
    const workspaces = {
      ...base,
      entries: base.entries.map(entry => entry.workspaceId === 'workspace:one' ? { ...entry, icon: '星标', color: '橙' } : entry),
    }
    const container = await mount(matterList([
      item('a'), item('c', { workspaceRef: null, workspaceTitle: null }),
    ]), workspaces)
    const glyphs = [...(sidebar(container)?.querySelectorAll('.sidebar-tree-ws-glyph') ?? [])]
    expect(glyphs).toHaveLength(2)
    expect(glyphs[0]?.getAttribute('data-icon')).toBe('星标')
    expect(glyphs[0]?.getAttribute('data-tone')).toBe('warning')
    expect(glyphs[0]?.querySelector('svg')).not.toBeNull()
    expect(glyphs[1]?.getAttribute('data-icon')).toBeNull()
    expect(glyphs[1]?.getAttribute('data-tone')).toBeNull()
  })

  it('collapses groups past three matters behind 展开显示 · 另 N 个', async () => {
    const container = await mount(matterList([item('a'), item('b'), item('c'), item('d'), item('e')]))
    const tree = sidebar(container)
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(3)
    const more = tree?.querySelector<HTMLButtonElement>('.sidebar-tree-more')
    expect(more?.textContent).toBe('展开显示 · 另 2 个')
    await act(async () => { more?.click() })
    await settle()
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(5)
    expect(tree?.querySelector<HTMLButtonElement>('.sidebar-tree-more')?.textContent).toBe('收起')
    await act(async () => { tree?.querySelector<HTMLButtonElement>('.sidebar-tree-more')?.click() })
    await settle()
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(3)
  })

  it('expands the workspace task list and opens the workspace page on name click (Figma 24)', async () => {
    const container = await mount(matterList([item('a'), item('b'), item('c'), item('d'), item('e')]))
    const tree = sidebar(container)
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(3)
    const workspaceRow = button(container, '工作区 工作区一')!
    expect(workspaceRow.getAttribute('aria-expanded')).toBe('false')
    await act(async () => { workspaceRow.click() })
    await settle()
    // First click expands the task list past the three-row fold and opens that workspace's detail workbench.
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(5)
    expect(button(container, '工作区 工作区一')?.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('.ws-detail[data-workspace-id="workspace:one"]')).not.toBeNull()
    await act(async () => { button(container, '工作区 工作区一')?.click() })
    await settle()
    // Second click only toggles the fold back — the same click contract, no other effect.
    expect(tree?.querySelectorAll('.sidebar-tree-matter')).toHaveLength(3)
    expect(button(container, '工作区 工作区一')?.getAttribute('aria-expanded')).toBe('false')
    // Clicking the sidebar 工作区 heading returns to the overview grid.
    await act(async () => { button(container, '工作区')?.click() })
    await settle()
    expect(container.querySelector('.ws-overview')).not.toBeNull()
  })

  it('opens the matter through context/select when a matter row is clicked', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as { matterId?: string }
      calls.push({ url, body })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', matterId: body?.matterId, contextGeneration: 4 } })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    await act(async () => { button(container, '事项 a')?.click() })
    await settle()
    await settle()
    expect(calls.map(call => call.url)).toContain('/.sage/context/select')
    expect(calls.find(call => call.url === '/.sage/context/select')?.body).toMatchObject({ matterId: 'matter:a' })
  })

  it('keeps the bound-workspace row when the matter list was not read', async () => {
    const container = await mount()
    const tree = sidebar(container)
    expect(tree?.querySelector('.sidebar-tree-group')).toBeNull()
    expect(button(container, '工作区 工作区')).not.toBeNull()
  })

  it('offers the … menu only on real workspaces, never on 未关联工作区 (Figma 24)', async () => {
    const container = await mount(matterList([item('a'), item('c', { workspaceRef: null, workspaceTitle: null })]))
    expect(button(container, '工作区 工作区一 操作')).not.toBeNull()
    expect(button(container, '工作区 未关联工作区 操作')).toBeNull()
    await act(async () => { button(container, '工作区 工作区一 操作')?.click() })
    await settle()
    const items = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(node => node.textContent)
    expect(items).toEqual(['编辑工作区', '移除工作区'])
  })

  it('renames a workspace through 编辑工作区 → workspace/mutate rename', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/workspace/mutate') return Response.json({ state: 'settled', kind: 'rename', workspaceId: 'workspace:one', title: '新工作区名' })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    await act(async () => { button(container, '工作区 工作区一 操作')?.click() })
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '编辑工作区')?.click() })
    await settle()
    const input = container.querySelector<HTMLInputElement>('.sidebar-ws-field input')
    expect(input?.value).toBe('工作区一')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(input, '新工作区名')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.sidebar-ws-dialog button')].find(node => node.textContent === '保存')?.click() })
    await settle()
    await settle()
    const mutate = calls.find(call => call.url === '/.sage/workspace/mutate')
    expect(mutate?.body).toMatchObject({ kind: 'rename', workspaceId: 'workspace:one', title: '新工作区名' })
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
  })

  it('removes a workspace through 移除工作区 → workspace/mutate delete, files kept', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/workspace/mutate') return Response.json({ state: 'settled', kind: 'delete', workspaceId: 'workspace:one' })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    await act(async () => { button(container, '工作区 工作区一 操作')?.click() })
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '移除工作区')?.click() })
    await settle()
    const dialog = container.querySelector('.sidebar-ws-dialog')
    expect(dialog?.textContent).toContain('不删除本机文件')
    await act(async () => { [...dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []].find(node => node.textContent === '移除工作区')?.click() })
    await settle()
    await settle()
    const mutate = calls.find(call => call.url === '/.sage/workspace/mutate')
    expect(mutate?.body).toMatchObject({ kind: 'delete', workspaceId: 'workspace:one' })
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
  })

  it('offers 取消置顶/全部标为已读 only when the projection backs them (Figma 24)', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter-admin') return Response.json({ state: 'batch', operation: 'unpin', rows: [{ matterRef: 'matter:a', outcome: 'ok', code: null }], okCount: 1, refusedCount: 0 })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a', { pinned: true, unread: true })]))
    await act(async () => { button(container, '工作区 工作区一 操作')?.click() })
    await settle()
    const items = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(node => node.textContent)
    expect(items).toEqual(['取消置顶', '编辑工作区', '全部标为已读', '移除工作区'])
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '取消置顶')?.click() })
    await settle()
    const admin = calls.find(call => call.url === '/.sage/matter-admin')
    expect(admin?.body).toMatchObject({ action: 'batch', operation: 'unpin', targets: ['matter:a'] })
  })
})

/** Figma 备注帧 25 (S2-6/S2-7/S2-8): task rows carry the real write path — right-click menu,
 *  double-click rename, hover archive affordance, unread accent, click-marks-read, and the
 *  置顶 section partition. Every verb rides the admitted routes; nothing renders without a
 *  real projection field. */
describe('sidebar task interactions', () => {
  const contextMenu = (row: Element | null) =>
    row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 80 }))
  const menuItems = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('.sidebar-tree-matter-menu [role="menuitem"]')].map(node => node.textContent)

  it('opens the task menu on right-click with the backed verbs only (no delete, no copy-link)', async () => {
    const container = await mount(matterList([item('a')]))
    contextMenu(button(container, '事项 a'))
    await settle()
    expect(menuItems(container)).toEqual(['重命名', '置顶任务', '标为未读', '移动到工作区', '归档任务'])
  })

  it('pins a task through 置顶任务 → matter-admin batch pin', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter-admin') return Response.json({ state: 'batch', operation: 'pin', rows: [{ matterRef: 'matter:a', outcome: 'ok', code: null }], okCount: 1, refusedCount: 0 })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    contextMenu(button(container, '事项 a'))
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '置顶任务')?.click() })
    await settle()
    const admin = calls.find(call => call.url === '/.sage/matter-admin')
    expect(admin?.body).toMatchObject({ action: 'batch', operation: 'pin', targets: ['matter:a'] })
    expect(container.querySelector('.sidebar-tree-matter-menu')).toBeNull()
  })

  it('marks an unread task read on click, then opens it', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter-admin') return Response.json({ state: 'batch', operation: 'mark-read', rows: [{ matterRef: 'matter:a', outcome: 'ok', code: null }], okCount: 1, refusedCount: 0 })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', matterId: 'matter:a', contextGeneration: 4 } })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a', { unread: true })]))
    const row = button(container, '事项 a')
    expect(row?.getAttribute('data-unread')).toBe('true')
    await act(async () => { row?.click() })
    await settle()
    await settle()
    const admin = calls.find(call => call.url === '/.sage/matter-admin')
    expect(admin?.body).toMatchObject({ action: 'batch', operation: 'mark-read', targets: ['matter:a'] })
    expect(calls.map(call => call.url)).toContain('/.sage/context/select')
  })

  it('renames through double-click on the title → matter-admin rename', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter-admin') return Response.json({ state: 'renamed', matterRef: 'matter:a', title: '新任务名' })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    const title = button(container, '事项 a')?.querySelector('.sidebar-tree-matter-title')
    await act(async () => { title?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    await settle()
    const dialog = container.querySelector('.sidebar-ws-dialog')
    expect(dialog?.textContent).toContain('重命名任务')
    const input = dialog?.querySelector<HTMLInputElement>('input')
    expect(input?.value).toBe('事项 a')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(input, '新任务名')
      input?.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    await act(async () => { [...dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []].find(node => node.textContent === '保存')?.click() })
    await settle()
    await settle()
    const admin = calls.find(call => call.url === '/.sage/matter-admin')
    expect(admin?.body).toMatchObject({ action: 'rename', matterRef: 'matter:a', title: '新任务名' })
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
  })

  it('archives through 归档任务 → ground radio → matter-admin archive', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter-admin') return Response.json({ state: 'ok', status: { archived: [{ matterRef: 'matter:a', archivedAt: '2026-11-13T00:00:00.000Z', ground: 'stopped' }], trail: [] } })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([item('a')]))
    contextMenu(button(container, '事项 a'))
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '归档任务')?.click() })
    await settle()
    const dialog = container.querySelector('.sidebar-ws-dialog')
    expect(dialog?.textContent).toContain('归档任务')
    const stopped = [...dialog?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []].find(node => node.closest('label')?.textContent === '已停止')
    await act(async () => { stopped?.click() })
    await settle()
    await act(async () => { [...dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []].find(node => node.textContent === '归档任务')?.click() })
    await settle()
    await settle()
    const admin = calls.find(call => call.url === '/.sage/matter-admin')
    expect(admin?.body).toMatchObject({ action: 'archive', matterRef: 'matter:a', ground: 'stopped' })
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
  })

  it('moves a task through 移动到工作区 → matter/link link + set-default', async () => {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    const linkReadback = {
      state: 'read', trail: [],
      links: [
        { matterRef: 'matter:a', workspaceRef: 'workspace:one', workspacePath: '/ws/one', linkedAt: '2026-11-01T00:00:00.000Z', isDefault: false },
        { matterRef: 'matter:a', workspaceRef: 'workspace:two', workspacePath: '/ws/two', linkedAt: '2026-11-13T00:00:00.000Z', isDefault: true },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
      if (url === '/.sage/matter/link') return Response.json(linkReadback)
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const container = await mount(matterList([
      item('a'), item('b', { workspaceRef: 'workspace:two', workspaceTitle: '工作区二' }),
    ]))
    contextMenu(button(container, '事项 a'))
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === '移动到工作区')?.click() })
    await settle()
    // 当前默认工作区（工作区一）不出现在候选里；未关联工作区因为有关联而出现。
    const targets = [...container.querySelectorAll<HTMLElement>('.sidebar-tree-move-list [role="menuitem"]')].map(node => node.textContent)
    expect(targets).toEqual(['工作区二', '未关联工作区'])
    await act(async () => { [...container.querySelectorAll<HTMLElement>('.sidebar-tree-move-list [role="menuitem"]')].find(node => node.textContent === '工作区二')?.click() })
    await settle()
    const links = calls.filter(call => call.url === '/.sage/matter/link').map(call => call.body)
    expect(links).toEqual([
      { action: 'link', matterRef: 'matter:a', workspaceRef: 'workspace:two' },
      { action: 'set-default', matterRef: 'matter:a', workspaceRef: 'workspace:two' },
    ])
  })

  it('partitions pinned tasks into 置顶 above 全部, out of their workspace group (S2-8)', async () => {
    const container = await mount(matterList([
      item('a', { pinned: true, title: '置顶事项' }),
      item('b', { title: '普通事项' }),
    ]))
    const tree = sidebar(container)
    const labels = [...tree?.querySelectorAll('.sidebar-tree-section span') ?? []].map(node => node.textContent)
    expect(labels).toEqual(['置顶', '全部'])
    const rows = [...tree?.querySelectorAll<HTMLElement>('.sidebar-tree-matter') ?? []]
    expect(rows.map(row => row.getAttribute('aria-label'))).toEqual(['置顶事项', '普通事项'])
    // 置顶行带工作区标记，全部区的工作区组不再重复渲染它。
    expect(rows[0]?.querySelector('.sidebar-tree-ws-tag')?.textContent).toBe('工作区一')
    expect(tree?.querySelectorAll('.sidebar-tree-group .sidebar-tree-matter')).toHaveLength(1)
  })

  it('shows 取消置顶/标为已读 on an already-pinned unread task', async () => {
    const container = await mount(matterList([item('a', { pinned: true, unread: true })]))
    contextMenu(button(container, '事项 a'))
    await settle()
    expect(menuItems(container)).toEqual(['重命名', '取消置顶', '标为已读', '移动到工作区', '归档任务'])
  })
})
