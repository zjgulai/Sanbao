/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopWorkspaceEntry, DesktopWorkspaceList } from '../../src/product/app/desktop/client/client.js'
import { WorkspaceCard } from '../../src/product/app/desktop/workspace/workspace-card.js'
import { WorkspaceEditDialog, WorkspaceRemoveDialog } from '../../src/product/app/desktop/workspace/workspace-edit-dialog.js'
import { WorkspaceOverview } from '../../src/product/app/desktop/workspace/workspace-overview.js'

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

function makeWorkspace(overrides: Partial<DesktopWorkspaceEntry> = {}): DesktopWorkspaceEntry {
  return {
    workspaceId: 'ws-alpha',
    path: '/Users/demo/amazon-de',
    title: 'Amazon 德国站',
    sessionCount: 3,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    icon: '星标',
    color: '橙',
    description: '德语站选品与广告优化目录',
    ...overrides,
  }
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('WSX-02 workspace overview, card, edit dialog & remove dialog', () => {
  it('renders non-interactive WorkspaceCard with three sections and menu actions isolated from onEnter', async () => {
    const onEnter = vi.fn()
    const onManageRules = vi.fn()
    const onEdit = vi.fn()
    const onRemove = vi.fn()
    const onMoveUp = vi.fn()
    const entry = makeWorkspace()

    const root = await mount(createElement(WorkspaceCard, {
      entry,
      taskCount: 5,
      ruleCount: 2,
      canMoveUp: true,
      canMoveDown: true,
      onEnter,
      onManageRules,
      onEdit,
      onRemove,
      onMoveUp,
    }))

    const card = root.querySelector('article.ws-card')!
    expect(card).not.toBeNull()
    expect(card.getAttribute('role')).toBeNull()
    expect(card.getAttribute('tabindex')).toBeNull()
    expect(card.querySelectorAll('button button')).toHaveLength(0)
    expect(card.textContent).toContain('任务 5 个')
    expect(card.textContent).toContain('规则 2 条')

    const moreBtn = card.querySelector<HTMLButtonElement>('button[aria-label="更多操作 Amazon 德国站"]')!
    await act(async () => { moreBtn.click() })
    expect(card.querySelector('[role="menu"]')).not.toBeNull()

    const editMenuItem = Array.from(card.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((btn) => btn.textContent === '编辑名称与外观')!
    await act(async () => { editMenuItem.click() })
    expect(onEdit).toHaveBeenCalledWith(entry)
    expect(onEnter).not.toHaveBeenCalled()

    await act(async () => { moreBtn.click() })
    const rulesMenuItem = Array.from(card.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((btn) => btn.textContent === '管理规则')!
    await act(async () => { rulesMenuItem.click() })
    expect(onManageRules).toHaveBeenCalledWith('ws-alpha')
    expect(onEnter).not.toHaveBeenCalled()

    const enterBtn = card.querySelector<HTMLButtonElement>('button[aria-label="进入工作区 Amazon 德国站"]')!
    await act(async () => { enterBtn.click() })
    expect(onEnter).toHaveBeenCalledWith('ws-alpha')
  })

  it('skips empty submit, sends mixed rename + meta changes, and surfaces refused write via explainRefusal', async () => {
    const mutate = vi.fn(async () => ({ state: 'settled' as const, mutation: { kind: 'delete' as const, workspaceId: 'ws-alpha' } }))
    const onCancel = vi.fn()
    const onSaved = vi.fn()
    const entry = makeWorkspace()

    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const setArea = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!

    // 1. No-op submit emits 0 mutate requests and calls onCancel
    const noopRoot = await mount(createElement(WorkspaceEditDialog, {
      entry,
      open: true,
      onCancel,
      onSaved,
      mutate: mutate as never,
    }))
    await act(async () => {
      noopRoot.querySelector<HTMLButtonElement>('button[aria-label="保存工作区信息"]')?.click()
    })
    expect(mutate).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledTimes(1)

    // 2. Mixed rename + icon/color/description submits rename + meta
    const mixedMutate = vi.fn(async (req: { kind: string }) => (
      req.kind === 'rename'
        ? { state: 'settled' as const, mutation: { kind: 'rename' as const, workspaceId: 'ws-alpha', title: '德国站点升级版' } }
        : { state: 'settled' as const, mutation: { kind: 'meta' as const, workspaceId: 'ws-alpha', meta: { icon: '闪电', color: '蓝', description: '新版说明' } } }
    ))
    const editRoot = await mount(createElement(WorkspaceEditDialog, {
      entry,
      open: true,
      onCancel: vi.fn(),
      onSaved,
      mutate: mixedMutate as never,
    }))

    const titleInput = editRoot.querySelector<HTMLInputElement>('input[aria-label="工作区名称"]')!
    const descInput = editRoot.querySelector<HTMLTextAreaElement>('textarea[aria-label="工作区描述"]')!
    await act(async () => {
      setInput.call(titleInput, '德国站点升级版')
      titleInput.dispatchEvent(new Event('input', { bubbles: true }))
      setArea.call(descInput, '新版说明')
      descInput.dispatchEvent(new Event('input', { bubbles: true }))
      Array.from(editRoot.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('闪电'))?.click()
      Array.from(editRoot.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('蓝'))?.click()
    })

    await act(async () => {
      editRoot.querySelector<HTMLButtonElement>('button[aria-label="保存工作区信息"]')?.click()
    })
    expect(mixedMutate).toHaveBeenCalledTimes(2)
    expect(mixedMutate.mock.calls[0]?.[0]).toEqual({ kind: 'rename', workspaceId: 'ws-alpha', title: '德国站点升级版' })
    expect(mixedMutate.mock.calls[1]?.[0]).toEqual({
      kind: 'meta',
      workspaceId: 'ws-alpha',
      meta: { icon: '闪电', color: '蓝', description: '新版说明' },
    })
    expect(onSaved).toHaveBeenCalledTimes(1)

    // 3. Refusal never echoes raw code in visible copy
    const refusedMutate = vi.fn(async () => ({ state: 'refused' as const, code: 'identity-refresh-unavailable' }))
    const refusedRoot = await mount(createElement(WorkspaceEditDialog, {
      entry,
      open: true,
      onCancel: vi.fn(),
      onSaved: vi.fn(),
      mutate: refusedMutate as never,
    }))
    const rInput = refusedRoot.querySelector<HTMLInputElement>('input[aria-label="工作区名称"]')!
    await act(async () => {
      setInput.call(rInput, '新名字')
      rInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      refusedRoot.querySelector<HTMLButtonElement>('button[aria-label="保存工作区信息"]')?.click()
    })
    const alert = refusedRoot.querySelector('[role="alert"]')!
    expect(alert.getAttribute('data-reason')).toBe('identity-refresh-unavailable')
    expect(alert.textContent).not.toContain('identity-refresh-unavailable')
  })

  it('shows disk-preserving copy in WorkspaceRemoveDialog and triggers zero calls on cancel', async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const entry = makeWorkspace()
    const root = await mount(createElement(WorkspaceRemoveDialog, { entry, onConfirm, onCancel }))

    expect(root.textContent).toContain('完整保留')
    await act(async () => {
      root.querySelector<HTMLButtonElement>('[data-role="cancel"]')?.click()
    })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()

    await act(async () => {
      root.querySelector<HTMLButtonElement>('[data-role="confirm"]')?.click()
    })
    expect(onConfirm).toHaveBeenCalledWith(entry)
  })

  it('shows filter input only when >= 2 workspaces exist and omits Composer/appearance form in overview', async () => {
    const single: DesktopWorkspaceList = {
      state: 'read',
      reason: null,
      entries: [makeWorkspace()],
      order: ['ws-alpha'],
      archivedSessions: 0,
      frames: 0,
      unapplied: 0,
    }
    const singleRoot = await mount(createElement(WorkspaceOverview, {
      workspaces: single,
      readKind: 'read',
      onStartAdopt: vi.fn(),
      onEnterWorkspace: vi.fn(),
      onManageRules: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
    }))
    expect(singleRoot.querySelector('.ws-toolbar input[type="search"]')).toBeNull()
    expect(singleRoot.querySelector('.ws-overview')?.getAttribute('data-view')).toBe('overview')

    const two: DesktopWorkspaceList = {
      ...single,
      entries: [
        makeWorkspace(),
        makeWorkspace({ workspaceId: 'ws-beta', title: 'Shopee 马来站', path: '/Users/demo/shopee-my' }),
      ],
      order: ['ws-alpha', 'ws-beta'],
    }
    const twoRoot = await mount(createElement(WorkspaceOverview, {
      workspaces: two,
      readKind: 'read',
      onStartAdopt: vi.fn(),
      onEnterWorkspace: vi.fn(),
      onManageRules: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
    }))
    const filter = twoRoot.querySelector<HTMLInputElement>('.ws-toolbar input[type="search"]')!
    expect(filter).not.toBeNull()
    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setInput.call(filter, 'Shopee')
      filter.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(twoRoot.querySelectorAll('article.ws-card')).toHaveLength(1)
    expect(twoRoot.textContent).toContain('Shopee 马来站')

    const unavailRoot = await mount(createElement(WorkspaceOverview, {
      workspaces: { ...single, state: 'unavailable', reason: 'workspaces-offline', entries: [], order: [] },
      readKind: 'read',
      onStartAdopt: vi.fn(),
      onRetry: vi.fn(),
      onEnterWorkspace: vi.fn(),
      onManageRules: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
    }))
    expect(unavailRoot.querySelector('.state-panel')?.getAttribute('data-tone')).toBe('unavailable')
  })
})
