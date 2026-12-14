/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopMatterList, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** R4: 全部任务 is a flat table over the ONE `matterList` projection. These specs pin what the
 *  table adds — workspace column, partition labels, relative time — and what it must not add:
 *  a second count source, a fabricated zero on an unreadable roster, or a clickable row without
 *  a context generation. */

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const ack = () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })

type ReadInput = { readonly matterList?: DesktopMatterList, readonly activeContext?: unknown, readonly matterAdmin?: unknown }

async function mount(input: ReadInput) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const readState = async (): Promise<DesktopRead> => classifyDesktopState({
    ...desktopSessionPayload(),
    matter: null,
    ...(input.matterList === undefined ? {} : { matterList: input.matterList }),
    ...(input.activeContext === undefined ? {} : { activeContext: input.activeContext }),
    ...(input.matterAdmin === undefined ? {} : { matterAdmin: input.matterAdmin }),
  })
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }))
  })
  return container
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const page = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)
const rows = (container: HTMLElement) => [...container.querySelectorAll<HTMLTableRowElement>('.all-tasks-table tbody tr')]
const chips = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="任务筛选"] [role="tab"]')]

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => ack())) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

const item = (id: string, partition: 'action' | 'in-progress' | 'acceptance', extra: Record<string, unknown> = {}) => ({
  itemId: id, matterRef: `matter:${id}`, title: `事项 ${id}`, partition,
  workspaceRef: null, workspaceTitle: null,
  triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const,
  updatedAt: '2026-11-06T00:00:00.000Z', ...extra,
})

const THREE_WAY: DesktopMatterList = {
  state: 'read', code: null,
  items: [
    item('a1', 'action', { workspaceTitle: '设计工作区' }),
    item('p1', 'in-progress'),
    item('p2', 'in-progress', { workspaceTitle: '研发工作区' }),
    item('c1', 'acceptance'),
  ],
  counts: { action: 1, inProgress: 2, acceptance: 1 },
}
const EMPTY: DesktopMatterList = { state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } }
const UNREADABLE: DesktopMatterList = { state: 'unavailable', code: 'matter-list-rehydrate-failed', items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } }

