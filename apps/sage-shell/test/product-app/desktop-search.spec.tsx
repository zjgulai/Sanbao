/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Instrument ownership for entry cleanup, but render every component with the real React root.
vi.mock('react-dom/client', async importOriginal => {
  const actual = await importOriginal<typeof import('react-dom/client')>()
  return { ...actual, createRoot: vi.fn(actual.createRoot) }
})

import type { DesktopBootstrapRead, DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []
const blocked: DesktopRead = { kind: 'blocked', code: 'projection-read-unavailable' }
const requests = vi.fn()
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function mount(): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(DesktopPage, {
      readState: async () => blocked,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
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

function writeQuery(container: HTMLElement, value: string): HTMLTextAreaElement {
  const input = node<HTMLTextAreaElement>(container, 'textarea[aria-label="搜索查询"]')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
  return input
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

async function openSearch(): Promise<HTMLElement> {
  const container = mount()
  await settle()
  click(button(container, '搜索'))
  click(button(container, '打开完整搜索页'))
  expect(node(container, 'h1').textContent).toBe('搜索')
  return container
}

async function runSearch(container: HTMLElement, query: string): Promise<void> {
  writeQuery(container, query)
  click(button(container, '执行搜索'))
  await settle()
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  requests.mockReset()
  vi.stubGlobal('fetch', requests)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

describe('T03-D search page consumes the real search route', () => {
  it('renders a refused search with its own code and no result rows at all', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({ state: 'refused', code: 'search-unavailable' }))
    await runSearch(container, '运行时状态')
    const note = node(container, '.search-note')
    expect(note.textContent).toContain('搜索暂时没成功')
    expect(note.textContent).not.toContain('search-unavailable')
    expect(note.getAttribute('data-reason')).toBe('search-unavailable')
    expect(container.querySelector('.search-hit')).toBeNull()
    expect(container.querySelector('.search-session')).toBeNull()
    expect(container.querySelector('.search-section')).toBeNull()
    expect(container.textContent).not.toContain('没有找到匹配的任务')
    expect(container.textContent).not.toContain('会话搜索不可用')
    expect(requests).toHaveBeenCalledTimes(1)
    expect(requests.mock.calls[0]?.[0]).toBe('/.sage/search')
    expect(requests.mock.calls[0]?.[1]?.method).toBe('POST')
  })

  it('surfaces a projection-read typed failure with its own code, not search-result-unrecognised (桌面审计 F-021)', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({
      state: 'unavailable', code: 'projection-read-unavailable',
      stage: 'scope', retryable: true, correlation: 'corr-1',
    }))
    await runSearch(container, '运行时状态')
    const note = node(container, '.search-note')
    expect(note.textContent).toContain('搜索暂时没成功')
    expect(note.textContent).not.toContain('projection-read-unavailable')
    expect(note.getAttribute('data-reason')).toBe('projection-read-unavailable')
    expect(note.textContent).not.toContain('search-result-unrecognised')
    expect(container.querySelector('.search-hit')).toBeNull()
  })

  it('renders the read result: matters with field labels and session snippets in service order', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({
      state: 'read', query: '运行时状态',
      matters: [
        { matterRef: 'm1', title: '一号事项', matchedField: 'goal' },
        { matterRef: 'm2', title: '二号事项', matchedField: 'deliverable' },
      ],
      sessions: {
        state: 'available', hasMore: true,
        items: [{ sessionId: 'sess-a', snippet: '第一段摘录' }, { sessionId: 'sess-b', snippet: '第二段摘录' }],
      },
    }))
    await runSearch(container, '  运行时状态  ')
    const hits = Array.from(container.querySelectorAll('.search-hit'))
    expect(hits).toHaveLength(2)
    expect(hits[0]?.textContent).toContain('一号事项')
    expect(hits[0]?.textContent).toContain('目标')
    expect(hits[1]?.textContent).toContain('二号事项')
    expect(hits[1]?.textContent).toContain('交付物')
    // 桌面审计 F-008 族：无障碍名不含原始 matter ref，标识留 data-matter-ref。
    expect(hits[0]?.getAttribute('aria-label')).toBe('一号事项，命中字段：目标')
    expect(hits[0]?.getAttribute('aria-label')).not.toContain('matter:')
    expect(hits[0]?.getAttribute('data-matter-ref')).toBeTruthy()
    const sessions = Array.from(container.querySelectorAll('.search-session'))
    expect(sessions).toHaveLength(2)
    expect(sessions[0]?.textContent).toContain('sess-a')
    expect(sessions[0]?.textContent).toContain('第一段摘录')
    const sessionText = node(container, '.search-section[aria-label="会话"]').textContent ?? ''
    expect(sessionText.indexOf('第一段摘录')).toBeLessThan(sessionText.indexOf('第二段摘录'))
    expect(container.textContent).toContain('还有更多')
    // Exactly one POST carrying the trimmed, single-key body.
    expect(requests).toHaveBeenCalledTimes(1)
    const [, init] = requests.mock.calls[0] ?? []
    expect(init?.method).toBe('POST')
    expect(init?.headers?.['content-type']).toBe('application/json')
    expect(init?.cache).toBe('no-store')
    expect(init?.body).toBe(JSON.stringify({ query: '运行时状态' }))
    expect(Object.keys(JSON.parse(init?.body as string))).toEqual(['query'])
  })

  it('keeps an empty matter section distinct from an unavailable session engine', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({
      state: 'read', query: '运行时状态', matters: [],
      sessions: { state: 'unavailable', code: 'search-provider-unmounted' },
    }))
    await runSearch(container, '运行时状态')
    expect(container.textContent).toContain('没有找到匹配的任务')
    expect(container.textContent).toContain('会话搜索暂不可用')
    expect(container.textContent).not.toContain('search-provider-unmounted')
    const sessionNote = Array.from(container.querySelectorAll('.search-note')).find((n) => n.textContent?.includes('会话搜索'))
    expect(sessionNote?.getAttribute('data-reason')).toBe('search-provider-unmounted')
    expect(container.querySelector('.search-hit')).toBeNull()
    expect(container.querySelector('.search-session')).toBeNull()
    expect(container.textContent).not.toContain('没有会话命中')
  })

  it('renders a failed session search as a failure, never as an empty result', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({
      state: 'read', query: '运行时状态', matters: [],
      sessions: { state: 'failed', code: 'bridge-provider-failed' },
    }))
    await runSearch(container, '运行时状态')
    expect(container.textContent).toContain('会话搜索失败')
    expect(container.textContent).not.toContain('bridge-provider-failed')
    const sessionNote = Array.from(container.querySelectorAll('.search-note')).find((n) => n.textContent?.includes('会话搜索'))
    expect(sessionNote?.getAttribute('data-reason')).toBe('bridge-provider-failed')
    expect(container.textContent).not.toContain('没有会话命中')
    expect(container.querySelector('.search-session')).toBeNull()
  })

  it('refuses an unrecognised read shape instead of rendering partial results', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({ state: 'read' }))
    await runSearch(container, '运行时状态')
    expect(node(container, '.search-note').textContent).toContain('搜索暂时没成功')
    expect(container.textContent).not.toContain('search-result-unrecognised')
    expect(node(container, '.search-note')?.getAttribute('data-reason')).toBe('search-result-unrecognised')
    expect(container.querySelector('.search-hit')).toBeNull()
    expect(container.querySelector('.search-section')).toBeNull()
    // A malformed matchedField invalidates the whole read, not just that row.
    requests.mockResolvedValue(json({
      state: 'read', query: '运行时状态',
      matters: [{ matterRef: 'm1', title: '一号事项', matchedField: 'bogus' }],
      sessions: { state: 'available', items: [], hasMore: false },
    }))
    await runSearch(container, '运行时状态')
    expect(node(container, '.search-note').textContent).toContain('搜索暂时没成功')
    expect(container.textContent).not.toContain('search-result-unrecognised')
    expect(node(container, '.search-note')?.getAttribute('data-reason')).toBe('search-result-unrecognised')
    expect(container.querySelector('.search-hit')).toBeNull()
  })

  it('reports an unknown transport failure with no rows and no leaked error', async () => {
    const container = await openSearch()
    requests.mockRejectedValue(new Error('private-network-canary'))
    await runSearch(container, '运行时状态')
    expect(node(container, '.search-note').textContent).toContain('搜索超时了')
    expect(container.textContent).not.toContain('private-network-canary')
    expect(container.querySelector('.search-hit')).toBeNull()
    expect(container.querySelector('.search-section')).toBeNull()
  })

  it('answers a blank query locally without any request', async () => {
    const container = await openSearch()
    click(button(container, '执行搜索'))
    expect(node(container, '.search-note').textContent).toContain('请输入查询内容')
    const input = writeQuery(container, '   \n ')
    key(input, 'Enter')
    expect(requests).not.toHaveBeenCalled()
    expect(container.querySelector('.search-hit')).toBeNull()
    expect(container.querySelector('.search-section')).toBeNull()
  })

  it('submits on Enter (not IME) and replaces the previous result on the next query', async () => {
    const container = await openSearch()
    requests.mockResolvedValue(json({ state: 'refused', code: 'search-unavailable' }))
    const input = writeQuery(container, '第一问')
    const composing = key(input, 'Enter', { isComposing: true })
    expect(composing.defaultPrevented).toBe(false)
    expect(requests).not.toHaveBeenCalled()
    key(input, 'Enter')
    await settle()
    expect(node(container, '.search-note').textContent).toContain('搜索暂时没成功')
    requests.mockResolvedValue(json({
      state: 'read', query: '第二问', matters: [], sessions: { state: 'available', items: [], hasMore: false },
    }))
    await runSearch(container, '第二问')
    expect(container.textContent).not.toContain('search-unavailable')
    expect(container.textContent).toContain('没有找到匹配的任务')
    expect(requests).toHaveBeenCalledTimes(2)
  })

  it('moves the roving selection with ArrowUp/ArrowDown/Home/End and marks aria-selected + .search-result-active without extra requests (WP-3b)', async () => {
    const container = await openSearch()
    const input = node<HTMLTextAreaElement>(container, 'textarea[aria-label="搜索查询"]')
    expect(document.activeElement).toBe(input)
    requests.mockResolvedValue(json({
      state: 'read', query: '运行时状态',
      matters: [
        { matterRef: 'm1', title: '一号事项', matchedField: 'goal' },
        { matterRef: 'm2', title: '二号事项', matchedField: 'deliverable' },
      ],
      sessions: {
        state: 'available', hasMore: false,
        items: [{ sessionId: 'sess-a', snippet: '第一段摘录' }],
      },
    }))
    await runSearch(container, '运行时状态')
    const options = Array.from(container.querySelectorAll<HTMLElement>('[role="option"]'))
    expect(options).toHaveLength(3)
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    expect(options[0]?.classList.contains('search-result-active')).toBe(true)

    key(input, 'ArrowDown')
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')
    expect(options[1]?.classList.contains('search-result-active')).toBe(true)
    expect(document.activeElement).toBe(options[1])

    key(options[1]!, 'End')
    expect(options[2]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(options[2])

    key(options[2]!, 'ArrowDown')
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(options[0])

    key(options[0]!, 'ArrowUp')
    expect(options[2]?.getAttribute('aria-selected')).toBe('true')

    key(options[2]!, 'Home')
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    expect(requests).toHaveBeenCalledTimes(1)

    click(button(container, '返回任务输入'))
    // A31: the task surface autofocuses its composer on entry — 「返回任务输入」 lands focus
    // in the task input itself, not back on the sidebar opener.
    expect(document.activeElement).toBe(node<HTMLTextAreaElement>(container, 'textarea[aria-label="任务输入"]'))
  })
})

