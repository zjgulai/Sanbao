/** @vitest-environment jsdom */
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const bundle = vi.hoisted(() => ({
  script: 'window.desktopTest = true;',
  avatars: {} as Record<string, string>,
  fonts: {} as Record<string, string>,
}))
vi.mock('../../src/main/desktop-bundle.js', () => ({
  get SAGE_DESKTOP_BUNDLE() { return bundle.script },
  get SAGE_EXPERT_AVATARS() { return bundle.avatars },
  get SAGE_FONT_FILES() { return bundle.fonts },
}))

import {
  DEFAULT_DISPLAY_PREFERENCE_VALUES,
  GENERAL_SETTINGS_DEFAULTS,
  ONBOARDING_DEFAULTS,
  SHORTCUT_SETTINGS_DEFAULTS,
  USAGE_THRESHOLD_DEFAULTS,
} from '../../src/appservice/contracts.js'
import { createPreferences } from '../../src/main/settings/preferences.js'
import { serveDesktopDocument } from '../../src/main/shell/desktop-document.js'
import { sageWindowBackgroundColor } from '../../src/main/shell/window-chrome.js'
import {
  applyDevicePreferencesToRoot,
  createDevicePreferencesController,
  type DevicePreferenceValues,
  type DevicePreferencesController,
  type DevicePreferencesRead,
} from '../../src/product/app/desktop/settings/device-preferences.js'
import { OnboardingPage } from '../../src/product/app/desktop/settings/onboarding-page.js'
import type { InstanceCredentialController } from '../../src/product/app/desktop/settings/instance-credential.js'
import type { SettingsController, SettingsRead } from '../../src/product/app/desktop/settings/settings-controller.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { APPEARANCE_STYLE_CARDS } from '../../src/product/app/desktop/settings/theme-preview-cards.js'
import { readDocumentSageStyle } from '../../src/product/app/desktop/ui/expert-avatar.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

const PRODUCT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product')
const WARM_TERRACOTTA_RE = /#(?:B85A3A|E07A57|F3F0EA|FCFBF8|EFECE5|EAE4DA|EFEAE1|1C1917|F7EBE5)\b/giu

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  delete document.documentElement.dataset.sageStyle
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  delete document.documentElement.dataset.sageStyle
  vi.unstubAllGlobals()
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function makeSettingsController(): SettingsController {
  const read: SettingsRead = {
    kind: 'read',
    value: {
      general: GENERAL_SETTINGS_DEFAULTS,
      shortcuts: SHORTCUT_SETTINGS_DEFAULTS,
      usage: USAGE_THRESHOLD_DEFAULTS,
      onboarding: ONBOARDING_DEFAULTS,
    },
    savedAt: '2026-12-28T00:00:00.000Z',
  }
  return {
    snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
    subscribe: () => () => undefined,
    refresh: async () => read,
    save: async () => ({ outcome: 'saved', read }),
    saveOnboarding: async () => ({ outcome: 'saved', read }),
  }
}

function makeCredentialController(): InstanceCredentialController {
  return {
    read: async () => ({ kind: 'read', configured: false, source: null, writable: true }),
    save: async () => ({ kind: 'saved' }),
  }
}

function makePreferencesController(initial: DevicePreferenceValues | null): DevicePreferencesController {
  let values = initial
  const listeners = new Set<(snap: ReturnType<DevicePreferencesController['snapshot']>) => void>()
  const makeRead = (): DevicePreferencesRead => values === null
    ? { kind: 'unavailable', code: 'device-preferences-unavailable' }
    : {
      kind: 'read',
      value: {
        requested: values,
        savedAt: '2026-12-28T00:00:00.000Z',
        effectiveTheme: values.theme === 'dark' ? 'dark' : 'light',
      },
    }
  const snapshot = (): ReturnType<DevicePreferencesController['snapshot']> => ({
    read: makeRead(),
    saving: false,
    lastSave: 'idle',
  })
  return {
    snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    refresh: async () => makeRead(),
    save: async (patch) => {
      if (values !== null) values = { ...values, ...patch }
      const snap = snapshot()
      for (const listener of listeners) listener(snap)
      return { outcome: values === null ? 'refused' : 'saved', read: makeRead() }
    },
  }
}

