/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createDevicePreferencesController,
  type DevicePreferenceValues,
  type DevicePreferencesState,
} from '../../src/product/app/desktop/settings/device-preferences.js'
import { SAGE_STYLE_NAMES, resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { classifyDesktopState, type DesktopSettingsLeaf } from '../../src/product/app/desktop/client/client.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const stored: DevicePreferenceValues = {
  theme: 'dark',
  language: 'en',
  density: 'compact',
  fontStyle: 'serif',
  contentWidth: 'wide',
  terminalTheme: 'manual',
  fileIcons: 'material',
  iconAppearance: 'light',
  style: 'sage',
}
const alternate: DevicePreferenceValues = {
  theme: 'light',
  language: 'zh',
  density: 'comfortable',
  fontStyle: 'sans',
  contentWidth: 'standard',
  terminalTheme: 'follow',
  fileIcons: 'product',
  iconAppearance: 'dark',
  style: 'sage',
}
const initial: DevicePreferencesState = {
  requested: stored,
  savedAt: '2026-10-05T08:00:00.000Z',
  effectiveTheme: 'dark',
}
const signal = () => new AbortController().signal
const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach(dispose => dispose())
  vi.unstubAllGlobals()
})

async function mount(
  controller: ReturnType<typeof createDevicePreferencesController>,
  leaves?: readonly DesktopSettingsLeaf[],
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopSettingsView, { controller, ...(leaves === undefined ? {} : { leaves }) })) })
  await act(async () => {
    await vi.waitFor(() => expect(controller.snapshot().read.kind).not.toBe('unavailable'))
  })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function radio(container: HTMLElement, group: string, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>(`[aria-label="${group}"] [role="radio"]`)]
    .find(item => item.textContent?.includes(label))
  expect(found, `${group}: ${label}`).toBeDefined()
  return found!
}

function clickRadio(container: HTMLElement, group: string, label: string): void {
  act(() => { radio(container, group, label).click() })
}

function hexRgb(value: string): string {
  return `rgb(${[1, 3, 5].map(start => Number.parseInt(value.slice(start, start + 2), 16)).join(', ')})`
}

const ADVANCED_SELECTS = ['language', 'fontStyle', 'contentWidth', 'terminalTheme', 'fileIcons', 'iconAppearance'] as const

