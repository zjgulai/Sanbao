/** @vitest-environment jsdom */
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Instrument ownership for entry cleanup, but render every component with the real React root.
vi.mock('react-dom/client', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dom/client')>()
  return { ...actual, createRoot: vi.fn(actual.createRoot) }
})

import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead, type DesktopWorkspaceList } from '../../src/product/app/desktop/client/client.js'
import { createDevicePreferencesController, type DevicePreferencesController, type DevicePreferencesState } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopPage, MatterSection } from '../../src/product/app/desktop/page.js'
import type { DesktopReadState } from '../../src/product/app/desktop/session/session-controller.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []
const blocked: DesktopRead = { kind: 'blocked', code: 'projection-read-unavailable' }
const ready: DesktopRead = { kind: 'read', runtime: { status: 'ready', message: '运行时已连接', retryable: false } }
const requests = vi.fn()
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function mount(
  readState: () => Promise<DesktopRead>,
  readBootstrap: () => Promise<DesktopBootstrapRead> = unavailableBootstrap,
  preferencesController: DevicePreferencesController = inertPreferencesController,
) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (read: () => Promise<DesktopRead>) => {
    act(() => { root.render(createElement(DesktopPage, { readState: read, readBootstrap, preferencesController })) })
  }
  render(readState)
  const unmount = () => { act(() => { root.unmount() }); container.remove() }
  cleanups.push(unmount)
  return { container, render }
}

function node<T extends HTMLElement = HTMLElement>(container: HTMLElement, selector: string): T {
  const found = container.querySelector<T>(selector)
  expect(found, selector).not.toBeNull()
  return found!
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

function click(element: HTMLElement): void {
  act(() => { element.click() })
}

function write(container: HTMLElement, value: string): HTMLTextAreaElement {
  const input = node<HTMLTextAreaElement>(container, 'textarea[aria-label="任务输入"]')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
  return input
}

/** Type into one labelled control inside a scope. Input and textarea have separate prototypes,
 *  so the setter is picked from the element's own class rather than assumed. */
function writeInto(scope: HTMLElement, label: string, value: string): HTMLElement {
  const field = node<HTMLInputElement | HTMLTextAreaElement>(scope, `[aria-label="${label}"]`)
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value)
  act(() => { field.dispatchEvent(new Event('input', { bubbles: true })) })
  return field
}

function key(element: HTMLElement, keyValue: string, options: KeyboardEventInit = {}): KeyboardEvent {
  element.focus()
  const event = new KeyboardEvent('keydown', { key: keyValue, bubbles: true, cancelable: true, ...options })
  act(() => { document.activeElement!.dispatchEvent(event) })
  return event
}

async function settle(): Promise<void> {
  await act(async () => { await Promise.resolve() })
}

/** S001: a signed-out mount opens the login surface; the shell — and its account menu — is one
 *  explicit trial-entry click away. Tests that exercise signed-out shell features enter through
 *  it first, the same path a real trial user takes. */
async function enterTrialEntry(container: HTMLElement): Promise<void> {
  await act(async () => { button(container, '先试用，不登录').click() })
  await settle()
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  requests.mockReset()
  vi.stubGlobal('fetch', requests)
  document.documentElement.dataset.sageThemeEffective = 'unknown'
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
  delete document.documentElement.dataset.sageThemeRequested
  delete document.documentElement.dataset.sageThemeEffective
  delete document.documentElement.dataset.sageDensity
})

describe('T01 complete desktop visual structure and honest read states', () => {
  it('uses the production read client by default and exposes its denial without a business request', async () => {
    requests.mockResolvedValue(new Response(JSON.stringify({ code: 'projection-read-unavailable', stage: 'read-policy', retryable: true, correlation: 'test' }), { status: 200 }))
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    await act(async () => { root.render(createElement(DesktopPage)) })
    expect(container.querySelector('[data-desktop-read="blocked"]')).not.toBeNull()
    // 桌面审计 F-003 族：原始码不进正文，留在 data-reason 供诊断。
    expect(node(container, '#desktop-read-status').textContent).not.toContain('projection-read-unavailable')
    expect(node(container, '#desktop-read-status').querySelector('[data-reason="projection-read-unavailable"]')).not.toBeNull()
    write(container, '保持本地')
    click(button(container, '发送任务'))
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('保持本地')
    // The two T02 readers plus the independent device-preferences controller run at mount.
    expect(requests).toHaveBeenCalledTimes(3)
    const stateCalls = requests.mock.calls.filter((call) => call[0] === '/.sage/state')
    expect(stateCalls).toHaveLength(1)
    expect(stateCalls[0]?.[1]?.method).toBe('GET')
    const bootstrapCalls = requests.mock.calls.filter((call) => call[0] === '/.sage/bootstrap')
    expect(bootstrapCalls).toHaveLength(1)
    expect(bootstrapCalls[0]?.[1]?.method).toBe('GET')
    const preferenceCalls = requests.mock.calls.filter((call) => call[0] === '/.sage/device-preferences')
    expect(preferenceCalls).toHaveLength(1)
    expect(preferenceCalls[0]?.[1]?.method).toBe('GET')
  })

  it('collapses and expands the sidebar without hiding the draft or losing named navigation', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, '折叠侧栏时保留')
    click(button(container, '收起侧栏'))
    expect(node(container, '#desktop-sidebar-content').hidden).toBe(true)
    expect(input.value).toBe('折叠侧栏时保留')
    click(button(container, '展开侧栏'))
    expect(node(container, '#desktop-sidebar-content').hidden).toBe(false)
    expect(node(container, 'aside').textContent).toContain('知识中心')
    expect(input.value).toBe('折叠侧栏时保留')
  })

  it('returns search to the page it was opened from (BR-05)', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    click(button(container, '知识中心'))
    click(button(container, '搜索'))
    await settle()
    // The overlay keeps the source page mounted underneath.
    expect(button(container, '知识中心').getAttribute('aria-current')).toBe('page')
    expect(container.querySelector('[role="dialog"][aria-label="全局命令面板"]')).not.toBeNull()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(button(container, '知识中心').getAttribute('aria-current')).toBe('page')

    // The ⌘K route records the same return page as the sidebar row.
    click(button(container, '专家'))
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })) })
    await settle()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(button(container, '专家').getAttribute('aria-current')).toBe('page')

    // Mouse users get the same return path through the visible Esc close button.
    click(button(container, '知识中心'))
    click(button(container, '搜索'))
    await settle()
    click(button(container, '关闭命令面板'))
    expect(button(container, '知识中心').getAttribute('aria-current')).toBe('page')
  })


  it('dispatches a saved shortcut after the settings read and ignores IME composition (BR-41)', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/settings' && (init?.method ?? 'GET') === 'GET') {
        return Response.json({
          state: 'read',
          savedAt: '2026-11-27T00:00:00.000Z',
          families: {
            general: {},
            shortcuts: { bindings: [{ command: '搜索', keys: '⌘ + Shift + K' }] },
            usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [] },
          },
        })
      }
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => classifyDesktopState(workspacePayload(['workspace:one'])))
    await settle()
    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    await settle()
    click(button(container, '设置项 快捷键'))
    await settle()
    expect(fetcher.mock.calls.some(([url, init]) => url === '/.sage/settings' && (init?.method ?? 'GET') === 'GET')).toBe(true)
    click(button(container, '新任务'))
    await settle()

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, shiftKey: true, bubbles: true })) })
    await settle()
    expect(container.querySelector('[role="dialog"][aria-label="全局命令面板"]')).not.toBeNull()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await settle()

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, shiftKey: true, isComposing: true, bubbles: true })) })
    await settle()
    expect(container.querySelector('[role="dialog"][aria-label="全局命令面板"]')).toBeNull()
  })


  it('orders the sidebar into 工作 and 资源 semantic groups without duplicating 进行中 below the divider (SUI-05)', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const labels = Array.from(container.querySelectorAll('.sidebar-content .sidebar-row')).map(item => item.getAttribute('aria-label'))
    // ADR-0653 D2 (2026-12-12): 工作流 leads the 工作 group per the Stitch SageOS 2.7 contract.
    expect(labels.slice(0, 10)).toEqual(['新任务', '搜索', '工作流', '进行中', '收件', '成果', '专家', '知识中心', '扩展', '自动化'])
    expect(labels.filter(label => label === '进行中')).toHaveLength(1)
    const groupLabels = Array.from(container.querySelectorAll('.sidebar-content .sidebar-group-label')).map(item => item.textContent)
    expect(groupLabels).toEqual(['工作', '资源'])
  })

  it('restores focus to 搜索 button on close, toggles mobile-expanded on narrow ⌘\\, and compacts AccountEntry plan status (SUI-05)', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const searchBtn = button(container, '搜索')
    searchBtn.focus()
    click(searchBtn)
    await settle()
    expect(container.querySelector('[role="dialog"][aria-label="全局命令面板"]')).not.toBeNull()
    click(button(container, '关闭命令面板'))
    expect(document.activeElement).toBe(searchBtn)

    click(button(container, '账号与设置'))
    const menu = node(container, '#sage-account-menu')
    expect(menu.querySelector('.sg-plan')).toBeNull()
    expect(menu.textContent).toContain('套餐状态：账户服务即将支持')

    const prevWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })
      act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', metaKey: true, bubbles: true })) })
      expect(node(container, '.product-sidebar').classList.contains('mobile-expanded')).toBe(true)
      expect(Array.from(container.querySelectorAll('.sidebar-content .sidebar-group-label')).map(n => n.textContent)).toEqual(['工作', '资源'])
      act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', metaKey: true, bubbles: true })) })
      expect(node(container, '.product-sidebar').classList.contains('mobile-expanded')).toBe(false)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: prevWidth })
    }
  })


  it('keeps suggestions local and does not replace a nonempty draft', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    click(button(container, '评估一个新市场的进入机会'))
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toContain('帮我评估一个新市场的进入机会')
    write(container, '自己的版本')
    click(button(container, '归纳竞品近 3 个月的差评'))
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('自己的版本')
    expect(node(container, '.composer-local-note').textContent).toContain('不会覆盖')
    expect(requests).not.toHaveBeenCalled()
  })

  it('keeps the full sidebar, home area and composer while the initial read is pending', async () => {
    const pending = deferred<DesktopRead>()
    const { container } = mount(() => pending.promise)
    await settle()
    expect(container.textContent).toContain('正在连接本机服务')
    expect(container.querySelector('[data-desktop-read="loading"]')).not.toBeNull()
    for (const label of ['新任务', '搜索', '工作区', '知识中心', '自动化', '扩展', '账号与设置']) {
      expect(node(container, 'aside').textContent).toContain(label)
    }
    // ADR-0438 D3/D4 + ADR-0448 Q1-A: the mode tabs and the 站点 / 运行模式 rows are not in the
    // Figma final (0 hits in 104 frames). Until 2026-11-09 this test pinned them as REQUIRED, which is
    // why three cleanup batches could not remove them — a deletion went red here first.
    for (const retired of ['编程', '通用', '站点', '运行模式']) {
      expect(node(container, 'aside').textContent, retired).not.toContain(retired)
    }
    expect(container.querySelector('.mode-tabs')).toBeNull()
    // P1-T7: the default desktop carries no hero copy; the observed brand line is retired here.
    expect(container.querySelector('.welcome-heading h1')).toBeNull()
    expect(container.textContent).not.toContain('不止于编程')
    expect(container.textContent).not.toContain('你好，欢迎来到 Sage。')
    expect(container.querySelector('.welcome-content .activity-card')).toBeNull()
    expect(container.querySelector('.home-composer .composer textarea')).not.toBeNull()
    expect(container.querySelector('.composer-toolbar .composer-tools')).not.toBeNull()
    // ADR-0448 D4/D5: the composer carries no context chip row (工作区待接入 / 运行模式 / 模型凭据).
    expect(container.querySelector('.composer-context')).toBeNull()
    expect(container.querySelector('.heatmap span, .sidebar-task, [data-observation]')).toBeNull()
    expect(container.textContent).not.toMatch(/paper-plane|292 Credits|原型虚构账号|三宝设计团队|UI 原型规划|demo\.html/)
    expect(document.documentElement.dataset.sageThemeEffective).toBe('unknown')
    expect(requests).not.toHaveBeenCalled()
  })

  it('renders no hero copy on the default desktop (P1-T7)', async () => {
    const { container } = await mount(async () => snapshot())
    // The observed Qoder brand line is retired from the default desktop; the matrix wants a
    // matter workbench entry, and the frozen tone forbids display-level hero copy.
    expect(container.querySelector('.welcome-heading h1')).toBeNull()
    expect(container.textContent).not.toContain('不止于编程')
    expect(container.textContent).not.toContain('你好，欢迎来到 Sage。')
    // The brand stamp stays: this ticket removes copy, not the existing decoration.
    expect(container.querySelector('.welcome-heading')).not.toBeNull()
  })

  it('renders a denial as blocked rather than signed-out, model readiness or an empty activity history', async () => {
    const read = deferred<DesktopRead>()
    const { container } = mount(() => read.promise)
    const input = write(container, '不要丢失的草稿')
    await act(async () => { read.resolve(blocked) })
    expect(container.querySelector('[data-desktop-read="blocked"]')).not.toBeNull()
    expect(node(container, '#desktop-read-status').textContent).toContain('连接异常')
    // 桌面审计 F-003 族：原始码不进正文，留在 data-reason 供诊断。
    expect(node(container, '#desktop-read-status').textContent).not.toContain('projection-read-unavailable')
    expect(node(container, '#desktop-read-status').querySelector('[data-reason="projection-read-unavailable"]')).not.toBeNull()
    expect(container.textContent).not.toMatch(/未登录|请先登录|模型已就绪|没有会话|已发送/)
    expect(input.value).toBe('不要丢失的草稿')
  })

  it('names the recoverable action for projection-read-stale instead of only echoing the code', async () => {
    // ADR-0401 exposed this: a failed turn gives the matter a new revision, so the cached context
    // generation goes stale and EVERY projection read is refused. "重新读取" cannot fix it — the
    // generation is what moved — so the surface must name re-selecting the matter. Pinning the
    // sentence keeps a future refactor from silently collapsing it back into the generic denial.
    const stale: DesktopRead = { kind: 'blocked', code: 'projection-read-stale' }
    const read = deferred<DesktopRead>()
    const { container } = mount(() => read.promise)
    await act(async () => { read.resolve(stale) })
    const status = node(container, '#desktop-read-status').textContent ?? ''
    expect(status).toContain('任务状态已更新')
    expect(status).toContain('重新打开')
    expect(status).not.toContain('连接异常')
    expect(status).not.toContain('projection-read-stale')
  })

  it('re-reads on retry, clears stale runtime facts and retains newer input through loading and unavailable', async () => {
    const recovering: DesktopRead = { kind: 'read', runtime: { status: 'recovering', message: '运行时恢复中', retryable: true } }
    const retry = deferred<DesktopRead>()
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(recovering).mockReturnValueOnce(retry.promise)
    const { container } = mount(read)
    await settle()
    expect(node(container, '#desktop-read-status').textContent).toContain('运行时恢复中')
    write(container, '第一版')
    click(button(container, '重试连接'))
    expect(container.querySelector('[data-desktop-read="loading"]')).not.toBeNull()
    expect(node(container, '#desktop-read-status').textContent).not.toContain('运行时恢复中')
    expect(node<HTMLButtonElement>(container, '#desktop-read-retry').disabled).toBe(true)
    const input = write(container, '等待期间的新版本')
    await act(async () => { retry.resolve({ kind: 'unavailable' }) })
    expect(container.querySelector('[data-desktop-read="unavailable"]')).not.toBeNull()
    expect(node(container, '#desktop-read-status').textContent).toContain('服务暂时连不上')
    expect(input.value).toBe('等待期间的新版本')
    expect(read).toHaveBeenCalledTimes(2)
    expect(requests).not.toHaveBeenCalled()
  })

  it.each(['ready', 'recovering', 'unavailable'] as const)('renders read runtime %s without claiming successful sending and hides banner on ready (SUI-05)', async status => {
    const { container } = mount(async () => ({ kind: 'read', runtime: { status, message: `安全状态：${status}`, retryable: true } }))
    await settle()
    expect(container.querySelector('[data-desktop-read="read"]')).not.toBeNull()
    if (status === 'ready') {
      expect(container.querySelector('#desktop-read-status')).toBeNull()
      click(button(container, '全部任务'))
      expect(node(container, '.shell-status[data-runtime="ready"]').getAttribute('title')).toBe('安全状态：ready')
    } else {
      expect(node(container, '#desktop-read-status').textContent).toContain(`安全状态：${status}`)
    }
    expect(container.textContent).not.toMatch(/发送成功|模型已就绪/)
  })

  it('contains a rejected read without leaking its exception or erasing input', async () => {
    const { container } = mount(async () => { throw new Error('private-provider-path-canary') })
    const input = write(container, '保留输入')
    await settle()
    expect(container.querySelector('[data-desktop-read="unavailable"]')).not.toBeNull()
    expect(container.textContent).not.toContain('private-provider-path-canary')
    expect(input.value).toBe('保留输入')
  })

  it('ignores a stale read when the injected reader changes', async () => {
    const old = deferred<DesktopRead>()
    const current = deferred<DesktopRead>()
    const { container, render } = mount(() => old.promise)
    const input = write(container, '新读数的草稿')
    render(() => current.promise)
    await act(async () => { current.resolve(blocked) })
    await act(async () => { old.resolve(ready) })
    expect(container.querySelector('[data-desktop-read="blocked"]')).not.toBeNull()
    expect(container.textContent).not.toContain('运行时已连接')
    expect(input.value).toBe('新读数的草稿')
  })
})

