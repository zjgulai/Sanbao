/** @vitest-environment jsdom */
/** Loop-Q R9 (OBS02/OBS03): the knowledge-centre and sites page shells. The data area shows the
 *  named not-wired reason — "no provider" is never rendered as an empty list. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const snapshot = (): DesktopRead => classifyDesktopState(desktopSessionPayload())
const knowledgeSnapshot = (knowledge: unknown): DesktopRead => classifyDesktopState({
  ...desktopSessionPayload(),
  readout: { knowledge },
})
async function mount(readState: () => Promise<DesktopRead>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readState,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const type = async (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const section = (container: HTMLElement, label: string): HTMLElement => {
  const found = container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)
  expect(found, `section ${label}`).not.toBeNull()
  return found!
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('knowledge-centre and sites page shells (Loop-Q R9)', () => {
  // B4-03 (ADR-0442 Q3-09): the Repo Wiki tab is gone with its pane. These cases drove that
  // pane (project rows, status filter, card view, wide reading); they are removed rather than
  // blanked because the feature no longer exists. The knowledge-base cases below still prove the
  // read chain that mattered.
  it('reaches the knowledge page from the sidebar entry by its h1 title; 站点 is no longer a sidebar entry (ADR-0448 Q1-A)', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    expect(container.querySelector('h1')?.textContent).toBe('知识中心')
    expect(container.querySelector('nav[aria-label="主导航"] button[aria-label="站点"]')).toBeNull()
  })

  it('renders the honest empty knowledge list when the read is empty (knowledge.empty)', async () => {
    const container = await mount(async () => knowledgeSnapshot({ state: 'read', bases: [], repoWiki: { projects: [] } }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    // B4-03 (ADR-0442 Q3-09): Repo Wiki tab removed. S042 added 知识图谱, and Wave R3
    // (Stitch 2.7 `app_39`/`app_42`) adds 授权范围 — 知识库 stays the default selected view.
    const tabs = page.querySelector('[role="tablist"][aria-label="知识视图"]')
    expect(tabs?.querySelectorAll('[role="tab"]')).toHaveLength(3)
    expect(tabs?.querySelector('[role="tab"][aria-label="知识库"]')?.getAttribute('aria-selected')).toBe('true')
    expect(tabs?.querySelector('[role="tab"][aria-label="知识图谱"]')).not.toBeNull()
    expect(tabs?.querySelector('[role="tab"][aria-label="授权范围"]')).not.toBeNull()
    expect(tabs?.querySelector('[role="tab"][aria-label="Repo Wiki"]')).toBeNull()
    expect(page.querySelector('.sg-page-header')).not.toBeNull()
    expect(page.querySelector('.sg-toolbar')).not.toBeNull()
    const tools = page.querySelector('[aria-label="知识库工具"]')
    expect(tools?.textContent).toContain('创建知识库')
    // K1/K4: the 卡片/列表 layout toggle is gone — bases render as one matrix grid.
    expect(tools?.textContent).not.toContain('卡片')
    expect(tools?.textContent).not.toContain('列表')
    expect(page.textContent).toContain('还没有知识库')
    expect(page.querySelector('.state-panel[data-tone="empty"]')?.textContent).toContain('创建知识库')
    expect(page.textContent).not.toContain('知识库服务未接通')
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(0)
  })




  it('renders each real base with its name and derived path (knowledge.read)', async () => {
    const base = {
      baseId: 'kb-1',
      name: '工程手册',
      scope: 'workspace',
      workspaceRefs: ['w1'],
      documentCount: 2,
      updatedAt: '2026-10-21T00:00:00.000Z',
      path: '/sage/knowledge/bases/kb-1',
    }
    const container = await mount(async () => knowledgeSnapshot({ state: 'read', bases: [base], repoWiki: { projects: [] } }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    const rows = page.querySelectorAll('[data-knowledge-base-id]')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.textContent).toContain('工程手册')
    expect(rows[0]?.textContent).toContain('/sage/knowledge/bases/kb-1')
    expect(page.textContent).not.toContain('还没有知识库')
  })

  it('renders the Repo Wiki projection with real status, counts, and on-demand generate buttons (K1 / E2E-12)', async () => {
    const container = await mount(async () => knowledgeSnapshot({
      state: 'read',
      bases: [],
      repoWiki: { projects: [
        { workspaceId: 'w1', title: '欧洲仓', status: 'generated', pageCount: 12, cardCount: 8 },
        { workspaceId: 'w2', title: '美东仓', status: 'ungenerated', pageCount: 0, cardCount: 0 },
      ] },
    }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    const wiki = page.querySelector('[aria-label="章节结构智能索引"]')
    expect(wiki).not.toBeNull()
    expect(wiki?.textContent).toContain('欧洲仓')
    expect(wiki?.textContent).toContain('已生成')
    expect(wiki?.textContent).toContain('12 页')
    expect(wiki?.textContent).toContain('美东仓')
    expect(wiki?.textContent).toContain('未生成')
    // E2E-12 (A07): each workspace offers only an explicit on-demand scan trigger (never auto-scans on read).
    expect(wiki?.querySelector('[aria-label="更新资料结构索引 欧洲仓"]')).not.toBeNull()
    expect(wiki?.querySelector('[aria-label="更新资料结构索引 美东仓"]')).not.toBeNull()
    // The empty bases StatePanel still renders beside the wiki section.
    expect(page.textContent).toContain('还没有知识库')
  })

  it('ADR-0397 follow-up: filters knowledge bases by search query and workspace filter (K4: layout toggle removed)', async () => {
    const bases = [
      {
        baseId: 'kb-1',
        name: '工程手册',
        scope: 'workspace',
        workspaceRefs: ['workspace:one'],
        documentCount: 2,
        updatedAt: '2026-10-21T00:00:00.000Z',
        path: '/sage/knowledge/bases/kb-1',
      },
      {
        baseId: 'kb-2',
        name: '其他工作区规范',
        scope: 'workspace',
        workspaceRefs: ['workspace:other'],
        documentCount: 1,
        updatedAt: '2026-10-21T00:00:00.000Z',
        path: '/sage/knowledge/bases/kb-2',
      },
      {
        baseId: 'kb-3',
        name: '通用术语表',
        scope: 'user',
        workspaceRefs: [],
        documentCount: 5,
        updatedAt: '2026-10-21T00:00:00.000Z',
        path: '/sage/knowledge/bases/kb-3',
      },
    ]
    const container = await mount(async () => knowledgeSnapshot({ state: 'read', bases, repoWiki: { projects: [] } }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    const list = page.querySelector('[aria-label="知识库列表"]') as HTMLElement
    expect(list.getAttribute('data-layout')).toBeNull()
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(3)

    await click(control(page, '全部工作区'))
    const menu = page.querySelector('[aria-label="工作区筛选"]') as HTMLElement
    await click(menu.querySelectorAll('[role="menuitemradio"]')[1] as HTMLElement)
    expect([...page.querySelectorAll('[data-knowledge-base-id]')].map((el) => el.getAttribute('data-knowledge-base-id'))).toEqual(['kb-3', 'kb-1'])

    const search = page.querySelector<HTMLInputElement>('input[aria-label="搜索知识库"]')!
    await type(search, '工程')
    expect([...page.querySelectorAll('[data-knowledge-base-id]')].map((el) => el.getAttribute('data-knowledge-base-id'))).toEqual(['kb-1'])

    await type(search, '不存在的词')
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(0)
    expect(page.textContent).toContain('没有匹配的知识库')
  })

  it('keeps the named reason and zero rows when the store is unavailable (knowledge.unavailable)', async () => {
    const container = await mount(async () => knowledgeSnapshot({ state: 'unavailable', reason: 'knowledge-store-unavailable' }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    expect(page.textContent).toContain('知识库暂时读不出来，这不代表没有知识库。')
    expect(page.textContent).not.toContain('还没有知识库')
    expect(page.textContent).not.toContain('知识库列表尚未读取')
    expect(page.querySelector('[role="status"]')?.getAttribute('data-reason')).toBe('knowledge-store-unavailable')
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(0)
  })


  it('keeps a never-read knowledge slot distinct from a failed read and from an empty index', async () => {
    const read = classifyDesktopState(desktopSessionPayload())
    expect(read.kind === 'read' && 'readoutKnowledge' in read).toBe(false)
    const container = await mount(async () => read)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    const note = page.querySelector<HTMLElement>('[role="status"]')!
    expect(note.textContent).toContain('知识库列表尚未读取。')
    expect(note.hasAttribute('data-reason')).toBe(false)
    expect(note.querySelector('button')).toBeNull()
    expect(page.textContent).not.toContain('知识库暂时读不出来')
    expect(page.textContent).not.toContain('还没有知识库')
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(0)
  })

  it('carries the wired readout reason from the state envelope into the note', async () => {
    const wired = classifyDesktopState({ ...desktopSessionPayload(), readout: { knowledge: { state: 'unavailable', reason: 'knowledge-store-unavailable' } } })
    expect(wired.kind === 'read' && wired.readoutKnowledge?.reason).toBe('knowledge-store-unavailable')
    const container = await mount(async () => wired)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    expect(page.querySelector('[role="status"]')?.textContent).toContain('知识库暂时读不出来，这不代表没有知识库。')
    expect(page.querySelector('[role="status"]')?.getAttribute('data-reason')).toBe('knowledge-store-unavailable')
  })

  it('keeps every action path fail-closed: no submit forms, no fabricated generate entries', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const knowledge = section(container, '知识中心')
    expect(knowledge.querySelector('button[type="submit"]')).toBeNull()
    // 创建知识库 opens the dialog (R10); its own 创建 answers the named refusal, never creates.
    const opener = control(knowledge, '创建知识库')
    opener.focus()
    await click(opener)
    const dialog = knowledge.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.contains(document.activeElement)).toBe(true)
    await click(control(knowledge, '取消'))
    expect(knowledge.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('opens the create dialog with the observed shape and fail-closed create (knowledge.create.open)', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '创建知识库'))
    const dialog = page.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog.textContent).toContain('创建知识库')
    const name = dialog.querySelector<HTMLInputElement>('input[aria-label="知识库名称"]')!
    expect(name.placeholder).toBe('例如：工程手册')
    expect(name.value).toBe('')
    expect(name.maxLength).toBe(50)
    expect(dialog.textContent).toContain('0/50')
    expect(dialog.querySelector<HTMLInputElement>('input[aria-label="用户"]')?.checked).toBe(true)
    expect(dialog.textContent).toContain('当前用户的所有现有及未来工作区均可使用此知识库')
    expect(control(dialog, '创建').disabled).toBe(true)
    expect(control(dialog, '关闭')).not.toBeNull()
    expect(control(dialog, '取消')).not.toBeNull()
  })

  it('switches the create dialog to the workspace scope with selection chips (create.workspace / create.ready)', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '创建知识库'))
    const dialog = page.querySelector('[role="dialog"]') as HTMLElement
    await click(dialog.querySelector('input[aria-label="工作区"]') as HTMLElement)
    expect(dialog.textContent).toContain('至少选择一个可以使用此知识库的工作区')
    expect(control(dialog, '创建').disabled).toBe(true)
    await click(control(dialog, '选择工作区'))
    // The fixture carries one workspace; picking it plus a name reaches the observed ready state.
    await click(control(dialog, '工作区选项 工作区'))
    expect(dialog.querySelector('[aria-label="已选工作区"]')?.textContent).toContain('工作区')
    await type(dialog.querySelector<HTMLInputElement>('input[aria-label="知识库名称"]')!, 'sanbao-fixture-kb')
    expect(dialog.textContent).toContain('17/50')
    const create = control(dialog, '创建')
    expect(create.disabled).toBe(false)
    // T12: ready now posts the real route. The dialog must say nothing about success — the row
    // belongs to the list, which comes from the next state read, not from the receipt.
    const fetcher = vi.fn(async (url: string) => url === '/.sage/knowledge/bases'
      ? Response.json({ state: 'saved', baseId: 'kb-0f0e9c1a-1111-4222-8333-444455556666', savedAt: '2026-10-24T05:00:00.000Z' })
      : Response.json({ state: 'unavailable', code: 'unexpected-route' }))
    vi.stubGlobal('fetch', fetcher)
    await click(create)
    const call = fetcher.mock.calls.find(([url]) => url === '/.sage/knowledge/bases')
    expect(call).toBeDefined()
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      name: 'sanbao-fixture-kb', scope: 'workspace', workspaceRefs: ['workspace:one'],
    })
    // The dialog is gone: a committed create closes it rather than reporting success into a form.
    expect(page.querySelector('[role="dialog"]')).toBeNull()
  })

  it('reports a refused create by its own code and never claims the base was created', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '创建知识库'))
    const dialog = page.querySelector('[role="dialog"]') as HTMLElement
    await click(dialog.querySelector('input[aria-label="工作区"]') as HTMLElement)
    await click(control(dialog, '选择工作区'))
    await click(control(dialog, '工作区选项 工作区'))
    await type(dialog.querySelector<HTMLInputElement>('input[aria-label="知识库名称"]')!, '被拒绝的知识库')
    const fetcher = vi.fn(async (url: string) => url === '/.sage/knowledge/bases'
      ? Response.json({ code: 'knowledge-store-unavailable', stage: 'local-system', retryable: true, correlation: 'c-1' })
      : Response.json({ state: 'unavailable', code: 'unexpected-route' }))
    vi.stubGlobal('fetch', fetcher)
    await click(control(dialog, '创建'))
    // The named cause reaches the user in words, and the code lives in diagnostics.
    expect(dialog.textContent).toContain('知识库创建未生效：服务暂时连不上')
    expect(recentRefusals().some((item) => item.code === 'knowledge-store-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(dialog.textContent).not.toContain('已创建')
    expect(page.querySelector('[role="dialog"]')).not.toBeNull()
  })

  /**
   * The filter menu must hang off a POSITIONED ancestor.
   *
   * `.small-menu` is `position: absolute; bottom: 100%`. With no positioned ancestor it resolves
   * against `.product-surface`, so on the knowledge page — whose tools row sits near the top —
   * the menu landed at y = -32.5 with its only option centred at y = -11.25, i.e. entirely above
   * the viewport. Measured in the packaged app on 2026-10-24; a real user could not click it
   * either, so DMG-06's knowledge phase could never pass.
   *
   * This test can only check the structure (jsdom does no layout), so that is all it claims: the
   * trigger and the menu share a `.relative` wrapper. The geometric proof is the packaged run.
   */
  it('hangs the workspace filter menu off a positioned ancestor (workspace-filter.open)', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '全部工作区'))
    const menu = page.querySelector('[aria-label="工作区筛选"]') as HTMLElement
    const wrapper = menu.parentElement
    // `position: absolute` resolves against the nearest positioned ancestor; without one the
    // menu is placed against the page surface and lands off-screen.
    expect(wrapper?.className ?? '').toContain('relative')
    // The trigger must be inside that same wrapper, or the menu is anchored to the page, not to
    // the button it belongs to.
    expect(wrapper?.querySelector('[aria-label="全部工作区"]')).not.toBeNull()
  })

  it('opens the workspace filter menu from the knowledge list tools (workspace-filter.open)', async () => {
    const container = await mount(async () => snapshot())
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '全部工作区'))
    const menu = page.querySelector('[aria-label="工作区筛选"]') as HTMLElement
    expect(menu.textContent).toContain('全部工作区')
    expect(menu.textContent).toContain('工作区')
    await click(menu.querySelectorAll('[role="menuitemradio"]')[1] as HTMLElement)
    // The trigger keeps its stable label; its text names the picked scope.
    expect(control(page, '全部工作区').textContent).toBe('工作区')
    expect(page.querySelector('[aria-label="工作区筛选"]')).toBeNull()
  })

})

