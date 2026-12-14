/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopMatterList, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { InstanceCredentialController } from '../../src/product/app/desktop/settings/instance-credential.js'
import { ARTIFACT_RAIL_TAB_LIMIT, ArtifactRail } from '../../src/product/app/desktop/session/session-artifact-rail.js'
import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { InstanceCredentialCard } from '../../src/product/app/desktop/settings/settings-models-controls.js'
import { SAGE_DESKTOP_LIFECYCLE_CSS } from '../../src/product/app/desktop/styles-lifecycle.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** P2: the six frontend contract gaps left outside OpenCode's B0-B7 batch. Each describe block
 *  pins exactly one gap so a later regression names the frame it broke. */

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

async function mountNode(element: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const readState = (): Promise<DesktopRead> =>
  Promise.resolve(classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: undefined }))

async function mountPage(): Promise<HTMLElement> {
  return mountNode(createElement(DesktopPage, {
    readState,
    readBootstrap: unavailableBootstrap,
    preferencesController: inertPreferencesController,
  }))
}

async function key(target: EventTarget, keyValue: string, options: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: keyValue, bubbles: true, cancelable: true, ...options }))
  })
}

const tabLabels = (root: ParentNode, label: string): string[] =>
  [...root.querySelectorAll<HTMLElement>(`[role="tablist"][aria-label="${label}"] [role="tab"]`)]
    .map(tab => tab.textContent ?? '')

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => ack())) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('gap 1 (D10): global shortcuts', () => {
  it('maps ⌘⇧T to 全部任务 and ⌘⇧G to 编排视图', async () => {
    const container = await mountPage()
    await key(window, 'T', { metaKey: true, shiftKey: true })
    expect(container.querySelector('section[aria-label="全部任务"]'), '全部任务').not.toBeNull()
    await key(window, 'G', { metaKey: true, shiftKey: true })
    expect(container.querySelector('section[aria-label="协作流程"]'), '协作流程').not.toBeNull()
  })

  it('maps ⌘/ to the shortcuts pane of 账号与设置', async () => {
    const container = await mountPage()
    await key(window, '/', { metaKey: true })
    expect(container.querySelector('section[aria-label="快捷键"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="设置项 快捷键"]')?.getAttribute('aria-current')).toBe('page')
  })

  it('opens 收件 on G then I within 500 ms and ignores the sequence while typing', async () => {
    const container = await mountPage()
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    await key(input, 'g')
    await key(input, 'i')
    expect(container.querySelector('section[aria-label="收件"]'), 'typing must not navigate').toBeNull()
    input.remove()
    await key(window, 'g')
    await key(window, 'i')
    expect(container.querySelector('section[aria-label="收件"]'), 'G then I').not.toBeNull()
  })
})