describe('T01 composer has no business write authority', () => {
  it('preserves text on repeated button/Enter submission and explains the missing successful send integration', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, '  一份待办\n第二行  ')
    const send = button(container, '发送任务')
    act(() => { send.click(); send.click() })
    key(input, 'Enter')
    key(input, 'Enter', { repeat: true })
    expect(node(container, '.composer-local-note').textContent).toContain('连接异常，本次没发出去')
    expect(node(container, '.composer-local-note').textContent).toContain('草稿已保留')
    expect(input.value).toBe('  一份待办\n第二行  ')
    expect(container.textContent).not.toMatch(/发送成功|已受理|已创建会话/)
    expect(container.querySelector('[data-session-id]')).toBeNull()
    expect(requests).not.toHaveBeenCalled()
  })

  it('does nothing for whitespace-only input', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, ' \n ')
    expect(button(container, '发送任务').disabled).toBe(true)
    key(input, 'Enter')
    expect(container.querySelector('.composer-local-note')).toBeNull()
    expect(input.value).toBe(' \n ')
    expect(requests).not.toHaveBeenCalled()
  })

  it('does not submit IME Enter or consume Shift+Enter, and accepts subsequent newline input', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, '中文输入')
    const composing = key(input, 'Enter', { isComposing: true })
    const legacyIme = key(input, 'Enter', { keyCode: 229 })
    const shift = key(input, 'Enter', { shiftKey: true })
    expect(composing.defaultPrevented).toBe(false)
    expect(legacyIme.defaultPrevented).toBe(false)
    expect(shift.defaultPrevented).toBe(false)
    expect(container.querySelector('.composer-local-note')).toBeNull()
    // jsdom does not implement native text editing; apply the browser's ensuing input event.
    write(container, '中文输入\n下一行')
    expect(input.value).toBe('中文输入\n下一行')
    expect(requests).not.toHaveBeenCalled()
  })

  it('keeps the draft above local navigation and never silently discards it for new-task', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    write(container, '未提交的原文')
    // 工作区 no longer shows the outstanding placeholder; it is covered by the T03 describes below.
    // 搜索 likewise left this loop: T03-D wires it to the real search route (desktop-search.spec.tsx).
    // 扩展 left this loop too: ADR-0306 gives it the extension-management page (desktop-mcp-form.spec.tsx).
    // 知识中心/站点 also left this loop: Loop-Q R9 upgrades them to real page shells
    // (desktop-knowledge-sites.spec.tsx) — they never showed the outstanding placeholder again.
    for (const label of ['自动化']) {
      click(button(container, label))
      expect(node(container, 'h1').textContent).toBe(label)
      expect(node(container, '.outstanding-feature').textContent).toContain('自动化列表尚未读取')
      expect(node(container, 'aside').textContent).toContain('知识中心')
      click(button(container, '新任务'))
      expect(container.textContent).not.toContain('不止于编程')
      expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('未提交的原文')
      expect(node(container, '.composer-local-note').textContent).toContain('草稿已保留')
    }
    // T02: the account row opens the account menu; the settings page is entered from its item.
    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    expect(node(container, '.settings-appearance h2').textContent).toBe('外观与显示')
    expect(container.querySelectorAll('.settings-appearance select')).toHaveLength(6)
    expect(node(container, '.settings-appearance').textContent).toContain('选择主题风格、明暗和界面松紧，点「保存」生效')
    click(button(container, '新任务'))
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('未提交的原文')
    expect(requests).not.toHaveBeenCalled()
  })

  it('shows unavailable context actions, closes on Escape and restores actual focus', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, '上下文未接通也不丢失')
    const opener = button(container, '资料')
    opener.focus()
    click(opener)
    const menu = node(container, '[role="menu"][aria-label="资料"]')
    expect(menu.textContent).toContain('上传附件')
    expect(menu.textContent).toContain('工作区文件')
    expect(menu.textContent).toContain('需先绑文件夹')
    expect(menu.contains(document.activeElement)).toBe(true)
    key(document.activeElement as HTMLElement, 'Escape')
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(opener.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(opener)
    expect(input.value).toBe('上下文未接通也不丢失')
    expect(requests).not.toHaveBeenCalled()
  })

  it('reports a selected unavailable context action without adding a fake file or skill chip', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    const input = write(container, '需要真实文件')
    click(button(container, '资料'))
    click(button(container, '工作区文件：暂不可用'))
    expect(node(container, '.composer-local-note').textContent).toContain('请先绑定文件夹后再引用文件')
    expect(container.querySelector('.composer-context-chip')).toBeNull()
    expect(input.value).toBe('需要真实文件')
    expect(requests).not.toHaveBeenCalled()
  })
})

describe('T01 desktop entry and token-only geometry', () => {
  it('loads the geometry stylesheet without introducing a second palette', async () => {
    const { SAGE_DESKTOP_CSS } = await import('../../src/product/app/desktop/styles.js')
    const style = document.createElement('style')
    style.textContent = SAGE_DESKTOP_CSS
    document.head.append(style)
    cleanups.push(() => style.remove())
    const { container } = mount(async () => blocked)
    await settle()
    expect(getComputedStyle(node(container, '.product-sidebar')).width).toBe('256px')
    // 2026-11-12 composer v2: the textarea is content-sized (field-sizing), bounded by
    // min/max-height instead of a fixed 64px — height itself computes to auto.
    const composerTextarea = getComputedStyle(node(container, '.composer textarea'))
    expect(composerTextarea.height).toBe('auto')
    // 2026-11-15: on home the composer is the page's focal control, so it opens two lines tall;
    // the session composer keeps the 28px base rule.
    expect(composerTextarea.minHeight).toBe('52px')
    expect(composerTextarea.maxHeight).toBe('240px')
    expect(getComputedStyle(node(container, '.composer-toolbar')).minHeight).toBe('37px')
    expect(SAGE_DESKTOP_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|--[\w-]+\s*:|var\([^)]*,/i)
    const names = ['canvas', 'sidebar', 'surface', 'raised', 'overlay', 'bubble', 'highlight', 'ink', 'muted', 'faint', 'quaternary', 'divider', 'divider-hairline', 'border', 'border-tertiary', 'brand-border', 'brand', 'focus', 'success', 'warning', 'danger', 'success-soft', 'warning-soft', 'danger-soft', 'action', 'action-hover', 'action-pressed', 'action-text', 'brand-action', 'brand-action-hover', 'tag-text', 'disabled', 'disabled-text', 'accent', 'primary', 'primary-text', 'unread', 'unread-text', 'attachment', 'link', 'field-border', 'canvas-tertiary', 's4', 's4-border', 'brand-soft', 'skeleton-peak', 'seal-ink', 'd1', 'd1-soft', 'd2', 'd2-soft', 'd3', 'd3-soft', 'd4', 'd4-soft', 'd5', 'd5-soft', 'd6', 'd6-soft', 'radius', 'shadow', 'shadow-card', 'scrim', 'scrim-drawer', 'spacing', 'motion', 'density-nav-item-padding', 'density-main-padding', 'density-card-padding', 'density-row-gap', 'density-control-min-height', 'fs-xs', 'fs-sm', 'fs-body-sm', 'fs-body', 'fs-section', 'fs-page', 'fs-display']
    const allowedTokens = new Set([
      ...names.map(name => `sage-${name}`),
      'spring-stage', 'spring-pill', 'tactile-press',
      'z-canvas', 'z-sticky', 'z-composer', 'z-action-dock', 'z-drawer', 'z-modal', 'z-portal', 'z-toast', 'z-lockscreen',
      'atelier-accent',
    ])
    const tokens = Array.from(SAGE_DESKTOP_CSS.matchAll(/var\(--([\w-]+)\)/g), match => match[1])
    expect(tokens.length).toBeGreaterThan(0)
    for (const token of tokens) expect(allowedTokens.has(token), `unexpected CSS var --${token}`).toBe(true)
  })

  it('mounts into the desktop root, injects CSS, and marks mounted only after React effects', async () => {
    const container = document.createElement('div')
    container.id = 'sage-desktop-root'
    document.body.append(container)
    const roots = vi.mocked(createRoot)
    const previousCount = roots.mock.results.length
    cleanups.push(() => {
      const result = roots.mock.results[previousCount]
      if (result?.type === 'return') act(() => result.value.unmount())
      container.remove()
      document.querySelector('[data-sage-desktop-styles]')?.remove()
    })
    requests.mockResolvedValue(new Response(JSON.stringify({ code: 'projection-read-unavailable', stage: 'read-policy', retryable: true, correlation: 'test' }), { status: 200 }))
    let beforeEffect: string | undefined
    await act(async () => {
      await import('../../src/product/app/desktop/main.js')
      beforeEffect = container.dataset.sageDesktopMounted
    })
    expect(beforeEffect).toBeUndefined()
    expect(container.dataset.sageDesktopMounted).toBe('true')
    expect(container.querySelector('textarea[aria-label="任务输入"]')).not.toBeNull()
    expect(document.head.querySelector('[data-sage-desktop-styles]')?.textContent).toContain('.product-sidebar')
    expect(document.documentElement.dataset.sageThemeEffective).toBe('unknown')
  })
})