/**
 * ADR-0445 / BUI-II-2: the navigation channel inside the search page.
 *
 * ⌘K already opened this page, so the page channel lives here rather than in a second palette.
 * What it adds is reaching a page by pinyin initials — the thing a data search cannot do.
 */
describe('T03-E the search page navigates to a page by pinyin initials', () => {
  it('finds 知识中心 from `zszx` without asking the main process', async () => {
    const container = await openSearch()
    click(button(container, '页面'))
    writeQuery(container, 'zszx')
    await settle()
    const hits = container.querySelectorAll('.search-page-hit')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0]!.textContent).toContain('知识中心')
    // The navigation channel is local: no search request went out for it.
    expect(requests).not.toHaveBeenCalled()
  })

  it('finds the same page by its Chinese name', async () => {
    const container = await openSearch()
    click(button(container, '页面'))
    writeQuery(container, '知识中心')
    await settle()
    expect(container.querySelector('.search-page-hit')?.textContent).toContain('知识中心')
  })

  it('opens the top hit on Enter instead of running a search', async () => {
    const container = await openSearch()
    click(button(container, '页面'))
    const input = writeQuery(container, 'zszx')
    await settle()
    const before = requests.mock.calls.length
    key(input, 'Enter')
    await settle()
    // It navigated (the search page is gone) and did not issue a search.
    expect(container.querySelector('section[aria-label="搜索"]')).toBeNull()
    expect(requests.mock.calls.length).toBe(before)
  })

  it('says so when nothing matches, and suggests the initials trick', async () => {
    const container = await openSearch()
    click(button(container, '页面'))
    writeQuery(container, '完全不存在的东西')
    await settle()
    expect(container.querySelector('.search-pages-empty')?.textContent).toContain('没有匹配的页面')
    expect(container.querySelector('.search-pages-empty')?.textContent).toContain('zszx')
  })

  it('keeps the refusal status line as the page status, not the navigation one', async () => {
    // The navigation channel must not steal `.search-note`: that selector is the page's own
    // outcome line, and every reader of it (including these tests) depends on that meaning.
    const container = await openSearch()
    requests.mockResolvedValueOnce(Response.json({ state: 'refused', code: 'search-unavailable' }))
    writeQuery(container, '运行时状态')
    await settle()
    key(node<HTMLTextAreaElement>(container, 'textarea[aria-label="搜索查询"]'), 'Enter')
    await settle()
    expect(node(container, '.search-note').textContent).toContain('搜索暂时没成功')
  })
  it('W2a: page hits show their keyboard shortcut only when one exists', async () => {
    const container = await openSearch()
    click(button(container, '页面'))
    writeQuery(container, 's')
    await settle()
    const hits = Array.from(container.querySelectorAll<HTMLElement>('.search-page-hit'))
    const byLabel = (label: string) => hits.find(h => h.textContent?.includes(label))
    expect(byLabel('搜索')?.querySelector('.search-page-kbd')?.textContent).toBe('⌘K')
    expect(byLabel('新任务')?.querySelector('.search-page-kbd')?.textContent).toBe('⌘N')
    // 收件 matches the query but has no global shortcut — no hint is invented for it.
    expect(byLabel('收件')?.querySelector('.search-page-kbd')).toBeNull()
  })

  it('W2a: a recently-opened page wins an ambiguous initials query', async () => {
    // `zj` matches 专家 (initials, 84) and three weaker expert pages (subsequence, 66 each).
    // Picking 专家团队 once must lift it above 专家 on the next visit — recents reorder real
    // matches only, they never invent one (command-score.spec.ts owns that refusal).
    window.name = ''
    const container = await openSearch()
    click(button(container, '页面'))
    writeQuery(container, 'zjtd')
    await settle()
    const picked = Array.from(container.querySelectorAll<HTMLElement>('.search-page-hit'))
      .find(h => h.textContent?.includes('专家团队'))
    expect(picked, '专家团队 hit').toBeDefined()
    click(picked!)
    await settle()
    await settle()
    // Back on the search page: the same query now ranks the recent pick first.
    click(button(container, '搜索'))
    await settle()
    click(button(container, '打开完整搜索页'))
    await settle()
    click(button(container, '页面'))
    writeQuery(container, 'zj')
    await settle()
    const hits = container.querySelectorAll('.search-page-hit')
    expect(hits[0]!.textContent).toContain('专家团队')
    expect(hits.length).toBeGreaterThan(1)
  })

})

describe('BR-05 session search pagination', () => {
  it('loads the next page with the cursor and appends without duplicates', async () => {
    const container = await openSearch()
    requests.mockResolvedValueOnce(json({
      state: 'read', query: '订单', matters: [],
      sessions: { state: 'available', items: [{ sessionId: 's-1', snippet: '第一段' }], hasMore: true, nextCursor: 'c-1' },
    }))
    await runSearch(container, '订单')
    expect(container.querySelectorAll('.search-session')).toHaveLength(1)

    requests.mockResolvedValueOnce(json({
      state: 'read', query: '订单', matters: [],
      sessions: { state: 'available', items: [{ sessionId: 's-1', snippet: '第一段' }, { sessionId: 's-2', snippet: '第二段' }], hasMore: false },
    }))
    click(button(container, '加载更多会话结果'))
    await settle()
    expect(container.querySelectorAll('.search-session')).toHaveLength(2)
    expect(container.querySelector('[aria-label="加载更多会话结果"]')).toBeNull()
    expect(JSON.parse(String(requests.mock.calls[1]?.[1]?.body))).toEqual({ query: '订单', cursor: 'c-1' })
  })
})