describe('the Repo Wiki ungenerated workspace (OBS02.repo-wiki.setup / knowledge-cards)', () => {


  it('drives Automation, Usage, Search, Home Workspace, Workspace Create, Context Menu and Terminal/Sidepanel over stubbed global fetch with positive and negative controls (QDR.OBS03.sites.* / QDR.P03.* / QDR.OBS01.usage.open / QDR.P02.search.empty / QDR.P01.home.workspace / QDR.P13.create.* / QDR.O01.context.menu.open / QDR.P14.*)', async () => {
    const basePayload = desktopSessionPayload()
    let wire: unknown = {
      ...basePayload,
      terminal: {
        state: 'read',
        reason: null,
        terminals: [{ terminalId: 'term:1', name: 'build', type: 'shell', status: { kind: 'running' } }],
      },
    }

    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/state') return Response.json(wire)
      if (url === '/.sage/search') {
        return Response.json({
          state: 'read',
          query: 'no-hit',
          matters: [],
          sessions: { state: 'available', items: [], hasMore: false },
        })
      }
      if (url === '/.sage/workspace/pick') {
        return Response.json({
          state: 'picked',
          candidateToken: 'tok-ks-1',
          suggestedTitle: '示例目录',
          displayPath: '/tmp/example-dir',
          alreadyAdopted: false,
        })
      }
      if (url === '/.sage/workspace/adopt') {
        return Response.json({ state: 'adopted', workspaceId: 'workspace:two', path: '/tmp/example-dir', title: '示例目录' })
      }
      return Response.json({ state: 'unavailable', code: 'stub-unwired' })
    })
    vi.stubGlobal('fetch', fetcher)

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(DesktopPage, {
        readBootstrap: unavailableBootstrap,
        preferencesController: inertPreferencesController,
      }))
    })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })

    // 1. Q3-03 removed the top-bar terminal entry; the session-area integrated terminal stays.
    // QDR.P14.terminal.entry + QDR.P14.sidepanel.entry + QDR.O01.context.menu.open
    expect(container.querySelector('button[aria-label="终端"]')).toBeNull()
    const sideBtn = control(container, '侧面板')
    // B2 (ADR-0491 D8): the rail starts closed — open it through the same toggle.
    expect(sideBtn.getAttribute('aria-pressed')).toBe('false')
    await click(sideBtn)
    expect(sideBtn.getAttribute('aria-pressed')).toBe('true')
    const terminal = section(container, '集成终端')
    expect(terminal.querySelector('.session-drawer-body')).not.toBeNull()
    expect(terminal.textContent).toContain('build · shell')
    await click(sideBtn)
    expect(sideBtn.getAttribute('aria-pressed')).toBe('false')
    await click(control(container, '资料'))
    expect(container.querySelector('[role="menu"][aria-label="资料"]')).not.toBeNull()
    await click(control(container, '资料'))

    // 2. QDR.OBS03.sites.*: the 站点 page is retired (ADR-0448 Q1-A, 0 Figma hits); ADR-0474
    // retired the composer's 站点 chip and template panel as well.
    expect(container.querySelector('nav[aria-label="主导航"] button[aria-label="站点"]')).toBeNull()

    // 3. QDR.P03.list.empty / create.empty
    await click(control(container, '自动化'))
    const autoPage = section(container, '自动化')
    expect(autoPage.getAttribute('data-automation-workspaces')).toBe('1')
    expect(autoPage.textContent).toContain('已读取可用工作区：1 个')
    await click(control(autoPage, '新建自动化'))
    const autoDialog = autoPage.querySelector('[role="dialog"][aria-label="新建自动化"]')!
    // AUTO-IA: the form writes a real definition — name + Playbook + schedule; the fake
    // 工作区/任务内容 fields are gone rather than silently dropped.
    expect(autoDialog.querySelector('input[aria-label="自动化名称"]')).not.toBeNull()
    expect(autoDialog.querySelector('select[aria-label="选择协作流程"]')).not.toBeNull()
    expect(autoDialog.querySelector('input[aria-label="工作区"]')).toBeNull()
    await click(control(autoDialog as HTMLElement, '取消'))

    // 4. QDR.OBS01.usage.open (via account menu -> 实时用量与上下文 after Wave U2)
    await click(control(container, '账号与设置'))
    await click(control(container, '实时用量与上下文'))
    const usageDialog = container.querySelector('#usage-popover-dialog')!
    expect(usageDialog).not.toBeNull()
    expect(usageDialog.textContent).toContain('实时用量与上下文状态')
    expect(usageDialog.textContent).toContain('打开用量与账单')
    await click(control(usageDialog as HTMLElement, '关闭实时用量浮层'))

    // 5. QDR.P02.search.empty (Wave D2 ADR-0722 CommandPaletteModal)
    await click(control(container, '搜索'))
    const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="搜索查询"]')!
    expect(searchInput).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(searchInput, 'no-hit')
    await act(async () => { searchInput.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(container.querySelector('.cmdk-empty')).not.toBeNull()
    await click(control(container, '关闭命令面板'))

    // 6. QDR.P13.create.empty / create.ready + WSX-05/07 unified adopt dialog flow
    await click(control(container, '工作区'))
    const wsPage = section(container, '工作区')
    await click(control(wsPage, '接入工作区'))
    const adoptDialog = container.querySelector<HTMLElement>('[role="dialog"][aria-label="接入工作区"]')!
    expect(adoptDialog.textContent).toContain('先选择这台电脑上的目标文件夹')
    await click(control(adoptDialog, '选择本机文件夹'))
    expect(adoptDialog.textContent).toContain('示例目录')
    expect(adoptDialog.textContent).toContain('已验证本机目录')
    await click(control(adoptDialog, '确认接入'))
    expect(wsPage.textContent).toContain('示例目录')
    expect(wsPage.querySelector('.ws-detail[data-workspace-id="workspace:two"]')).not.toBeNull()

    // Negative control: when state slots are unavailable, none of the read-only indicators appear
    wire = {
      ...basePayload,
      sessionChannel: { ...basePayload.sessionChannel, state: 'unavailable' },
      workspaces: { source: 'workspace-follow', state: 'unavailable', reason: 'not-read', entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0 },
      runMonitor: { state: 'unavailable', steps: { state: 'unavailable', lastTurnEnd: null, observedRecords: 0, reason: 'monitor-not-read' }, axes: [] },
    }
    const negContainer = document.createElement('div')
    document.body.append(negContainer)
    const negRoot = createRoot(negContainer)
    await act(async () => {
      negRoot.render(createElement(DesktopPage, {
        readBootstrap: unavailableBootstrap,
        preferencesController: inertPreferencesController,
      }))
    })
    cleanups.push(() => { act(() => { negRoot.unmount() }); negContainer.remove() })
    // ADR-0448 D5: an unread binding renders nothing — no 「工作区状态未知」 card, no 站点 row.
    expect(negContainer.querySelector('[aria-label="工作区状态未知"]')).toBeNull()
    expect(negContainer.textContent).not.toContain('工作区待接入')
    expect(negContainer.querySelector('nav[aria-label="主导航"] button[aria-label="站点"]')).toBeNull()
    await click(control(negContainer, '自动化'))
    expect(negContainer.querySelector('section[aria-label="自动化"]')?.getAttribute('data-automation-workspaces')).toBe('unverified')
    await click(control(negContainer, '账号与设置'))
    await click(control(negContainer, '实时用量与上下文'))
    expect(negContainer.querySelector('#usage-popover-dialog .usage-status-pill')?.getAttribute('data-state')).toBe('idle')
  })
})