function luminance(hex: string): number {
  const ch = hex.slice(1).match(/../g)!.map((p) => Number.parseInt(p, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!
}

function contrast(fg: string, bg: string): number {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function stripBraceBlockStartingAt(source: string, marker: string): string {
  const start = source.indexOf(marker)
  if (start === -1) throw new Error(`Expected marker not found: ${marker}`)
  const braceOpen = source.indexOf('{', start)
  if (braceOpen === -1) throw new Error(`Expected opening brace after marker: ${marker}`)
  let depth = 0
  let end = -1
  for (let i = braceOpen; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i + 1
        break
      }
    }
  }
  if (end === -1) throw new Error(`Unclosed brace block for marker: ${marker}`)
  return source.slice(0, start) + source.slice(end)
}

function listProductSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      out.push(...listProductSourceFiles(full))
    } else if (/\.(?:ts|tsx|css|mjs)$/u.test(entry)) {
      out.push(full)
    }
  }
  return out
}

const BASE_PREFS: DevicePreferenceValues = {
  theme: 'light',
  language: 'zh',
  density: 'follow',
  fontStyle: 'sans',
  contentWidth: 'standard',
  terminalTheme: 'follow',
  fileIcons: 'product',
  iconAppearance: 'system',
  style: 'sage',
}

