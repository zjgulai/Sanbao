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

const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.endsWith('/.sage/session/edits') && typeof init?.body === 'string') {
    const parsed = JSON.parse(init.body) as Record<string, unknown>
    if (parsed.action === 'save') {
      return Response.json({
        state: 'saved',
        record: {
          editId: 'edit-1',
          messageRef: 'request:old',
          originalText: '实际问题',
          activeVersion: 1,
          versions: [{
            version: 1,
            text: String(parsed.text),
            savedAt: '2026-10-31T00:00:00Z',
            requestId: 'req:edit-v1',
            submission: 'unsent',
            submittedAt: null,
            code: null,
          }],
        },
      })
    }
    if (parsed.action === 'resend') {
      return Response.json({
        state: 'recorded',
        version: {
          version: 1,
          text: '修订后的问题',
          savedAt: '2026-10-31T00:00:00Z',
          requestId: 'req:edit-v1',
          submission: 'accepted',
          submittedAt: '2026-10-31T00:00:02Z',
          code: null,
        },
      })
    }
    if (parsed.action === 'verify') {
      return Response.json({
        state: 'checked',
        version: {
          version: 1,
          text: '修订后的问题',
          savedAt: '2026-10-31T00:00:00Z',
          requestId: 'req:edit-v1',
          submission: 'effective',
          submittedAt: '2026-10-31T00:00:02Z',
          code: null,
        },
        code: null,
      })
    }
  }
  return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
})

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('desktop sent-message edit save -> resend -> verify lifecycle (Ticket 036 / ADR-0428)', () => {
  it('saves an edit version without overwriting the original user message, then resends and verifies it', async () => {
    const read = classifyDesktopState(desktopSessionPayload())
    const container = await mount(async () => read)

    await click(container.querySelector<HTMLButtonElement>('[data-message-ref="request:old"] button[aria-label^="编辑消息「"]')!)
    const input = container.querySelector<HTMLInputElement>('[data-message-ref="request:old"] input[aria-label^="编辑消息输入「"]')
    expect(input).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '修订后的问题')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(container.querySelector<HTMLButtonElement>('[data-message-ref="request:old"] button[aria-label^="保存消息编辑「"]')!)
    expect(container.textContent).toContain('实际问题')
    expect(container.textContent).toContain('已保存编辑版本 v1（原消息保持不变）。')

    await click(container.querySelector<HTMLButtonElement>('button[data-edit-id="edit-1"]')!)
    expect(container.textContent).toContain('编辑版本 v1 已重发（回执 req:edit-v1）。')

    await click(control(container, '核对编辑版本 edit-1'))
    expect(container.textContent).toContain('核对完成：版本 v1 状态为已生效。')
  })
})

describe('user message accessible names (桌面审计 F-008)', () => {
  it('never exposes the request id in a control name', async () => {
    const read = classifyDesktopState(desktopSessionPayload())
    const container = await mount(async () => read)
    const names = Array.from(container.querySelectorAll('[aria-label]')).map(el => el.getAttribute('aria-label') ?? '')
    expect(names.some(name => name.includes('request:old') || /req-sage\./.test(name))).toBe(false)
    expect(container.querySelector('[data-message-ref="request:old"]')).not.toBeNull()
  })

  it('saves and resends an edited user message in one click via 保存并重发', async () => {
    fetcher.mockClear()
    const read = classifyDesktopState(desktopSessionPayload())
    const container = await mount(async () => read)

    await click(container.querySelector<HTMLButtonElement>('[data-message-ref="request:old"] button[aria-label^="编辑消息「"]')!)
    const input = container.querySelector<HTMLInputElement>('[data-message-ref="request:old"] input[aria-label^="编辑消息输入「"]')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '一键保存并重发的问题')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(container.querySelector<HTMLButtonElement>('[data-message-ref="request:old"] button[aria-label^="保存并重发消息编辑「"]')!)
    expect(container.textContent).toContain('编辑版本 v1 已保存并重发（回执 req:edit-v1）。')
    const editActions = fetcher.mock.calls
      .filter(([url]) => String(url).endsWith('/.sage/session/edits'))
      .map(([, init]) => (JSON.parse(String(init?.body ?? '{}')) as { action?: string }).action)
    expect(editActions).toEqual(['save', 'resend'])
  })
})
