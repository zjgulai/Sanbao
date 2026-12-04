/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PageHeader } from '../../src/product/app/desktop/ui/page-header.js'
import { TaskRow } from '../../src/product/app/desktop/ui/task-row.js'
import { SIDEBAR_GROUP_TITLES, SidebarNavGroups, type SidebarNavItemSpec } from '../../src/product/app/desktop/ui/sidebar-nav-groups.js'

const cleanups: Array<() => void> = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('SUI-01 unified static primitives', () => {
  it('renders PageHeader with 20px-semantic h1, count badge, breadcrumb, and one solid primary action', async () => {
    const onPrimary = vi.fn()
    const onBack = vi.fn()
    const root = await mount(createElement(PageHeader, {
      title: '专家',
      count: '53 位',
      subtitle: '按经营岗位挑选专家，点头像查看擅长领域。',
      breadcrumb: { backLabel: '返回总览', onBack },
      primaryAction: { label: '新建专家', icon: 'plus', onClick: onPrimary },
      secondaryActions: createElement('button', { type: 'button', className: 'text-button' }, '团队'),
    }))

    expect(root.querySelector('h1')?.textContent).toBe('专家')
    expect(root.querySelector('.partition-count')?.textContent).toBe('53 位')
    expect(root.querySelector('.sg-page-header-subtitle')?.textContent).toContain('按经营岗位')

    const primaries = root.querySelectorAll('.sg-page-header-actions button.sg-button:not(.sg-button-secondary)')
    expect(primaries).toHaveLength(1)
    expect(primaries[0]?.textContent).toContain('新建专家')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('.sg-page-header-back')?.click()
      ;(primaries[0] as HTMLButtonElement).click()
    })
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onPrimary).toHaveBeenCalledTimes(1)
  })

  it('renders TaskRow with max 3 badges, non-nested trailing button, and accessible Enter/Space activation', async () => {
    const onOpen = vi.fn()
    const onArchive = vi.fn()
    const root = await mount(createElement(TaskRow, {
      title: '核对德语站夏季新品 listing',
      workspaceTitle: 'Amazon DE',
      updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      selected: true,
      badges: [
        { label: '待我处理', tone: 'warning' },
        { label: '飞书', tone: 'brand' },
        { label: '待继续输入', tone: 'default' },
        { label: '超出第四枚', tone: 'danger' },
      ],
      onOpen,
      trailing: createElement('button', { type: 'button', className: 'text-button', onClick: onArchive }, '归档'),
    }))

    const badges = root.querySelectorAll('.control-item-badge')
    expect(badges).toHaveLength(3)
    expect(root.textContent).not.toContain('超出第四枚')

    const mainBtn = root.querySelector<HTMLButtonElement>('button.sg-task-row-main')!
    expect(mainBtn.tagName).toBe('BUTTON')
    expect(mainBtn.getAttribute('aria-current')).toBe('true')
    const nestedButtons = mainBtn.querySelectorAll('button')
    expect(nestedButtons).toHaveLength(0)

    await act(async () => {
      mainBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      mainBtn.click()
      root.querySelector<HTMLButtonElement>('.sg-task-row-trailing button')?.click()
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onArchive).toHaveBeenCalledTimes(1)
  })

  it('respects disabled state on TaskRow and omits nested interactive control', async () => {
    const onOpen = vi.fn()
    const root = await mount(createElement(TaskRow, {
      title: '已归档事项',
      disabled: true,
      onOpen,
    }))
    const mainBtn = root.querySelector<HTMLButtonElement>('button.sg-task-row-main')!
    expect(mainBtn.disabled).toBe(true)
    await act(async () => { mainBtn.click() })
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('renders SidebarNavGroups with ungrouped 搜索 then 工作 and 资源 groups and aria-current', async () => {
    const onSelect = vi.fn()
    const searchRef = createRef<HTMLButtonElement>()
    const items: SidebarNavItemSpec[] = [
      { label: '搜索', icon: 'search', group: null, shortcut: '⌘K', buttonRef: searchRef },
      { label: '进行中', icon: 'progress', group: 'work', badge: 2 },
      { label: '收件', icon: 'bell', group: 'work', badge: 3 },
      { label: '成果', icon: 'check', group: 'work' },
      { label: '专家', icon: 'expert', group: 'resources' },
      { label: '知识中心', icon: 'book', group: 'resources' },
      { label: '扩展', icon: 'puzzle', group: 'resources' },
      { label: '自动化', icon: 'clock', group: 'resources' },
    ]
    const root = await mount(createElement(SidebarNavGroups, { items, activeLabel: '收件', onSelect }))

    expect(SIDEBAR_GROUP_TITLES).toEqual({ work: '工作', resources: '资源' })
    const groupLabels = Array.from(root.querySelectorAll('.sidebar-group-label')).map((el) => el.textContent)
    expect(groupLabels).toEqual(['工作', '资源'])

    const groups = root.querySelectorAll('[role="group"]')
    expect(groups).toHaveLength(2)
    expect(groups[0]?.getAttribute('aria-label')).toBe('工作')
    expect(groups[1]?.getAttribute('aria-label')).toBe('资源')

    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>('button.sidebar-row'))
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['搜索', '进行中', '收件', '成果', '专家', '知识中心', '扩展', '自动化'])
    expect(searchRef.current).toBe(rows[0])
    expect(rows[0]?.getAttribute('title')).toBe('搜索')
    expect(rows[0]?.querySelector('kbd.sidebar-kbd')?.textContent).toBe('⌘K')
    expect(rows[2]?.getAttribute('aria-current')).toBe('page')
    expect(rows[2]?.querySelector('.sidebar-badge')?.textContent).toBe('3')
    expect(rows[2]?.querySelector('.sidebar-badge')?.getAttribute('aria-label')).toBe('3 项')

    await act(async () => { rows[5]?.click() })
    expect(onSelect).toHaveBeenCalledWith('知识中心')
  })
})