/** R8: the list row opens the base's own page in place. The detail read is the only source of the
 *  entries — an unavailable read names its reason and an empty read says 「还没有资料」 without an
 *  add button, because no add action is wired. */
describe('R8 knowledge base detail', () => {
  const BASE = {
    baseId: 'kb-1',
    name: '工程手册',
    scope: 'workspace' as const,
    workspaceRefs: ['w1'],
    documentCount: 1,
    updatedAt: '2026-10-21T00:00:00.000Z',
    path: '/sage/knowledge/bases/kb-1',
  }
  const listSnapshot = () => knowledgeSnapshot({ state: 'read', bases: [BASE], repoWiki: { projects: [] } })
  const detailFetch = (body: unknown) => vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return url === '/.sage/knowledge/detail?baseId=kb-1'
      ? Response.json(body)
      : Response.json({ state: 'unavailable', code: 'unscripted' })
  })
  const openPage = async (): Promise<HTMLElement> => {
    const container = await mount(async () => listSnapshot())
    await click(control(container, '知识中心'))
    return section(container, '知识中心')
  }

  it('opens from the card detail action and renders the base name, entry titles, and each entry\'s own summary', async () => {
    const content = '部署脚本必须使用 0600 权限并通过原子 rename 落盘。'.repeat(6)
    const fetcher = detailFetch({
      state: 'read',
      base: BASE,
      entries: [{ entryId: 'entry-1', baseId: 'kb-1', title: '部署约定', content, createdAt: '2026-10-21T00:00:00.000Z', sourceRef: null }],
    })
    vi.stubGlobal('fetch', fetcher)
    const page = await openPage()

    await click(control(page, '查看 工程手册 详情'))
    expect(fetcher).toHaveBeenCalledWith('/.sage/knowledge/detail?baseId=kb-1', expect.anything())
    expect(page.querySelector('[aria-label="知识库详情 工程手册"]')).not.toBeNull()
    expect(page.querySelector('.extension-detail-header h1')?.textContent).toBe('工程手册')

    const entries = page.querySelectorAll('[data-knowledge-entry-id]')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.textContent).toContain('部署约定')
    const summary = entries[0]?.querySelector('.knowledge-entry-summary')?.textContent ?? ''
    expect(summary.endsWith('…')).toBe(true)
    expect(summary.slice(0, -1)).toBe(content.slice(0, 120))
    // The full body is not painted until the entry is expanded (K2).
    expect(entries[0]?.textContent).not.toContain(content)
    expect(entries[0]?.querySelector('.knowledge-entry-full')).toBeNull()

    await click(control(entries[0] as HTMLElement, '展开条目 部署约定'))
    expect(entries[0]?.querySelector('.knowledge-entry-full')?.textContent).toBe(content)

    await click(control(page, '返回知识库'))
    expect(page.querySelector('.extension-detail')).toBeNull()
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(1)
  })

  it('says 还没有资料 on a true empty read and offers no add action', async () => {
    vi.stubGlobal('fetch', detailFetch({ state: 'read', base: BASE, entries: [] }))
    const page = await openPage()
    await click(control(page, '查看 工程手册 详情'))
    expect(page.querySelector('[aria-label="知识库详情 工程手册"]')).not.toBeNull()
    expect(page.textContent).toContain('还没有资料')
    expect(page.querySelectorAll('[data-knowledge-entry-id]')).toHaveLength(0)
    expect(page.querySelector('[aria-label="知识库条目"]')).toBeNull()
    expect(page.querySelector('button[aria-label*="添加"]')).toBeNull()
    expect(page.querySelector('button[aria-label*="上传"]')).toBeNull()
  })

  it('keeps the named reason when the store cannot be read, and names a vanished base separately', async () => {
    vi.stubGlobal('fetch', detailFetch({ state: 'unavailable', reason: 'knowledge-store-unavailable' }))
    const page = await openPage()
    await click(control(page, '查看 工程手册 详情'))
    expect(page.textContent).toContain('知识库详情暂时读不出来——不据此断言没有资料。')
    expect(page.textContent).not.toContain('还没有资料')
  })

  it('names knowledge-base-not-found instead of an empty detail', async () => {
    vi.stubGlobal('fetch', detailFetch({ state: 'unavailable', reason: 'knowledge-base-not-found' }))
    const page = await openPage()
    await click(control(page, '查看 工程手册 详情'))
    expect(page.textContent).toContain('这个知识库已不存在——请返回列表刷新后重试。')
    expect(page.textContent).not.toContain('还没有资料')
  })

  it('the card action buttons keep their own action and do not open the detail (K3: 沉淀卡片 opens the write dialog)', async () => {
    const fetcher = detailFetch({ state: 'read', base: BASE, entries: [] })
    vi.stubGlobal('fetch', fetcher)
    const page = await openPage()
    const opener = control(page, '沉淀知识卡片 工程手册')
    opener.focus()
    await click(opener)
    expect(page.querySelector('.extension-detail')).toBeNull()
    const dialog = page.querySelector('[role="dialog"][aria-label="沉淀知识卡片到 工程手册"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(fetcher.mock.calls.some(([input]) => String(input).startsWith('/.sage/knowledge/detail'))).toBe(false)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(page.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('GUI-04-C F02: ArrowRight moves the knowledge view to 知识图谱', async () => {
    const container = await mount(async () => knowledgeSnapshot({ state: 'read', bases: [], repoWiki: { projects: [] } }))
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    const tabs = [...page.querySelectorAll<HTMLButtonElement>('[aria-label="知识视图"] [role="tab"]')]
    tabs[0]!.focus()
    act(() => { tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]!.getAttribute('tabindex')).toBe('0')
  })
})
