/** @vitest-environment jsdom */
/** Loop-Q R11 line A: the extension-management page rebuild and the market shell (QDR.P04.
 *  installed.* / market.*). No extension-store or market provider exists, so the data areas show
 *  the named not-wired reasons and never the observed empty-list wording — "no provider" is not
 *  "empty list". The add menus and the ADR-0306 add-MCP entry stay structure-only and fail-closed. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'
import { ExtensionsPage } from '../../src/product/app/desktop/page.js'
import { createExtensionsController, classifyExtensionsRead } from '../../src/product/app/desktop/extensions/extensions-controller.js'
import type { ExtensionsController, ExtensionsRead } from '../../src/product/app/desktop/extensions/extensions-controller.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const tab = (container: HTMLElement, label: string): HTMLButtonElement => {
  const found = container.querySelector<HTMLButtonElement>(`[role="tablist"][aria-label="扩展类型"] [role="tab"][aria-label="${label}"]`)
  expect(found, `tab ${label}`).not.toBeNull()
  return found!
}
const statusNote = (container: HTMLElement, scope: HTMLElement = container): HTMLElement => {
  const found = scope.querySelector<HTMLElement>('[role="status"]')
  expect(found, 'status note').not.toBeNull()
  return found!
}
// The sort pair is scoped by its own tool row (the observed product gives 热门/最新 no labels).
const sortPair = (container: HTMLElement): HTMLElement => {
  const found = container.querySelector<HTMLElement>('[aria-label="市场排序"]')
  expect(found, 'sort pair').not.toBeNull()
  return found!
}

describe('the extension-management page and market shell (Loop-Q R11 line A)', () => {
  it('shows the three active extension tabs with honest counts, the tool row and the named not-wired data area, without zombie 智能体 tab', async () => {
    const container = await mount(createElement(ExtensionsPage))
    expect(container.querySelector('h1')?.textContent).toBe('扩展管理')
    expect(container.textContent).toContain('管理本机已安装的扩展包、连接器和技能。')
    // Tool row: market entry, local refresh, installed search.
    expect(control(container, '市场')).not.toBeNull()
    expect(control(container, '刷新已安装项')).not.toBeNull()
    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索已安装项"]')!
    expect(search.placeholder).toBe('搜索已安装项')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'sanbao-fixture')
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(search.value).toBe('sanbao-fixture')
    // Four tabs, 扩展包 selected. 技能 counts the preset catalogue and 连接器 the built-in
    // MCP schemas; 扩展包 keeps the honest dash while runtime is unread; 市场 carries no count;
    // 智能体 tab is retired (E04).
    const tablist = container.querySelector('[role="tablist"][aria-label="扩展类型"]')!
    expect(tablist.querySelectorAll('[role="tab"]')).toHaveLength(4)
    expect(tab(container, '市场').textContent).toBe('市场')
    expect(tablist.querySelector('[role="tab"][aria-label="智能体"]')).toBeNull()
    expect(tab(container, '扩展包').textContent).toContain('—')
    expect(tab(container, '扩展包').textContent).not.toContain('0')
    const catalog = presetSkillCatalog()
    expect(catalog.total).toBeGreaterThan(200)
    expect(catalog.groups).toHaveLength(8)
    expect(tab(container, '技能').textContent).toContain(String(catalog.total))
    expect(tab(container, '连接器').textContent).toContain('4')
    expect(tab(container, '扩展包').getAttribute('aria-selected')).toBe('true')
    expect(statusNote(container).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
    // Each tab keeps the same named not-wired area; counts never become numbers.
    for (const label of ['技能', '连接器']) {
      await click(tab(container, label))
      expect(tab(container, label).getAttribute('aria-selected')).toBe('true')
      expect(statusNote(container).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
      expect(tab(container, '扩展包').textContent).toContain('—')
    }
    // "No provider" is never rendered as the observed store-empty wording.
    expect(container.textContent).not.toContain('暂无已安装')
    expect(container.textContent).not.toContain('从市场安装或本地上传的扩展会显示在这里')
  })

  it('keeps the ADR-0306 添加连接 inside the connector tab and omits the retired 智能体 tab', async () => {
    const container = await mount(createElement(ExtensionsPage))
    expect(container.querySelector('[role="tab"][aria-label="智能体"]')).toBeNull()
    expect(control(container, '添加扩展包')).not.toBeNull()
    await click(tab(container, '技能'))
    expect(control(container, '添加技能')).not.toBeNull()
    await click(tab(container, '连接器'))
    expect(control(container, '添加连接')).not.toBeNull()
    await click(control(container, '添加连接'))
    expect(container.querySelector('[aria-label="添加自定义 MCP"]')).not.toBeNull()
    await click(control(container, '取消'))
    expect(container.querySelector('[aria-label="添加自定义 MCP"]')).toBeNull()
    expect(statusNote(container).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
  })

  it('opens the plugin add menu with the two observed entries and answers the named refusal (installed.plugins.add.open)', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(control(container, '添加扩展包'))
    const menu = container.querySelector('[role="menu"][aria-label="扩展包添加菜单"]') as HTMLElement
    expect(menu).not.toBeNull()
    const items = menu.querySelectorAll('[role="menuitem"]')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('通过对话创建')
    expect(items[0]!.textContent).toContain('在新任务中创建个性化 Plugin，并保存在本地使用。')
    expect(items[1]!.textContent).toContain('从扩展市场安装')
    expect(items[1]!.textContent).toContain('前往「市场」完成预检与世代持久化安装。')
    await click(items[0] as HTMLElement)
    expect(statusNote(container).textContent).toBe('可在扩展市场安装连接器与技能包，或直接在代码文件夹管理本地扩展。')
  })

  it('opens the skill add menu with the observed skill wording and the same named refusal (installed.skills.add.open)', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(tab(container, '技能'))
    await click(control(container, '添加技能'))
    const menu = container.querySelector('[role="menu"][aria-label="技能添加菜单"]') as HTMLElement
    expect(menu).not.toBeNull()
    const items = menu.querySelectorAll('[role="menuitem"]')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('通过对话创建')
    expect(items[0]!.textContent).toContain('在新任务中创建个性化 Skill，并保存在本地使用。')
    expect(items[1]!.textContent).toContain('上传 Skill')
    expect(items[1]!.textContent).toContain('选择包含 SKILL.md 的技能文件夹，仅安装到本机。')
    await click(items[1] as HTMLElement)
    expect(statusNote(container).textContent).toBe('可在扩展市场安装连接器与技能包，或直接在代码文件夹管理本地扩展。')
  })

  it('shows the skill market shell with sort pair, category row, search and the named not-wired data area, then returns to installed (market.skills.default)', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(tab(container, '技能'))
    await click(control(container, '市场'))
    const market = container.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    expect(market).not.toBeNull()
    expect(market.querySelector('h1')?.textContent).toBe('发现 Skills')
    expect(market.textContent).toContain('聚焦 效率提升、内容创作、官方精选。')
    // Top bar: back entry, three kind tabs, market refresh, market search.
    expect(control(market, '已安装')).not.toBeNull()
    const tabs = market.querySelector('[role="tablist"][aria-label="市场分类"]')!
    expect(tabs.querySelectorAll('[role="tab"]')).toHaveLength(3)
    expect(market.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="技能"]')?.getAttribute('aria-selected')).toBe('true')
    // B4-04 (ADR-0442 Q3-10): 「刷新市场」 is gone — it polled no provider and only printed a
    // refusal note. The absence is asserted below with the rest of the deletions.
    expect(market.querySelector('[aria-label="刷新市场"]')).toBeNull()
    const search = market.querySelector<HTMLInputElement>('input[aria-label="搜索市场"]')!
    expect(search.placeholder).toBe('搜索名称/说明/标签')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'deep-research')
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(search.value).toBe('deep-research')
    // Sort pair (热门 default) and the 全部 category row.
    const sorts = sortPair(market).querySelectorAll('button')
    expect([...sorts].map((button) => button.textContent)).toEqual(['热门', '最新'])
    expect(sorts[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(sorts[1]!.getAttribute('aria-pressed')).toBe('false')
    await click(sorts[1] as HTMLElement)
    expect(sorts[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(sorts[0]!.getAttribute('aria-pressed')).toBe('false')
    expect(market.querySelector('[aria-label="市场类别"]')?.textContent).toContain('全部')
    expect(market.querySelector('[aria-label="市场类别"] button')?.getAttribute('aria-pressed')).toBe('true')
    // Data area: the named not-wired reason — no entries, no recommendation slots, no install
    // buttons, no fake generate entries; refresh stays local and the note is unchanged.
    expect(statusNote(container, market).textContent).toBe('扩展市场即将开放，目前可从本地文件夹导入扩展。')
    expect(market.textContent).not.toContain('刷新尚未接通')
    expect(market.querySelector('.extensions-empty')?.textContent).toBe('扩展市场即将开放，目前可从本地文件夹导入扩展。')
    expect(market.querySelectorAll('li')).toHaveLength(0)
    expect(market.textContent).not.toContain('去生成')
    // No install buttons for market items — the only 安装 text is the 已安装 back entry.
    expect([...market.querySelectorAll('button')].filter((button) => button.textContent?.includes('安装'))
      .map((button) => button.textContent)).toEqual(['已安装'])
    // Back to the installed view.
    await click(control(market, '已安装'))
    expect(container.querySelector('h1')?.textContent).toBe('扩展管理')
    expect(statusNote(container).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
  })

  it('switches the market between plugins and connectors with their real headings (market.plugins.registry / market.connectors.default)', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(control(container, '市场'))
    expect(container.querySelector('section[aria-label="扩展市场"] h1')?.textContent).toBe('发现 Plugins')
    expect(container.textContent).toContain('预装与策展扩展包；社区目录只做发现与兼容性预审。')
    expect(container.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="扩展包"]')?.getAttribute('aria-selected')).toBe('true')
    // T16 (ADR-0477): the 扩展包 tab is the registry-driven market — three layers render from
    // the generated registry; the catalog feed degrades to its named unavailable when no
    // provider answers (this mount stubs no fetch).
    expect(container.querySelector('section[aria-label="预装插件"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="推荐插件"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="社区目录"]')).not.toBeNull()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    expect(container.querySelector('section[aria-label="社区目录"]')?.textContent).toContain('社区目录暂时读不出来')
    expect(container.textContent).not.toContain('market-provider-unavailable')
    await click(container.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="连接器"]') as HTMLElement)
    expect(container.querySelector('section[aria-label="扩展市场"] h1')?.textContent).toBe('发现 Connectors')
    expect(container.textContent).toContain('聚焦 内容创作、知识研究。')
    expect(statusNote(container).textContent).toBe('已接入标准连接目录，查看详情后可直接写入本机连接配置。')
    expect(container.textContent).not.toContain('扩展市场即将开放')
    expect(container.textContent).not.toContain('暂无')
    expect(control(container, '查看 GitHub 详情')).not.toBeNull()
    expect(control(container, '查看 Context7 详情')).not.toBeNull()
    const catButtons = [...container.querySelectorAll('[aria-label="市场类别"] button')].map((b) => b.textContent)
    expect(catButtons).toEqual(['全部', '精选', '代码开发', '内容创作', '办公效率'])
  })
})

describe('the extensions store wiring (P04 wave: installed.plugins.empty)', () => {
  function stubController(read: ExtensionsRead) {
    const refresh = vi.fn(async () => read)
    const controller: ExtensionsController = {
      snapshot: () => ({ read }),
      subscribe: () => () => undefined,
      refresh,
    }
    return { controller, refresh }
  }

  const READ_EMPTY: ExtensionsRead = {
    kind: 'read',
    capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
    categories: {
      plugins: { state: 'read', count: 0, code: null, items: [] },
      skills: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
      connectors: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
      agents: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
    },
  }

  /**
   * The branch this pane could never reach. The wire sent the entries, the controller read them
   * and then kept only their count, so every successful read rendered "暂无已扩展" whether it held
   * three plugins or none — a non-empty read was indistinguishable from an empty one.
   */
  it('renders the entries a successful read actually carried', async () => {
    const READ_ONE: ExtensionsRead = {
      kind: 'read',
      capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      categories: {
        plugins: {
          state: 'read', count: 2, code: null,
          items: [
            { id: 'plugin:alpha', displayName: 'Alpha 插件', version: '1.2.0', origin: 'user' },
            { id: 'plugin:beta', displayName: 'Beta 插件', version: '0.4.1', origin: 'local-upload' },
          ],
        },
        skills: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
        connectors: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
        agents: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
      },
    }
    const { controller } = stubController(READ_ONE)
    const container = await mount(createElement(ExtensionsPage, { controller }))

    const rows = container.querySelectorAll('[data-extension-id]')
    expect(rows).toHaveLength(2)
    expect(container.textContent).toContain('Alpha 插件')
    expect(container.textContent).toContain('1.2.0')
    expect(container.textContent).toContain('Beta 插件')
    // The empty sentence must not appear beside real entries.
    expect(container.textContent).not.toContain('暂无已安装扩展')
    expect(tab(container, '扩展包').textContent).toContain('2')
  })

  /**
   * Through the classifier, not around it. The earlier case builds an already-classified
   * `ExtensionsRead`, so it cannot see `classifyCategory` — measured: dropping `items` there left
   * that test green. This one hands the raw wire body to `classifyExtensionsRead`.
   */
  it('keeps the entries the wire sent through classification', () => {
    const wire = {
      state: 'read',
      capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      entries: {
        plugins: { state: 'read', items: [
          { id: 'plugin:alpha', displayName: 'Alpha 插件', version: '1.2.0', origin: 'user' },
        ] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    const read = classifyExtensionsRead(wire)
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.categories.plugins.count).toBe(1)
    // The count alone is not enough: the pane lists `items`, so losing them here makes every
    // successful read render as "暂无已安装扩展".
    expect(read.categories.plugins.items).toEqual([
      { id: 'plugin:alpha', displayName: 'Alpha 插件', version: '1.2.0', origin: 'user' },
    ])
  })

  it('reads on mount and renders the observed empty copy with a real zero on the plugins tab only', async () => {
    const { controller, refresh } = stubController(READ_EMPTY)
    const container = await mount(createElement(ExtensionsPage, { controller }))
    expect(refresh).toHaveBeenCalledTimes(1)
    // The plugins tab carries the real count; the other three keep the honest dash.
    expect(tab(container, '扩展包').textContent).toContain('0')
    expect(tab(container, '技能').textContent).toContain(String(presetSkillCatalog().total))
    expect(tab(container, '连接器').textContent).toContain('4')
    expect(container.querySelector('[role="tab"][aria-label="智能体"]')).toBeNull()
    // The observed empty wording from QDR.P04.installed.plugins.empty (source.notes).
    expect(container.textContent).toContain('暂无已安装扩展')
    expect(container.textContent).toContain('从市场安装或本地上传的扩展会显示在这里。')
    // The other tabs never borrow the plugins empty copy — and never the plugins tab's code:
    // each tab answers with its OWN category's state.
    await click(tab(container, '技能'))
    expect(container.textContent).not.toContain('暂无已安装扩展')
    expect(statusNote(container).textContent).toBe('还没有安装这一类扩展，可以从市场或本地文件夹导入')
  })

  it('never renders the observed empty copy while the store is unavailable', async () => {
    const { controller } = stubController({ kind: 'unavailable', code: 'extensions-store-unavailable' })
    const container = await mount(createElement(ExtensionsPage, { controller }))
    expect(tab(container, '扩展包').textContent).toContain('—')
    expect(container.textContent).not.toContain('暂无已安装扩展')
    expect(container.textContent).not.toContain('从市场安装或本地上传的扩展会显示在这里')
    expect(statusNote(container).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
    // A refused store read without its own code keeps the same generic sentence.
    const nullCode = await mount(createElement(ExtensionsPage, { controller: stubController({ kind: 'unavailable', code: null }).controller }))
    expect(statusNote(nullCode).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
  })

  it('speaks each wire code on its own tab: a broken declaration file is a file to fix, not a feature to wait for', async () => {
    const readWith = (pluginsCode: string | null): ExtensionsRead => ({
      kind: 'read',
      capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      categories: {
        plugins: pluginsCode === null
          ? { state: 'read', count: 0, code: null, items: [] }
          : { state: 'unavailable', count: null, code: pluginsCode, items: [] },
        skills: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
        connectors: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
        agents: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
      },
    })
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['extensions-home-absent', '还没有安装这一类扩展，可以从市场或本地文件夹导入'],
      ['extensions-plugins-unreadable', '扩展配置文件打不开，请检查文件夹权限后再试'],
      ['extensions-plugins-unparseable', '扩展配置文件格式有误，请检查修改后再试'],
      ['extensions-plugins-unsupported-shape', '扩展配置格式不匹配，请对照模板修正后再试'],
      ['future-unknown-code', '扩展列表暂时没加载出来，请点「刷新」再试'],
    ]
    for (const [code, text] of cases) {
      const container = await mount(createElement(ExtensionsPage, { controller: stubController(readWith(code)).controller }))
      expect(statusNote(container).textContent, code).toBe(text)
      expect(statusNote(container).dataset.reason, code).toBe(code)
      // The plugins tab's code never bleeds into another tab's own answer.
      await click(tab(container, '连接器'))
      expect(statusNote(container).textContent, code).toBe('还没有安装这一类扩展，可以从市场或本地文件夹导入')
    }
  })

  /**
   * ADR-0383 D1/D2.6 re-earn for QDR.P04.installed.plugins.empty: no stubbed controller prop —
   * the pane runs the production `createExtensionsController()`, which captures the stubbed
   * global fetch and drives the raw wire body through `classifyExtensionsRead` into the pane.
   * Positive: an empty plugins list renders count 0 and the observed empty copy. Negative
   * controls: a non-empty list renders its entries (never the empty copy), and the route's real
   * four-key refusal body renders the service sentence (never the empty copy).
   */
  it('drives the real store controller over a stubbed global fetch through classification into the pane (QDR.P04.installed.plugins.empty)', async () => {
    let wire: unknown = {
      state: 'read',
      capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      entries: {
        plugins: { state: 'read', items: [] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    const fetcher = vi.fn(async (url: string) => Response.json(wire))
    vi.stubGlobal('fetch', fetcher)
    // Positive: the empty read reaches the pane — a real 0 with the observed empty copy.
    const empty = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/.sage/extensions'])
    expect(tab(empty, '扩展包').textContent).toContain('0')
    expect(empty.textContent).toContain('暂无已安装扩展')
    expect(empty.textContent).toContain('从市场安装或本地上传的扩展会显示在这里。')
    // Negative control 1: a non-empty read renders its entries and never the empty copy.
    wire = {
      state: 'read',
      capturedAt: '2026-10-21T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      entries: {
        plugins: { state: 'read', items: [{ id: 'plugin:alpha', displayName: 'Alpha 插件', version: '1.2.0', origin: 'user' }] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    const populated = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    expect(tab(populated, '扩展包').textContent).toContain('1')
    expect(populated.textContent).toContain('Alpha 插件')
    expect(populated.textContent).toContain('1.2.0')
    expect(populated.textContent).not.toContain('暂无已安装扩展')
    // Negative control 2: the route's named refusal (the body extensions-routes.spec pins) keeps
    // the service sentence and the honest dash — never the plugins empty copy.
    wire = { code: 'extensions-store-unavailable', stage: 'local-system', retryable: true, correlation: 'corr:w1-as-reearn' }
    const refused = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    expect(statusNote(refused).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
    expect(refused.textContent).not.toContain('暂无已安装扩展')
    expect(tab(refused, '扩展包').textContent).toContain('—')
  })

  it('drives the real store controller over a stubbed global fetch for skills, connectors, agents, and the add menus with positive and negative controls (QDR.P04.installed.skills.empty / connectors.empty / agents.empty / plugins.add.open / skills.add.open)', async () => {
    let wire: unknown = {
      state: 'read',
      capturedAt: '2026-10-25T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      entries: {
        plugins: { state: 'read', items: [] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    const fetcher = vi.fn(async () => Response.json(wire))
    vi.stubGlobal('fetch', fetcher)

    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    expect(fetcher).toHaveBeenCalledWith('/.sage/extensions', expect.any(Object))

    // 1. QDR.P04.installed.plugins.add.open over real controller
    await click(control(container, '添加扩展包'))
    const pluginMenu = container.querySelector('[role="menu"][aria-label="扩展包添加菜单"]')
    expect(pluginMenu).not.toBeNull()
    expect(pluginMenu?.textContent).toContain('通过对话创建')
    expect(pluginMenu?.textContent).toContain('从扩展市场安装')

    // 2. QDR.P04.installed.skills.empty + QDR.P04.installed.skills.add.open over real controller
    await click(tab(container, '技能'))
    expect(tab(container, '技能').textContent).toContain(String(presetSkillCatalog().total))
    // Frame 43/45: preset skills grouped by business group, each card says 用于 N 位专家.
    const preset = container.querySelector('[aria-label="预置技能"]')!
    expect(preset.querySelectorAll('.preset-skills-group')).toHaveLength(8)
    expect(preset.textContent).toContain('用于 ')
    expect(preset.textContent).toContain('位专家')
    // GAP-01: authored CJK display titles replace raw skill ids on preset cards.
    expect(preset.textContent).toContain('双向错误预算')
    expect(preset.textContent).not.toContain('p2s-agent-error-budget')
    expect(statusNote(container).textContent).toBe('还没有安装这一类扩展，可以从市场或本地文件夹导入')
    await click(control(container, '添加技能'))
    const skillMenu = container.querySelector('[role="menu"][aria-label="技能添加菜单"]')
    expect(skillMenu).not.toBeNull()
    expect(skillMenu?.textContent).toContain('通过对话创建')
    expect(skillMenu?.textContent).toContain('上传 Skill')

    // 3. QDR.P04.installed.connectors.empty over real controller
    await click(tab(container, '连接器'))
    expect(tab(container, '连接器').textContent).toContain('4')
    expect(statusNote(container).textContent).toBe('还没有安装这一类扩展，可以从市场或本地文件夹导入')

    // 4. Negative control: when the store route refuses with extensions-store-unavailable, none of the tabs show extensions-home-absent
    wire = { code: 'extensions-store-unavailable', stage: 'local-system', retryable: true, correlation: 'corr:p04-neg' }
    const refused = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    for (const label of ['技能', '连接器']) {
      await click(tab(refused, label))
      expect(statusNote(refused).textContent).toBe('扩展列表暂时没加载出来，请点「刷新」再试')
      expect(statusNote(refused).textContent).not.toContain('extensions-home-absent')
    }
  })

  it('drives the market default views (skills, plugins, connectors) over the real extensions controller with read vs unavailable negative controls (QDR.P04.market.skills.default / plugins.default / connectors.default)', async () => {
    let wire: unknown = {
      state: 'read',
      capturedAt: '2026-10-25T00:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      entries: {
        plugins: { state: 'read', items: [] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(wire)))

    const readMarket = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await click(control(readMarket, '市场'))
    const topbar = readMarket.querySelector('[aria-label="市场工具"]')!
    expect(topbar.getAttribute('data-installed-plugins-count')).toBe('0')
    expect(readMarket.querySelector('section[aria-label="扩展市场"] h1')?.textContent).toBe('发现 Plugins')
    await click(readMarket.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="技能"]') as HTMLElement)
    expect(readMarket.querySelector('section[aria-label="扩展市场"] h1')?.textContent).toBe('发现 Skills')
    expect(readMarket.querySelector('[aria-label="市场工具"]')?.getAttribute('data-installed-plugins-count')).toBe('0')
    await click(readMarket.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="连接器"]') as HTMLElement)
    expect(readMarket.querySelector('section[aria-label="扩展市场"] h1')?.textContent).toBe('发现 Connectors')
    expect(readMarket.querySelector('[aria-label="市场工具"]')?.getAttribute('data-installed-plugins-count')).toBe('0')

    // Negative control: when the extensions route refuses, data-installed-plugins-count is
    // unverified. The curated layers stay registry-driven (the store refusal does not touch
    // them); only the remote catalog feed degrades to its named unavailable.
    wire = { code: 'extensions-store-unavailable', stage: 'local-system', retryable: true, correlation: 'corr:mkt-neg' }
    const unavailMarket = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await click(control(unavailMarket, '市场'))
    expect(unavailMarket.querySelector('[aria-label="市场工具"]')?.getAttribute('data-installed-plugins-count')).toBe('unverified')
    expect(unavailMarket.querySelectorAll('section[aria-label="预装插件"] .market-snapshot-card').length).toBeGreaterThan(0)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    expect(unavailMarket.querySelector('section[aria-label="社区目录"]')?.textContent).toContain('社区目录暂时读不出来，请稍后重试。')
  })

  it('drives the market registry board plus the skills/connectors search, filter and detail states over the real extensions controller (QDR.P04.market.*)', async () => {
    const wire = {
      state: 'read',
      capturedAt: '2026-10-25T00:00:00.000Z',
      // Positive runtime fold: the generation-preinstalled Loader rows are the only evidence the
      // curated cards may cite — '运行时在位' is observed mount state, never an install claim.
      // translator rides the 0.2.1 train: the overlay row mounts it and its peers satisfy.
      runtime: {
        state: 'read',
        entries: [
          { entryId: 'loader:dsh-plugin-seller-protocol', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'ready', patchId: null, readOnlyReason: null },
          { entryId: 'loader:translator', moduleName: '@deepseek-ai/dsh-experimental-translator', enabled: true, fiberPhase: 'ready', patchId: null, readOnlyReason: null },
        ],
      },
      entries: {
        plugins: { state: 'read', items: [] },
        skills: { state: 'unavailable', code: 'extensions-home-absent' },
        connectors: { state: 'unavailable', code: 'extensions-home-absent' },
        agents: { state: 'unavailable', code: 'extensions-home-absent' },
      },
    }
    // T16: the catalog route answers its own closed DTO — the stub forks on the path so the
    // store read and the catalog read stay two distinct wire facts.
    const catalogWire = {
      state: 'read',
      capturedAt: '2026-11-14T00:00:00.000Z',
      query: '',
      total: 2,
      items: [
        {
          name: 'alpha-plugin', title: 'Alpha Plugin', description: 'alpha 描述', version: '1.0.0',
          category: '自动化', enginesDsh: '>=0.2.0-rc.2', peerStatus: 'ok',
          publishedAt: '2026-11-01T00:00:00.000Z', homepage: 'https://example.com/alpha', repository: null,
        },
        {
          name: 'beta-plugin', title: 'Beta Plugin', description: null, version: null,
          category: null, enginesDsh: null, peerStatus: 'unknown',
          publishedAt: null, homepage: null, repository: null,
        },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.startsWith('/.sage/extensions/catalog')) {
        const q = decodeURIComponent(/[?&]q=([^&]*)/.exec(url)?.[1] ?? '')
        if (q === 'sanbao-fixture-no-match-20261114') {
          return Response.json({ state: 'read', capturedAt: catalogWire.capturedAt, query: q, total: 0, items: [] })
        }
        return Response.json({ ...catalogWire, query: q })
      }
      return Response.json(wire)
    }))

    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await click(control(container, '市场'))

    // 1. T16 market.plugins.registry: three layers projected from the generated registry.
    const board = container.querySelector('section[aria-label="插件市场"]') as HTMLElement
    expect(board).not.toBeNull()
    const preinstalledSection = board.querySelector('section[aria-label="预装插件"]') as HTMLElement
    expect(preinstalledSection.querySelectorAll('.market-snapshot-card')).toHaveLength(2)
    const recommendedSection = board.querySelector('section[aria-label="推荐插件"]') as HTMLElement
    expect(recommendedSection.querySelectorAll('.market-snapshot-card')).toHaveLength(6)

    // 2. Card facts: tier/trust badges, peer compatibility, credentials and permissions are
    // all visible — no safety fact hides behind a detail page.
    const sellerCard = preinstalledSection.querySelector('[data-market-entry="dsh-plugin-seller-protocol"]') as HTMLElement
    expect(sellerCard.getAttribute('data-trust')).toBe('verified')
    expect(sellerCard.textContent).toContain('兼容 0.2.2-rc.5')
    expect(sellerCard.textContent).toContain('凭据')
    // T16 runtime fold: observed Loader rows render as mount evidence — never an install claim.
    expect(sellerCard.textContent).toContain('运行时在位')
    const translatorCard = preinstalledSection.querySelector('[data-market-entry="dsh-experimental-translator"]') as HTMLElement
    expect(translatorCard.getAttribute('data-trust')).toBe('official')
    // Pin 0.2.1 unblocked translator: the npm train package mounts and its exact-pinned
    // peers satisfy — the card must now say compatible and mounted instead of blocked.
    expect(translatorCard.textContent).toContain('兼容 0.2.2-rc.5')
    expect(translatorCard.textContent).toContain('运行时在位')
    const imCard = recommendedSection.querySelector('[data-market-entry="@xmanrui/dsh-im"]') as HTMLElement
    expect(imCard.textContent).toContain('兼容性待验证')
    expect(imCard.textContent).toContain('pluginManager.inspect')

    // 3. Honest install disclosure: mounted preinstalled cards disable the install
    // affordance (已装载) — never a fake success either direction.
    expect(control(sellerCard as HTMLElement, 'Seller Protocol 已装载').disabled).toBe(true)
    expect(sellerCard.textContent).not.toContain('安装动作未接线')
    expect(control(translatorCard as HTMLElement, 'Translator 已装载').disabled).toBe(true)
    expect(translatorCard.textContent).not.toContain('安装动作未接线')

    // 4. Catalog feed: the proxied CDN slice renders with peer badges after the debounce.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    const catalogSection = board.querySelector('section[aria-label="社区目录"]') as HTMLElement
    expect(catalogSection.textContent).toContain('匹配 2 条')
    const alphaCard = catalogSection.querySelector('[data-market-entry="alpha-plugin"]') as HTMLElement
    expect(alphaCard.textContent).toContain('兼容 0.2.2-rc.5')
    const betaCard = catalogSection.querySelector('[data-market-entry="beta-plugin"]') as HTMLElement
    expect(betaCard.textContent).toContain('兼容性待验证')

    // 5. The shared market search filters curated cards locally (catalog refetches on query).
    const marketSearch = container.querySelector<HTMLInputElement>('input[aria-label="搜索市场"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(marketSearch, 'sanbao-fixture-no-match-20261114')
    await act(async () => { marketSearch.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    expect(preinstalledSection.querySelectorAll('.market-snapshot-card')).toHaveLength(0)
    expect(catalogSection.textContent).toContain('没有匹配的目录条目')
    await click(control(container, '清空市场搜索'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })

    // Switch to Skills market
    await click(container.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="技能"]') as HTMLElement)

    // 6. QDR.P04.market.skills.featured
    const featuredBtn = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="市场类别"] button')].find(b => b.textContent === '精选')!
    await click(featuredBtn)
    expect(featuredBtn.getAttribute('aria-pressed')).toBe('true')
    expect(container.textContent).toContain('创建计划')

    // Reset to 全部 and test 7. QDR.P04.market.skills.latest
    const allBtn = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="市场类别"] button')].find(b => b.textContent === '全部')!
    await click(allBtn)
    const latestBtn = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="市场排序"] button')].find(b => b.textContent === '最新')!
    await click(latestBtn)
    expect(latestBtn.getAttribute('aria-pressed')).toBe('true')
    expect(container.textContent).toContain('夸克｜图片转 Excel')
    const hotBtn = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="市场排序"] button')].find(b => b.textContent === '热门')!
    await click(hotBtn)

    // 8. QDR.P04.market.skills.search.match & 9. QDR.P04.market.skills.search.empty
    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索市场"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '深入研究')
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(container.querySelectorAll('.market-snapshot-card')).toHaveLength(1)
    expect(container.textContent).toContain('深入研究')

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'sanbao-fixture-no-match-20260921')
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(container.querySelector('[aria-label="没有匹配的扩展"]')).not.toBeNull()
    await click(control(container, '清空市场搜索'))

    // 10. QDR.P04.market.skills.deep-research.detail
    await click(control(container, '查看 深入研究 详情'))
    expect(container.querySelector('section[aria-label="深入研究技能详情"]')).not.toBeNull()
    expect(container.textContent).toContain('Decision Tree')
    await click(control(container, '返回技能市场'))

    // 11. QDR.P04.market.connectors.github.detail
    await click(container.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="连接器"]') as HTMLElement)
    await click(control(container, '查看 GitHub 详情'))
    expect(container.querySelector('section[aria-label="GitHub连接器详情"]')).not.toBeNull()
    expect(container.textContent).toContain('https://api.githubcopilot.com/mcp/')
    await click(control(container, '返回连接器市场'))
  })
})

describe('installed-extension matrix cards and full-page details (ADR-0491 D12)', () => {
  it('renders preset skills as matrix cards and opens the full-page skill detail', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(tab(container, '技能'))
    const preset = container.querySelector('[aria-label="预置技能"]')!
    const cards = preset.querySelectorAll('.market-snapshot-card')
    expect(cards.length).toBeGreaterThan(200)
    const first = cards[0]!
    expect(first.querySelector('.market-badge')?.textContent).toBe('预置')
    expect(first.textContent).toContain('位专家')
    expect(first.querySelector('button[aria-label^="查看 "]')).not.toBeNull()
    // A skill with an SOP brief shows the 有 SOP badge and the SOP section in its detail.
    const withSop = [...presetSkillCatalog().byId.values()].find((s) => s.hasSop)!
    const sopCard = container.querySelector(`article[data-extension-id="${withSop.id}"]`)!
    expect(sopCard.textContent).toContain('有 SOP')
    await click(sopCard.querySelector('button[aria-label^="查看 "]') as HTMLElement)
    const detail = container.querySelector(`section[aria-label="技能详情 ${withSop.title}"]`)
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('使用专家')
    expect(detail!.textContent).toContain('SOP 简报')
    await click(control(container, '返回技能'))
    expect(container.querySelector('[aria-label="预置技能"]')).not.toBeNull()
  })

  it('renders the four built-in connectors as cards and opens the tool-contract detail', async () => {
    const container = await mount(createElement(ExtensionsPage))
    await click(tab(container, '连接器'))
    const grid = container.querySelector('[aria-label="内置连接器列表"]')!
    expect(grid.querySelectorAll('.market-snapshot-card')).toHaveLength(4)
    expect(container.textContent).toContain('GitHub')
    expect(container.textContent).toContain('未配置')
    const card = container.querySelector('article[data-extension-id="mcp:github"]')!
    await click(card.querySelector('button[aria-label="查看 GitHub 详情"]') as HTMLElement)
    const detail = container.querySelector('section[aria-label="GitHub连接器详情"]')!
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('search_repositories')
    expect(detail!.textContent).toContain('get_file_contents')
    expect(detail!.textContent).toContain('未配置')
    // The detail's configure entry returns to the list with the MCP form open.
    await click(control(container, '配置此连接器'))
    expect(container.querySelector('[aria-label="添加自定义 MCP"]')).not.toBeNull()
    await click(control(container, '取消'))
    await click(tab(container, '连接器'))
    const cardAgain = container.querySelector('article[data-extension-id="mcp:github"]')!
    await click(cardAgain.querySelector('button[aria-label="查看 GitHub 详情"]') as HTMLElement)
    await click(control(container, '返回连接器'))
    expect(container.querySelector('[aria-label="内置连接器"]')).not.toBeNull()
  })

  it('renders saved MCP servers as cards with state badges and opens the server detail', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read', mountNote: '下次启动时挂载',
          servers: [{ id: 'srv-1', serverName: 'github-prod', transport: 'streamable-http', state: 'mounted', tools: ['search_repositories', 'get_file_contents'] }],
        })
      }
      if (url === '/.sage/extensions') {
        return Response.json({
          state: 'read', capturedAt: '2026-11-17T00:00:00.000Z',
          runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
          entries: {
            plugins: { state: 'unavailable', code: 'extensions-home-absent' },
            skills: { state: 'unavailable', code: 'extensions-home-absent' },
            connectors: { state: 'unavailable', code: 'extensions-home-absent' },
            agents: { state: 'unavailable', code: 'extensions-home-absent' },
          },
        })
      }
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    }))
    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await click(tab(container, '连接器'))
    await act(async () => { await Promise.resolve() })
    const section = container.querySelector('[aria-label="已保存的连接"]')!
    expect(section.textContent).toContain('github-prod')
    expect(section.textContent).toContain('已挂载')
    const card = container.querySelector('article[data-extension-id="srv-1"]')!
    await click(card.querySelector('button[aria-label="查看 github-prod 详情"]') as HTMLElement)
    const detail = container.querySelector('section[aria-label="github-prod 连接器详情"]')!
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('streamable-http')
    expect(detail!.textContent).toContain('search_repositories')
    await click(control(container, '返回连接器'))
    expect(container.querySelector('[aria-label="已保存的连接"]')).not.toBeNull()
  })

  it('opens installed-entry detail and removes a local declaration', async () => {
    window.name = `sage-settings-session:${JSON.stringify({
      sageLocalExtensions: { 技能: [{ id: 'skill:local-1', displayName: '本地技能甲', version: '0.1.0', origin: 'user' }] },
    })}`
    const container = await mount(createElement(ExtensionsPage))
    window.name = ''
    await click(tab(container, '技能'))
    const card = container.querySelector('article[data-extension-id="skill:local-1"]')!
    expect(card).not.toBeNull()
    expect(card.textContent).toContain('本机声明')
    await click(card.querySelector('button[aria-label="查看 本地技能甲 详情"]') as HTMLElement)
    const detail = container.querySelector('section[aria-label="本地技能甲详情"]')!
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('skill:local-1')
    expect(detail!.textContent).toContain('本机声明')
    await click(control(container, '移除扩展 本地技能甲'))
    expect(container.querySelector('article[data-extension-id="skill:local-1"]')).toBeNull()
    expect(container.querySelector('[aria-label="预置技能"]')).not.toBeNull()
  })
})

