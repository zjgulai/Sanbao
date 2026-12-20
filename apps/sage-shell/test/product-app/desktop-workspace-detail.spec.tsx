/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopMatterLinks, DesktopMatterList, DesktopWorkspaceEntry } from '../../src/product/app/desktop/client/client.js'
import type { DesktopFileCandidates } from '../../src/product/app/desktop/composer/files.js'
import { WorkspaceDetailView, type WorkspaceDetailTab } from '../../src/product/app/desktop/workspace/workspace-detail-view.js'
import { WorkspaceFilesTab } from '../../src/product/app/desktop/workspace/workspace-files-tab.js'
import { WorkspaceTasksTab } from '../../src/product/app/desktop/workspace/workspace-tasks-tab.js'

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

const entry: DesktopWorkspaceEntry = {
  workspaceId: 'ws-de',
  path: '/Users/demo/amazon-de',
  title: 'Amazon DE',
  sessionCount: 2,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  icon: '方格',
  color: '蓝',
}

const matterList: DesktopMatterList = {
  state: 'read',
  code: null,
  counts: { action: 1, inProgress: 2, acceptance: 0 },
  items: [
    {
      itemId: 'i1',
      matterRef: 'm-de-1',
      title: '德语 listing 优化',
      workspaceRef: 'ws-de',
      workspaceTitle: 'Amazon DE',
      partition: 'action',
      triggers: [{ kind: 'pending-inputs', ref: 't1', count: 1 }],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: '2026-12-01T10:00:00.000Z',
      pinned: false,
      unread: false,
    },
    {
      itemId: 'i2',
      matterRef: 'm-us-1',
      title: '美国站无关事项',
      workspaceRef: 'ws-us',
      workspaceTitle: 'Amazon US',
      partition: 'in-progress',
      triggers: [],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: '2026-12-01T09:00:00.000Z',
      pinned: false,
      unread: false,
    },
    {
      itemId: 'i3',
      matterRef: 'm-free',
      title: '待关联新调研',
      workspaceRef: null,
      workspaceTitle: null,
      partition: 'in-progress',
      triggers: [],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: '2026-12-01T08:00:00.000Z',
      pinned: false,
      unread: false,
    },
    {
      itemId: 'i4',
      matterRef: 'm-archived',
      title: '已归档德语旧任务',
      workspaceRef: 'ws-de',
      workspaceTitle: 'Amazon DE',
      partition: 'acceptance',
      triggers: [],
      acceptanceCandidateCount: 0,
      lifecycle: 'archived',
      updatedAt: '2026-11-01T00:00:00.000Z',
      pinned: false,
      unread: false,
    },
  ],
}