describe('desktop settings appearance view', () => {
  it('GUI-03-A1: previews each card own style under the selected appearance without saving', async () => {
    const fetcher = vi.fn(async () => Response.json(initial))
    const container = await mount(createDevicePreferencesController({ root: null, createSignal: signal, fetcher }))
    for (const base of ['dark', 'light'] as const) {
      clickRadio(container, '外观模式', base === 'dark' ? '深色' : '浅色')
      for (const style of SAGE_STYLE_NAMES.filter(name => name !== 'dark')) {
        const swatch = container.querySelector<HTMLElement>(`[data-preview-style="${style}"]`)!
        const tokens = resolveSageStyleTokens(style, base)
        expect(swatch.style.backgroundColor).toBe(hexRgb(tokens.canvas))
        expect(swatch.style.borderTopColor).toBe(hexRgb(tokens.primary))
      }
    }
    expect(fetcher.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true)
  })

  it('GUI-03-A1: keeps root and card previews on the same fresh system observation', async () => {
    let effectiveTheme: 'light' | 'dark' = 'dark'
    const controller = createDevicePreferencesController({
      root: document.documentElement,
      createSignal: signal,
      fetcher: async () => Response.json({ ...initial, requested: { ...stored, theme: 'system' }, effectiveTheme }),
    })
    const container = await mount(controller)
    expect(document.documentElement.getAttribute('data-sage-theme-effective')).toBe('dark')
    effectiveTheme = 'light'
    await act(async () => { await controller.refresh() })
    expect(document.documentElement.getAttribute('data-sage-theme-effective')).toBe('light')
    const swatch = container.querySelector<HTMLElement>('[data-preview-style="fashion-editorial"]')!
    expect(swatch.style.backgroundColor).toBe(hexRgb(resolveSageStyleTokens('fashion-editorial', 'light').canvas))
  })

  it('GUI-03-A1: does not paint an invented card palette while the system observation is unknown', async () => {
    const container = await mount(createDevicePreferencesController({
      root: null, createSignal: signal,
      fetcher: async () => Response.json({ ...initial, requested: { ...stored, theme: 'system' }, effectiveTheme: null }),
    }))
    for (const swatch of container.querySelectorAll<HTMLElement>('[data-preview-style]')) {
      expect(swatch.hidden).toBe(true)
      expect(swatch.style.backgroundColor).toBe('')
    }
  })

  it('renders five prototype style cards, previews on select without leaving, and cancels back', async () => {
    const fetcher = vi.fn(async () => Response.json(initial))
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher,
    })
    const container = await mount(controller)
    const cards = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="主题风格"] [role="radio"]')]
    expect(cards.map(card => card.textContent)).toHaveLength(5)
    expect(container.textContent).toContain('商务 · 稳重')

    act(() => { cards.find(card => card.textContent?.includes('新锐 · 电光'))!.click() })
    expect(document.documentElement.getAttribute('data-sage-style')).toBe('sharp-electric')
    expect(container.querySelector('.settings-appearance')).not.toBeNull()

    const cancel = [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === '取消预览')!
    expect(cancel.disabled).toBe(false)
    act(() => { cancel.click() })
    expect(document.documentElement.getAttribute('data-sage-style')).toBe('sage')
    expect(fetcher.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true)
  })

  it('maps the legacy dark style onto the standard card plus dark mode', async () => {
    const legacy = { ...initial, requested: { ...stored, style: 'dark' as const, theme: 'system' as const } }
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(legacy),
    })
    const container = await mount(controller)
    expect(container.querySelectorAll('[aria-label="主题风格"] [role="radio"]')).toHaveLength(5)
    expect(container.textContent).toContain('旧版深色外观')
    const dark = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="外观模式"] [role="radio"]')]
      .find(item => item.textContent?.trim() === '深色')
    expect(dark?.getAttribute('aria-checked')).toBe('true')
  })

  it('offers five frame style cards and no legacy style select', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    expect(container.querySelector('select[name="style"]')).toBeNull()
    const labels = [...container.querySelectorAll('[aria-label="主题风格"] [role="radio"]')]
      .map(card => card.textContent)
    expect(labels).toEqual([
      expect.stringContaining('商务 · 稳重'),
      expect.stringContaining('时尚 · 编辑'),
      expect.stringContaining('新锐 · 电光'),
      expect.stringContaining('舒适 · 易读'),
      expect.stringContaining('极简 · 专注'),
    ])
    // The theme control is now a three-option radio group; 深色 remains a mode, not a style.
    expect([...container.querySelectorAll('[aria-label="外观模式"] [role="radio"]')].map(item => item.textContent))
      .toEqual(['跟随系统', '浅色', '深色'])
  })

  it('states that the visual style takes effect, because it now does', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    expect(container.textContent).toContain('选择主题风格、明暗和界面松紧，点「保存」生效')
    expect(container.textContent).toContain('保存前可先预览')
    expect(container.textContent).not.toContain('其余六项仅保存，尚未接入产品显示')
  })

  it('renders the authoritative values across style cards, mode, density and six advanced selects', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    const selects = [...container.querySelectorAll<HTMLSelectElement>('select')]
    expect(selects).toHaveLength(6)
    expect(selects.map(select => select.name)).toEqual(ADVANCED_SELECTS)
    expect(Object.fromEntries(selects.map(select => [select.name, select.value])))
      .toEqual({ language: 'zh', fontStyle: 'serif', contentWidth: 'wide', terminalTheme: 'manual', fileIcons: 'material', iconAppearance: 'light' })
    for (const select of selects) {
      expect(container.querySelector(`label[for="${select.id}"]`)).not.toBeNull()
      // Language stays honestly disabled while `i18n.english-pack` is not wired (Wave U1).
      expect(select.disabled).toBe(select.name === 'language')
    }
    expect(radio(container, '主题风格', '商务 · 稳重深石板墨 + 冷白画布 + 石板蓝 · Manrope · 写实头像 · 圆角 14px').getAttribute('aria-checked')).toBe('true')
    expect(radio(container, '外观模式', '深色').getAttribute('aria-checked')).toBe('true')
    expect(radio(container, '界面密度', '紧凑').getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.getAttribute('data-sage-style')).toBe('sage')
    expect(document.documentElement.getAttribute('data-sage-theme-requested')).toBe('dark')
    expect(container.textContent).toContain('选择主题风格、明暗和界面松紧，点「保存」生效')
    expect(container.querySelector('[role="status"]')?.textContent).toContain(initial.savedAt)
  })

  it('renders the prototype option sets for style, mode, density, language and icon appearance', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    expect([...container.querySelectorAll('[aria-label="外观模式"] [role="radio"]')].map(item => item.textContent))
      .toEqual(['跟随系统', '浅色', '深色'])
    expect([...container.querySelectorAll('[aria-label="界面密度"] [role="radio"]')].map(item => item.textContent))
      .toEqual(['跟随风格', '舒适', '紧凑'])
    expect([...container.querySelectorAll('[aria-label="主题风格"] [role="radio"]')])
      .toHaveLength(5)
    const optionsOf = (name: string): { readonly values: readonly string[], readonly labels: readonly string[] } => {
      const select = container.querySelector<HTMLSelectElement>(`select[name="${name}"]`)
      if (select === null) throw new Error(`missing select ${name}`)
      return {
        values: [...select.options].map(option => option.value),
        labels: [...select.options].map(option => option.textContent),
      }
    }
    expect(optionsOf('language')).toEqual({
      values: ['zh', 'en', 'de'],
      labels: ['跟随系统（简体中文）', 'English (US)（暂未支持）', 'Deutsch（暂未支持）'],
    })
    const langSelect = container.querySelector<HTMLSelectElement>('select[name="language"]')!
    expect([...langSelect.options].map(option => option.disabled)).toEqual([false, true, true])
    expect(optionsOf('iconAppearance')).toEqual({ values: ['system', 'light', 'dark'], labels: ['跟随系统', '浅色', '深色'] })
  })

  it('renders follow as a request and projects the effective density', async () => {
    const follow = { ...initial, requested: { ...stored, density: 'follow' as const, style: 'sage' as const } }
    const controller = createDevicePreferencesController({
      root: document.documentElement,
      createSignal: signal,
      fetcher: async () => Response.json(follow),
    })
    const container = await mount(controller)
    expect(radio(container, '界面密度', '跟随风格').getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.getAttribute('data-sage-density')).toBe('comfortable')
    clickRadio(container, '主题风格', '时尚 · 编辑')
    expect(document.documentElement.getAttribute('data-sage-density')).toBe('comfortable')
  })

  it('keeps an explicit compact density when the style changes', async () => {
    const controller = createDevicePreferencesController({
      root: document.documentElement,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    expect(document.documentElement.getAttribute('data-sage-density')).toBe('compact')
    clickRadio(container, '主题风格', '极简 · 专注')
    expect(document.documentElement.getAttribute('data-sage-density')).toBe('compact')
  })

  it('submits the card, mode, density and six advanced values, then displays only the GET readback', async () => {
    let authority = initial
    const posts: DevicePreferenceValues[] = []
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async (input, init) => {
        if (String(input) === '/.sage/preferences') {
          const patch = JSON.parse(String(init?.body)) as DevicePreferenceValues
          posts.push(patch)
          authority = {
            requested: patch,
            savedAt: '2026-10-05T09:00:00.000Z',
            effectiveTheme: patch.theme === 'system' ? null : patch.theme,
          }
          // This conflicting receipt value must never be rendered.
          return Response.json({ state: 'saved', preferences: initial })
        }
        return Response.json(authority)
      },
    })
    const container = await mount(controller)
    clickRadio(container, '主题风格', '商务 · 稳重')
    clickRadio(container, '外观模式', '浅色')
    clickRadio(container, '界面密度', '舒适')
    act(() => {
      for (const key of ADVANCED_SELECTS) {
        const select = container.querySelector<HTMLSelectElement>(`select[name="${key}"]`)
        if (select === null) throw new Error(`missing ${key}`)
        select.value = alternate[key]
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
      container.querySelector<HTMLButtonElement>('button[type="submit"]')?.click()
    })
    await act(async () => {
      await vi.waitFor(() => expect(controller.snapshot().lastSave).toBe('saved'))
    })
    // i18n.english-pack is honestly deferred in Wave M2, so the locked language select keeps stored.language on POST.
    expect(posts).toEqual([{ ...alternate, language: stored.language }])
    expect(Object.fromEntries([...container.querySelectorAll<HTMLSelectElement>('select')]
      .map(select => [select.name, select.value])))
      .toEqual({ language: 'zh', fontStyle: 'sans', contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'dark' })
    expect(radio(container, '主题风格', '商务 · 稳重').getAttribute('aria-checked')).toBe('true')
    expect(radio(container, '外观模式', '浅色').getAttribute('aria-checked')).toBe('true')
    expect(radio(container, '界面密度', '舒适').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('2026-10-05T09:00:00.000Z')
  })

  it('shows no invented defaults while GET is unavailable', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json({ effectiveTheme: 'dark' }),
    })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(DesktopSettingsView, { controller })) })
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelectorAll('select')).toHaveLength(6))
    })
    mounted.push(() => { act(() => root.unmount()); container.remove() })
    for (const select of container.querySelectorAll<HTMLSelectElement>('select')) {
      expect(select.disabled).toBe(true)
      expect(select.value).toBe('')
      expect(select.selectedOptions[0]?.textContent).toBe('暂不可选')
    }
    for (const card of container.querySelectorAll<HTMLButtonElement>('[aria-label="主题风格"] [role="radio"]')) {
      expect(card.disabled).toBe(true)
    }
    expect(container.querySelector('[role="status"]')?.textContent).toContain('暂时没加载到本机显示设置')
    expect(container.textContent).not.toContain('已保存到本设备')
  })

  it('keeps unsaved edits when an authoritative refresh lands mid-edit (acceptance finding)', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async () => Response.json(initial),
    })
    const container = await mount(controller)
    clickRadio(container, '外观模式', '浅色')
    expect(radio(container, '外观模式', '浅色').getAttribute('aria-checked')).toBe('true')
    // A late authoritative read (the mount refresh resolving mid-interaction) must not clobber
    // the unsaved draft — the acceptance caught this wiping user edits (2026-10-11).
    await act(async () => { await controller.refresh() })
    expect(radio(container, '外观模式', '浅色').getAttribute('aria-checked')).toBe('true')
    // Submitting re-arms adoption: the refusal path still restores the authoritative form
    // (covered by the refusal case above).
  })

  it('restores the authoritative form and says no save was confirmed after refusal', async () => {
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async (input) => String(input) === '/.sage/preferences'
        ? Response.json({ state: 'refused', code: 'preferences-write-failed' })
        : Response.json(initial),
    })
    const container = await mount(controller)
    clickRadio(container, '外观模式', '浅色')
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="submit"]')?.click()
    })
    await act(async () => {
      await vi.waitFor(() => expect(controller.snapshot().lastSave).toBe('refused'))
    })
    expect(radio(container, '外观模式', '深色').getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('没保存成功')
  })
})