describe('T02 account entry reads the local-system bootstrap', () => {
  it('refreshes the blocked desktop state after a successful login receipt', async () => {
    const bootstrapReader = vi.fn<() => Promise<DesktopBootstrapRead>>()
      .mockResolvedValueOnce({ kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true } })
      .mockResolvedValue({ kind: 'read', state: { runtime: 'ready', auth: 'signed-in', theme: 'system', density: 'comfortable', trialActive: true } })
    const readState = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(blocked).mockResolvedValue(ready)
    const { container } = mount(readState, bootstrapReader)
    await settle()
    // S001: signed-out opens the login surface — the login act fires from its own CTA.
    expect(container.querySelector('.login-page')).not.toBeNull()
    requests.mockResolvedValue(new Response(JSON.stringify({ auth: 'signed-in', displayName: null }), { status: 202 }))
    await act(async () => { button(container, '使用账号登录').click() })
    expect(readState).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-desktop-read="read"]')).not.toBeNull()
    expect(requests.mock.calls.filter(([url]) => url === '/.sage/login')).toHaveLength(1)
  })

  it('shows the read identity status and only triggers login from an explicit click', async () => {
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
    }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    await enterTrialEntry(container)
    expect(node(container, '.account-row small').textContent).toBe('未登录')
    click(button(container, '账号与设置'))
    const menu = node(container, '#sage-account-menu')
    expect(menu.textContent).toContain('账号：未登录')
    expect(menu.textContent).toContain('服务：已连接')
    expect(requests).not.toHaveBeenCalled()
    requests.mockResolvedValue(new Response(JSON.stringify({ auth: 'signed-in', displayName: null }), { status: 202 }))
    await act(async () => { button(container, '登录').click() })
    expect(requests).toHaveBeenCalledTimes(1)
    expect(requests.mock.calls[0]?.[0]).toBe('/.sage/login')
    expect(requests.mock.calls[0]?.[1]?.method).toBe('GET')
    expect(bootstrapReader.mock.calls.length).toBeGreaterThanOrEqual(2)
    // P7-O1: a signed-in receipt is surfaced as success, not the old blanket "request sent".
    expect(container.textContent).toContain('登录成功')
  })

  it('hides the trial entry when the build bootstrap reports no active trial identity', async () => {
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: false },
    }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    expect(container.querySelector('[data-sage-screen="S001"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="先试用，不登录"]')).toBeNull()
    expect(container.textContent).toContain('本机版本不提供免登录试用')
    expect(button(container, '使用账号登录')).toBeDefined()
  })

  // --- P7-O1: login convergence (4 cases) ------------------------------------------------
  it('shows no false "not delivered" notice when the login request is still in flight', async () => {
    // The login route blocks on the OIDC consent flow; a client deadline must not fire mid-flight.
    // A never-resolving request plus the old 5 s timeout would produce "未能送达".
    vi.useFakeTimers()
    try {
      const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
        kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
      }))
      const { container } = mount(async () => blocked, bootstrapReader)
      await act(async () => { await Promise.resolve() })
      await enterTrialEntry(container)
      click(button(container, '账号与设置'))
      requests.mockReturnValue(new Promise(() => undefined)) // never settles
      act(() => { button(container, '登录').click() })
      // Advance well past the old 5 s SAGE_REQUEST_TIMEOUT_MS.
      await act(async () => { vi.advanceTimersByTime(10_000) })
      expect(container.textContent).not.toContain('未能送达')
    } finally {
      vi.useRealTimers()
    }
  })

  it('converges to signed-in from pending without an extra click', async () => {
    vi.useFakeTimers()
    try {
      // signed-out at mount (so the 登录 button exists) → pending after the login click → signed-in
      // when the browser flow completes elsewhere.
      let phase: 'signed-out' | 'pending' | 'signed-in' = 'signed-out'
      const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
        kind: 'read',
        state: { runtime: 'ready', auth: phase, theme: 'system', density: 'comfortable', trialActive: true },
      }))
      const readState = vi.fn(async () => ready)
      const { container } = mount(readState, bootstrapReader)
      await act(async () => { await Promise.resolve() })
      await enterTrialEntry(container)
      click(button(container, '账号与设置'))
      requests.mockReturnValue(new Promise(() => undefined)) // login itself hangs in the browser
      act(() => { button(container, '登录').click() })
      // The pending state is now observed; the browser completes the flow.
      phase = 'pending'
      await act(async () => { vi.advanceTimersByTime(2_100) })
      const before = bootstrapReader.mock.calls.length
      phase = 'signed-in'
      await act(async () => { vi.advanceTimersByTime(2_100) })
      expect(bootstrapReader.mock.calls.length).toBeGreaterThan(before)
      expect(container.textContent).toContain('已登录')
    } finally {
      vi.useRealTimers()
    }
  })

  it('surfaces a named refusal code when login returns HTTP 200 with a code', async () => {
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
    }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    await enterTrialEntry(container)
    click(button(container, '账号与设置'))
    requests.mockResolvedValue(new Response(JSON.stringify({ code: 'idp-unreachable', stage: 'login', retryable: true, correlation: 'x' }), { status: 200 }))
    await act(async () => { button(container, '登录').click() })
    expect(container.textContent).toContain('登录未受理：服务暂时连不上，请稍后重试。本地状态未改变。')
    expect(recentRefusals().some((item) => item.code === 'idp-unreachable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(container.textContent).not.toContain('登录请求已发出')
  })

  it('says the login request never arrived and names the way forward when the call rejects', async () => {
    // W6 (ADR-0507): a rejected login fetch means the request never reached main — the notice
    // must say that and offer the trial entry, not claim the request was sent.
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
    }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    await enterTrialEntry(container)
    click(button(container, '账号与设置'))
    requests.mockImplementation((input: RequestInfo | URL) => String(input) === '/.sage/login'
      ? Promise.reject(new Error('socket closed'))
      : Promise.resolve(new Response(JSON.stringify({ state: 'unavailable', code: 'unavailable' }), { status: 200 })))
    await act(async () => { button(container, '登录').click() })
    await settle()
    expect(container.textContent).toContain('登录请求没有送达')
    expect(container.textContent).toContain('先以试用身份进入')
    expect(container.textContent).not.toContain('登录请求已发出')
  })

  it('offers a re-read entry while the account is pending', async () => {
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read', state: { runtime: 'ready', auth: 'pending', theme: 'system', density: 'comfortable', trialActive: true },
    }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    click(button(container, '账号与设置'))
    const before = bootstrapReader.mock.calls.length
    click(button(container, '重新读取身份状态'))
    await settle()
    expect(bootstrapReader.mock.calls.length).toBeGreaterThan(before)
  })

  it('mounts the independent device preference controller at root and opens the nine-item Settings view', async () => {
    const preferenceState = {
      requested: {
        theme: 'dark' as const,
        language: 'en' as const,
        density: 'compact' as const,
        fontStyle: 'serif' as const,
        contentWidth: 'wide' as const,
        terminalTheme: 'manual' as const,
        fileIcons: 'material' as const,
        iconAppearance: 'light' as const,
        style: 'sage' as const,
      },
      savedAt: '2026-10-05T08:00:00.000Z',
      effectiveTheme: 'dark' as const,
    }
    const preferencesController = createDevicePreferencesController({
      root: document.documentElement,
      createSignal: () => new AbortController().signal,
      fetcher: async () => Response.json(preferenceState),
    })
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
    }))
    const { container } = mount(async () => blocked, bootstrapReader, preferencesController)
    await act(async () => {
      await vi.waitFor(() => expect(preferencesController.snapshot().read.kind).toBe('read'))
    })
    await enterTrialEntry(container)
    expect(document.documentElement.dataset.sageThemeRequested).toBe('dark')
    expect(document.documentElement.dataset.sageThemeEffective).toBe('dark')
    expect(document.documentElement.dataset.sageDensity).toBe('compact')

    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelectorAll('.settings-appearance select')).toHaveLength(6))
    })
    expect(container.querySelector('[aria-label="外观模式"] [role="radio"][aria-checked="true"]')?.textContent).toBe('深色')
    expect(container.querySelector('[aria-label="界面密度"] [role="radio"][aria-checked="true"]')?.textContent).toBe('紧凑')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(container.querySelector('[data-feature-gate-id="i18n.english-pack"]')).not.toBeNull()

    // Figma final pins sidebar rows to fixed 34px/10px geometry, so nav-item-padding stays
    // declared in the density contract but is intentionally not consumed by the stylesheet.
    for (const role of ['main-padding', 'card-padding', 'row-gap', 'control-min-height']) {
      expect(SAGE_DESKTOP_CSS, role).toContain(`var(--sage-density-${role})`)
    }
  })

  it('withdraws the desktop state immediately after a confirmed logout', async () => {
    const read = vi.fn(async () => blocked)
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-in', theme: 'dark', density: 'compact', trialActive: true },
    }))
    const { container } = mount(read, bootstrapReader)
    await settle()
    expect(node(container, '.account-row small').textContent).toBe('已登录')
    click(button(container, '账号与设置'))
    requests.mockResolvedValue(new Response(JSON.stringify({ auth: 'signed-out' }), { status: 200 }))
    await act(async () => { button(container, '退出登录').click() })
    const logoutCall = requests.mock.calls.find(([url]) => url === '/.sage/logout')
    expect(logoutCall?.[0]).toBe('/.sage/logout')
    expect(logoutCall?.[1]?.method).toBe('POST')
    expect(container.textContent).toContain('已退出登录')
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(bootstrapReader.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps the unknown status while the bootstrap read is unavailable and offers a re-read', async () => {
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: 'bootstrap-unavailable' }))
    const { container } = mount(async () => blocked, bootstrapReader)
    await settle()
    expect(node(container, '.account-row small').textContent).toBe('身份状态未知')
    click(button(container, '账号与设置'))
    const menu = node(container, '#sage-account-menu')
    expect(menu.textContent).toContain('身份状态未知')
    expect(menu.querySelector('button[aria-label="登录"]')).toBeNull()
    expect(menu.querySelector('button[aria-label="退出登录"]')).toBeNull()
    await act(async () => { button(container, '重新读取账号状态').click() })
    expect(bootstrapReader.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('withdraws immediately even while the initial state read is still pending', async () => {
    const pending = deferred<DesktopRead>()
    const read = vi.fn<() => Promise<DesktopRead>>().mockReturnValueOnce(pending.promise).mockResolvedValue(blocked)
    const bootstrapReader = vi.fn(async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-in', theme: 'dark', density: 'compact', trialActive: true },
    }))
    const { container } = mount(read, bootstrapReader)
    await settle()
    click(button(container, '账号与设置'))
    requests.mockResolvedValue(new Response(JSON.stringify({ auth: 'signed-out' }), { status: 200 }))
    await act(async () => { button(container, '退出登录').click() })
    // The withdrawal re-pulls despite the retry guard; the stale pending read is superseded.
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(2)
    await act(async () => { pending.resolve(ready) })
    expect(container.querySelector('[data-desktop-read="blocked"]')).not.toBeNull()
    expect(container.querySelector('[data-desktop-read="read"]')).toBeNull()
  })
})

describe('OBS04/P06: the account surface is driven by its compliant local-system routes', () => {
  type PreferencesAnswer = DevicePreferencesState | {
    readonly code: 'device-preferences-unavailable'
    readonly stage: 'local-system'
    readonly retryable: true
    readonly correlation: string
  }

  /** ADR-0383 D1#3: transport stub only. The production readDesktopBootstrapState and the default
   *  createDevicePreferencesController run; no port is injected — global fetch is the seam, so the
   *  real consumption path must issue GET /.sage/bootstrap and GET /.sage/device-preferences. */
  function stubLocalSystemRoutes(auth: 'signed-in' | 'signed-out', preferences: PreferencesAnswer) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === '/.sage/state') {
        return Response.json({ code: 'projection-read-unavailable', stage: 'read-policy', retryable: true, correlation: 'w2' })
      }
      if (url === '/.sage/bootstrap') {
        return Response.json({
          runtime: { status: 'ready' },
          auth: { status: auth },
          display: { theme: 'dark', density: 'comfortable' },
          identityFailure: null,
          trialActive: true,
        })
      }
      if (url === '/.sage/device-preferences') return Response.json(preferences)
      return Response.json({ code: 'w2-unrouted', stage: 'local-system', retryable: false, correlation: 'w2' })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  function quickAppearanceValues(theme: 'dark' | 'light', language: 'zh' | 'en', fontStyle: 'sans' | 'serif', contentWidth: 'standard' | 'wide'): DevicePreferencesState {
    return {
      requested: {
        theme, language, density: 'comfortable', fontStyle, contentWidth,
        terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'dark', style: 'sage',
      },
      savedAt: '2026-10-05T08:00:00.000Z',
      effectiveTheme: theme,
    }
  }

  async function mountFetchOnly(): Promise<HTMLElement> {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(DesktopPage)) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
    return container
  }

  it('drives 身份：已登录 · 运行时：已连接 from the real GET /.sage/bootstrap response', async () => {
    const fetchMock = stubLocalSystemRoutes('signed-in', quickAppearanceValues('dark', 'en', 'serif', 'wide'))
    const container = await mountFetchOnly()
    await settle()
    const bootstrapCalls = fetchMock.mock.calls.filter((call) => call[0] === '/.sage/bootstrap')
    expect(bootstrapCalls.length).toBeGreaterThanOrEqual(1)
    expect(bootstrapCalls[0]?.[1]?.method).toBe('GET')
    expect(node(container, '.account-row small').textContent).toBe('已登录')
    click(button(container, '账号与设置'))
    const menu = node(container, '[aria-label="账号菜单"]')
    expect(menu.textContent).toContain('账号：已登录 · 服务：已连接')
    expect(menu.querySelector('button[aria-label="退出登录"]')).not.toBeNull()
    expect(menu.querySelector('button[aria-label="登录"]')).toBeNull()
  })

  it('shows 身份：未登录 with a login action when the same route answers signed-out', async () => {
    const fetchMock = stubLocalSystemRoutes('signed-out', quickAppearanceValues('light', 'zh', 'sans', 'standard'))
    const container = await mountFetchOnly()
    await settle()
    await enterTrialEntry(container)
    expect(fetchMock.mock.calls.some((call) => call[0] === '/.sage/bootstrap')).toBe(true)
    expect(node(container, '.account-row small').textContent).toBe('未登录')
    click(button(container, '账号与设置'))
    const menu = node(container, '[aria-label="账号菜单"]')
    expect(menu.textContent).toContain('账号：未登录 · 服务：已连接')
    expect(menu.querySelector('button[aria-label="登录"]')).not.toBeNull()
    expect(menu.querySelector('button[aria-label="退出登录"]')).toBeNull()
  })

  it('drives the four quick-appearance selects from the real GET /.sage/device-preferences response', async () => {
    const fetchMock = stubLocalSystemRoutes('signed-in', quickAppearanceValues('dark', 'en', 'serif', 'wide'))
    const container = await mountFetchOnly()
    await settle()
    const preferenceCalls = fetchMock.mock.calls.filter((call) => call[0] === '/.sage/device-preferences')
    expect(preferenceCalls.length).toBeGreaterThanOrEqual(1)
    expect(preferenceCalls[0]?.[1]?.method).toBe('GET')
    expect(document.documentElement.dataset.sageThemeRequested).toBe('dark')
    click(button(container, '账号与设置'))
    click(button(container, '外观'))
    const quick = node(container, '[aria-label="快捷外观"]')
    for (const [label, expected] of [['明暗模式', 'dark'], ['语言', 'en'], ['字体风格', 'serif'], ['内容宽度', 'wide']] as const) {
      expect(node<HTMLSelectElement>(quick, `select[aria-label="${label}"]`).value, label).toBe(expected)
    }
  })

  it('renders the contrasting values when the same route answers light/zh/sans/standard', async () => {
    const fetchMock = stubLocalSystemRoutes('signed-in', quickAppearanceValues('light', 'zh', 'sans', 'standard'))
    const container = await mountFetchOnly()
    await settle()
    expect(fetchMock.mock.calls.some((call) => call[0] === '/.sage/device-preferences')).toBe(true)
    expect(document.documentElement.dataset.sageThemeRequested).toBe('light')
    click(button(container, '账号与设置'))
    click(button(container, '外观'))
    const quick = node(container, '[aria-label="快捷外观"]')
    for (const [label, expected] of [['明暗模式', 'light'], ['语言', 'zh'], ['字体风格', 'sans'], ['内容宽度', 'standard']] as const) {
      expect(node<HTMLSelectElement>(quick, `select[aria-label="${label}"]`).value, label).toBe(expected)
    }
    expect(quick.querySelector('.appearance-note')).toBeNull()
    // 桌面审计 F-004：原生 select 的选项文案是中文，不是 light/dark/system 原值（VoiceOver 读的是选项文本）。
    const themeOptions = Array.from(node<HTMLSelectElement>(quick, 'select[aria-label="明暗模式"]').options).map(option => option.textContent)
    expect(themeOptions).toEqual(['浅色', '深色', '跟随系统'])
  })

  it('names the preference read unavailable instead of rendering selects when the route refuses', async () => {
    stubLocalSystemRoutes('signed-in', { code: 'device-preferences-unavailable', stage: 'local-system', retryable: true, correlation: 'w2' })
    const container = await mountFetchOnly()
    await settle()
    click(button(container, '账号与设置'))
    click(button(container, '外观'))
    const quick = node(container, '[aria-label="快捷外观"]')
    expect(quick.textContent).toContain('偏好暂时读不出来。')
    expect(quick.querySelector('select')).toBeNull()
  })

  it('reaches the profile settings pane and shows the signed-in identity from the bootstrap read', async () => {
    stubLocalSystemRoutes('signed-in', quickAppearanceValues('dark', 'en', 'serif', 'wide'))
    const container = await mountFetchOnly()
    await settle()
    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelector('.settings-appearance')).not.toBeNull())
    })
    click(button(container, '设置项 个人资料'))
    const profile = node(container, 'section[aria-label="个人资料"]')
    expect(profile.textContent).toContain('已登录')
    expect(profile.querySelector('button[aria-label="退出登录"]')).not.toBeNull()
    expect(profile.querySelector('button[aria-label="登录"]')).toBeNull()
  })

  it('offers login instead of logout in the same pane when the bootstrap read says signed-out', async () => {
    stubLocalSystemRoutes('signed-out', quickAppearanceValues('light', 'zh', 'sans', 'standard'))
    const container = await mountFetchOnly()
    await settle()
    await enterTrialEntry(container)
    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelector('.settings-appearance')).not.toBeNull())
    })
    click(button(container, '设置项 个人资料'))
    const profile = node(container, 'section[aria-label="个人资料"]')
    expect(profile.textContent).toContain('未登录')
    expect(profile.querySelector('button[aria-label="登录"]')).not.toBeNull()
    expect(profile.querySelector('button[aria-label="退出登录"]')).toBeNull()
  })
})