const matterLinks: DesktopMatterLinks = {
  state: 'read',
  code: null,
  links: [{ matterRef: 'm-de-1', workspaceRef: 'ws-de', workspacePath: '/Users/demo/amazon-de', linkedAt: '2026-11-01T00:00:00.000Z', isDefault: true }],
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('WSX-03 WorkspaceDetailView, WorkspaceTasksTab & WorkspaceFilesTab', () => {
  it('filters WorkspaceTasksTab by workspaceId, preserves probe selectors, offers quick-bind, and hides global archive controls', async () => {
    const onOpenMatter = vi.fn()
    const onBindMatter = vi.fn()

    const root = await mount(createElement(WorkspaceTasksTab, {
      workspaceId: 'ws-de',
      workspaceTitle: 'Amazon DE',
      matterList,
      matterLinks,
      activeMatterRef: 'm-de-1',
      onOpenMatter,
      onBindMatter,
    }))

    expect(root.querySelector('.matter-roster')).not.toBeNull()
    expect(root.querySelector('button[aria-label="新建事项"]')).not.toBeNull()
    expect(root.textContent).toContain('德语 listing 优化')
    expect(root.textContent).not.toContain('美国站无关事项')
    expect(root.textContent).not.toContain('已归档德语旧任务')
    expect(root.textContent).not.toContain('批量归档')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="德语 listing 优化"]')?.click()
      root.querySelector<HTMLButtonElement>('button[aria-label="关联事项 待关联新调研"]')?.click()
    })
    expect(onOpenMatter).toHaveBeenCalledWith('m-de-1')
    expect(onBindMatter).toHaveBeenCalledWith('m-free', 'ws-de')
  })

  it('browses workspace files read-only, navigates directories & breadcrumbs, blocks traversal, and mounts EditDraftsSection', async () => {
    const calls: Array<{ root: string; path: string }> = []
    const listFiles = vi.fn(async (workspaceRoot: string, path: string): Promise<DesktopFileCandidates> => {
      calls.push({ root: workspaceRoot, path })
      if (path === '') {
        return {
          state: 'read',
          truncated: false,
          entries: [
            { name: 'campaigns/', path: 'campaigns/' },
            { name: 'listing.md', path: 'listing.md' },
            { name: 'bad-link/', path: '../escape/' },
          ],
        }
      }
      return {
        state: 'read',
        truncated: false,
        entries: [{ name: 'ppc-q4.csv', path: 'campaigns/ppc-q4.csv' }],
      }
    })

    const root = await mount(createElement(WorkspaceFilesTab, {
      workspaceRoot: '/Users/demo/amazon-de',
      listFiles,
      editDrafts: { state: 'unavailable' },
      matterSelected: false,
    }))
    await act(async () => { await Promise.resolve() })

    expect(calls[0]).toEqual({ root: '/Users/demo/amazon-de', path: '' })
    expect(root.textContent).toContain('只读')
    expect(root.textContent).toContain('listing.md')
    expect(root.textContent).toContain('文件修改草稿')
    expect(root.querySelector('.ws-files-panel')?.textContent).not.toContain('删除文件')

    // Reject path traversal before calling listFiles
    const badDirBtn = root.querySelector<HTMLButtonElement>('button[aria-label="打开目录 bad-link/"]')!
    await act(async () => { badDirBtn.click() })
    expect(calls).toHaveLength(1)
    expect(root.querySelector('[data-reason="file-path-outside-workspace"]')).not.toBeNull()

    // Drill into valid subdirectory and return to root via breadcrumb
    const dirBtn = root.querySelector<HTMLButtonElement>('button[aria-label="打开目录 campaigns/"]')!
    await act(async () => { dirBtn.click() })
    await act(async () => { await Promise.resolve() })
    expect(calls[1]).toEqual({ root: '/Users/demo/amazon-de', path: 'campaigns' })
    expect(root.textContent).toContain('ppc-q4.csv')

    const crumbRoot = root.querySelector<HTMLButtonElement>('button[aria-label="返回根目录"]')!
    await act(async () => { crumbRoot.click() })
    await act(async () => { await Promise.resolve() })
    expect(calls[2]).toEqual({ root: '/Users/demo/amazon-de', path: '' })
  })

  it('separates an absent editDrafts slot from a read-empty draft list', async () => {
    const listFiles = vi.fn(async () => ({ state: 'read' as const, truncated: false, entries: [] }))
    const absent = await mount(createElement(WorkspaceFilesTab, {
      workspaceRoot: '/Users/demo/amazon-de',
      listFiles,
      matterSelected: true,
    }))
    await act(async () => { await Promise.resolve() })
    expect(absent.textContent).toContain('修改草稿尚未读取。这不代表没有草稿。')
    expect(absent.querySelector('.edit-drafts-section button')).toBeNull()

    const empty = await mount(createElement(WorkspaceFilesTab, {
      workspaceRoot: '/Users/demo/amazon-de',
      listFiles,
      editDrafts: { state: 'read', drafts: [] },
      matterSelected: true,
    }))
    await act(async () => { await Promise.resolve() })
    expect(empty.textContent).toContain('还没有修改草稿。先从输入区「资料 › 文件夹文件」里引用文件再生成。')
    expect(empty.textContent).not.toContain('修改草稿尚未读取')
  })

  it('switches cleanly between the 3 detail tabs with zero member-sharing tab', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', rules: [], capturedAt: '2026-12-01T00:00:00.000Z' })))
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const onBackToOverview = vi.fn()
    const onNewTaskInWorkspace = vi.fn()

    function Harness() {
      const [tab, setTab] = useState<WorkspaceDetailTab>('tasks')
      return createElement(WorkspaceDetailView, {
        entry,
        activeTab: tab,
        onSelectTab: setTab,
        onBackToOverview,
        onNewTaskInWorkspace,
        onEditWorkspace: vi.fn(),
        onRemoveWorkspace: vi.fn(),
        matterList,
        matterLinks,
        onOpenMatter: vi.fn(),
        listFiles: async () => ({ state: 'read', entries: [], truncated: false }),
      })
    }

    const root = await mount(createElement(Harness))
    const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    expect(tabs.map((t) => t.textContent)).toEqual(['任务', '规则', '文件与草稿'])
    expect(root.textContent).not.toContain('成员与权限')

    await act(async () => { tabs[1]?.click() })
    await act(async () => { await Promise.resolve() })
    expect(root.querySelector('.workspace-rules')).not.toBeNull()

    await act(async () => { tabs[2]?.click() })
    await act(async () => { await Promise.resolve() })
    expect(root.querySelector('.ws-files-panel')).not.toBeNull()

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="复制路径"]')?.click()
      root.querySelector<HTMLButtonElement>('button[aria-label="在此工作区新建任务"]')?.click()
      root.querySelector<HTMLButtonElement>('button[aria-label="返回工作区"]')?.click()
    })
    expect(writeText).toHaveBeenCalledWith('/Users/demo/amazon-de')
    expect(onNewTaskInWorkspace).toHaveBeenCalledWith('ws-de', 'Amazon DE')
    expect(onBackToOverview).toHaveBeenCalledTimes(1)
  })

  it('forwards Excel UndoWritebackStack snapshots and conflict confirmation prompt into 16c WorkspaceFilesTab', async () => {
    const onRollback = vi.fn(async (_id: string, opts?: { readonly forceOverwriteConflict?: boolean }) => {
      if (opts?.forceOverwriteConflict === true) return { ok: true as const, receiptRef: 'xlsx-undo-forced' }
      return {
        ok: false as const,
        conflict: true,
        code: 'excel-rollback-target-modified',
        expectedAfterSha256: 'sha256:bbbb11112222',
        currentDiskSha256: 'sha256:cccc33334444',
      }
    })
    const listFiles = vi.fn(async () => ({
      state: 'read' as const,
      truncated: false,
      entries: [{ name: 'margin.xlsx', path: 'margin.xlsx' }],
    }))

    const root = await mount(createElement(WorkspaceDetailView, {
      entry,
      activeTab: 'files',
      onSelectTab: vi.fn(),
      onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
      matterList,
      matterLinks,
      activeMatterRef: 'm-de-1',
      onOpenMatter: vi.fn(),
      listFiles,
      excelSnapshots: [{
        snapshotId: 'snap-16c-1',
        reviewId: 'snap-16c-1',
        path: 'margin.xlsx',
        createdAt: '2026-12-20T12:00:00.000Z',
        writtenAt: '2026-12-20T12:00:00.000Z',
        beforeSha256: 'sha256:aaaa00001111',
        afterSha256: 'sha256:bbbb11112222',
        originalSha256: 'sha256:aaaa00001111',
        draftSha256: 'sha256:bbbb11112222',
        changedCellsCount: 3,
        diskConflict: true,
        undoState: 'available',
        diffLines: ['Sheet1!B2: 0.25 -> 0.18 (-0.07)'],
      }],
      onRollbackExcelSnapshot: onRollback,
    }))
    await act(async () => { await Promise.resolve() })

    const stack = root.querySelector('section[aria-label="撤销写回堆栈"]')!
    expect(stack.textContent).toContain('1 条可回滚')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click()
    })
    expect(stack.textContent).toContain('磁盘已被外部修改')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 margin.xlsx"]')?.click()
    })
    await act(async () => { await Promise.resolve() })
    expect(onRollback).toHaveBeenCalledTimes(1)
    expect(onRollback).toHaveBeenNthCalledWith(1, 'snap-16c-1')
    const conflictAlert = stack.querySelector('[aria-label="回滚冲突确认 margin.xlsx"]')
    expect(conflictAlert).not.toBeNull()
    expect(conflictAlert?.textContent).toContain('bbbb11112222')
    expect(conflictAlert?.textContent).toContain('cccc33334444')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="确认覆盖并回滚 margin.xlsx"]')?.click()
    })
    await act(async () => { await Promise.resolve() })
    expect(onRollback).toHaveBeenNthCalledWith(2, 'snap-16c-1', { forceOverwriteConflict: true })
    expect(listFiles).toHaveBeenCalledTimes(2)
    expect(stack.textContent).toContain('已全部回滚（1）')
  })
})