describe('gap 2 (frame 13): right-rail tabs', () => {
  it('renders the fixed category tabs and keeps every section mounted', async () => {
    const container = await mountNode(createElement(ArtifactRail, { title: '事项一' }))
    // Figma frame 13: the strip is the fixed context tabs plus opened previews, capped at six.
    expect(ARTIFACT_RAIL_TAB_LIMIT).toBe(6)
    expect(tabLabels(container, '会话侧栏视图')).toEqual(['进度', '成果', '资料'])
    expect(container.querySelectorAll('section[role="tabpanel"]').length).toBe(3)
    expect(container.querySelector<HTMLElement>('section[aria-label="进度"]')?.hidden).toBe(false)
    expect(container.querySelector<HTMLElement>('section[aria-label="成果"]')?.hidden).toBe(true)
    expect(container.querySelector<HTMLElement>('#artifact-rail-panel-materials')?.hidden).toBe(true)
  })

  it('switches the visible section on click and on arrow keys', async () => {
    const container = await mountNode(createElement(ArtifactRail, { title: '事项一' }))
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="会话侧栏视图"] [role="tab"]')]
    await act(async () => { tabs[1]?.click() })
    expect(container.querySelector<HTMLElement>('section[aria-label="成果"]')?.hidden).toBe(false)
    expect(container.querySelector<HTMLElement>('section[aria-label="进度"]')?.hidden).toBe(true)

    await act(async () => { tabs[1]?.click() })
    await key(tabs[1] as HTMLElement, 'ArrowRight')
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tabs[2])
    await key(tabs[2] as HTMLElement, 'ArrowRight')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tabs[0])
    await key(tabs[0] as HTMLElement, 'ArrowLeft')
    expect(tabs[2]?.getAttribute('aria-selected')).toBe('true')
  })

  it('joins an opened preview and real participants as tabs inside the six-tab cap (Figma 05/13)', async () => {
    const container = await mountNode(createElement(ArtifactRail, {
      title: '事项一',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'a-1', name: '报告.md', kind: 'text', bytes: 100, state: 'ready' }],
        preview: { state: 'ready', artifactId: 'a-1', name: '报告.md', expanded: false, window: false },
      },
      materialsCount: 3,
      participants: [
        { id: 'p-1', name: '望野', role: '主责专家' },
        { id: 'p-2', name: 'Lillian Li', role: '负责人' },
      ],
    }))
    // 成果/资料 carry their real counts; 参与者 counts real rows; the preview joins last.
    expect(tabLabels(container, '会话侧栏视图')).toEqual(['进度', '成果 1', '资料 3', '参与者 2', '报告.md'])
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(5)
    // CUX-09 S6: an already-ready preview auto-selects its tab on open, and switches cleanly with 进度.
    const previewPanel = container.querySelector<HTMLElement>('#artifact-rail-panel-preview-a-1')
    expect(previewPanel?.hidden).toBe(false)
    expect(previewPanel?.textContent).toContain('已在右侧打开：报告.md')
    expect(previewPanel?.querySelector('[aria-label="关闭预览"]')).not.toBeNull()
    const railTabs = [...container.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="会话侧栏视图"] [role="tab"]')]
    await act(async () => { railTabs[0]?.click() })
    expect(previewPanel?.hidden).toBe(true)
    await act(async () => { railTabs.at(-1)?.click() })
    expect(previewPanel?.hidden).toBe(false)
    // The participants panel lists only the supplied rows — no fabricated entries.
    const participantsPanel = container.querySelector<HTMLElement>('#artifact-rail-panel-participants')
    expect(participantsPanel?.textContent).toContain('望野')
    expect(participantsPanel?.textContent).toContain('主责专家')
    expect(participantsPanel?.textContent).toContain('Lillian Li')
  })

  it('keeps 参与者 and the preview tab absent without real data (无源不渲染)', async () => {
    const container = await mountNode(createElement(ArtifactRail, {
      title: '事项一',
      artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
      participants: [],
    }))
    expect(tabLabels(container, '会话侧栏视图')).toEqual(['进度', '成果 0', '资料'])
    expect(container.querySelector('#artifact-rail-panel-participants')).toBeNull()
    expect(container.querySelector('[id^="artifact-rail-panel-preview-"]')).toBeNull()
  })

  it('F10: version history stays lazy, then lists versions and renders the two-version diff', async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url)
      if (target.startsWith('/.sage/artifacts/versions')) {
        return Response.json({
          state: 'read',
          versions: [
            { artifactId: 'a-1', version: 'v1', savedAt: '2026-11-01T10:00:00Z', size: 100 },
            { artifactId: 'a-1', version: 'v2', savedAt: '2026-11-02T10:00:00Z', size: 140 },
          ],
        })
      }
      if (target.startsWith('/.sage/artifacts/diff')) {
        expect(target).toContain('artifactId=a-1')
        return Response.json({
          state: 'read', artifactId: 'a-1', fromVersion: 'v1', toVersion: 'v2', note: null,
          hunks: [
            { kind: 'unchanged', text: '第一行\n' },
            { kind: 'removed', text: '-旧行\n' },
            { kind: 'added', text: '+新行\n' },
          ],
        })
      }
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountNode(createElement(ArtifactRail, {
      title: '事项一',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'a-1', name: '报告.md', kind: 'text', bytes: 100, state: 'ready' }],
        preview: { state: 'closed' },
      },
    }))
    // Lazy: the card renders the entry but fires no request until opened.
    const toggle = [...container.querySelectorAll<HTMLButtonElement>('.artifact-versions-entry .text-button')]
      .find((button) => button.textContent === '版本历史')
    expect(toggle).toBeDefined()
    expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('/.sage/artifacts/versions'))).toBe(false)

    await act(async () => { toggle?.click() })
    expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('/.sage/artifacts/versions'))).toBe(true)
    const browser = container.querySelector<HTMLElement>('.artifact-versions')
    expect(browser?.textContent).toContain('v1')
    expect(browser?.textContent).toContain('v2')

    const diffButton = [...browser!.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === '查看差异')
    expect(diffButton?.disabled).toBe(false)
    await act(async () => { diffButton?.click() })
    expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('/.sage/artifacts/diff'))).toBe(true)
    const hunks = container.querySelector<HTMLElement>('.artifact-versions-hunks')
    expect(hunks?.textContent).toContain('+新行')
    expect(hunks?.querySelector('.artifact-hunk-added')?.textContent).toBe('+新行\n')
    expect(hunks?.querySelector('.artifact-hunk-removed')?.textContent).toBe('-旧行\n')
  })

  it('F10: an unavailable version store names its reason instead of an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).startsWith('/.sage/artifacts/versions')
      ? Response.json({ state: 'unavailable', reason: 'artifact-versions-unavailable' })
      : ack()))
    const container = await mountNode(createElement(ArtifactRail, {
      title: '事项一',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'a-9', name: '表格.xlsx', kind: 'office', bytes: null, state: 'ready' }],
        preview: { state: 'closed' },
      },
    }))
    const toggle = [...container.querySelectorAll<HTMLButtonElement>('.artifact-versions-entry .text-button')]
      .find((button) => button.textContent === '版本历史')
    await act(async () => { toggle?.click() })
    expect(container.querySelector('.artifact-versions')?.textContent).toContain('版本历史暂时读不出来。')
    expect(container.querySelector('.artifact-versions-compare')).toBeNull()
  })
})