describe('全部任务 table over the matterList projection (R4)', () => {
  it('renders attention groups over the same rows, with 未关联 instead of a blank workspace', async () => {
    const container = await mount({ matterList: THREE_WAY })
    const allTasks = page(container, '全部任务')
    expect(allTasks, '全部任务 renders AllTasksPage, not 项目与工单').not.toBeNull()
    // W3: one table per non-empty group; the first table's header carries the select column.
    expect([...allTasks!.querySelectorAll('.all-tasks-table thead th')].slice(0, 5).map(th => th.textContent))
      .toEqual(['', '任务', '工作区', '状态', '更新时间'])
    expect([...allTasks!.querySelectorAll('.partition-group-title')].map(el => el.textContent))
      .toEqual(['待决定1', '待验收1', '进行中2'])

    // Attention order: 待决定 (a1, action partition without a named trigger) → 待验收 (c1) → 进行中 (p1, p2).
    const [first, second, third] = rows(container)
    expect(first?.textContent).toContain('事项 a1')
    expect(first?.textContent).toContain('设计工作区')
    expect(first?.textContent).toContain('待决定')
    expect(first?.textContent).toContain('2026-11-06')
    expect(second?.textContent).toContain('事项 c1')
    expect(second?.textContent).toContain('待验收')
    expect(third?.textContent).toContain('未关联')
    expect(third?.textContent).toContain('进行中')
    expect(rows(container)[3]?.textContent).toContain('研发工作区')
  })

  it('takes every chip count from matterList.counts, the same source as the sidebar badges', async () => {
    const container = await mount({ matterList: THREE_WAY })
    expect(chips(container).map(chip => chip.textContent)).toEqual(['全部4', '进行中2', '待决定1', '已完成0', '已取消0'])
    expect(page(container, '全部任务')?.querySelector('.partition-count')?.textContent).toBe('4')

    const badgeOf = (label: string) => container.querySelector<HTMLElement>(`button[aria-label="${label}"] .sidebar-badge`)?.textContent
    expect(badgeOf('收件')).toBe('1')
    expect(badgeOf('进行中')).toBe('2')
  })

  it('filters rows by partition without changing the counts', async () => {
    const container = await mount({ matterList: THREE_WAY })
    await click(chips(container)[2]!)
    expect(rows(container).map(row => row.textContent)).toHaveLength(1)
    expect(rows(container)[0]?.textContent).toContain('事项 a1')
    expect(chips(container).map(chip => chip.textContent)).toEqual(['全部4', '进行中2', '待决定1', '已完成0', '已取消0'])

    await click(chips(container)[1]!)
    expect(rows(container).map(row => row.textContent)).toHaveLength(2)
    expect(rows(container)[1]?.textContent).toContain('事项 p2')
  })

  it('B2: renders the five persisted states and keeps terminal rows out of 进行中/待决定', async () => {
    const withTerminal: DesktopMatterList = {
      state: 'read', code: null,
      items: [
        item('p1', 'in-progress'),
        item('done', 'in-progress', { lifecycle: 'archived', terminal: 'completed' }),
        item('stop', 'action', { lifecycle: 'archived', terminal: 'cancelled' }),
        item('decide', 'action'),
      ],
      counts: { all: 4, action: 1, inProgress: 1, acceptance: 0, completed: 1, cancelled: 1 },
    }
    const container = await mount({ matterList: withTerminal })
    expect(chips(container).map(chip => chip.textContent)).toEqual(['全部4', '进行中1', '待决定1', '已完成1', '已取消1'])

    await click(chips(container)[4]!)
    expect(rows(container).map(row => row.textContent)).toHaveLength(1)
    expect(rows(container)[0]?.textContent).toContain('事项 stop')
    expect(rows(container)[0]?.textContent).toContain('已取消')

    await click(chips(container)[1]!)
    expect(rows(container).map(row => row.textContent)).toHaveLength(1)
    expect(rows(container)[0]?.textContent).toContain('事项 p1')

    await click(chips(container)[2]!)
    expect(rows(container).map(row => row.textContent)).toHaveLength(1)
    expect(rows(container)[0]?.textContent).toContain('事项 decide')
  })

  it('makes the whole row openable only while a context generation exists', async () => {
    const container = await mount({ matterList: THREE_WAY })
    const openable = rows(container)[0]!
    expect(openable.getAttribute('data-openable')).toBe('true')
    expect(openable.tabIndex).toBe(0)
    await click(openable)
    const selectCall = vi.mocked(fetch).mock.calls.find(([url]) => url === '/.sage/context/select')
    expect(selectCall, 'row click selects the matter').toBeDefined()
    expect(selectCall?.[1]?.body).toBe(JSON.stringify({ matterId: 'matter:a1', expectedContextGeneration: 3 }))

    const noCas = await mount({ matterList: THREE_WAY, activeContext: { state: 'unavailable', contextGeneration: null } })
    const blocked = rows(noCas)[0]!
    expect(blocked.getAttribute('data-openable')).toBe('false')
    expect(blocked.tabIndex).toBe(-1)
    expect(blocked.textContent).toContain('事项上下文尚未就绪')
    vi.mocked(fetch).mockClear()
    await click(blocked)
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === '/.sage/context/select')).toBe(false)

    const unlinked = await mount({ matterList: {
      state: 'read', code: null,
      items: [item('d1', 'action', { matterRef: null }), item('r1', 'action', { lifecycle: 'archived' })],
      counts: { action: 2, inProgress: 0, acceptance: 0 },
    } })
    expect(rows(unlinked)[0]?.textContent).toContain('事项尚未建立')
    expect(rows(unlinked)[1]?.textContent).toContain('已归档，不可进入')
  })

  it('keeps a never-read roster distinct from both a failure and a real empty one', async () => {
    const neverRead = await mount({})
    expect(page(neverRead, '全部任务')?.textContent).toContain('任务列表尚未读取')
    expect(page(neverRead, '全部任务')?.textContent).not.toContain('任务列表暂时读不出来')
    expect(page(neverRead, '全部任务')?.textContent).not.toContain('还没有任务')
    expect(page(neverRead, '全部任务')?.querySelector('.state-panel')).toBeNull()
    expect(page(neverRead, '全部任务')?.querySelector('[data-reason]')).toBeNull()
    expect(page(neverRead, '全部任务')?.querySelector('button[aria-label="重新读取任务列表"]')).toBeNull()
    expect(chips(neverRead)).toHaveLength(0)
  })

  it('keeps an unreadable roster distinguishable from a real empty one, without fake counts', async () => {
    const unreadable = await mount({ matterList: UNREADABLE })
    // 2026-11-15: the failed read speaks the user's language; the code rides data-reason.
    expect(page(unreadable, '全部任务')?.textContent).toContain('任务列表暂时读不出来')
    expect(page(unreadable, '全部任务')?.textContent).not.toContain('matter-list-rehydrate-failed')
    expect(page(unreadable, '全部任务')?.querySelector('.state-panel[data-tone="unavailable"]')?.getAttribute('data-reason')).toBe('matter-list-rehydrate-failed')
    expect(page(unreadable, '全部任务')?.querySelector('button[aria-label="重新读取任务列表"]')).not.toBeNull()
    expect(page(unreadable, '全部任务')?.textContent).not.toContain('任务列表尚未读取')
    expect(page(unreadable, '全部任务')?.textContent).not.toContain('还没有任务')
    expect(chips(unreadable)).toHaveLength(0)
    expect(page(unreadable, '全部任务')?.querySelector('.partition-count')).toBeNull()

    const empty = await mount({ matterList: EMPTY })
    expect(page(empty, '全部任务')?.textContent).toContain('还没有任务')
    expect(page(empty, '全部任务')?.textContent).not.toContain('任务列表暂时读不出来')
    expect(chips(empty).map(chip => chip.textContent)).toEqual(['全部0', '进行中0', '待决定0', '已完成0', '已取消0'])
    await click(empty.querySelector<HTMLButtonElement>('button[aria-label="开始新任务"]')!)
    expect(page(empty, '全部任务')).toBeNull()
    expect(empty.querySelector('textarea[aria-label="任务输入"]')).not.toBeNull()
  })

  it('SUI-08: absorbs CollaborationPage behind dual Tab while keeping PageHeader and navigation compatibility', async () => {
    const container = await mount({ matterList: THREE_WAY })
    const allTasks = page(container, '全部任务')!
    expect(allTasks.querySelector('.sg-page-header')).not.toBeNull()
    expect(container.querySelector('.all-tasks-footer')).toBeNull()
    const tasksTab = [...allTasks.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="任务工作台视图"] [role="tab"]')][0]!
    const collabTab = allTasks.querySelector<HTMLButtonElement>('button[aria-label="查看项目与工单"]')!
    expect(tasksTab.getAttribute('aria-selected')).toBe('true')
    expect(collabTab.getAttribute('aria-selected')).toBe('false')

    await click(collabTab)
    expect(collabTab.getAttribute('aria-selected')).toBe('true')
    expect(page(container, '全部任务')).not.toBeNull()
    expect(page(container, '协作')).not.toBeNull()

    await click(tasksTab)
    expect(tasksTab.getAttribute('aria-selected')).toBe('true')
    expect(page(container, '协作')).toBeNull()
    expect(rows(container)).toHaveLength(4)
  })

  it('offers inline 恢复 on archived rows in 全部任务 and posts restore to /.sage/matter-admin (S3)', async () => {
    const container = await mount({
      matterList: {
        state: 'read', code: null,
        items: [item('r1', 'action', { lifecycle: 'archived', title: '已归档选品任务' })],
        counts: { action: 1, inProgress: 0, acceptance: 0 },
      },
    })
    const restoreBtn = container.querySelector<HTMLButtonElement>('button[aria-label="恢复已归档任务 已归档选品任务"]')
    expect(restoreBtn).not.toBeNull()
    await click(restoreBtn!)
    const adminCall = vi.mocked(fetch).mock.calls.find(([url]) => url === '/.sage/matter-admin')
    expect(adminCall).toBeDefined()
    expect(JSON.parse(String(adminCall?.[1]?.body))).toEqual({ action: 'restore', matterRef: 'matter:r1' })
  })

  it('buckets trigger facts into 结果未知 / 失败可重试 / 待决定 with the reason text on the row', async () => {
    const container = await mount({
      matterList: {
        state: 'read', code: null,
        items: [
          item('u1', 'action', { triggers: [{ kind: 'attempt-unknown', ref: 'att-1', count: null }] }),
          item('f1', 'action', { triggers: [{ kind: 'attempt-failed', ref: 'att-2', count: 2 }] }),
          item('d1', 'action', { triggers: [{ kind: 'pending-inputs', ref: 'p1', count: 1 }] }),
          item('p1', 'in-progress'),
        ],
        counts: { action: 3, inProgress: 1, acceptance: 0 },
      },
    })
    const allTasks = page(container, '全部任务')!
    expect([...allTasks.querySelectorAll('.partition-group-title')].map(el => el.textContent))
      .toEqual(['结果未知1', '失败可重试1', '待决定1', '进行中1'])
    expect(allTasks.textContent).toContain('尝试结果未知')
    expect(allTasks.textContent).toContain('尝试失败×2')
    expect(allTasks.textContent).toContain('待继续输入×1')
  })

  it('archives selected rows only after the confirm step, posting one batch operation', async () => {
    vi.mocked(fetch).mockImplementation(async (url: unknown) => {
      if (url === '/.sage/matter-admin') return Response.json({ state: 'batch' })
      return ack()
    })
    const container = await mount({ matterList: THREE_WAY })
    const boxes = [...container.querySelectorAll<HTMLInputElement>('.all-tasks-table tbody input[type="checkbox"]')]
    expect(boxes).toHaveLength(4)
    await click(boxes[0]!) // a1 — 待决定
    await click(boxes[2]!) // p1 — 进行中
    expect(container.textContent).toContain('已选 2 项')

    await click(container.querySelector<HTMLButtonElement>('button[aria-label="批量归档所选事项"]')!)
    // The confirm strip is a second step: nothing is posted until 确认批量归档.
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === '/.sage/matter-admin')).toBe(false)
    expect(container.querySelector('[aria-label="批量操作确认"]')?.textContent).toContain('归档 2 个事项')
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="确认批量归档"]')!)

    const adminCall = vi.mocked(fetch).mock.calls.find(([url]) => url === '/.sage/matter-admin')
    expect(JSON.parse(String(adminCall?.[1]?.body))).toEqual({
      action: 'batch', operation: 'archive', targets: ['matter:a1', 'matter:p1'], ground: 'completed',
    })
    expect(container.textContent).toContain('批量归档已提交')
    expect(container.textContent).not.toContain('已选')
  })

  it('enables 恢复所选 only for archived selections and cancels without posting', async () => {
    const container = await mount({
      matterList: {
        state: 'read', code: null,
        items: [item('r1', 'in-progress', { lifecycle: 'archived' }), item('p1', 'in-progress')],
        counts: { action: 0, inProgress: 2, acceptance: 0 },
      },
    })
    const boxOf = (title: string) => container.querySelector<HTMLInputElement>(`input[aria-label="选择任务 ${title}"]`)!
    // Nothing selected yet: the batch bar is absent entirely.
    expect(container.querySelector('.all-tasks-batchbar')).toBeNull()

    await click(boxOf('事项 r1')) // the archived row
    expect(container.textContent).toContain('已选 1 项')
    const archiveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="批量归档所选事项"]')!
    const restoreBtn = container.querySelector<HTMLButtonElement>('button[aria-label="批量恢复所选事项"]')!
    expect(archiveBtn.disabled).toBe(true)
    expect(archiveBtn.title).toContain('没有可归档')
    expect(restoreBtn.disabled).toBe(false)

    await click(restoreBtn)
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="取消批量操作"]')!)
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === '/.sage/matter-admin')).toBe(false)
    expect(container.querySelector('[aria-label="批量操作确认"]')).toBeNull()
    // Selection survives the cancel — the user can still act on it.
    expect(container.textContent).toContain('已选 1 项')
  })

  it('shows the last batch receipt from the matterAdmin read-back, not the POST flag', async () => {
    const container = await mount({
      matterList: THREE_WAY,
      matterAdmin: {
        state: 'read',
        entries: [],
        trail: [],
        rename: null,
        batch: {
          operation: 'archive',
          rows: [
            { matterRef: 'matter:a1', outcome: 'ok', code: null },
            { matterRef: 'matter:p1', outcome: 'refused', code: 'matter-archived' },
          ],
          okCount: 1,
          refusedCount: 1,
        },
      },
    })
    expect(page(container, '全部任务')?.querySelector('.all-tasks-batch-receipt')?.textContent)
      .toBe('最近批量归档：受理 1 · 拒绝 1')
  })
})
