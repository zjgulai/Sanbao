/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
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
// B2 (ADR-0491 D8) + CUX-09: rail starts closed; side-chats live in the overlay drawer toggled from 进度.
const openRail = async (container: HTMLElement) => {
  if (!container.querySelector('.artifact-rail')) await click(control(container, '侧面板'))
  if (!container.querySelector('.sage-side-chat-drawer') && container.querySelector('button[aria-label="打开侧聊抽屉"]')) {
    await click(control(container, '打开侧聊抽屉'))
  }
}
const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.endsWith('/.sage/side-chats') && typeof init?.body === 'string') {
    const parsed = JSON.parse(init.body) as Record<string, unknown>
    if (parsed.action === 'create') {
      return Response.json({
        state: 'created',
        item: {
          sideChatId: 'side:2',
          sessionId: 'session:two',
          atSeq: 15,
          createdAt: '2026-10-31T00:00:00Z',
          execution: 'idle',
          lastTurnEnd: null,
        },
      })
    }
    if (parsed.action === 'send') {
      return Response.json({ state: 'accepted', requestId: 'req:side-send-1' })
    }
    if (parsed.action === 'read') {
      return Response.json({
        state: 'read',
        item: {
          sideChatId: 'side:1',
          sessionId: 'session:one',
          atSeq: 12,
          createdAt: '2026-10-11T00:00:00Z',
          execution: 'idle',
          lastTurnEnd: 'completed',
        },
        channel: {
          execution: 'idle',
          transcript: [
            { role: 'user', text: '侧聊问题' },
            { role: 'assistant', text: '侧聊独立结论' },
          ],
        },
      })
    }
    if (parsed.action === 'return') {
      return Response.json({ state: 'accepted', mainRequestId: 'req:main-return-1' })
    }
  }
  return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
})
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

const SIDE_CHATS = {
  state: 'read', code: null,
  items: [{
    sideChatId: 'side:1', sessionId: 'session:one', atSeq: 12, createdAt: '2026-10-11T00:00:00Z',
    execution: 'idle', lastTurnEnd: null,
  }],
}

describe('the session side-chat roster and actions (ADR-0316 / ADR-0428)', () => {
  it('submits create, send, read, and return to /.sage/side-chats and renders their receipts', async () => {
    const read = classifyDesktopState({
      ...desktopSessionPayload(),
      sideChats: SIDE_CHATS,
    })
    const container = await mount(async () => read)
    await openRail(container)
    const section = container.querySelector('[aria-label="侧聊"]')
    expect(section).not.toBeNull()
    expect(section?.textContent).toContain('侧聊（1）')
    expect(section?.textContent).toContain('side:1')
    expect(section?.textContent).toContain('空闲')
    expect(section?.textContent).toContain('派生自第 12 轮消息')

    const input = container.querySelector<HTMLInputElement>('input[aria-label="侧聊输入 side:1"]')
    expect(input).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '验证侧聊子问题')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(control(container, '发送到侧聊 side:1'))
    expect(container.textContent).toContain('已发到侧聊 side:1（回执 req:side-send-1）。')

    await click(control(container, '单独回看 side:1'))
    expect(container.textContent).toContain('已打开侧聊 side:1（共 2 条消息）。')
    expect(container.textContent).toContain('侧聊独立结论')

    await click(control(container, '带回主对话 side:1'))
    expect(container.textContent).toContain('已从侧聊 side:1 带回主对话（记录 req:main-return-1）。')

    await click(control(container, '新建侧聊'))
    expect(container.textContent).toContain('已开侧聊 side:2。')
  })

  it('names an unavailable read and keeps an empty read distinct from it', async () => {
    const unavailable = classifyDesktopState({
      ...desktopSessionPayload(),
      sideChats: { state: 'unavailable', code: 'side-chat-unavailable', items: [] },
    })
    const first = await mount(async () => unavailable)
    await openRail(first)
    expect(first.querySelector('[aria-label="侧聊"]')?.textContent)
      .toContain('侧聊列表暂时没加载出来。')
    const empty = classifyDesktopState({
      ...desktopSessionPayload(),
      sideChats: { state: 'read', code: null, items: [] },
    })
    const second = await mount(async () => empty)
    await openRail(second)
    expect(second.querySelector('[aria-label="侧聊"]')?.textContent).toContain('当前没有侧聊。')
    const malformed = classifyDesktopState({ ...desktopSessionPayload(), sideChats: { state: 'read', code: null, items: [{ sideChatId: '' }] } })
    const third = await mount(async () => malformed)
    await openRail(third)
    expect(third.querySelector('[aria-label="侧聊"]')).toBeNull()
  })
})
