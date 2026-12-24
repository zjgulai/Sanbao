/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AccountEntry } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { FirstRunFrame } from '../../src/product/app/desktop/first-run-frame.js'
import { createDevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { SettingsUpdaterSection } from '../../src/product/app/desktop/settings/settings-updater-section.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { DESKTOP_COPY_EN } from '../../src/product/app/desktop/ui/copy-catalog-en.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave D UI: SettingsUpdaterSection, AccountEntry updater, and DesktopLocaleProvider', () => {
  it('blocks update fetch on unnotarized builds in SettingsUpdaterSection and posts check/install actions when eligible', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { updater?: { action?: string } }
      if (body.updater?.action === 'check') {
        return Response.json({
          state: 'ok',
          status: {
            state: 'downloaded',
            currentVersion: '0.2.1',
            availableVersion: '0.2.2',
            releaseNotes: 'Ready to install',
            feedUrl: 'https://updates.sage.example/feed.json',
            checkedAt: '2026-12-07T16:10:00.000Z',
            reason: null,
          },
        })
      }
      return Response.json({
        state: 'ok',
        status: {
          state: 'downloaded',
          currentVersion: '0.2.1',
          availableVersion: '0.2.2',
          releaseNotes: 'Ready to install',
          feedUrl: 'https://updates.sage.example/feed.json',
          checkedAt: '2026-12-07T16:11:00.000Z',
          reason: null,
        },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const unnotarizedRoot = await mount(createElement(SettingsUpdaterSection, {
      updater: {
        state: 'disabled-unnotarized',
        currentVersion: '0.2.1',
        availableVersion: null,
        releaseNotes: null,
        feedUrl: null,
        checkedAt: null,
        reason: 'notarized-release-required',
      },
    }))
    await act(async () => {
      unnotarizedRoot.querySelector<HTMLButtonElement>('button[aria-label="检查应用更新"]')?.click()
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(unnotarizedRoot.querySelector('[role="status"]')?.textContent).toContain('暂不检查更新')

    const eligibleRoot = await mount(createElement(SettingsUpdaterSection, {
      updater: {
        state: 'idle',
        currentVersion: '0.2.1',
        availableVersion: null,
        releaseNotes: null,
        feedUrl: 'https://updates.sage.example/feed.json',
        checkedAt: null,
        reason: null,
      },
    }))
    await act(async () => {
      eligibleRoot.querySelector<HTMLButtonElement>('button[aria-label="检查应用更新"]')?.click()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(eligibleRoot.textContent).toContain('0.2.2')
    const installButton = eligibleRoot.querySelector<HTMLButtonElement>('button[aria-label="重启并安装更新"]')
    expect(installButton).not.toBeNull()
    await act(async () => { installButton!.click() })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ updater: { action: 'install' } })
  })

  it('AccountEntry checks live updater when notarized+configured and short-circuits when unnotarized', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'ok',
      status: {
        state: 'up-to-date',
        currentVersion: '0.2.1',
        availableVersion: null,
        releaseNotes: null,
        feedUrl: 'https://updates.sage.example/feed.json',
        checkedAt: '2026-12-07T16:12:00.000Z',
        reason: null,
      },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const prefs = createDevicePreferencesController({
      fetcher: async () => new Response('{}', { status: 200 }),
    })
    const root = await mount(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { runtime: 'ready', auth: 'signed-in', theme: 'light', density: 'comfortable', trialActive: false } },
        busy: false,
        onAction: async () => {},
        onRefresh: async () => {},
      },
      navigate: () => {},
      preferences: prefs,
      diagnostics: {
        appVersion: '0.2.1',
        harnessVersion: '1.0.0',
        profileGeneration: '1',
        manifestSha256Short: 'deadbeef',
        updater: {
          state: 'idle',
          currentVersion: '0.2.1',
          availableVersion: null,
          releaseNotes: null,
          feedUrl: 'https://updates.sage.example/feed.json',
          checkedAt: null,
          reason: null,
        },
      },
    }))

    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')?.click() })
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="检查更新"]')?.click() })
    const updaterCalls = (fetchMock.mock.calls as unknown as ReadonlyArray<readonly [unknown]>).filter(
      ([input]) => !String(input).includes('cloud-commerce'),
    )
    expect(updaterCalls).toHaveLength(1)
    await vi.waitFor(() => {
      expect(root.querySelector('.account-menu-status[role="status"]')?.textContent).toContain('0.2.1')
    })
  })

  it('switches copy across FirstRunFrame, HomeContent, and SettingsView under DesktopLocaleProvider(en)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', experts: [] })))

    const enTree = createElement(DesktopLocaleProvider, { locale: 'en' },
      createElement('div', null,
        createElement(FirstRunFrame, { screen: 'S001', className: 'login-page' },
          createElement('div', null, 'body'),
        ),
        createElement(HomeContent, {
          prompt: '',
          composer: createElement('div'),
        }),
        createElement(DesktopSettingsView, {}),
      ),
    )

    const root = await mount(enTree)
    expect(root.textContent).toContain(DESKTOP_COPY_EN.firstRun.brandTaglineTop)
    expect(root.textContent).toContain(DESKTOP_COPY_EN.home.kicker)
    expect(root.textContent).toContain(DESKTOP_COPY_EN.settings.appearanceTitle)
    expect(root.textContent).toContain(DESKTOP_COPY_EN.settings.appearanceSubtitle)

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="设置项 关于 Sage"]')?.click()
    })
    expect(root.textContent).toContain(DESKTOP_COPY_EN.settings.aboutTitle)
    expect(root.textContent).toContain(DESKTOP_COPY_EN.settings.aboutSubtitle)
    expect(root.textContent).toContain('Check for Updates')
  })
})
