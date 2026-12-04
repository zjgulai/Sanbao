/** @vitest-environment jsdom */
/**
 * S069 (Figma 设置·通知): the notifications pane's read/write seam is the real
 * `createSettingsController` against a stubbed fetch — the same discipline the
 * general-pane spec established after the 2026-10-21 audit: a hand-written fake would
 * re-create the gap that audit found.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { createSettingsController } from '../../src/product/app/desktop/settings/settings-controller.js'
import { NOTIFICATION_DEFAULTS } from '../../src/appservice/contracts.js'

const cleanups: Array<() => void> = []
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

const SETTINGS_READ = {
  state: 'read',
  savedAt: null,
  families: {
        general: {},
    shortcuts: { bindings: [] },
    usage: {},
    onboarding: {},
    notifications: { ...NOTIFICATION_DEFAULTS },
  },
}

/** A fetch that answers GET with `readBody` and records every POST body. */
function stubFetch(readBody: unknown = SETTINGS_READ): { fetcher: typeof fetch, posts: Array<Record<string, unknown>> } {
  const posts: Array<Record<string, unknown>> = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>)
      return new Response(JSON.stringify({ state: 'saved', family: 'notifications', savedAt: '2026-11-11T00:00:00.000Z' }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    }
    void input
    return new Response(JSON.stringify(readBody), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { fetcher, posts }
}

async function mountNotifications(fetcher: typeof fetch): Promise<HTMLElement> {
  const settings = createSettingsController({ fetcher })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopSettingsView, {
      controller: inertPreferencesController,
      settings,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  const entry = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(node => node.getAttribute('aria-label') === '设置项 通知')
  expect(entry, 'notifications pane entry').toBeDefined()
  await act(async () => { entry!.click() })
  return container
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('the S069 notifications pane', () => {
  it('renders the Figma matrix, the DND window and the badge row from the real read', async () => {
    const { fetcher } = stubFetch()
    const container = await mountNotifications(fetcher)
    const pane = container.querySelector('section[aria-label="通知"]')
    expect(pane).not.toBeNull()
    // 通知方式: 4 types × 3 channels = 12 checkboxes, each named for assistive tech.
    const matrix = pane!.querySelector('.settings-notification-matrix')!
    expect(matrix.querySelectorAll('tbody tr')).toHaveLength(4)
    expect(matrix.querySelectorAll('thead th')).toHaveLength(4)
    expect(matrix.querySelectorAll('input[type="checkbox"]')).toHaveLength(12)
    for (const label of ['需要我处理 · App 内提醒', '需要我处理 · 系统推送', '需要我处理 · 邮件',
      '任务完成 · App 内提醒', '@ 与分配给我 · 邮件', '账务 · 系统推送']) {
      expect(matrix.querySelector(`input[aria-label="${label}"]`), label).not.toBeNull()
    }
    // 勿扰时段 + App 图标角标 sections.
    expect(pane!.querySelector('section[aria-label="勿扰时段"] input[aria-label="启用勿扰时段"]')).not.toBeNull()
    expect(pane!.querySelector('section[aria-label="App 图标角标"] input[aria-label="显示需要我处理的数量"]')).not.toBeNull()
    // Defaults: in-app on, push/email off, DND off, badge on.
    expect((matrix.querySelector('input[aria-label="需要我处理 · App 内提醒"]') as HTMLInputElement).checked).toBe(true)
    expect((matrix.querySelector('input[aria-label="需要我处理 · 系统推送"]') as HTMLInputElement).checked).toBe(false)
    expect((pane!.querySelector('input[aria-label="启用勿扰时段"]') as HTMLInputElement).checked).toBe(false)
    expect((pane!.querySelector('input[aria-label="显示需要我处理的数量"]') as HTMLInputElement).checked).toBe(true)
    // The honest delivery note must be governed via FeatureGateNotice — push is wired locally, email is gated.
    expect(pane!.querySelector('[data-feature-gate-id="notifications.email"]')).not.toBeNull()
    expect(pane!.textContent).toContain('邮件外发投递服务尚未接入云端发信通道')
    expect((matrix.querySelector('input[aria-label="需要我处理 · 邮件"]') as HTMLInputElement).disabled).toBe(true)
  })

  it('writes a toggle through POST /.sage/settings family=notifications and re-reads', async () => {
    const { fetcher, posts } = stubFetch()
    const container = await mountNotifications(fetcher)
    const checkbox = container.querySelector<HTMLInputElement>('input[aria-label="账务 · 系统推送"]')!
    await act(async () => { checkbox.click() })
    expect(posts).toHaveLength(1)
    expect(posts[0]).toEqual({ family: 'notifications', patch: { billingPush: true } })
    expect(container.querySelector('section[aria-label="通知"]')!.textContent).toContain('已保存')
  })

  it('keeps every control disabled and claims no persistence when the read is unavailable', async () => {
    const { fetcher } = stubFetch({
      code: 'settings-unavailable', stage: 'local-system', retryable: true, correlation: 'c-notif',
    })
    const container = await mountNotifications(fetcher)
    const pane = container.querySelector('section[aria-label="通知"]')!
    expect(pane.querySelector('header p')!.textContent).toContain('设置没加载出来')
    for (const input of pane.querySelectorAll<HTMLInputElement>('input')) {
      expect(input.disabled, input.getAttribute('aria-label') ?? 'input').toBe(true)
    }
  })
})