describe('T03 workspace page consumes the real projection', () => {
  const entries = [
    { workspaceId: 'w1', path: '/controlled/w1', title: '一号工作区', sessionCount: 2, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
    { workspaceId: 'w2', path: '/controlled/w2', title: '二号工作区', sessionCount: 0, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-03T00:00:00Z' },
  ]
  const list = (over: Partial<DesktopWorkspaceList> = {}): DesktopWorkspaceList =>
    ({ state: 'read', reason: null, entries, order: ['w1', 'w2'], archivedSessions: 0, frames: 0, unapplied: 0, ...over })
  const readWith = (over: { readonly workspaces?: DesktopWorkspaceList } = {}): DesktopRead =>
    ({ kind: 'read', runtime: { status: 'ready', message: '运行时已连接', retryable: false }, ...over })
  const openWorkspacePage = async (read: () => Promise<DesktopRead>) => {
    const mounted = mount(read)
    await settle()
    click(button(mounted.container, '工作区'))
    return mounted.container
  }

  it('renders the real list following the service order and skips order ids without entries', async () => {
    const container = await openWorkspacePage(async () => readWith({ workspaces: list({ order: ['w2', 'ghost', 'w1'] }) }))
    const cards = Array.from(container.querySelectorAll('article.ws-card'))
    expect(cards.map(card => card.querySelector('.ws-card-identity strong')?.textContent)).toEqual(['二号工作区', '一号工作区'])
    expect(cards.map(card => card.querySelector('.ws-card-path')?.getAttribute('title'))).toEqual(['/controlled/w2', '/controlled/w1'])
    expect(container.textContent).toContain('任务 2 个')
    expect(container.textContent).toContain('任务 0 个')
    expect(container.textContent).not.toContain('ghost')
  })

  it('shows the honest empty state when the service read succeeded with no workspaces', async () => {
    const container = await openWorkspacePage(async () => readWith({ workspaces: list({ entries: [], order: [] }) }))
    expect(container.textContent).toContain('还没有接入工作区')
    expect(container.querySelector('article.ws-card')).toBeNull()
  })

  it('shows the reason code when the workspace slot reports unavailable', async () => {
    const container = await openWorkspacePage(async () => readWith({ workspaces: list({ state: 'unavailable', reason: 'bridge-host-not-ready' }) }))
    // B4: the unavailable state panel — a sentence, a retry, and the code in data-reason only.
    expect(container.textContent).toContain('工作区列表暂时读不出来')
    expect(container.textContent).not.toContain('bridge-host-not-ready')
    expect(node(container, '.state-panel[data-tone="unavailable"]').getAttribute('data-reason')).toBe('bridge-host-not-ready')
    expect(container.querySelector('button[aria-label="重新读取工作区列表"]')).not.toBeNull()
    expect(container.querySelector('article.ws-card')).toBeNull()
  })

  it('shows honest unavailability when the read carries no workspace slot', async () => {
    const container = await openWorkspacePage(async () => readWith())
    expect(container.textContent).toContain('工作区列表暂时读不出来')
    expect(container.textContent).not.toMatch(/即将|马上/)
  })

  it('keeps the waiting copy while the read is blocked and never renders a list', async () => {
    const container = await openWorkspacePage(async () => blocked)
    expect(container.textContent).toContain('工作区列表暂不能显示')
    expect(container.querySelector('article.ws-card')).toBeNull()
  })

  it('keeps the waiting copy while the initial read is still loading', async () => {
    const pending = deferred<DesktopRead>()
    const container = await openWorkspacePage(() => pending.promise)
    expect(container.textContent).toContain('正在读取工作区…')
    expect(container.querySelector('article.ws-card')).toBeNull()
    expect(container.querySelector('.home-composer')).toBeNull()
  })
})

describe('T03 home workspace summary consumes the real binding', () => {
  const boundRead: DesktopRead = {
    kind: 'read',
    runtime: { status: 'ready', message: '运行时已连接', retryable: false },
    activeContext: { state: 'active', contextGeneration: 1, matterId: 'm1', revisionId: 'r1', workspaceRef: 'w1', frameGeneration: 2 },
    workspaces: {
      state: 'read', reason: null,
      entries: [{ workspaceId: 'w1', path: '/controlled/w1', title: '一号工作区', sessionCount: 2, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }],
      order: ['w1'], archivedSessions: 0, frames: 0, unapplied: 0,
    },
    matterLinks: { state: 'read', links: [{ matterRef: 'm1', workspaceRef: 'w1', workspacePath: '/controlled/w1', linkedAt: '2026-01-01T00:00:00Z', isDefault: true }] },
  }

  it('shows the real workspace title in the sidebar tree when the active matter has a default bound workspace', async () => {
    const { container } = mount(async () => boundRead)
    await settle()
    // ADR-0448 batch 1: the home 「workspace-summary」 card is gone (0 Figma hits); frame 03 lists the
    // bound workspace under the sidebar 工作区 group instead.
    expect(container.querySelector('.workspace-summary')).toBeNull()
    const row = node(container, '.sidebar-row.workspace-row')
    expect(row.textContent).toContain('一号工作区')
    expect(container.textContent).not.toContain('绑定状态未知')
    expect(container.textContent).not.toContain('工作区待接入')
  })

  // ADR-0448 Q3-A: a binding that is not read renders NOTHING — no fixed fallback copy. The two
  // tests below used to REQUIRE 「工作区待接入 / 绑定状态未知」 (ADR-0356/0359 "honest fallback"),
  // which turned a not-yet-read state into permanent on-screen text on every fresh install.
  it('renders no fallback copy when the link is not the default', async () => {
    const notDefault: DesktopRead = {
      ...boundRead,
      matterLinks: { state: 'read', links: [{ matterRef: 'm1', workspaceRef: 'w1', workspacePath: '/controlled/w1', linkedAt: '2026-01-01T00:00:00Z', isDefault: false }] },
    }
    const { container } = mount(async () => notDefault)
    await settle()
    expect(container.textContent).not.toContain('工作区待接入')
    expect(container.textContent).not.toContain('绑定状态未知')
    expect(container.textContent).not.toContain('尚未读取')
  })

  it('renders no fallback copy when the bound workspace is absent from the list', async () => {
    const missing: DesktopRead = {
      ...boundRead,
      workspaces: { ...boundRead.workspaces!, entries: [], order: [] },
    }
    const { container } = mount(async () => missing)
    await settle()
    expect(container.textContent).not.toContain('工作区待接入')
    expect(container.textContent).not.toContain('绑定状态未知')
  })

  // P7-O3: before this ticket the sidebar workspace row was a hard-coded literal — it showed
  // 「工作区待接入」 no matter what the projection said. The assertions below pin the binding in
  // BOTH directions, because a one-sided test passes against the old literal too (the literal
  // happens to equal the not-yet-read fallback).
  it('P7-O3: the sidebar workspace row shows the real title when the binding is read', async () => {
    const { container } = mount(async () => boundRead)
    await settle()
    const row = node(container, '.sidebar-row.workspace-row')
    expect(row.textContent).toContain('一号工作区')
    expect(row.textContent).not.toContain('工作区待接入')
  })

  it('P7-O3 / ADR-0448 Q3-A: the sidebar shows no fallback copy when the binding is not read', async () => {
    const { container } = mount(async () => ready)
    await settle()
    const aside = node(container, 'aside')
    expect(aside.textContent).not.toContain('工作区待接入')
    expect(aside.textContent).not.toContain('一号工作区')
  })

  it('P7-O3: the binding has one home — the sidebar tree row; no second card or chip repeats it', async () => {
    const { container } = mount(async () => boundRead)
    await settle()
    const row = node(container, '.sidebar-row.workspace-row')
    expect(row.textContent).toContain('一号工作区')
    expect(container.querySelector('.workspace-summary')).toBeNull()
    expect(container.querySelector('[aria-label="可用工作区"]')).toBeNull()
  })
})

describe('T03-C workspace adopt entry consumes the adopt route', () => {
  const adoptEntries = [
    { workspaceId: 'w1', path: '/controlled/w1', title: '一号工作区', sessionCount: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
  ]
  const adoptRead: DesktopRead = {
    kind: 'read',
    runtime: { status: 'ready', message: '运行时已连接', retryable: false },
    workspaces: {
      state: 'read', reason: null, entries: adoptEntries, order: ['w1'], archivedSessions: 0, frames: 0, unapplied: 0,
    },
  }
  const openWithList = async () => {
    const mounted = mount(async () => adoptRead)
    await settle()
    click(button(mounted.container, '工作区'))
    return mounted.container
  }

  it('reports a refused adopt with its code and never claims success', async () => {
    const container = await openWithList()
    requests.mockResolvedValue(new Response(JSON.stringify({ state: 'refused', code: 'protected-effect-unavailable' }), { status: 200 }))
    await act(async () => { button(container, '接入工作区').click() })
    await act(async () => { button(container, '选择本机文件夹').click() })
    const note = node(container, '.workspace-adopt-note')
    expect(note.textContent).toContain('本次未接入')
    expect(note.textContent).not.toContain('protected-effect-unavailable')
    expect(recentRefusals().some((item) => item.code === 'protected-effect-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(container.textContent).not.toContain('已接入工作区')
    expect(requests.mock.calls.some(call => call[0] === '/.sage/workspace/pick' && call[1]?.method === 'POST')).toBe(true)
    expect(requests.mock.calls.some(call => call[0] === '/.sage/workspace/adopt')).toBe(false)
  })

  it('reports a cancelled directory pick without creating or binding anything', async () => {
    const container = await openWithList()
    requests.mockResolvedValue(new Response(JSON.stringify({ state: 'cancelled' }), { status: 200 }))
    await act(async () => { button(container, '接入工作区').click() })
    await act(async () => { button(container, '选择本机文件夹').click() })
    expect(node(container, '.workspace-adopt-note').textContent).toContain('已取消目录选择')
    expect(node(container, '.workspace-adopt-note').textContent).toContain('没有创建或绑定任何工作区')
    expect(container.textContent).not.toContain('已接入工作区')
    expect(requests.mock.calls.some(call => call[0] === '/.sage/workspace/adopt')).toBe(false)
  })

  it('reports the adopted title without inserting a local list row', async () => {
    const container = await openWithList()
    requests.mockImplementation(async (url: string) => {
      if (url === '/.sage/workspace/pick') {
        return new Response(JSON.stringify({
          state: 'picked', candidateToken: 'tok-w9', suggestedTitle: '新工作区', displayPath: '/controlled/w9', alreadyAdopted: false,
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'adopted', workspaceId: 'w9', path: '/controlled/w9', title: '新工作区' }), { status: 200 })
    })
    await act(async () => { button(container, '接入工作区').click() })
    await act(async () => { button(container, '选择本机文件夹').click() })
    await act(async () => { button(container, '确认接入').click() })
    const note = node(container, '.workspace-adopt-note')
    expect(note.textContent).toContain('已接入工作区 新工作区')
    expect(note.textContent).not.toContain('以下一次读取为准')
    expect(container.querySelector('.ws-detail[data-workspace-id="w9"]')).not.toBeNull()
    await act(async () => { button(container, '返回工作区').click() })
    expect(Array.from(container.querySelectorAll('article.ws-card'))).toHaveLength(1)
  })
})

// P7-O2: the send button's named readiness. Before this the button's `disabled` omitted
// `executing`, so a running turn left it enabled and the click round-tripped to the backend's
// `session-send-not-idle` refusal. The assertions pin BOTH halves — the named reason AND the
// disabled state — because the attribute ALREADY carried 执行中 before the fix; a test that only
// read the attribute would have passed against the broken code.
describe('P7-O2 composer send readiness', () => {
  const sendButton = (container: HTMLElement): HTMLButtonElement => button(container, '发送任务')
  /** A read projection whose session slot is mid-turn. `executing` comes from this slot, never
   *  from local state, so the fixture has to carry a whole session. */
  const executingRead: DesktopRead = {
    kind: 'read',
    runtime: { status: 'ready', message: '运行时已连接', retryable: false },
    session: {
      context: { matterRef: 'm1', revisionRef: 'r1', workspaceRef: 'w1', workspaceRoot: '/controlled/w1', contextGeneration: 1, frameGeneration: 2, sessionId: 's1' },
      title: '进行中的会话', messages: [], execution: 'executing', lastTurnEnd: null,
      turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [], hunks: [] },
      contextUsage: null, approvals: null, modelQueue: null, plans: null, pending: [],
      queue: { state: 'read', occurrences: [] }, terminal: null, toolResults: null, sideChats: null,
      paused: false, streamBroken: false, canSubmit: true,
    },
  }

  it('morphs the primary slot while a turn is executing — no send button exists to be blocked', async () => {
    const { container } = mount(async () => executingRead)
    await settle()
    // C1: the P7-O2 defect (an enabled send round-tripping to session-send-not-idle) is now
    // structurally impossible — mid-turn the slot carries 追加到队列/停止生成, never 发送任务.
    expect(container.querySelector('button[aria-label="发送任务"]')).toBeNull()
    write(container, '一段草稿')
    const queue = button(container, '追加到队列')
    expect(queue.disabled).toBe(false)
    expect(queue.getAttribute('data-composer-action')).toBe('queue')
    // Empty the draft: the same slot becomes 停止生成.
    write(container, '')
    const stop = button(container, '停止生成')
    expect(stop.disabled).toBe(false)
    expect(stop.getAttribute('data-composer-action')).toBe('stop')
  })

  it('surfaces matterLinks unavailable reason code at the matter section level (B5-B5)', async () => {
    const withBrokenLinks = classifyDesktopState({
      ...desktopSessionPayload(),
      matterLinks: { state: 'unavailable', code: 'matter-link-trail-unreadable', links: [], trail: [] },
    })
    const { container } = mount(async () => withBrokenLinks)
    await settle()
    click(button(container, '工作区'))
    click(node<HTMLButtonElement>(container, 'article.ws-card button[aria-label^="进入工作区"]'))
    // B4: the failed link read is named in a sentence; the code is machine-readable only.
    expect(container.textContent).toContain('事项与工作区的关联暂时读不出来')
    expect(container.textContent).not.toContain('matter-link-trail-unreadable')
    expect(container.querySelector('[data-reason="matter-link-trail-unreadable"]')).not.toBeNull()
  })

  it('leaves the send enabled with no named reason once a session is active, the draft is real, and no turn runs', async () => {
    const sessionReady = classifyDesktopState(desktopSessionPayload())
    const { container } = mount(async () => sessionReady)
    await settle()
    write(container, '一段草稿')
    const send = sendButton(container)
    expect(send.disabled).toBe(false)
    expect(send.getAttribute('data-send-readiness')).toBeNull()
  })

  it('keeps the button disabled with no reason when a session is active and the draft is empty, and shows 先接入工作区并创建事项 when no session exists (B2-1 / B2-2)', async () => {
    const sessionReady = classifyDesktopState(desktopSessionPayload())
    const { container } = mount(async () => sessionReady)
    await settle()
    const send = sendButton(container)
    expect(send.disabled).toBe(true)
    expect(send.getAttribute('data-send-readiness')).toBeNull()

    // ADR-0449: with no session the empty draft still disables send, but there is no 「先接入工作区」
    // reason any more — the first message starts a matter through the 开工确认卡 instead.
    const { container: noSessionContainer } = mount(async () => ready)
    await settle()
    const noSessionSend = sendButton(noSessionContainer)
    expect(noSessionSend.disabled).toBe(true)
    expect(noSessionSend.getAttribute('data-send-readiness')).toBeNull()
    const reason = node(noSessionContainer, '.home-composer > p[role="status"]')
    expect(reason.textContent).toContain('开工确认卡')
    expect(noSessionContainer.textContent).not.toContain('先接入工作区并创建事项')
    expect(noSessionContainer.querySelector('.workspace-summary')).toBeNull()
  })

  it('renders the structured AutomationPage and UsageEntry dialog, with the mobile page retired (MECE P1)', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    expect(container.querySelector('.home-composer')).not.toBeNull()

    click(button(container, '账号与设置'))
    click(button(container, '实时用量与上下文'))
    const usageDialog = node(container, '#usage-popover-dialog')
    expect(usageDialog.textContent).toContain('实时用量与上下文状态')
    expect(usageDialog.textContent).not.toContain('套餐额度')
    expect(usageDialog.textContent).not.toContain('资源包')
    expect(usageDialog.textContent).not.toContain('本月额度统计即将推出')
    expect(usageDialog.textContent).not.toContain('usage-provider-unavailable')  // F-003
    // 详情 is the only action; it navigates and asks no service.
    const beforeActions = requests.mock.calls.length
    // Escape restores focus to the account opener.
    const opener = button(container, '账号与设置')
    key(usageDialog, 'Escape')
    expect(container.querySelector('#usage-popover-dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    // B2 (ADR-0438): 打开用量与账单 navigates to the real 用量与账单 page and closes the popover on the way.
    click(opener)
    click(button(container, '实时用量与上下文'))
    const reopened = container.querySelector<HTMLElement>('#usage-popover-dialog')!
    click(button(reopened, '用量与账单'))
    expect(container.querySelector('[aria-label="用量与账单"]')).not.toBeNull()
    expect(container.querySelector('#usage-popover-dialog')).toBeNull()
    // The page's only new call is the billing section's own GET read (/.sage/billing);
    // the 详情 action itself asks no service and writes nothing.
    const callsAfter = requests.mock.calls.slice(beforeActions)
    expect(callsAfter.every((call) => call[0] === '/.sage/billing')).toBe(true)
    // An outside pointerdown closes it as well.
    click(opener)
    click(button(container, '实时用量与上下文'))
    expect(container.querySelector('#usage-popover-dialog')).not.toBeNull()
    act(() => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) })
    expect(container.querySelector('#usage-popover-dialog')).toBeNull()

    click(button(container, '自动化'))
    expect(node(container, '.automation-page h1').textContent).toBe('自动化')
    expect(node(container, '[role="tablist"][aria-label="自动化视图"]').textContent).toContain('运行记录')
    // P03.list.empty: the honest empty state, not an empty task list. The card is a status
    // region carrying the full sentence; no task row may exist at all.
    const emptyCard = node(container, '.automation-page .outstanding-feature[role="status"]')
    expect(emptyCard.textContent).toBe('自动化列表尚未读取。')
    expect(container.querySelector('.automation-page li')).toBeNull()
    // The local/cloud scope filter is gone: there is only one automation store, so a scope
    // picker could only lie about where a draft lives.
    expect(container.querySelector('[aria-label="自动化筛选"]')).toBeNull()
    // The three view tabs switch; the static template guide stays on 模板, the other two say 尚未读取.
    for (const label of ['模板', '运行记录', '规则']) {
      click(button(container, `自动化页签 ${label}`))
      expect(node(container, `.automation-page [aria-label="自动化页签 ${label}"]`).getAttribute('aria-selected')).toBe('true')
      expect(node(container, '.automation-page .outstanding-feature').textContent)
        .toBe(label === '模板' ? '先选用下面的跨境常用模板，快速建立定时巡检。' : '自动化列表尚未读取。')
    }
    expect(container.querySelector('.home-composer')).toBeNull()

    // AUTO-IA: 新建自动化 writes a real definition through /.sage/automation. The blocked
    // fixture forwards no playbook list, so the honest blocker keeps 保存 disabled — the form
    // never offers a draft that would vanish on reload.
    click(button(container, '自动化页签 规则'))
    click(button(container, '新建自动化'))
    const form = node(container, '[role="dialog"][aria-label="新建自动化"]')
    for (const label of ['自动化名称', '选择协作流程', '调度方式', '开启调度']) {
      expect(form.querySelector(`[aria-label="${label}"]`), label).not.toBeNull()
    }
    // T-W4-04 (E11): 每月 is the default schedule; the faster cadences stay available.
    const modes = [...form.querySelectorAll<HTMLButtonElement>('[aria-label="调度方式"] button')]
    expect(modes.map((item) => [item.textContent, item.getAttribute('aria-pressed')]))
      .toEqual([
        ['手动触发', 'false'],
        ['按间隔', 'false'],
        ['每日', 'false'],
        ['每月', 'true'],
        ['每周', 'false'],
        ['自定义时间表达式', 'false'],
      ])
    expect(node<HTMLButtonElement>(form, 'button[aria-label="保存自动化"]').disabled).toBe(true)
    expect(form.textContent).toContain('正在加载…')
    writeInto(form, '自动化名称', '每日依赖检查')
    expect(node<HTMLButtonElement>(form, 'button[aria-label="保存自动化"]').disabled).toBe(true)
    click(button(form, '按间隔'))
    expect(form.querySelector('[aria-label="间隔分钟数"]')).not.toBeNull()
    // 取消 on a dirty form confirms the discard before closing; nothing is written either way.
    click(button(form, '取消'))
    const discard = node(container, '[role="alertdialog"]')
    click(button(discard, '放弃修改'))
    expect(container.querySelector('[role="dialog"][aria-label="新建自动化"]')).toBeNull()

    click(button(container, '返回首页'))
    expect(container.querySelector('.home-composer')).not.toBeNull()
    // B4-02 (ADR-0442 Q3-04): the 下载移动端 entry and the 移动端 page are gone — the product has
    // no mobile client, so the entry only promised a download that does not exist. The composer
    // stays on the home surface instead of being hidden behind a page nobody can reach.
    expect(container.querySelector('[aria-label="下载移动端"]')).toBeNull()
    expect(container.querySelector('.mobile-page')).toBeNull()
    expect(container.querySelector('.home-composer')).not.toBeNull()
  })

  it('closes the usage dialog automatically when another sidebar page is opened', async () => {
    const { container } = mount(async () => blocked)
    await settle()
    click(button(container, '账号与设置'))
    click(button(container, '实时用量与上下文'))
    expect(container.querySelector('#usage-popover-dialog')).not.toBeNull()
    // Navigating away must never leave the popover stuck over the sidebar navigation.
    click(button(container, '搜索'))
    expect(container.querySelector('[data-cmdk-palette="true"]')).not.toBeNull()
    expect(container.querySelector('#usage-popover-dialog')).toBeNull()
  })
})
describe('first-matter execution-environment handoff (P1-T3)', () => {
  const CARD = {
    confirmationId: 'confirmation-1',
    preparedAt: '2026-10-18T00:00:00.000Z',
    target: { matterRef: 'matter-9', revisionRef: 'revision-9' },
    action: { type: 'matter.create', scope: 'matter' },
    resources: [],
    prerequisites: [{ name: 'execution-environment', state: 'met', note: 'environment-chosen' }],
    costEstimate: { state: 'unavailable', note: 'estimate-unavailable' },
    effect: 'not-yet-happened',
  } as const

  const links = (matterRef: string, workspaceRef: string) => ({
    state: 'read',
    links: [{ matterRef, workspaceRef, workspacePath: `/controlled/${workspaceRef}`, linkedAt: '2026-10-18T00:00:00.000Z', isDefault: true }],
    trail: [],
  })

  function workspacePayload(workspaceIds: readonly string[], context: 'inactive' | 'active' = 'inactive') {
    const base = desktopSessionPayload()
    return {
      ...base,
      matter: null,
      matterList: { state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } },
      activeContext: context === 'inactive'
        ? { state: 'inactive', contextGeneration: 3 }
        : { state: 'active', contextGeneration: 3, matterId: 'matter:one', revisionId: 'revision:one', workspaceRef: 'workspace:one', frameGeneration: 5 },
      workspaces: {
        source: 'workspace-follow', state: 'read', reason: null,
        entries: workspaceIds.map((workspaceId, index) => ({
          workspaceId, path: `/controlled/${workspaceId}`, title: `工作区${String(index + 1)}`,
          sessionCount: 0, createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z',
        })),
        order: [...workspaceIds], archivedSessions: 0, frames: 1, unapplied: 0,
      },
      matterLinks: { state: 'read', links: [], trail: [] },
    }
  }

  function chainFetch(workspaceRef: string) {
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      calls.push({ url, body })
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-1' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', draftId: 'draft-1', card: CARD })
      if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', draftId: 'draft-1', matterRef: 'matter-9' })
      if (url === '/.sage/matter/link') return Response.json(links('matter-9', workspaceRef))
      if (url === '/.sage/context/select') {
        return Response.json({ state: 'selected', context: { state: 'active', matterId: 'matter-9', contextGeneration: 6 } })
      }
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    return calls
  }

  async function walkNewMatterWizard(container: HTMLElement): Promise<void> {
    await act(async () => { button(container, '新建事项').click() })
    const set = (label: string, text: string) => {
      const input = Array.from(container.querySelectorAll('label')).find(entry => entry.textContent?.includes(label))
        ?.querySelector('textarea, input') as HTMLTextAreaElement | HTMLInputElement | null
      expect(input, label).not.toBeNull()
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, text)
      act(() => { input!.dispatchEvent(new Event('input', { bubbles: true })) })
    }
    // W3: the creation panel is a four-step wizard — walk it like a user would.
    set('目标', '把季度复盘整理成结论')
    await act(async () => { button(container, '下一步事项步骤').click() })
    await act(async () => { button(container, '下一步事项步骤').click() })
    set('交付物', '一页结论卡')
    await act(async () => { button(container, '下一步事项步骤').click() })
    set('责任', '张三')
    await act(async () => { button(container, '生成确认卡').click() })
    await settle()
    await act(async () => { button(container, '确认创建事项').click() })
    await settle()
    await settle()
  }

  async function createThroughUi(container: HTMLElement): Promise<void> {
    await act(async () => { button(container, '工作区').click() })
    await settle()
    await act(async () => { button(container, '进入工作区 工作区1').click() })
    await settle()
    await walkNewMatterWizard(container)
  }

  it('binds the single available workspace automatically after creation', async () => {
    const calls = chainFetch('workspace:one')
    const { container } = mount(async () => classifyDesktopState(workspacePayload(['workspace:one'])))
    await settle()
    await createThroughUi(container)
    const urls = calls.map(call => call.url)
    expect(urls).toEqual([
      '/.sage/draft/create', '/.sage/draft/update', '/.sage/draft/prepare-confirm', '/.sage/draft/convert',
      '/.sage/matter/link', '/.sage/matter/link', '/.sage/context/select',
    ])
    expect(calls[4]?.body).toEqual({ action: 'link', matterRef: 'matter-9', workspaceRef: 'workspace:one' })
    expect(calls[5]?.body).toEqual({ action: 'set-default', matterRef: 'matter-9', workspaceRef: 'workspace:one' })
    expect(calls[6]?.body).toEqual({ matterId: 'matter-9', expectedContextGeneration: 3 })
    expect(container.querySelector('#desktop-read-status')).toBeNull()
    expect(container.textContent).toContain('执行环境已就绪')
  })

  it('keeps the creation entry once a matter exists — the second matter must stay reachable', async () => {
    // Measured before this test existed: the entry lived only in the empty-roster branch, so a
    // user holding one matter could never create another. The backend never restricted creation
    // to the first matter; only the render branch did.
    const payload = workspacePayload(['workspace:one'])
    const withRoster = {
      ...payload,
      matterList: {
        state: 'read' as const,
        code: null,
        items: [{
          itemId: 'matter:one', matterRef: 'matter:one', title: '已有事项',
          partition: 'in-progress' as const, triggers: [], acceptanceCandidateCount: 0,
          lifecycle: 'active' as const, updatedAt: '2026-10-05T00:00:00Z',
        }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    }
    const { container } = mount(async () => classifyDesktopState(withRoster as never))
    await settle()
    await act(async () => { button(container, '工作区').click() })
    await settle()
    await act(async () => { button(container, '进入工作区 工作区1').click() })
    await settle()
    expect(container.textContent).toContain('已有事项')
    expect(button(container, '新建事项')).not.toBeNull()
    await act(async () => { button(container, '新建事项').click() })
    await settle()
    // The panel opened: its own fields are the proof the entry still works, not just renders.
    expect(container.textContent).toContain('目标')
  })

  it('opens the session when a roster row is chosen on 进行中 — selecting alone looked dead (桌面审计 F-018)', async () => {
    // Measured on the installed dmg 2026-11-10: 「打开事项」selected the matter and set a notice, but the
    // page stayed on 进行中 with nothing else changing. A successful select must open the task surface.
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as { matterId?: string }
      calls.push({ url, body })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', matterId: body?.matterId, contextGeneration: 4 } })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const payload = workspacePayload(['workspace:one'])
    const withRoster = {
      ...payload,
      matterList: {
        state: 'read' as const, code: null,
        items: [{ itemId: 'matter:one', matterRef: 'matter:one', title: '进行中的事项', partition: 'in-progress' as const, triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const, updatedAt: '2026-10-05T00:00:00Z' }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    }
    const { container } = mount(async () => classifyDesktopState(withRoster as never))
    await settle()
    await act(async () => { button(container, '进行中').click() })
    await settle()
    await act(async () => { button(container, '打开事项 进行中的事项').click() })
    await settle()
    await settle()
    expect(calls.map(call => call.url)).toContain('/.sage/context/select')
    expect(button(container, '新任务').getAttribute('aria-current')).toBe('page')
    expect(container.textContent).not.toContain('已打开事项')
    expect(container.textContent).not.toContain('已切换到事项 matter:one')
  })

  it('opens the session when a search hit is chosen — the search page used its own select+工作区 path (桌面审计 F-018 族)', async () => {
    // Measured on the installed dmg 2026-11-10: 搜索命中点击后落在工作区页、事项被选中但会话未打开，
    // 且通知直出原始 matterRef。搜索必须与名册页走同一条 openMatterFromRoster。
    const calls: Array<{ readonly url: string, readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as { matterId?: string, query?: string }
      calls.push({ url, body })
      if (url === '/.sage/search') return Response.json({ state: 'read', query: body?.query ?? '', matters: [{ matterRef: 'matter:hit', title: '搜索命中的事项', matchedField: 'goal' }], sessions: { state: 'available', items: [], hasMore: false } })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', matterId: body?.matterId, contextGeneration: 5 } })
      return Response.json({ code: 'unexpected-request' }, { status: 404 })
    }))
    const { container } = mount(async () => classifyDesktopState(workspacePayload(['workspace:one']) as never))
    await settle()
    click(button(container, '搜索'))
    await settle()
    const input = container.querySelector<HTMLInputElement>('input[aria-label="搜索查询"]')!
    expect(input).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '命中')
    act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 280)) })
    await settle()
    const hit = [...container.querySelectorAll<HTMLElement>('.cmdk-item')].find((el) => el.textContent?.includes('搜索命中的事项')) ?? null
    expect(hit).not.toBeNull()
    await act(async () => { hit!.click() })
    await settle()
    await settle()
    expect(calls.map(call => call.url)).toContain('/.sage/context/select')
    expect(button(container, '新任务').getAttribute('aria-current')).toBe('page')
    expect(container.textContent).not.toContain('已打开事项')
    expect(container.textContent).not.toContain('已切换到事项 matter:hit')
  })

  it('opens a NEW matter surface for 与 X 对话 instead of landing inside the active session (桌面审计 F-013)', async () => {
    // Measured on the installed dmg 2026-11-11: clicking 对话 on an expert card navigated to
    // 新任务 but rendered the CURRENT active matter's session — the old transcript, including
    // earlier failed turns, stayed on screen. User decision A: the control opens a new expert
    // conversation, so the task surface must show HomeContent with the prefilled draft.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'unexpected-request' }, { status: 404 })))
    const { container } = mount(async () => classifyDesktopState(desktopSessionPayload()))
    await settle()
    await act(async () => { button(container, '专家').click() })
    await settle()
    await act(async () => { button(container, '与 天時 对话').click() })
    await settle()
    await settle()
    expect(button(container, '新任务').getAttribute('aria-current')).toBe('page')
    expect(container.textContent).toContain('试试这些')
    expect(container.textContent).not.toContain('实际回复')
    const draft = node<HTMLTextAreaElement>(container, 'textarea[aria-label="任务输入"]')
    expect(draft.value).toContain('天時')
  })

  it('does not bind when no workspace exists and says what to do next', async () => {
    const calls = chainFetch('workspace:one')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    await act(async () => {
      root.render(createElement(MatterSection, { state: classifyDesktopState(workspacePayload([])), refresh: () => {} }))
    })
    await settle()
    await walkNewMatterWizard(container)
    expect(calls.some(call => call.url === '/.sage/matter/link' || call.url === '/.sage/context/select')).toBe(false)
    expect(container.textContent).toContain('当前没有可用工作区')
  })

  it('leaves the workspace choice to the user when several exist', async () => {
    const calls = chainFetch('workspace:one')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    await act(async () => {
      root.render(createElement(MatterSection, { state: classifyDesktopState(workspacePayload(['workspace:one', 'workspace:two'])), refresh: () => {} }))
    })
    await settle()
    await walkNewMatterWizard(container)
    expect(calls.some(call => call.url === '/.sage/matter/link' || call.url === '/.sage/context/select')).toBe(false)
    expect(container.textContent).toContain('选择一个工作区')
  })

  it('never replaces an already active context after creation', async () => {
    const calls = chainFetch('workspace:one')
    const { container } = mount(async () => classifyDesktopState(workspacePayload(['workspace:one'], 'active')))
    await settle()
    await createThroughUi(container)
    expect(calls.some(call => call.url === '/.sage/matter/link' || call.url === '/.sage/context/select')).toBe(false)
  })
})