describe('market detail install receipts (W4 / ADR-0509)', () => {
  // The snapshot grid only renders once the store read verifies (installedPluginsCount is a
  // real count, never assumed), so the stub answers the extensions read with a plugins
  // category that read successfully — empty items still verify the store.
  const extensionsWire = {
    state: 'read',
    capturedAt: '2026-11-20T00:00:00.000Z',
    runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
    entries: {
      plugins: { state: 'read', items: [] },
      skills: { state: 'unavailable', code: 'extensions-home-absent' },
      connectors: { state: 'unavailable', code: 'extensions-home-absent' },
      agents: { state: 'unavailable', code: 'extensions-home-absent' },
    },
  }
  const extensionsFetch = (knowledge: (init?: RequestInit) => Response | Promise<Response>) =>
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') return knowledge(init)
      if (url === '/.sage/extensions') return Response.json(extensionsWire)
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    })
  const openSkillDetail = async (container: HTMLElement) => {
    await click(tab(container, '技能'))
    await click(control(container, '市场'))
    const market = container.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    const search = market.querySelector<HTMLInputElement>('input[aria-label="搜索市场"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '深入研究')
    await act(async () => { search.dispatchEvent(new Event('input', { bubbles: true })) })
    await click(control(market, '查看 深入研究 详情'))
    return container.querySelector('section[aria-label="深入研究技能详情"]') as HTMLElement
  }
  const mountPage = async () => {
    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await act(async () => { await Promise.resolve() })
    return container
  }
  const flushKnowledgeWrite = async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  }

  it('installs the deep-research bundle through the governed write — catalogRef on the wire, no bytes', async () => {
    const bodies: unknown[] = []
    vi.stubGlobal('fetch', extensionsFetch((init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({ state: 'saved', baseId: 'ext-declaration' })
    }))
    const container = await mountPage()
    const detail = await openSkillDetail(container)
    await click(control(detail, '获取 深入研究'))
    await flushKnowledgeWrite()
    expect(bodies).toHaveLength(1)
    const body = bodies[0] as Record<string, unknown>
    expect(body).toMatchObject({ kind: 'install-extension', category: 'skills', id: 'deep-research', displayName: '深入研究', catalogRef: 'deep-research' })
    // BR-65: first-party market payloads resolve in main — the wire carries no file bytes.
    expect(body.files).toBeUndefined()
    expect(body.sources).toBeUndefined()
    const note = detail.querySelector('[role="status"]')!
    expect(note.textContent).toContain('已安装「深入研究」')
    expect(note.textContent).toContain('刷新后可在输入框选择使用')
    expect(note.textContent).not.toContain('能力本体不可用')
    expect(note.textContent).not.toContain('知识库登记进行中')
  })

  it('surfaces the named refusal when the skill install is refused', async () => {
    vi.stubGlobal('fetch', extensionsFetch(() =>
      Response.json({ state: 'rejected', code: 'skill-id-refused', message: '技能标识不是合法的包目录名' })))
    const container = await mountPage()
    const detail = await openSkillDetail(container)
    await click(control(detail, '获取 深入研究'))
    await flushKnowledgeWrite()
    const note = detail.querySelector('[role="status"]')!
    expect(note.textContent).toContain('安装没成功')
    expect(note.textContent).not.toContain('已安装「深入研究」')
    expect(note.textContent).not.toContain('能力本体不可用')
  })
})