describe('the settings deep-link pane', () => {
  it('opens on the named pane when initialPane is provided (ModelSelector deep link)', async () => {
    const controller = createDevicePreferencesController({ root: null, createSignal: signal, fetcher: async () => Response.json(initial) })
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(DesktopSettingsView, { controller, initialPane: 'models' })) })
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelector('[aria-label="模型"]')).not.toBeNull())
    })
    mounted.push(() => { act(() => root.unmount()); container.remove() })
    expect(container.querySelector('.settings-appearance')).toBeNull()
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe('模型')
  })

  it('updates data-sage-language and switches bilingual locale copy after saving language=en (B2-8)', async () => {
    let currentLang: 'zh' | 'en' = 'zh'
    const controller = createDevicePreferencesController({
      root: null,
      createSignal: signal,
      fetcher: async (_url, init) => {
        if (init?.method === 'POST') {
          currentLang = 'en'
          return Response.json({ state: 'saved' })
        }
        return Response.json({
          ...initial,
          requested: { ...initial.requested, language: currentLang },
        })
      },
    })
    const container = await mount(controller)
    expect(container.querySelector('[data-sage-language="zh"]')?.textContent).toContain('当前界面语言：简体中文')
    const select = container.querySelector<HTMLSelectElement>('#device-preferences-language')!
    await act(async () => {
      select.value = 'en'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const form = container.querySelector('form')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-sage-language="en"]')?.textContent).toContain('Active locale: English')
  })

  it('keeps the observed 外观与显示 landing when initialPane is absent', async () => {
    const controller = createDevicePreferencesController({ root: null, createSignal: signal, fetcher: async () => Response.json(initial) })
    const container = await mount(controller)
    expect(container.querySelector('.settings-appearance')).not.toBeNull()
    expect(container.querySelector('[aria-label="模型"]')).toBeNull()
  })
})