describe('Wave D8.8 default business theme (sage / 商务 · 稳重, ADR-0730)', () => {
  it('defaults fresh empty root cold-start surfaces to sage (商务 · 稳重, 14px)', async () => {
    expect(DEFAULT_DISPLAY_PREFERENCE_VALUES.style).toBe('sage')

    const dir = makeTempDir('sage-d88-fresh-')
    const store = createPreferences({
      file: join(dir, 'display.prefs'),
      now: () => '2026-12-28T00:00:00.000Z',
      randomKey: () => randomBytes(32),
    })
    const snap = store.snapshot(null)
    expect(snap.readState).toBe('absent')
    expect(snap.requested.style).toBe('sage')

    const attrs: Record<string, string> = {}
    applyDevicePreferencesToRoot(
      { setAttribute: (name, value) => { attrs[name] = value } },
      { kind: 'unavailable', code: null },
    )
    expect(attrs['data-sage-style']).toBe('sage')

    const html = await serveDesktopDocument(new Request('dsh-app://app/'))!.text()
    expect(html).toContain('data-theme="sage"')
    expect(html).toContain('data-sage-style="sage"')

    expect(sageWindowBackgroundColor(false)).toBe('#f8fafc')
    expect(sageWindowBackgroundColor(true)).toBe('#111822')

    expect(readDocumentSageStyle()).toBe('sage')

    const onboarding = mountElement(createElement(OnboardingPage, {
      controller: makeSettingsController(),
      preferences: makePreferencesController(null),
      credential: makeCredentialController(),
      onFinished: vi.fn(),
    }))
    await flush()
    const selectedOnboardingChip = onboarding.querySelector('button.onboarding-chip[aria-pressed="true"]')
    expect(selectedOnboardingChip?.textContent).toBe('商务 · 稳重')

    expect(APPEARANCE_STYLE_CARDS[0]?.value).toBe('sage')
    expect(APPEARANCE_STYLE_CARDS[0]?.label).toBe('商务 · 稳重')
    expect(APPEARANCE_STYLE_CARDS[0]?.radiusLabel).toBe('14px')

    const settings = mountElement(createElement(DesktopSettingsView, {
      controller: makePreferencesController(BASE_PREFS),
      initialPane: 'appearance',
    }))
    await flush()
    const cards = [...settings.querySelectorAll<HTMLButtonElement>('[aria-label="主题风格"] [role="radio"]')]
    expect(cards[0]?.textContent).toContain('商务 · 稳重')
    const badges = [...settings.querySelectorAll('.style-card-default-badge')]
    expect(badges).toHaveLength(1)
    expect(badges[0]?.textContent).toBe('默认')
    expect(cards[0]?.contains(badges[0]!)).toBe(true)
  })

  it('preserves explicit legacy fashion-editorial (时尚 · 编辑) user choice across store, root, settings, and onboarding', async () => {
    const dir = makeTempDir('sage-d88-legacy-')
    const file = join(dir, 'display.prefs')
    const first = createPreferences({
      file,
      now: () => '2026-12-28T00:00:01.000Z',
      randomKey: () => randomBytes(32),
    })
    expect(first.save({ style: 'fashion-editorial' }, false)?.requested.style).toBe('fashion-editorial')

    const restarted = createPreferences({
      file,
      now: () => '2026-12-28T00:00:02.000Z',
      randomKey: () => randomBytes(32),
    })
    const legacySnapshot = restarted.snapshot(false)
    expect(legacySnapshot.readState).toBe('read')
    expect(legacySnapshot.requested.style).toBe('fashion-editorial')

    const attrs: Record<string, string> = {}
    applyDevicePreferencesToRoot(
      { setAttribute: (name, value) => { attrs[name] = value } },
      { kind: 'read', value: legacySnapshot },
    )
    expect(attrs['data-sage-style']).toBe('fashion-editorial')

    const legacyPrefs: DevicePreferenceValues = { ...BASE_PREFS, style: 'fashion-editorial' }
    const settingsController = createDevicePreferencesController({
      root: document.documentElement,
      createSignal: () => new AbortController().signal,
      fetcher: async () => Response.json({
        requested: legacySnapshot.requested,
        savedAt: legacySnapshot.savedAt,
        effectiveTheme: legacySnapshot.effectiveTheme,
      }),
    })
    const settings = mountElement(createElement(DesktopSettingsView, {
      controller: settingsController,
      initialPane: 'appearance',
    }))
    await act(async () => {
      await vi.waitFor(() => expect(settingsController.snapshot().read.kind).toBe('read'))
    })
    await flush()
    const editorialCard = [...settings.querySelectorAll<HTMLButtonElement>('[aria-label="主题风格"] [role="radio"]')]
      .find((card) => card.textContent?.includes('时尚 · 编辑'))
    expect(editorialCard?.getAttribute('aria-checked')).toBe('true')
    expect(document.documentElement.getAttribute('data-sage-style')).toBe('fashion-editorial')

    const onboarding = mountElement(createElement(OnboardingPage, {
      controller: makeSettingsController(),
      preferences: makePreferencesController(legacyPrefs),
      credential: makeCredentialController(),
      onFinished: vi.fn(),
    }))
    await flush()
    const selectedOnboardingChip = onboarding.querySelector('button.onboarding-chip[aria-pressed="true"]')
    expect(selectedOnboardingChip?.textContent).toBe('时尚 · 编辑')
    const darkRect = onboarding.querySelector('[data-theme="dark"] rect')!
    expect(darkRect.getAttribute('fill')).toBe(resolveSageStyleTokens('fashion-editorial', 'dark').canvas)
  })

  it('has zero warm/terracotta bleed in default sage tokens and product source, and passes disabled WCAG AA contrast', () => {
    const light = resolveSageStyleTokens('sage', 'light')
    const dark = resolveSageStyleTokens('sage', 'dark')
    expect(JSON.stringify(light).match(WARM_TERRACOTTA_RE)).toBeNull()
    expect(JSON.stringify(dark).match(WARM_TERRACOTTA_RE)).toBeNull()

    const lightDisabledContrast = contrast(light['disabled-text'], light.disabled)
    const darkDisabledContrast = contrast(dark['disabled-text'], dark.disabled)
    expect(lightDisabledContrast).toBeGreaterThanOrEqual(4.5)
    expect(darkDisabledContrast).toBeGreaterThanOrEqual(4.5)
    expect(lightDisabledContrast.toFixed(2)).toBe('5.44')
    expect(darkDisabledContrast.toFixed(2)).toBe('5.92')

    const hits: string[] = []
    for (const file of listProductSourceFiles(PRODUCT_DIR)) {
      let text = readFileSync(file, 'utf8')
      if (file.endsWith('theme-tokens.ts')) {
        text = stripBraceBlockStartingAt(text, '/** Atelier 3.0 Editorial Alabaster (light):')
        const darkStart = text.indexOf('const DARK_STYLE_OVERRIDES:')
        const darkSlice = text.slice(darkStart)
        text = text.slice(0, darkStart) + stripBraceBlockStartingAt(darkSlice, "'fashion-editorial': Object.freeze(")
      } else if (file.endsWith('theme-paints.ts')) {
        text = stripBraceBlockStartingAt(text, "'fashion-editorial': {")
      }
      const matches = text.match(WARM_TERRACOTTA_RE)
      if (matches !== null) hits.push(`${file.slice(PRODUCT_DIR.length + 1)}: ${matches.join(', ')}`)
    }
    expect(hits).toEqual([])
  })
})