describe('gap 3 (frames 99-104): 1100 / 860 breakpoints', () => {
  it('pins the rail drawer at 1100 and the 256px sidebar expansion at 860', () => {
    expect(SAGE_DESKTOP_LIFECYCLE_CSS).toContain('@media (max-width: 1100px)')
    expect(SAGE_DESKTOP_LIFECYCLE_CSS).toContain('.sage-desktop .artifact-rail { position: fixed;')
    expect(SAGE_DESKTOP_LIFECYCLE_CSS).toContain('@media (max-width: 860px)')
    expect(SAGE_DESKTOP_LIFECYCLE_CSS).toContain('.sage-desktop .product-sidebar.mobile-expanded { width: 256px;')
  })

  it('toggles .mobile-expanded with ⌘\\ below 860px', async () => {
    const original = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 })
    try {
      const container = await mountPage()
      const sidebar = container.querySelector<HTMLElement>('.product-sidebar')
      expect(sidebar).not.toBeNull()
      await key(window, '\\', { metaKey: true })
      expect(sidebar?.classList.contains('mobile-expanded')).toBe(true)
      await key(window, '\\', { metaKey: true })
      expect(sidebar?.classList.contains('mobile-expanded')).toBe(false)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: original })
    }
  })
})

describe('gap 4 (frames 47-49): Inbox board/list and sub-filters', () => {
  const list: DesktopMatterList = {
    state: 'read',
    code: null,
    items: [
      { itemId: 'a1', matterRef: 'matter:a1', title: '待决定事项', partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 'matter:a1', count: 1 }], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-06T00:00:00Z' },
      { itemId: 'a2', matterRef: 'matter:a2', title: '普通事项', partition: 'action', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-06T00:00:00Z' },
      {
        itemId: 'a3', matterRef: 'matter:a3', title: '渠道交接事项', partition: 'action', triggers: [],
        acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-06T00:00:00Z',
        inbox: {
          source: { channelType: 'wecom', channelId: 'INB-BBBBBBBB', senderName: 'Wang Min' },
          assignee: 'Lillian Li', delegate: 'Wang Min', handoverNote: '已离职交接',
        },
      },
      {
        itemId: 'a4', matterRef: 'matter:a4', title: '渠道未指派事项', partition: 'action', triggers: [],
        acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-06T00:00:00Z',
        inbox: {
          source: { channelType: 'feishu', channelId: 'INB-AAAAAAAA', senderName: 'Lillian Li' },
          assignee: null, delegate: null, handoverNote: null,
        },
      },
    ],
    counts: { action: 4, inProgress: 0, acceptance: 0 },
  }
  const mountInbox = () => mountNode(createElement(MatterPartitionPage, {
    page: 'action', title: '收件', note: '收件说明', list, navigate: () => undefined,
  }))

  it('renders the 列表 / 看板 switch and the four Inbox filters with real counts', async () => {
    const container = await mountInbox()
    expect(tabLabels(container, '视图')).toEqual(['列表', '看板'])
    // tab textContent carries the live count badge — 全部4 / 需要我决定1 / @ 与指派1 / 外部消息2.
    expect(tabLabels(container, '收件筛选')).toEqual(['全部4', '需要我决定1', '@ 与指派1', '外部消息2'])
    const counts = [...container.querySelectorAll<HTMLElement>('[aria-label="收件筛选"] .partition-filter-count')]
      .map(node => node.textContent)
    expect(counts).toEqual(['4', '1', '1', '2'])
  })

  it('filters 需要我决定 by the pending-input trigger', async () => {
    const container = await mountInbox()
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="收件筛选"] [role="tab"]:nth-of-type(2)')?.click() })
    expect(container.textContent).toContain('待决定事项')
    expect(container.textContent).not.toContain('普通事项')
  })

  it('filters @ 与指派 and 外部消息 on the real inbox link — never on fabricated fields', async () => {
    const container = await mountInbox()
    const tabs = () => [...container.querySelectorAll<HTMLButtonElement>('[aria-label="收件筛选"] [role="tab"]')]
    // @ 与指派: only the matter whose inbox link names an assignee or a delegate.
    await act(async () => { tabs()[2]?.click() })
    expect(container.textContent).toContain('渠道交接事项')
    expect(container.textContent).not.toContain('渠道未指派事项')
    expect(container.textContent).not.toContain('普通事项')
    // 外部消息: every matter carrying a channel origin, assigned or not.
    await act(async () => { tabs()[3]?.click() })
    expect(container.textContent).toContain('渠道交接事项')
    expect(container.textContent).toContain('渠道未指派事项')
    expect(container.textContent).not.toContain('普通事项')
    // The badges name the real channel and people facts.
    expect(container.textContent).toContain('企业微信 · Wang Min')
    expect(container.textContent).toContain('指派给 Lillian Li')
    expect(container.textContent).toContain('交接自 Wang Min')
  })

  it('switches the same rows to a board grid and keeps the filter off non-Inbox pages', async () => {
    const container = await mountInbox()
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="视图"] [role="tab"]:nth-of-type(2)')?.click() })
    const board = container.querySelector<HTMLElement>('ul[data-view="看板"]')
    expect(board?.classList.contains('partition-board')).toBe(true)
    expect(board?.querySelectorAll('li.partition-row').length).toBe(4)

    const inProgress = await mountNode(createElement(MatterPartitionPage, {
      page: 'in-progress', title: '进行中', note: '进行中说明', list, navigate: () => undefined,
    }))
    expect(inProgress.querySelector('[aria-label="收件筛选"]')).toBeNull()
    expect(tabLabels(inProgress, '视图')).toEqual(['列表', '看板'])
  })
})