// P7-O4 follow-up + P1 workspace-flow follow-up: the composer model label pre-read, the
// ModelSelector → Settings deep link, and the chip/adopt one-click workspace handoff.
describe('P7-O4 model label pre-read and P1 workspace deep links', () => {
  const catalogReceipt = Response.json({
    state: 'catalog',
    catalog: {
      default: { provider: 'deepseek-official', model: 'deepseek-flash' },
      groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'Flash' }] }],
      failures: [],
    },
  })
  const signedInBootstrap = async (): Promise<DesktopBootstrapRead> => ({
    kind: 'read',
    state: { runtime: 'ready', auth: 'signed-in', theme: 'system', density: 'comfortable', trialActive: true },
  })
  const signedOutBootstrap = async (): Promise<DesktopBootstrapRead> => ({
    kind: 'read',
    state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
  })
  const workspaceRow = (workspaceId: string, index: number) => ({
    workspaceId, path: `/controlled/${workspaceId}`, title: `工作区${String(index + 1)}`,
    sessionCount: 0, createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z',
  })
  /** An inactive-context read with no session, so HomeContent (and its chips) render. */
  const homeRead = (workspaceIds: readonly string[]) => classifyDesktopState({
    ...desktopSessionPayload(),
    matter: null,
    matterList: { state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } },
    activeContext: { state: 'inactive', contextGeneration: 3 },
    sessionChannel: { ...desktopSessionPayload().sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    workspaces: {
      source: 'workspace-follow', state: 'read', reason: null,
      entries: workspaceIds.map(workspaceRow),
      order: [...workspaceIds], archivedSessions: 0, frames: 1, unapplied: 0,
    },
    matterLinks: { state: 'read', links: [], trail: [] },
  })

  // ADR-0448 Q2-A narrowed by TODO-A03: the home surface still carries NO credential chip — but a
  // missing key now earns ONE actionable guide card, and only when all three legs are confirmed:
  // catalog default is the built-in DeepSeek route (or unset), the credential describe says
  // unconfigured, and no dismissal was saved. This fixture confirms all three, so the card must
  // render; the old chip assertions stay to prove the chip itself never came back.
  it('ADR-0448 Q2-A + TODO-A03: no credential chip; the guide card renders only on a confirmed missing key', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    expect(container.querySelector('[aria-label="对话就绪条件"]')).toBeNull()
    expect(container.querySelector('[aria-label="配置模型凭据"]')).toBeNull()
    expect(container.textContent).not.toContain('模型凭据')
    expect(container.textContent).not.toContain('运行模式未知')
    expect(container.textContent).not.toContain('工作区待接入')
    const guide = node(container, '[aria-label="模型密钥配置引导"]')
    expect(guide.textContent).toContain('配置自有模型密钥（高级）')
    // 2026-11-15: the key is pasted and saved on the card itself; settings is the secondary path.
    expect(node(guide, 'input[aria-label="模型服务密钥"]')).not.toBeNull()
    expect(guide.textContent).toContain('保存并连接')
    expect(guide.textContent).toContain('使用其他模型')
    expect(guide.textContent).toContain('稍后再说')
  })

  it('TODO-A03: a configured credential keeps the guide card off home', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: true, source: 'file', writable: true }],
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    expect(container.querySelector('[aria-label="模型密钥配置引导"]')).toBeNull()
  })

  it('TODO-A03: a saved dismissal keeps the guide card off home across the settings read', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
        })
      }
      if (url === '/.sage/settings' && (init?.method ?? 'GET') === 'GET') {
        return Response.json({
          state: 'read', savedAt: '2026-11-14T00:00:00.000Z',
          families: {
       general: {}, shortcuts: { bindings: [] }, usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [], credentialPromptDismissed: true },
          },
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    await settle()
    expect(container.querySelector('[aria-label="模型密钥配置引导"]')).toBeNull()
  })

  it('TODO-A03: a custom default route never triggers the credential read or the card', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') {
        return Response.json({
          state: 'catalog',
          catalog: {
            default: { provider: 'my-relay', model: 'kimi-k2' },
            groups: [{ id: 'my-relay', name: 'My Relay', models: [{ id: 'kimi-k2', name: 'Kimi K2' }] }],
            failures: [],
          },
        })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    expect(container.querySelector('[aria-label="模型密钥配置引导"]')).toBeNull()
    // The custom route carries its own credential — the built-in key read must not even fire.
    expect(fetcher.mock.calls.some(([url, init]) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      return url === '/.sage/credentials' && body?.action === 'describe'
    })).toBe(false)
  })

  it('TODO-A03: 稍后再说 persists the dismissal and 填入 API Key opens the models pane', async () => {
    const posts: Array<{ family?: string, patch?: Record<string, unknown> }> = []
    let dismissed = false
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
        })
      }
      if (url === '/.sage/settings') {
        if ((init?.method ?? 'GET') === 'POST') {
          posts.push(body as { family?: string, patch?: Record<string, unknown> })
          if (body?.family === 'onboarding' && body.patch?.credentialPromptDismissed === true) dismissed = true
          return Response.json({ state: 'saved', family: 'onboarding', savedAt: '2026-11-14T00:00:00.000Z' })
        }
        return Response.json({
          state: 'read', savedAt: '2026-11-14T00:00:00.000Z',
          families: {
       general: {}, shortcuts: { bindings: [] }, usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [], credentialPromptDismissed: dismissed },
          },
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    const guide = node(container, '[aria-label="模型密钥配置引导"]')
    click(button(guide, '稍后再说'))
    await settle()
    await settle()
    expect(posts).toEqual([{ family: 'onboarding', patch: { credentialPromptDismissed: true } }])
    expect(container.querySelector('[aria-label="模型密钥配置引导"]')).toBeNull()
  })

  it('2026-11-15: the home card saves the key itself and retires on the confirmed re-read', async () => {
    let configured = false
    const sets: unknown[] = []
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured, source: configured ? 'file' : null, writable: true }],
        })
      }
      if (url === '/.sage/credentials' && body?.action === 'set') {
        sets.push(body.value)
        configured = true
        return Response.json({ state: 'saved' })
      }
      if (url === '/.sage/settings') {
        return Response.json({
          state: 'read', savedAt: '2026-11-15T00:00:00.000Z',
          families: {
       general: {}, shortcuts: { bindings: [] }, usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [], credentialPromptDismissed: false },
          },
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    const guide = node(container, '[aria-label="模型密钥配置引导"]')
    const input = node<HTMLInputElement>(guide, 'input[aria-label="模型服务密钥"]')
    // An empty field cannot be submitted.
    expect(button(guide, '保存模型密钥').disabled).toBe(true)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '  sk-test-123  ')
    act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    click(button(guide, '保存模型密钥'))
    await settle()
    await settle()
    await settle()
    // The value is sent once, trimmed; the card retires through the same describe read that showed it.
    expect(sets).toEqual(['sk-test-123'])
    expect(container.querySelector('[aria-label="模型密钥配置引导"]')).toBeNull()
    expect(container.textContent).toContain('模型已连好')
    expect(container.textContent).not.toContain('sk-test-123')
  })

  it('auto-sets the default DeepSeek model when saving the home key while catalog.default is null, and opens in-progress rows even while composing', async () => {
    let configured = false
    let currentDefault: { readonly provider: string, readonly model: string } | null = null
    const setDefaultCalls: unknown[] = []
    const selectCalls: unknown[] = []
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') {
        return Response.json({
          state: 'catalog',
          catalog: {
            default: currentDefault,
            groups: [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'Flash' }] }],
            failures: [],
          },
        })
      }
      if (url === '/.sage/model-config' && body?.action === 'set-default') {
        setDefaultCalls.push(body)
        currentDefault = { provider: String(body.provider), model: String(body.model) }
        return Response.json({ state: 'default-set', selection: currentDefault })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured, source: configured ? 'file' : null, writable: true }],
        })
      }
      if (url === '/.sage/credentials' && body?.action === 'set') {
        configured = true
        return Response.json({ state: 'saved' })
      }
      if (url === '/.sage/settings') {
        return Response.json({
          state: 'read', savedAt: '2026-11-15T00:00:00.000Z',
          families: {
       general: {}, shortcuts: { bindings: [] }, usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [], credentialPromptDismissed: false },
          },
        })
      }
      if (url === '/.sage/context/select') {
        selectCalls.push(body)
        return Response.json({ state: 'selected', context: { state: 'active', contextGeneration: 8, matterId: body?.matterId } })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const defaultPayload = desktopSessionPayload()
    const activeMatterId = defaultPayload.activeContext.matterId
    const activeGen = defaultPayload.activeContext.contextGeneration
    const activeWithInProgress = classifyDesktopState({
      ...defaultPayload,
      matterList: {
        state: 'read', code: null,
        items: [{ itemId: activeMatterId, matterRef: activeMatterId, title: '正在推进的推广计划', workspaceTitle: '主工作区', partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-16T00:00:00Z' }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    })
    const { container } = mount(async () => activeWithInProgress, signedInBootstrap)
    await settle()
    await settle()
    // Navigate to 新任务 while a session is active (composing = true).
    click(button(container, '新任务'))
    await settle()
    await settle()
    await settle()
    const guide = node(container, '[aria-label="模型密钥配置引导"]')
    const input = node<HTMLInputElement>(guide, 'input[aria-label="模型服务密钥"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'sk-auto-default')
    act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    click(button(guide, '保存模型密钥'))
    await settle()
    await settle()
    await settle()
    expect(setDefaultCalls).toEqual([{ action: 'set-default', provider: 'deepseek-official', model: 'deepseek-flash' }])
    // Clicking the in-progress row inside HomeAttentionCard while composing selects the matter and exits composing back to the session view.
    const row = node<HTMLButtonElement>(container, '.home-attention-card button.sg-task-row-main')
    click(row)
    await settle()
    await settle()
    expect(selectCalls).toEqual([{ matterId: activeMatterId, expectedContextGeneration: activeGen }])
    expect(container.querySelector('[aria-label="当前会话"]')).not.toBeNull()
  })

  it('SUI-07 / W2: 首页通过「待关注事项」统一展示 action 与 in-progress 事项，隐藏旧恢复条并支持进入会话', async () => {
    // HomeAttentionCard merges needsAction ahead of inProgress into one bounded slot without
    // duplicating resumable chips above it.
    const selectCalls: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/context/select') {
        selectCalls.push(body)
        return Response.json({ state: 'selected', context: { state: 'active', contextGeneration: 6, matterId: body?.matterId } })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    }))
    const payload = desktopSessionPayload()
    const read = classifyDesktopState({
      ...payload,
      matter: null,
      matterList: {
        state: 'read', code: null,
        items: [
          { itemId: 'matter:act', matterRef: 'matter:act', title: '等你补充资料的事项', workspaceTitle: '主工作区', partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 'p1', count: 2 }], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-19T00:00:00Z' },
          { itemId: 'matter:prog', matterRef: 'matter:prog', title: '进行中的事项', workspaceTitle: null, partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-11-19T00:00:00Z' },
        ],
        counts: { action: 1, inProgress: 1, acceptance: 0 },
      },
      activeContext: { state: 'inactive', contextGeneration: 3 },
      sessionChannel: { ...payload.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
      workspaces: {
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [workspaceRow('ws-1', 0)], order: ['ws-1'], archivedSessions: 0, frames: 1, unapplied: 0,
      },
      matterLinks: { state: 'read', links: [{ workspaceId: 'ws-1', matterRef: 'matter:act', isDefault: true }], trail: [] },
    })
    const { container } = mount(async () => read, signedInBootstrap)
    await settle()
    await settle()
    expect(container.querySelector('.workspace-chips')).toBeNull()
    const section = node(container, 'section[aria-label="待关注事项"]')
    expect(section.textContent).toContain('待关注事项')
    expect(section.textContent).toContain('待我处理')
    expect(section.textContent).toContain('待继续输入×2')
    expect(section.textContent).toContain('主工作区')
    expect(section.textContent).toContain('进行中的事项')
    expect(section.textContent).toContain('查看待处理（1）')
    expect(section.textContent).toContain('查看进行中（1）')
    click(node<HTMLButtonElement>(section, 'button.sg-task-row-main'))
    await settle()
    await settle()
    expect(selectCalls).toEqual([{ matterId: 'matter:act', expectedContextGeneration: 3 }])
  })

  it('SUI-07 / W2: 空待处理与进行中队列时隐藏「待关注事项」卡片', async () => {
    // signedInBootstrap arms the home-guide catalog pre-read; answer it with a refusal receipt
    // instead of the file's default undefined fetch (same convention as the sibling tests).
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'unavailable' })))
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    expect(container.querySelector('section[aria-label="待关注事项"]')).toBeNull()
  })

  it('W2c: 顶栏运行状态徽章如实反映 runtime 三态，点击进入帮助与诊断', async () => {
    const { container } = mount(async () => ({ kind: 'read' as const, runtime: { status: 'recovering' as const, message: '运行时正在恢复。', retryable: true } }))
    await settle()
    click(button(container, '全部任务'))
    const chip = node<HTMLButtonElement>(container, '.shell-status')
    expect(chip.dataset.runtime).toBe('recovering')
    expect(chip.textContent).toContain('恢复中')
    expect(chip.getAttribute('aria-label')).toContain('恢复中')
    click(chip)
    await settle()
    await settle()
    expect(node(container, 'button[aria-label="导出诊断包"]')).not.toBeNull()
  })

  it('TODO-A03: 填入 API Key lands on the settings models pane', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/credentials' && body?.action === 'describe') {
        return Response.json({
          state: 'read',
          entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
        })
      }
      if (url === '/.sage/settings') {
        return Response.json({
          state: 'read', savedAt: '2026-11-14T00:00:00.000Z',
          families: {
       general: {}, shortcuts: { bindings: [] }, usage: {},
            onboarding: { completed: true, step: 3, markets: [], channels: [], categories: [], credentialPromptDismissed: false },
          },
        })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    await settle()
    const guide = node(container, '[aria-label="模型密钥配置引导"]')
    click(button(guide, '使用其他模型'))
    await settle()
    await settle()
    // The settings surface opens on the models pane — the InstanceCredentialCard input is there.
    expect(node(container, '#models-instance-key')).not.toBeNull()
  })

  it('ADR-0449 quick start: the first message with no session prepares the 开工确认卡 and 开始执行 walks convert → adopt(unassigned) → link → set-default → select', async () => {
    const calls: Array<{ readonly url: string, readonly body: Record<string, unknown> | undefined }> = []
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as Record<string, unknown>
      calls.push({ url, body })
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', draftId: 'd1', card: { confirmationId: 'c1' } })
      if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', draftId: 'd1', matterRef: 'm1' })
      if (url === '/.sage/workspace/adopt') return Response.json({ state: 'adopted', workspaceId: 'w-unassigned', path: '/docs/Sage/未关联工作区', title: '未关联工作区' })
      if (url === '/.sage/matter/link') return Response.json({ state: 'read', links: [], trail: [] })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', contextGeneration: 4, matterId: 'm1' } })
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    write(container, '帮我评估德国市场的进入机会')
    click(button(container, '发送任务'))
    await settle()
    const card = node(container, '[aria-label="确认执行方案"]')
    expect(card.textContent).toContain('帮我评估德国市场的进入机会')
    // 交付物/责任方是确认卡上的可编辑声明，默认值预填、用户可改。
    expect(node<HTMLInputElement>(card, 'input[aria-label="交付物"]').value).toBe('会话产出')
    expect(node<HTMLInputElement>(card, 'input[aria-label="责任方"]').value).toBe('Sage 助手（自动）')
    const deliverableInput = node<HTMLInputElement>(card, 'input[aria-label="交付物"]')
    const responsibilityInput = node<HTMLInputElement>(card, 'input[aria-label="责任方"]')
    expect(deliverableInput.getAttribute('aria-required')).toBe('true')
    expect(responsibilityInput.getAttribute('aria-required')).toBe('true')
    expect(card.textContent).toContain('交付物（必填）')
    expect(card.textContent).toContain('责任方（必填）')
    expect(node(card, '#kickoff-fields-hint').textContent).toContain('每项最多 200 字')
    expect(deliverableInput.getAttribute('aria-describedby')).toBe('kickoff-fields-hint')
    writeInto(card, '交付物', '')
    expect(deliverableInput.getAttribute('aria-invalid')).toBe('true')
    expect(node(card, '#kickoff-fields-error').getAttribute('role')).toBe('alert')
    click(button(card, '开始执行'))
    await settle()
    expect(calls.some((c) => c.url === '/.sage/draft/convert')).toBe(false)
    writeInto(card, '交付物', '会话产出')
    expect(card.querySelector('#kickoff-fields-error')).toBeNull()
    // 帧 04：确认卡出现后并行拉一次 kickoff-plan（本 mock 未接线 → 具名 unavailable，不阻塞卡片）。
    expect(calls.map((c) => c.url).filter((u) => u.startsWith('/.sage/draft'))).toEqual(['/.sage/draft/create', '/.sage/draft/update', '/.sage/draft/prepare-confirm', '/.sage/draft/kickoff-plan'])
    expect(calls.find((c) => c.url === '/.sage/draft/update')?.body).toEqual({ draftId: 'd1', fields: { goal: '帮我评估德国市场的进入机会', deliverable: '会话产出', responsibility: 'Sage 助手（自动）' } })
    // No send and no convert before the card is confirmed (Ticket 025).
    expect(calls.some((c) => c.url === '/.sage/draft/convert' || c.url === '/.sage/session/send')).toBe(false)
    click(button(card, '开始执行'))
    await settle()
    const chain = calls.map((c) => c.url).filter((u) => ['/.sage/draft/convert', '/.sage/workspace/adopt', '/.sage/matter/link', '/.sage/context/select'].includes(u))
    expect(chain).toEqual(['/.sage/draft/convert', '/.sage/workspace/adopt', '/.sage/matter/link', '/.sage/matter/link', '/.sage/context/select'])
    expect(calls.find((c) => c.url === '/.sage/draft/convert')?.body).toEqual({ draftId: 'd1', confirmationId: 'c1' })
    expect(calls.find((c) => c.url === '/.sage/workspace/adopt')?.body).toEqual({ mode: 'unassigned' })
    expect(calls.filter((c) => c.url === '/.sage/matter/link').map((c) => c.body?.action)).toEqual(['link', 'set-default'])
    expect(calls.find((c) => c.url === '/.sage/context/select')?.body).toEqual({ matterId: 'm1', expectedContextGeneration: 3 })
    // The draft stays in the composer until the session read arrives and the send goes out.
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('帮我评估德国市场的进入机会')
  })

  it('ADR-0449 quick start: edited 交付物/责任方 re-write the draft and spend the FRESH confirmation card', async () => {
    const calls: Array<{ readonly url: string, readonly body: Record<string, unknown> | undefined }> = []
    let prepareCount = 0
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as Record<string, unknown>
      calls.push({ url, body })
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/prepare-confirm') {
        prepareCount += 1
        return Response.json({ state: 'prepared', draftId: 'd1', card: { confirmationId: `c${prepareCount}` } })
      }
      if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', draftId: 'd1', matterRef: 'm1' })
      if (url === '/.sage/workspace/adopt') return Response.json({ state: 'adopted', workspaceId: 'w-unassigned', path: '/docs/Sage/未关联工作区', title: '未关联工作区' })
      if (url === '/.sage/matter/link') return Response.json({ state: 'read', links: [], trail: [] })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected', context: { state: 'active', contextGeneration: 4, matterId: 'm1' } })
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    write(container, '帮我评估德国市场的进入机会')
    click(button(container, '发送任务'))
    await settle()
    const card = node(container, '[aria-label="确认执行方案"]')
    writeInto(card, '交付物', '德国市场进入可行性报告')
    click(button(card, '开始执行'))
    await settle()
    const draftCalls = calls.filter((c) => c.url.startsWith('/.sage/draft')).map((c) => `${c.url}${c.body?.confirmationId === undefined ? '' : `(${String(c.body.confirmationId)})`}`)
    // prepare wrote defaults; the edit re-writes fields and re-prepares, so convert spends c2 —
    // the card fingerprinted on c1 described the old fields and must not cover the new ones.
    expect(draftCalls).toEqual([
      '/.sage/draft/create', '/.sage/draft/update', '/.sage/draft/prepare-confirm',
      '/.sage/draft/kickoff-plan',
      '/.sage/draft/update', '/.sage/draft/prepare-confirm', '/.sage/draft/convert(c2)',
    ])
    const updates = calls.filter((c) => c.url === '/.sage/draft/update').map((c) => c.body?.fields)
    expect(updates[1]).toEqual({ deliverable: '德国市场进入可行性报告', responsibility: 'Sage 助手（自动）' })
    expect(calls.find((c) => c.url === '/.sage/draft/convert')?.body).toEqual({ draftId: 'd1', confirmationId: 'c2' })
  })

  it('Figma 帧 04: a read kickoff plan renders the seven AI-drafted sections on the confirm card', async () => {
    const plan = {
      goal: '评估德国市场', scope: '只评估不执行', deliverable: '可行性报告',
      constraints: '两周内', acceptance: '含竞品对比', capabilityGaps: '无', executionPlan: '收集；分析；撰写',
    }
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', draftId: 'd1', card: { confirmationId: 'c1' } })
      if (url === '/.sage/draft/kickoff-plan') return Response.json({ state: 'read', plan })
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    write(container, '帮我评估德国市场的进入机会')
    click(button(container, '发送任务'))
    await settle()
    const card = node(container, '[aria-label="确认执行方案"]')
    // SUI-07: 七段计划收入原生可折叠 <details className="sg-kickoff-plan-fold">，默认折叠但 DOM 与文本完整保留，用户可点击展开。
    const fold = node<HTMLDetailsElement>(card, 'details.sg-kickoff-plan-fold')
    expect(fold.open).toBe(false)
    expect(card.textContent).toContain('AI 生成的计划草稿')
    for (const label of ['目标', '范围', '交付物', '约束', '验收清单', '能力缺口', '执行计划']) {
      expect(card.textContent).toContain(label)
    }
    expect(card.textContent).toContain('收集；分析；撰写')
    expect(node<HTMLInputElement>(card, 'input[aria-label="交付物"]').value).toBe('会话产出')
    click(node<HTMLElement>(fold, 'summary'))
    expect(fold.open).toBe(true)
  })

  it('Figma 帧 04: an unavailable kickoff plan names its code and never blocks the card', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd1' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', draftId: 'd1', card: { confirmationId: 'c1' } })
      if (url === '/.sage/draft/kickoff-plan') return Response.json({ state: 'unavailable', code: 'kickoff-plan-timeout' })
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    write(container, '一句话任务')
    click(button(container, '发送任务'))
    await settle()
    const card = node(container, '[aria-label="确认执行方案"]')
    // 2026-11-15: the code is machine-readable only; the sentence says what it means.
    expect(card.textContent).not.toContain('kickoff-plan-timeout')
    expect(node(card, '[data-reason="kickoff-plan-timeout"]').textContent).toContain('可以直接开始')
    expect(card.textContent).not.toContain('执行计划')
    // 开始执行仍然可用——规划是建议性的。
    expect(button(card, '开始执行')).toBeDefined()
  })

  it('ADR-0449 quick start refuses by step and keeps the draft when the chain breaks', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      if (url === '/.sage/draft/create') return Response.json({ state: 'unavailable', drafts: [], code: 'draft-custody-unavailable' })
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => homeRead(['ws-1']), signedInBootstrap)
    await settle()
    write(container, '一句话任务')
    click(button(container, '发送任务'))
    await settle()
    expect(container.querySelector('[aria-label="确认执行方案"]')).toBeNull()
    expect(container.textContent).toContain('未能生成开工确认卡：服务暂时连不上，请稍后重试。草稿已保留。')
    expect(recentRefusals().some((item) => item.code === 'draft-custody-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(node<HTMLTextAreaElement>(container, 'textarea').value).toBe('一句话任务')
  })

  it('pre-reads the default model label once the account is signed-in and the desktop reads', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => ready, signedInBootstrap)
    await settle()
    const calls = fetcher.mock.calls.filter(([url]) => url === '/.sage/model-config')
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({ action: 'catalog' })
    // The first-screen label carries the resolved route name before the menu is ever opened.
    // C1: the binding variant's accessible name is 模型：{route} — it lives in the 高级
    // popover now (X-C03, ADR-0546 D5); open it before locating .model-binding.
    const advancedToggle = container.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')
    expect(advancedToggle).not.toBeNull()
    await act(async () => { advancedToggle!.click() })
    await settle()
    expect(container.querySelector('.model-binding button')?.textContent).toContain('Flash')
  })

  it('issues no catalog request at mount while signed out', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'refused', code: 'unavailable' }))
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => ready, signedOutBootstrap)
    await settle()
    // S001: signed-out opens the login surface — no shell, and still no catalog read.
    expect(container.querySelector('.login-page')).not.toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    // Trial entry reaches the shell while still signed out; the catalog pre-read stays gated
    // on signed-in, so the model label renders without a 'Flash' pre-read.
    await enterTrialEntry(container)
    expect(fetcher).not.toHaveBeenCalled()
    const signedOutToggle = container.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')
    expect(signedOutToggle).not.toBeNull()
    await act(async () => { signedOutToggle!.click() })
    await settle()
    expect(container.querySelector('.model-binding button')?.textContent).not.toContain('Flash')
  })

  it('deep-links from the selector menu into Settings on the 模型 pane, and ordinary nav lands on 外观与显示', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body))
      if (url === '/.sage/model-config' && body?.action === 'catalog') return catalogReceipt.clone()
      if (url === '/.sage/model-config' && body?.action === 'test-connection') {
        return Response.json({ state: 'tested', test: { state: 'ok', testedAt: '2026-11-15T00:00:01.000Z', current: true } })
      }
      return Response.json({ state: 'refused', code: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const { container } = mount(async () => blocked, signedInBootstrap)
    await settle()
    const advanced = container.querySelector<HTMLButtonElement>('button[aria-label="高级设置：模型与上下文读数"]')
    expect(advanced).not.toBeNull()
    await act(async () => { advanced!.click() })
    await settle()
    const modelTrigger = container.querySelector<HTMLButtonElement>('.model-binding button')
    expect(modelTrigger).not.toBeNull()
    await act(async () => { modelTrigger!.click() })
    await settle()
    click(button(container, '前往模型设置'))
    await settle()
    expect(container.querySelector('.settings-appearance')).toBeNull()
    expect(container.querySelector('[aria-label="模型"]')).not.toBeNull()
    // Ordinary navigation resets the landing pane.
    click(button(container, '新任务'))
    await settle()
    click(button(container, '账号与设置'))
    click(button(container, '账号与设置页'))
    expect(container.querySelector('.settings-appearance')).not.toBeNull()
    expect(container.querySelector('[aria-label="模型"]')).toBeNull()
  })

  // ADR-0448 batch 1: the home workspace chips (可用工作区) are gone with the card; the link prefill
  // now only arrives through 接入工作区 (next test).

  it('lands directly on the adopted workspace tasks tab right after 接入工作区', async () => {
    let adopted = false
    const { container } = mount(async () => homeRead(adopted ? ['workspace:one', 'w9'] : ['workspace:one']))
    await settle()
    click(button(container, '工作区'))
    requests.mockImplementation(async (url: string) => {
      if (url === '/.sage/workspace/pick') {
        return Response.json({
          state: 'picked', candidateToken: 'tok-w9', suggestedTitle: '新工作区', displayPath: '/controlled/w9', alreadyAdopted: false,
        })
      }
      adopted = true
      return Response.json({ state: 'adopted', workspaceId: 'w9', path: '/controlled/w9', title: '新工作区' })
    })
    await act(async () => { button(container, '接入工作区').click() })
    await act(async () => { button(container, '选择本机文件夹').click() })
    await act(async () => { button(container, '确认接入').click() })
    await settle()
    expect(node(container, '.workspace-adopt-note').textContent).toContain('已接入工作区 新工作区')
    expect(container.querySelector('.ws-detail[data-workspace-id="w9"] .matter-roster button[aria-label="新建事项"]')).not.toBeNull()
  })
})

