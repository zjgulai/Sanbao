/** @vitest-environment jsdom */
/**
 * QDR.P06.settings.profile.default / QDR.P06.settings.profile.entry
 *
 * The profile pane is the one settings pane that shows real identity facts and the one real
 * account action. Its honest negative is just as important: metering and subscription are
 * NAMED as unwired rather than filled with plausible numbers. This spec pins both halves, so
 * the row's `ui` dimension has verification evidence that is about the observed behaviour
 * rather than about the file existing.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createDevicePreferencesController,
  type DevicePreferenceValues,
  type DevicePreferencesState,
} from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'

const initial: DevicePreferencesState = {
  requested: {
    theme: 'dark',
    language: 'zh',
    density: 'comfortable',
    fontStyle: 'sans',
    contentWidth: 'standard',
    terminalTheme: 'follow',
    fileIcons: 'product',
    iconAppearance: 'dark',
    style: 'sage',
  } satisfies DevicePreferenceValues,
  savedAt: '2026-10-05T08:00:00.000Z',
  effectiveTheme: 'dark',
}

const signal = () => new AbortController().signal
const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

type AccountProps = NonNullable<Parameters<typeof DesktopSettingsView>[0]['account']>

async function mountProfile(account?: AccountProps, onBack?: () => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ state: 'refused', code: 'cloud-not-configured' })))
  const controller = createDevicePreferencesController({
    root: null,
    createSignal: signal,
    fetcher: async () => Response.json(initial),
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(DesktopSettingsView, {
      controller,
      ...(account === undefined ? {} : { account }),
      ...(onBack === undefined ? {} : { onBack }),
    }))
  })
  await act(async () => {
    await vi.waitFor(() => expect(controller.snapshot().read.kind).not.toBe('unavailable'))
  })
  // The default pane is appearance; the profile pane is reached through the nav, which is the
  // same path a user takes.
  const navButton = [...container.querySelectorAll('button')]
    .find((button) => button.getAttribute('aria-label') === '设置项 个人资料')
  if (navButton === undefined) throw new Error('profile nav entry is missing')
  await act(async () => { navButton.click() })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const account = (overrides: Partial<AccountProps> = {}): AccountProps => ({
  auth: 'signed-in',
  busy: false,
  onAction: vi.fn(),
  ...overrides,
})

describe('the profile settings pane (QDR.P06.settings.profile)', () => {
  it('renders the observed sections and the identity session state', async () => {
    const container = await mountProfile(account())
    expect(container.querySelector('section[aria-label="个人资料"]')).not.toBeNull()
    for (const label of ['身份', '云账号', '订阅']) {
      expect(container.querySelector(`section[aria-label="${label}"]`), label).not.toBeNull()
    }
    expect(container.textContent).toContain('已登录')
    expect(container.textContent).toContain('Sage 桌面账号')
  })

  it('names what is unwired instead of showing invented numbers', async () => {
    const container = await mountProfile(account())
    expect(container.querySelector('[data-feature-gate-id="billing.cloud-quota"]')).not.toBeNull()
    expect(container.textContent).toContain('当前版本尚未连接云端商业账户服务')
    expect(container.textContent).not.toMatch(/\d+\s*(次|个|条)/u)
  })

  it('never renders a credential, token or raw account identifier', async () => {
    const container = await mountProfile(account())
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/Bearer\s/iu)
    expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/u)
    expect(container.innerHTML).not.toMatch(/api[_-]?key/iu)
  })

  it('offers logout when signed in and calls the one real account action', async () => {
    const onAction = vi.fn()
    const container = await mountProfile(account({ auth: 'signed-in', onAction }))
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="退出登录"]')
    expect(button).not.toBeNull()
    expect(button?.dataset.kind).toBeUndefined()
    act(() => { button?.click() })
    expect(onAction).toHaveBeenCalledWith('logout')
  })

  it('offers login when signed out', async () => {
    const onAction = vi.fn()
    const container = await mountProfile(account({ auth: 'signed-out', onAction }))
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="登录"]')
    expect(button).not.toBeNull()
    act(() => { button?.click() })
    expect(onAction).toHaveBeenCalledWith('login')
  })

  it('offers a re-read while pending, and no dead login/logout control', async () => {
    const onRefresh = vi.fn()
    const container = await mountProfile(account({ auth: 'pending', onRefresh }))
    expect(container.textContent).toContain('登录中')
    expect(container.querySelector('button[aria-label="退出登录"]')).toBeNull()
    expect(container.querySelector('button[aria-label="登录"]')).toBeNull()
    const refresh = container.querySelector<HTMLButtonElement>('button[aria-label="重新读取身份状态"]')
    expect(refresh).not.toBeNull()
    act(() => { refresh?.click() })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('stays read-only when no account facts are supplied', async () => {
    const container = await mountProfile()
    // Display-only consumers get the honest unknown state and no control at all.
    expect(container.textContent).toContain('身份状态未知')
    expect(container.querySelector('button[aria-label="退出登录"]')).toBeNull()
    expect(container.querySelector('button[aria-label="登录"]')).toBeNull()
    expect(container.querySelector('button[aria-label="重新读取身份状态"]')).toBeNull()
  })

  it('disables the account action while busy', async () => {
    const container = await mountProfile(account({ busy: true }))
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="退出登录"]')
    expect(button?.disabled).toBe(true)
  })

  it('exposes the observed back navigation only when the seam supplies it', async () => {
    const onBack = vi.fn()
    const withBack = await mountProfile(account(), onBack)
    const back = withBack.querySelector<HTMLButtonElement>('button[aria-label="返回应用"]')
    expect(back).not.toBeNull()
    act(() => { back?.click() })
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
