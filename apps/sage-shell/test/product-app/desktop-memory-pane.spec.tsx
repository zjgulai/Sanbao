/** @vitest-environment jsdom */
/** S070: the memory pane over `/.sage/memory` — grouped items with 修改/忘掉, the
 *  自动记忆 switch and the 提炼模型 field, all writing through the real route contract
 *  and re-reading afterwards. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

const ITEMS = [
  {
    memoryId: 'MEM-A1B2C3D4', category: 'about-me',
    content: '主营家用小家电，主要市场为德国、美国；渠道为 Amazon 与独立站',
    source: { kind: 'first-run', refId: '', label: '首次引导' },
    status: 'active', createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z',
  },
  {
    memoryId: 'MEM-E5F6A7B8', category: 'lessons',
    content: '表格偏好用 Excel 格式交付',
    source: { kind: 'task', refId: 'matter-1', label: '任务：Q4 达人合作清单' },
    status: 'active', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
] as const

function stubFetch() {
  const calls: Array<{ method: string, url: string, body?: unknown }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined
    calls.push({ method, url, body })
    if (method === 'GET') {
      return new Response(JSON.stringify({
        state: 'read', items: ITEMS, settings: { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true }, capturedAt: '2026-11-10T00:00:00.000Z',
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ state: 'saved', entity: 'item', id: 'MEM-NEW00001', savedAt: '2026-11-10T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

async function mountMemory() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(DesktopSettingsView, { controller: inertController }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  act(() => {
    const nav = Array.from(container.querySelectorAll('button')).find(item => item.textContent?.trim() === '记忆')
    nav!.click()
  })
  await act(async () => {})
  await act(async () => {})
  return container
}

function button(scope: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

describe('memory pane (S070)', () => {
  it('renders the three groups with real counts and item rows', async () => {
    stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    expect(region).not.toBeNull()
    expect(region.textContent).toContain('关于我 · 1')
    expect(region.textContent).toContain('近期项目 · 0')
    expect(region.textContent).toContain('经验教训 · 1')
    expect(region.textContent).toContain('主营家用小家电')
    expect(region.textContent).toContain('首次引导 ·')
    expect(region.textContent).toContain('表格偏好用 Excel 格式交付')
    expect(region.textContent).toContain('记忆提炼使用的模型')
    expect(region.textContent).toContain('Sage 标准')
    expect(region.textContent).toContain('每个工作区单独的规则请写在工作区设置里')
  })

  it('toggles 自动记忆 through settings-update and re-reads', async () => {
    const calls = stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    const readsBefore = calls.filter((call) => call.method === 'GET').length
    act(() => { button(region, '切换 自动记忆').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toEqual({ action: 'settings-update', autoMemory: false })
    expect(calls.filter((call) => call.method === 'GET').length).toBeGreaterThan(readsBefore)
  })

  it('忘掉 arms first, then posts item-remove for the real memoryId on confirm (W5)', async () => {
    const calls = stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    act(() => { button(region, '忘掉记忆 MEM-A1B2C3D4').click() })
    // First click only arms the confirm — nothing is written yet.
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0)
    expect(button(region, '确认忘掉记忆 MEM-A1B2C3D4')).not.toBeNull()
    act(() => { button(region, '确认忘掉记忆 MEM-A1B2C3D4').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toEqual({ action: 'item-remove', memoryId: 'MEM-A1B2C3D4' })
  })

  it('忘掉 cancel disarms without writing (W5)', async () => {
    const calls = stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    act(() => { button(region, '忘掉记忆 MEM-A1B2C3D4').click() })
    act(() => { button(region, '取消忘掉记忆 MEM-A1B2C3D4').click() })
    await act(async () => {})
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0)
    expect(button(region, '忘掉记忆 MEM-A1B2C3D4')).not.toBeNull()
  })

  it('修改 opens an inline editor and saves through item-update', async () => {
    const calls = stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    act(() => { button(region, '修改记忆 MEM-E5F6A7B8').click() })
    await act(async () => {})
    const input = region.querySelector<HTMLInputElement>('input[aria-label="修改记忆 MEM-E5F6A7B8"]')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '表格优先用 Excel，PDF 只做存档')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { button(region, '保存记忆修改').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toEqual({ action: 'item-update', memoryId: 'MEM-E5F6A7B8', content: '表格优先用 Excel，PDF 只做存档' })
  })

  it('+ 添加记忆 opens the inline create form and posts item-create (S4)', async () => {
    const calls = stubFetch()
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    act(() => { button(region, '添加记忆 近期项目').click() })
    await act(async () => {})
    const input = region.querySelector<HTMLInputElement>('input[aria-label="新建记忆内容 近期项目"]')!
    expect(input).not.toBeNull()
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '正在推进北美站吸尘器 Q4 首发')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { button(region, '保存新建记忆 近期项目').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toEqual({ action: 'item-create', category: 'recent-projects', content: '正在推进北美站吸尘器 Q4 首发' })
  })

  it('shows the honest unavailable face when the route denies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'memory-store-unavailable' }), { status: 200 })))
    const container = await mountMemory()
    const region = container.querySelector('[aria-label="记忆"]') as HTMLElement
    expect(region.textContent).toContain('没加载出来，请重试')
    expect(region.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('memory-store-unavailable') // B3: the code rides data-reason
    expect(region.textContent).not.toContain('已保存 0')
  })
})
