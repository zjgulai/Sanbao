/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDevicePreferencesController, type DevicePreferencesState } from '../../src/product/app/desktop/settings/device-preferences.js'
import { createSettingsController } from '../../src/product/app/desktop/settings/settings-controller.js'
import { DesktopSettingsView, readSessionWindowBag, writeSessionWindowBag } from '../../src/product/app/desktop/settings/settings-view.js'
import { SAGE_DESKTOP_STATIC_SURFACE_CSS } from '../../src/product/app/desktop/ui/styles-static-surface.js'
import { SAGE_DESKTOP_CRAFT_CSS } from '../../src/product/app/desktop/ui/styles-craft.js'
import { SAGE_TEXT_SCALE_TOKEN_NAMES } from '../../src/product/theme-tokens.js'

const initialPrefs: DevicePreferencesState = {
  requested: {
    theme: 'light',
    language: 'zh',
    density: 'comfortable',
    fontStyle: 'sans',
    contentWidth: 'standard',
    terminalTheme: 'follow',
    fileIcons: 'product',
    iconAppearance: 'system',
    style: 'fashion-editorial',
  },
  savedAt: '2026-12-07T00:00:00.000Z',
  effectiveTheme: 'light',
}

const signal = () => new AbortController().signal
const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  document.documentElement.removeAttribute('data-sage-text-scale')
  writeSessionWindowBag({ textScale: undefined })
  vi.unstubAllGlobals()
})

function findRadio(container: HTMLElement, group: string, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>(`[aria-label="${group}"] [role="radio"]`)]
    .find((node) => node.textContent?.trim() === label)
  expect(found, `${group} -> ${label}`).toBeDefined()
  return found!
}

describe('ADR-0636 Wave 2 Dynamic Type UI, persistence rollback, 200% zoom header and topline separation', () => {
  it('switches data-sage-text-scale live, persists via /.sage/settings accessibility family, and syncs session bag', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    let storedScale: 'compact' | 'standard' | 'large' | 'x-large' = 'standard'
    const posts: Array<Record<string, unknown>> = []
    const settings = createSettingsController({
      createSignal: signal,
      fetcher: async (_url, init) => {
        if ((init?.method ?? 'GET') === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as { family?: string; patch?: { textScale?: 'compact' | 'standard' | 'large' | 'x-large' } }
          posts.push(body)
          if (body.family === 'accessibility' && body.patch?.textScale) storedScale = body.patch.textScale
          return Response.json({ state: 'saved', family: 'accessibility', savedAt: '2026-12-07T01:00:00.000Z' })
        }
        return Response.json({
          state: 'read',
          savedAt: '2026-12-07T01:00:00.000Z',
          families: {
            general: {},
            shortcuts: { bindings: [] },
            usage: {},
            onboarding: {},
            notifications: {},
            accessibility: { textScale: storedScale },
          },
        })
      },
    })
    const prefs = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initialPrefs),
    })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mounted.push(() => { act(() => root.unmount()); container.remove() })

    act(() => { root.render(createElement(DesktopSettingsView, { controller: prefs, settings })) })
    await act(async () => {
      await vi.waitFor(() => expect(settings.snapshot().read.kind).toBe('read'))
    })

    expect(findRadio(container, '文字大小', '标准').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelectorAll('.settings-appearance form select')).toHaveLength(6)

    await act(async () => {
      findRadio(container, '文字大小', '超大号').click()
      await vi.waitFor(() => expect(posts.length).toBe(1))
    })

    expect(posts[0]).toEqual({ family: 'accessibility', patch: { textScale: 'x-large' } })
    expect(document.documentElement.getAttribute('data-sage-text-scale')).toBe('x-large')
    expect(readSessionWindowBag().textScale).toBe('x-large')
    expect(findRadio(container, '文字大小', '超大号').getAttribute('aria-checked')).toBe('true')
    expect(container.textContent).toContain('字号已保存并立即生效')

    await act(async () => {
      findRadio(container, '文字大小', '紧凑').click()
      await vi.waitFor(() => expect(posts.length).toBe(2))
    })
    expect(posts[1]).toEqual({ family: 'accessibility', patch: { textScale: 'compact' } })
    expect(document.documentElement.getAttribute('data-sage-text-scale')).toBe('compact')
    expect(readSessionWindowBag().textScale).toBe('compact')
    expect(findRadio(container, '文字大小', '紧凑').getAttribute('aria-checked')).toBe('true')
  })

  it('rolls back data-sage-text-scale and shows honest refusal copy when POST /.sage/settings is refused', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const settings = createSettingsController({
      createSignal: signal,
      fetcher: async (_url, init) => {
        if ((init?.method ?? 'GET') === 'POST') {
          return new Response(JSON.stringify({ code: 'settings-unreadable' }), { status: 500 })
        }
        return Response.json({
          state: 'read',
          savedAt: '2026-12-07T01:00:00.000Z',
          families: {
            general: {},
            shortcuts: { bindings: [] },
            usage: {},
            onboarding: {},
            notifications: {},
            accessibility: { textScale: 'standard' },
          },
        })
      },
    })
    const prefs = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initialPrefs),
    })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mounted.push(() => { act(() => root.unmount()); container.remove() })

    act(() => { root.render(createElement(DesktopSettingsView, { controller: prefs, settings })) })
    await act(async () => {
      await vi.waitFor(() => expect(settings.snapshot().read.kind).toBe('read'))
    })

    act(() => {
      findRadio(container, '文字大小', '大号').click()
    })
    await vi.waitFor(() => expect(container.textContent).toContain('字号保存未成功'))

    expect(document.documentElement.getAttribute('data-sage-text-scale')).toBe('standard')
    expect(readSessionWindowBag().textScale).toBe('standard')
    expect(findRadio(container, '文字大小', '标准').getAttribute('aria-checked')).toBe('true')
  })

  it('enforces 200% zoom header collapse, non-home sticky topline separation, and 7-tier Dynamic Type CSS rules', () => {
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('.sage-desktop .sg-page-header-text { flex: 0 1 auto; width: 100%; }')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('.sage-desktop .sg-page-header-actions { flex: 0 1 auto; width: 100%; justify-content: flex-start; gap: 8px; }')
    expect(SAGE_DESKTOP_CRAFT_CSS).not.toContain('.shell-topline')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('.sage-desktop .home-page > :is(.experts-page, .partition-page) { flex: 1 1 auto; min-height: 0; }')
    for (const tier of SAGE_TEXT_SCALE_TOKEN_NAMES) {
      expect(SAGE_DESKTOP_CRAFT_CSS).toContain(`var(--sage-fs-${tier})`)
    }
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(':root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"])')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('@media (max-width: 860px) { :root .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-row { font-size: 0; } }')
  })
})
