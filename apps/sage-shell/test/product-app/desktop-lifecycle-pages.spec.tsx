/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** B1 (ADR-0438 D1/D8): 收件 / 进行中 / 成果 are three views over ONE `matterList` projection.
 *  These specs pin the two properties that keep that true: the sidebar badge and the page count
 *  come from the same `counts`, and each page shows only its own partition. */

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

async function mount(readState: () => Promise<DesktopRead>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const page = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => ack())) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

const item = (id: string, partition: 'action' | 'in-progress' | 'acceptance', extra: Record<string, unknown> = {}) => ({
  itemId: id, matterRef: `matter:${id}`, title: `事项 ${id}`, partition,
  triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const,
  updatedAt: '2026-11-06T00:00:00Z', ...extra,
})

const THREE_WAY = {
  state: 'read' as const, code: null,
  items: [
    item('a1', 'action', { triggers: [{ kind: 'pending-inputs', ref: 'matter:a1', count: 2 }] }),
    item('p1', 'in-progress'),
    item('p2', 'in-progress'),
    item('c1', 'acceptance', { acceptanceCandidateCount: 3 }),
  ],
  counts: { action: 1, inProgress: 2, acceptance: 1 },
}
const withList = (list: typeof THREE_WAY) => () => classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: list })

describe('lifecycle pages over one matterList projection (ADR-0438 D1/D8)', () => {
  it('shows each partition on its own page and never leaks another partition in', async () => {
    const container = await mount(withList(THREE_WAY))

    await click(control(container, '收件'))
    expect(page(container, '收件')?.textContent).toContain('事项 a1')
    expect(page(container, '收件')?.textContent).not.toContain('事项 p1')
    expect(page(container, '收件')?.textContent).not.toContain('事项 c1')

    await click(control(container, '进行中'))
    expect(page(container, '进行中')?.textContent).toContain('事项 p1')
    expect(page(container, '进行中')?.textContent).toContain('事项 p2')
    expect(page(container, '进行中')?.textContent).not.toContain('事项 a1')

    await click(control(container, '成果'))
    expect(page(container, '成果')?.textContent).toContain('事项 c1')
    expect(page(container, '成果')?.textContent).not.toContain('事项 p1')
  })

  it('sources the sidebar badge and the page count from the same counts', async () => {
    const container = await mount(withList(THREE_WAY))
    const badgeOf = (label: string) => container.querySelector<HTMLElement>(`button[aria-label="${label}"] .sidebar-badge`)?.textContent

    expect(badgeOf('收件')).toBe('1')
    expect(badgeOf('进行中')).toBe('2')

    await click(control(container, '收件'))
    expect(page(container, '收件')?.querySelector('.partition-count')?.textContent).toBe(badgeOf('收件'))
    await click(control(container, '进行中'))
    expect(page(container, '进行中')?.querySelector('.partition-count')?.textContent).toBe(badgeOf('进行中'))
  })

  it('surfaces a trigger and a candidate count without inventing either', async () => {
    const container = await mount(withList(THREE_WAY))
    await click(control(container, '收件'))
    expect(page(container, '收件')?.textContent).toContain('待继续输入')
    await click(control(container, '成果'))
    expect(page(container, '成果')?.textContent).toContain('候选成果 3 项')
  })

  it('keeps a read failure and an empty partition distinguishable', async () => {
    const unreadable = await mount(withList({ ...THREE_WAY, state: 'unavailable', code: 'matter-list-unavailable', items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } } as typeof THREE_WAY))
    await click(control(unreadable, '收件'))
    // 2026-11-15: the failed read speaks the user's language; the code rides data-reason.
    expect(page(unreadable, '收件')?.textContent).toContain('任务列表暂时读不出来')
    expect(page(unreadable, '收件')?.textContent).not.toContain('matter-list-unavailable')
    expect(page(unreadable, '收件')?.querySelector('.state-panel[data-tone="unavailable"]')?.getAttribute('data-reason')).toBe('matter-list-unavailable')
    expect(page(unreadable, '收件')?.querySelector('button[aria-label="重新读取任务列表"]')).not.toBeNull()
    expect(page(unreadable, '收件')?.textContent).not.toContain('当前没有等你处理的事项')

    const empty = await mount(withList({ ...THREE_WAY, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } }))
    await click(control(empty, '收件'))
    expect(page(empty, '收件')?.textContent).toContain('当前没有等你处理的事项')
    expect(page(empty, '收件')?.textContent).not.toContain('任务列表暂时读不出来')
    expect(page(empty, '收件')?.querySelector('.state-panel[data-tone="empty"]')).not.toBeNull()
  })

  it('renders no badge at all when the roster was never read', async () => {
    const container = await mount(() => classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: undefined }))
    expect(container.querySelector('button[aria-label="收件"] .sidebar-badge')).toBeNull()
    expect(container.querySelector('button[aria-label="进行中"] .sidebar-badge')).toBeNull()
  })

  it('B1/B2: draws only the persisted expert stack and hides a terminal matter from 进行中', async () => {
    const terminalList = {
      ...THREE_WAY,
      items: [
        item('p1', 'in-progress', { expertIds: ['AGT-006', 'AGT-022'] }),
        item('p2', 'in-progress', { lifecycle: 'archived', terminal: 'completed' }),
        item('a1', 'action', { triggers: [{ kind: 'pending-inputs', ref: 'matter:a1', count: 2 }] }),
        item('c1', 'acceptance', { acceptanceCandidateCount: 3 }),
      ],
      counts: { all: 4, action: 1, inProgress: 1, acceptance: 1, completed: 1, cancelled: 0 },
    }
    const container = await mount(withList(terminalList as typeof THREE_WAY))
    await click(control(container, '进行中'))
    expect(page(container, '进行中')?.textContent).toContain('事项 p1')
    expect(page(container, '进行中')?.textContent).not.toContain('事项 p2')
    const stack = page(container, '进行中')?.querySelector('.matter-expert-stack')
    expect(stack).not.toBeNull()
    expect(stack?.querySelectorAll('.expert-avatar-mini').length).toBe(2)
    expect(page(container, '进行中')?.querySelector('.partition-count')?.textContent).toBe('1')

    // An empty expert list draws no stack at all — no placeholder avatar.
    const noExperts = await mount(withList({ ...THREE_WAY, items: [item('p1', 'in-progress')], counts: { all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 } } as typeof THREE_WAY))
    await click(control(noExperts, '进行中'))
    expect(page(noExperts, '进行中')?.querySelector('.matter-expert-stack')).toBeNull()
  })

  it('pins the navigation entries in the two-group SUI-05 order', async () => {
    const container = await mount(withList(THREE_WAY))
    // Bound workspaces render as tree rows (.workspace-row) under the 工作区 header; they are data,
    // not navigation, so the pinned order excludes them.
    const labels = [...container.querySelectorAll('nav[aria-label="主导航"] .sidebar-primary .sidebar-row:not(.workspace-row)')]
      .map(node => node.getAttribute('aria-label'))
    // ADR-0653 D2 (2026-12-12): 工作流 leads the 工作 group per the Stitch SageOS 2.7 contract.
    expect(labels).toEqual(['新任务', '搜索', '工作流', '进行中', '收件', '成果', '专家', '知识中心', '扩展', '自动化'])
    // Frame 16/20: 工作区 is the group header (with 全部任务 beside it), not a navigation row; the
    // header is the entry when no workspace is bound, and bound workspaces list under it as tree rows.
    expect(container.querySelector('nav[aria-label="主导航"] .sidebar-label button[aria-label="工作区"]')).not.toBeNull()
  })

  it('SUI-08: unifies partition headers on PageHeader, moves inbox setup to InboxChannelsDrawer, and adds deliverables dual Tab', async () => {
    const container = await mount(withList(THREE_WAY))

    await click(control(container, '收件'))
    const inbox = page(container, '收件')!
    expect(inbox.querySelector('.sg-page-header')).not.toBeNull()
    expect(inbox.querySelector('button[aria-label="返回任务输入"]')).toBeNull()
    expect(inbox.querySelector('button.sg-task-row-main')).not.toBeNull()
    expect(inbox.querySelector('.inbox-channels')).toBeNull()
    expect(inbox.querySelector('[role="dialog"][aria-label="收件渠道接入"]')).toBeNull()

    await click(control(inbox, '渠道接入'))
    const drawer = container.querySelector<HTMLElement>('[role="dialog"][aria-label="收件渠道接入"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain('渠道接入与外部消息')
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('[role="dialog"][aria-label="收件渠道接入"]')).toBeNull()

    await click(control(container, '进行中'))
    const progress = page(container, '进行中')!
    expect(progress.querySelector('.sg-page-header')).not.toBeNull()
    expect(progress.querySelector('button[aria-label="返回任务输入"]')).toBeNull()

    await click(control(container, '成果'))
    const deliverables = page(container, '成果')!
    expect(deliverables.querySelector('.sg-page-header')).not.toBeNull()
    expect(deliverables.querySelector('button[aria-label="返回任务输入"]')).toBeNull()
    const tabs = [...deliverables.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="成果视图"] [role="tab"]')]
    expect(tabs.map(t => t.textContent)).toEqual(['待验收事项', '产物资产库'])
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(deliverables.textContent).toContain('事项 c1')

    await click(tabs[1]!)
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
    expect(deliverables.textContent).toContain('还没有产物资产。')
    await click(tabs[0]!)
    expect(deliverables.textContent).toContain('事项 c1')
  })

  it('keeps a never-read roster separate from failure and empty on all three pages', async () => {
    const read = classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: undefined })
    const container = await mount(async () => read)
    for (const label of ['收件', '进行中', '成果']) {
      await click(control(container, label))
      const view = page(container, label)!
      expect(view.textContent).toContain('任务列表尚未读取。')
      expect(view.textContent).not.toContain('任务列表暂时读不出来')
      expect(view.textContent).not.toContain('当前没有')
      expect(view.querySelector('.state-panel')).toBeNull()
      expect(view.querySelector('[data-reason]')).toBeNull()
      expect(view.querySelector('button[aria-label="重新读取任务列表"]')).toBeNull()
    }
  })

  it('keeps never-read artifacts distinct from an empty asset library', async () => {
    const read = classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: THREE_WAY, artifacts: undefined })
    const container = await mount(async () => read)
    await act(async () => { await Promise.resolve() })
    await click(control(container, '成果'))
    const deliverables = page(container, '成果')!
    const library = [...deliverables.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="成果视图"] [role="tab"]')][1]!
    await click(library)
    expect(deliverables.textContent).toContain('产物资产尚未读取。')
    expect(deliverables.textContent).not.toContain('还没有产物资产。')
    expect(deliverables.querySelector('.state-panel')).toBeNull()
  })
})