describe('the settings leaf region (ADR-0312)', () => {  const LEAVES: readonly DesktopSettingsLeaf[] = [
    { leafId: 'connection', title: '连接', state: 'read', source: '运行时启动观察', note: 'Host 本次启动处于活跃世代；连接细节以运行时清单页为准。' },
    { leafId: 'desktop-pet', title: '桌面宠物', state: 'unavailable', source: 'provider-not-wired', note: '未核验：这一版还没有桌面宠物 provider。' },
  ]

  it('renders every leaf row with its honest state, source and note', async () => {
    const controller = createDevicePreferencesController({ root: null, createSignal: signal, fetcher: async () => Response.json(initial) })
    const container = await mount(controller, LEAVES)
    const region = container.querySelector('[aria-label="技术详情：设备配置状态"]')
    expect(region).not.toBeNull()
    const rows = container.querySelectorAll('.settings-leaf')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.querySelector('strong')?.textContent).toBe('连接')
    expect(rows[0]?.querySelector('.settings-leaf-state')?.textContent).toBe('正常')
    expect(rows[0]?.textContent).toContain('来源：运行时启动观察')
    expect(rows[1]?.querySelector('strong')?.textContent).toBe('桌面宠物')
    expect(rows[1]?.querySelector('.settings-leaf-state')?.textContent).toBe('待检查')
    expect(rows[1]?.textContent).toContain('provider-not-wired')
    expect(rows[1]?.getAttribute('data-leaf-state')).toBe('unavailable')
    // No write entry exists on any leaf row.
    expect(region?.querySelectorAll('button, input, select')).toHaveLength(0)
  })

  it('renders no leaf region when the slot is absent', async () => {
    const controller = createDevicePreferencesController({ root: null, createSignal: signal, fetcher: async () => Response.json(initial) })
    const container = await mount(controller)
    expect(container.querySelector('[aria-label="技术详情：设备配置状态"]')).toBeNull()
  })

  it('omits the whole slot when the envelope carries a malformed leaf list', () => {
    const payload = desktopSessionPayload()
    const malformed = classifyDesktopState({ ...payload, settingsLeaves: [{ leafId: 'x' }] })
    expect('settingsLeaves' in malformed).toBe(false)
    const missingState = classifyDesktopState({ ...payload, settingsLeaves: [{ leafId: 'x', title: 'X', state: 'weird', source: 's', note: 'n' }] })
    expect('settingsLeaves' in missingState).toBe(false)
  })
})