describe('P1-T21 MatterSection keeps a stable hook order across read-state changes', () => {
  it('renders from non-read to read on the same instance without throwing or unmounting', () => {
    const loadingState: DesktopReadState = { kind: 'loading' }
    const readState = {
      kind: 'read',
      runtime: { status: 'ready', message: '运行时已连接', retryable: false },
      matterList: { state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } },
      workspaces: {
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0,
      },
      activeContext: { state: 'inactive', contextGeneration: 0 },
    } as unknown as DesktopReadState
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    act(() => { root.render(createElement(MatterSection, { state: loadingState })) })
    expect(container.querySelector('.matter-section')).toBeNull()
    act(() => { root.render(createElement(MatterSection, { state: readState })) })
    expect(container.querySelector('.matter-section')).not.toBeNull()
  })
})

describe('R1 Playbook run enablement follows the workspace read', () => {
  const workspaceEntry = { workspaceId: 'w1', path: '/controlled/w1', title: '一号工作区', sessionCount: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }
  const withWorkspaces = (entries: DesktopWorkspaceList['entries']): DesktopRead => ({
    ...ready,
    workspaces: {
      source: 'workspace-follow', state: 'read', reason: null,
      entries, order: entries.map(entry => entry.workspaceId), archivedSessions: 0, frames: 0, unapplied: 0,
    },
    playbooks: { state: 'read', playbooks: [{ playbookRef: 'pb-1', name: '巡检', steps: [] }] },
  })
  const pickPlaybook = (container: HTMLElement, playbookRef: string): void => {
    const select = node<HTMLSelectElement>(container, 'select[aria-label="选择协作流程"]')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, playbookRef)
    act(() => { select.dispatchEvent(new Event('change', { bubbles: true })) })
  }

  it('enables the run when a playbook and a workspace are both present, and posts one run', async () => {
    const { container } = mount(async () => withWorkspaces([workspaceEntry]))
    await settle()
    click(button(container, '自动化'))
    pickPlaybook(container, 'pb-1')
    const run = button(container, '立即运行流程')
    expect(run.disabled).toBe(false)
    requests.mockResolvedValueOnce(Response.json({ state: 'started' }))
    click(run)
    await settle()
    expect(requests.mock.calls.at(-1)?.[0]).toBe('/.sage/playbook')
    expect(container.textContent).toContain('已启动一次运行')
  })

  it('keeps the run disabled when no workspace is connected', async () => {
    const { container } = mount(async () => withWorkspaces([]))
    await settle()
    click(button(container, '自动化'))
    pickPlaybook(container, 'pb-1')
    expect(button(container, '立即运行流程').disabled).toBe(true)
  })

  it('activates Local BYOK standalone mode via GET /.sage/login?mode=local-byok when clicked on LoginPage', async () => {
    const bootstrapReader = vi.fn<() => Promise<DesktopBootstrapRead>>()
      .mockResolvedValueOnce({ kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true } })
      .mockResolvedValue({ kind: 'read', state: { runtime: 'ready', auth: 'signed-in', displayName: '本机密钥模式', theme: 'system', density: 'comfortable', trialActive: true } })
    const readState = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(blocked).mockResolvedValue(ready)
    const { container } = mount(readState, bootstrapReader)
    await settle()
    expect(container.querySelector('.login-page')).not.toBeNull()
    requests.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === '/.sage/login?mode=local-byok') {
        return new Response(JSON.stringify({ auth: 'signed-in', displayName: '本机密钥模式', authMode: 'local-byok' }), { status: 202 })
      }
      return new Response(JSON.stringify({ state: 'refused', code: 'unavailable' }), { status: 200 })
    })
    await act(async () => { button(container, '使用本机密钥直连').click() })
    await settle()
    expect(requests.mock.calls.filter(([url]) => url === '/.sage/login?mode=local-byok')).toHaveLength(1)
    expect(readState).toHaveBeenCalledTimes(2)
  })

  it('D9.8 P1: composing a new task decouples composer from an executing/paused session and shows 发送任务 instead of 停止/排队', async () => {
    requests.mockImplementation(async () => Response.json({ state: 'unavailable' }))
    const signedInBootstrap = async (): Promise<DesktopBootstrapRead> => ({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-in', displayName: '测试卖家', theme: 'system', density: 'comfortable', trialActive: true },
    })
    const executingSessionRead: DesktopRead = {
      kind: 'read',
      runtime: { status: 'ready', message: '运行时已连接', retryable: false },
      activeContext: { state: 'active', matterId: 'm-exec-a', contextGeneration: 3 },
      session: {
        context: { matterRef: 'm-exec-a', revisionRef: 'r1', workspaceRef: 'w1', workspaceRoot: '/controlled/w1', contextGeneration: 3, frameGeneration: 4, sessionId: 's-exec-a' },
        title: '后台执行中任务 A', messages: [], execution: 'executing', lastTurnEnd: null,
        turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [], hunks: [] },
        contextUsage: null, approvals: null, modelQueue: null, plans: null, pending: [],
        queue: { state: 'read', occurrences: [] }, terminal: null, toolResults: null, sideChats: null,
        paused: false, streamBroken: false, canSubmit: false, submitBlocked: 'matter-not-ready',
      },
    }
    const { container } = mount(async () => executingSessionRead, signedInBootstrap)
    await settle()

    // Task A view shows executing stop button while draft is empty.
    expect(container.querySelector('button[data-composer-action="stop"]')).not.toBeNull()

    // Switching to + 新任务 (composing=true) must decouple Task B composer from Task A.
    click(button(container, '新任务'))
    await settle()

    expect(container.querySelector('button[data-composer-action="stop"]')).toBeNull()
    expect(container.querySelector('button[data-composer-action="queue"]')).toBeNull()
    expect(container.querySelector('button[data-composer-action="steer"]')).toBeNull()
    const sendEmpty = node<HTMLButtonElement>(container, 'button[data-composer-action="send"]')
    expect(sendEmpty.getAttribute('aria-label')).toBe('发送任务')
    expect(sendEmpty.disabled).toBe(true)

    write(container, '并发新建任务 B 指令')
    expect(container.querySelector('button[data-composer-action="queue"]')).toBeNull()
    expect(container.querySelector('button[data-composer-action="steer"]')).toBeNull()
    const sendReady = node<HTMLButtonElement>(container, 'button[data-composer-action="send"]')
    expect(sendReady.getAttribute('aria-label')).toBe('发送任务')
    expect(sendReady.disabled).toBe(false)
  })
})