describe('gap 5 (frame 20): 全部任务 in the 工作区 header', () => {
  // ADR-0442 Q3-15: the header link now names the destination it opens (全部任务), instead of
  // borrowing the collaboration page's title.
  it('places 全部任务 beside 工作区 without adding a primary sidebar row', async () => {
    const container = await mountPage()
    const header = container.querySelector('.sidebar-primary .sidebar-label')
    expect(header).not.toBeNull()
    const allTasks = header?.querySelector<HTMLButtonElement>('button[aria-label="全部任务"]')
    expect(allTasks).not.toBeNull()
    expect(header?.querySelector('button[aria-label="新建工作区"]')).toBeNull()
    await act(async () => { allTasks?.click() })
    expect(container.querySelector('section[aria-label="全部任务"]')).not.toBeNull()
  })

  it('keeps the pinned primary navigation order in the SUI-05 two-group sequence', async () => {
    const container = await mountPage()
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
})

describe('gap 6: credential input autoFocus', () => {
  it('focuses #models-instance-key when the card opens', async () => {
    const controller: InstanceCredentialController = {
      read: async () => ({ kind: 'read', configured: false, source: null, writable: true }),
      save: async () => ({ kind: 'unreachable' }),
    }
    const container = await mountNode(createElement(InstanceCredentialCard, { controller }))
    const input = container.querySelector<HTMLInputElement>('#models-instance-key')
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })
})