describe('connector market install writes a real MCP row (W9-B-1 / ADR-0517)', () => {
  const extensionsWire = {
    state: 'read',
    capturedAt: '2026-11-21T00:00:00.000Z',
    runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
    entries: {
      plugins: { state: 'read', items: [] },
      skills: { state: 'unavailable', code: 'extensions-home-absent' },
      connectors: { state: 'unavailable', code: 'extensions-home-absent' },
      agents: { state: 'unavailable', code: 'extensions-home-absent' },
    },
  }
  const mcpFetch = (mcp: (init?: RequestInit) => Response | Promise<Response>) => {
    const calls: { url: string; method: string; body: unknown }[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
      if (url === '/.sage/extensions/mcp' && method === 'POST') return mcp(init)
      if (url === '/.sage/extensions') return Response.json(extensionsWire)
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    })
    return { calls, fetcher }
  }
  const openGithubDetail = async (container: HTMLElement) => {
    await click(control(container, '市场'))
    const market = container.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    await click(market.querySelector('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="连接器"]') as HTMLElement)
    await click(control(market, '查看 GitHub 详情'))
    return container.querySelector('section[aria-label="GitHub连接器详情"]') as HTMLElement
  }
  const mountPage = async () => {
    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await act(async () => { await Promise.resolve() })
    return container
  }

  it('saves one real mcp-client row on 获取 — never a declaration or knowledge write', async () => {
    const { calls, fetcher } = mcpFetch(() => Response.json({
      state: 'saved',
      server: { id: 'mcp-client-github', serverName: 'github', transport: 'streamable-http', state: 'saved', tools: [] },
    }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const detail = await openGithubDetail(container)
    // Honest transport/auth copy — no OAuth claim the client cannot honour.
    expect(detail.textContent).toContain('Streamable HTTP')
    expect(detail.textContent).toContain('Authorization 请求头')
    expect(detail.textContent).not.toContain('OAuth')
    await click(control(detail, '获取 GitHub'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    const posts = calls.filter((call) => call.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]!.url).toBe('/.sage/extensions/mcp')
    expect(posts[0]!.body).toEqual({
      action: 'save',
      serverName: 'github',
      transport: 'streamable-http',
      url: 'https://api.githubcopilot.com/mcp/',
    })
    const note = detail.querySelector('[role="status"]')!
    expect(note.textContent).toContain('已保存 github')
    expect(note.textContent).toContain('重启应用后生效')
    expect(note.textContent).toContain('访问密钥')
    expect(note.textContent).not.toContain('知识库')
    expect(note.textContent).not.toContain('能力本体不可用')
  })

  it('surfaces the named refusal when the MCP save is refused', async () => {
    const { calls, fetcher } = mcpFetch(() =>
      Response.json({ state: 'refused', code: 'mcp-name-taken' }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const detail = await openGithubDetail(container)
    await click(control(detail, '获取 GitHub'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    const note = detail.querySelector('[role="status"]')!
    expect(note.textContent).toContain('保存没成功')
    expect(note.textContent).toContain('已经存在相同内容')
    expect(note.textContent).not.toContain('已保存 github')
  })

  it('surfaces the named unavailable when the MCP route cannot be read', async () => {
    const { fetcher } = mcpFetch(() =>
      Response.json({ state: 'unavailable', code: 'mcp-layer-unreadable' }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const detail = await openGithubDetail(container)
    await click(control(detail, '获取 GitHub'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    const note = detail.querySelector('[role="status"]')!
    expect(note.textContent).toContain('工具连接服务暂时连不上')
    expect(note.textContent).toContain('本次没有保存')
  })
})

describe('market catalog payload discipline (W9-B-3 / ADR-0517 D5)', () => {
  const wire = {
    state: 'read',
    capturedAt: '2026-11-21T00:00:00.000Z',
    runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
    entries: {
      plugins: { state: 'read', items: [] },
      skills: { state: 'unavailable', code: 'extensions-home-absent' },
      connectors: { state: 'unavailable', code: 'extensions-home-absent' },
      agents: { state: 'unavailable', code: 'extensions-home-absent' },
    },
  }
  const mountMarket = async (kindLabel: string) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/extensions') return Response.json(wire)
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    }))
    const container = await mount(createElement(ExtensionsPage, { controller: createExtensionsController() }))
    await act(async () => { await Promise.resolve() })
    await click(control(container, '市场'))
    const market = container.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    await click(market.querySelector(`[role="tab"][aria-label="${kindLabel}"]`) as HTMLElement)
    return market
  }

  it('curated skills carry governed detail pages while coming-soon skill entries render no detail or install affordance', async () => {
    const market = await mountMarket('技能')
    expect(control(market, '查看 深入研究 详情')).not.toBeNull()
    expect(control(market, '查看 技术图表生成 详情')).not.toBeNull()
    // Switch to 最新 sort to verify the explicit payload-less coming-soon entry stays unconnected
    const latestSortBtn = [...market.querySelectorAll<HTMLButtonElement>('[aria-label="市场排序"] button')]
      .find((b) => b.textContent === '最新')!
    await click(latestSortBtn)
    expect(market.textContent).toContain('跨仓私有工作流（即将开放）')
    expect(market.querySelector('button[aria-label="查看 跨仓私有工作流（即将开放） 详情"]')).toBeNull()
    expect(market.querySelector('button[aria-label="获取 跨仓私有工作流（即将开放）"]')).toBeNull()
  })

  it('GitHub and Context7 carry governed details & inline Frame 46 token binding without coming-soon placeholders', async () => {
    const market = await mountMarket('连接器')
    const names = [...market.querySelectorAll<HTMLElement>('.market-snapshot-card')]
      .map((card) => card.querySelector('strong')?.textContent)
    expect(names).toEqual(['GitHub', 'Context7'])
    expect(control(market, '查看 GitHub 详情')).not.toBeNull()
    expect(control(market, '查看 Context7 详情')).not.toBeNull()
    expect(market.textContent).not.toContain('企业网盘同步（即将开放）')
  })
})

describe('local skill folder import — main-owned pick + token (BR-65)', () => {
  const extensionsWire = {
    state: 'read',
    capturedAt: '2026-11-21T00:00:00.000Z',
    runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
    entries: {
      plugins: { state: 'read', items: [] },
      skills: { state: 'unavailable', code: 'extensions-home-absent' },
      connectors: { state: 'unavailable', code: 'extensions-home-absent' },
      agents: { state: 'unavailable', code: 'extensions-home-absent' },
    },
  }
  const PICKED = {
    state: 'picked', dirName: 'weekly-report', id: 'weekly-report', version: '2.1.0',
    fileCount: 2, skipped: ['说明.md'], token: 'nonce-abc',
  }
  const knowledgeFetch = (pick: unknown = PICKED) => {
    const bodies: Record<string, unknown>[] = []
    const pickCalls: unknown[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return Response.json({ state: 'saved', baseId: 'ext-declaration' })
      }
      if (url === '/.sage/extensions/skill-source-pick' && init?.method === 'POST') {
        pickCalls.push(JSON.parse(String(init.body)))
        return Response.json(pick)
      }
      if (url === '/.sage/extensions') return Response.json(extensionsWire)
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    })
    return { bodies, pickCalls, fetcher }
  }
  const mountPage = async () => {
    const container = await mount(createElement(ExtensionsPage, { onUseSkill: () => {} }))
    await act(async () => { await Promise.resolve() })
    return container
  }
  const openSkillForm = async (container: HTMLElement) => {
    await click(tab(container, '技能'))
    await click(control(container, '添加技能'))
    await click(container.querySelector('[role="menuitem"][aria-label="技能添加 上传 Skill"]') as HTMLElement)
    return container.querySelector('section[aria-label="登记本机技能"]') as HTMLElement
  }

  it('installs a picked skill folder through install-extension — sourceToken on the wire, no bytes or paths', async () => {
    const { bodies, pickCalls, fetcher } = knowledgeFetch()
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const form = await openSkillForm(container)
    // BR-65: Electron ≥32 removed File.path and the window has no preload — the
    // renderer cannot read the folder, so there is no file input at all.
    expect(form.querySelector('input[type="file"]')).toBeNull()
    await click(control(form, '选择技能文件夹'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(pickCalls).toEqual([{}])
    const note = form.querySelector('[role="status"]')!
    expect(note.textContent).toContain('已读取「weekly-report」')
    expect(note.textContent).toContain('2 个文件')
    expect(note.textContent).toContain('跳过 1 个')
    expect((form.querySelector<HTMLInputElement>('input[aria-label="本机技能名称"]')!).value).toBe('weekly-report')
    expect((form.querySelector<HTMLInputElement>('input[aria-label="本机技能标识"]')!).value).toBe('weekly-report')
    await click(control(form, '保存到本机'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(bodies).toHaveLength(1)
    const body = bodies[0]!
    expect(body).toMatchObject({
      kind: 'install-extension', category: 'skills', id: 'weekly-report',
      displayName: 'weekly-report', version: '2.1.0', sourceToken: 'nonce-abc',
    })
    // The wire carries only the opaque nonce — main re-reads and re-admits the bundle.
    expect(body.files).toBeUndefined()
    expect(body.sources).toBeUndefined()
    expect(body.catalogRef).toBeUndefined()
  })

  it('surfaces the pick refusal under its named reason and keeps save disabled', async () => {
    const { bodies, fetcher } = knowledgeFetch({ state: 'refused', code: 'skill-manifest-missing' })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const form = await openSkillForm(container)
    await click(control(form, '选择技能文件夹'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    const note = form.querySelector('[role="status"]')!
    expect(note.textContent).toContain('技能文件夹未生效')
    expect(control(form, '保存到本机').disabled).toBe(true)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(bodies).toHaveLength(0)
  })

  it('a cancelled pick writes no note and no write', async () => {
    const { bodies, fetcher } = knowledgeFetch({ state: 'cancelled' })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    const form = await openSkillForm(container)
    await click(control(form, '选择技能文件夹'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(form.querySelector('[role="status"]')?.textContent ?? '').not.toContain('已读取')
    expect(control(form, '保存到本机').disabled).toBe(true)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(bodies).toHaveLength(0)
  })

  it('redirects plugin market install directly to the unified plugin market instead of opening a fake local form', async () => {
    const { fetcher } = knowledgeFetch()
    vi.stubGlobal('fetch', fetcher)
    const container = await mountPage()
    await click(control(container, '添加扩展包'))
    await click(container.querySelector('[role="menuitem"][aria-label="扩展包添加 从扩展市场安装"]') as HTMLElement)
    expect(container.querySelector('section[aria-label="登记本机插件"]')).toBeNull()
    const market = container.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    expect(market).not.toBeNull()
    expect(market.querySelector('[role="tab"][aria-label="扩展包"]')?.getAttribute('aria-selected')).toBe('true')
  })
})
