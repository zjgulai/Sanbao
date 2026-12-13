/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SAGE_MONO_FONT_FAMILY, SAGE_STYLE_FONT_CSS } from '../../src/product/fonts.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { SAGE_DESKTOP_UI_CSS } from '../../src/product/app/desktop/styles-ui.js'
import { SAGE_DESKTOP_CRAFT_CSS } from '../../src/product/app/desktop/ui/styles-craft.js'
import { SAGE_DESKTOP_STATIC_SURFACE_CSS } from '../../src/product/app/desktop/ui/styles-static-surface.js'
import { AppearanceLivePreview } from '../../src/product/app/desktop/settings/appearance-live-preview.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type {
  DevicePreferenceValues,
  DevicePreferencesController,
  DevicePreferencesRead,
} from '../../src/product/app/desktop/settings/device-preferences.js'

const SRC_DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product', 'app', 'desktop')
const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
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

function hexToRgbCss(hex: string): string {
  const normalized = hex.replace('#', '')
  const r = Number.parseInt(normalized.slice(0, 2), 16)
  const g = Number.parseInt(normalized.slice(2, 4), 16)
  const b = Number.parseInt(normalized.slice(4, 6), 16)
  return `rgb(${r}, ${g}, ${b})`
}

function makePreferencesController(initial: DevicePreferenceValues): DevicePreferencesController {
  let values = initial
  const listeners = new Set<(snap: ReturnType<DevicePreferencesController['snapshot']>) => void>()
  const makeRead = (): DevicePreferencesRead => ({
    kind: 'read',
    value: {
      requested: values,
      savedAt: '2026-12-13T00:00:00.000Z',
      effectiveTheme: values.theme === 'dark' ? 'dark' : 'light',
    },
  })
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
      values = { ...values, ...patch }
      const snap = snapshot()
      for (const listener of listeners) listener(snap)
      return { outcome: 'saved', read: makeRead() }
    },
  }
}

const DEFAULT_PREFS: DevicePreferenceValues = {
  theme: 'light',
  language: 'zh',
  density: 'follow',
  fontStyle: 'sans',
  contentWidth: 'standard',
  terminalTheme: 'follow',
  fileIcons: 'product',
  iconAppearance: 'system',
  style: 'fashion-editorial',
}

describe('Wave S1 Stitch 2.7 design craft & A3 copy guards', () => {
  it('renders AppearanceLivePreview once, reports exact per-style radii, and paints primary CTA with tokens.primary', async () => {
    const container = mountElement(createElement(DesktopSettingsView, {
      controller: makePreferencesController(DEFAULT_PREFS),
    }))
    await Promise.resolve()

    expect(container.querySelectorAll('[aria-label="实时效果预览"]')).toHaveLength(1)

    const checks: ReadonlyArray<readonly ['sharp-electric' | 'comfortable-legible' | 'minimal-focus', string]> = [
      ['sharp-electric', '圆角 18px'],
      ['comfortable-legible', '圆角 12px'],
      ['minimal-focus', '圆角 7px'],
    ]
    for (const [style, expectedMeta] of checks) {
      const previewEl = mountElement(createElement(AppearanceLivePreview, {
        style,
        effectiveTheme: 'light',
      }))
      expect(previewEl.querySelector('.appearance-preview-meta')?.textContent).toContain(expectedMeta)
      const tokens = resolveSageStyleTokens(style, 'light')
      const primaryChip = previewEl.querySelector<HTMLElement>('.appearance-preview-chip-primary')!
      expect(primaryChip.style.backgroundColor).toBe(hexToRgbCss(tokens.primary))
      expect(primaryChip.style.backgroundColor).not.toBe(hexToRgbCss(tokens.action))
    }
  })

  it('uses primary fill tokens for checked switches and checkboxes instead of faded action tokens', () => {
    expect(SAGE_DESKTOP_UI_CSS).toContain('.sage-desktop .sg-checkbox input:checked + .sg-checkbox-box { border-color: var(--sage-primary); background: var(--sage-primary); }')
    expect(SAGE_DESKTOP_UI_CSS).toContain('.sage-desktop .sg-switch.is-on { border-color: var(--sage-primary); background: var(--sage-primary); }')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('input.sg-toggle-input[type="checkbox"]:checked { background: var(--sage-primary); border-color: var(--sage-primary); }')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-desktop .switch-pill.active, .sage-desktop .switch-pill[aria-checked="true"] { background: var(--sage-primary); border-color: var(--sage-primary); }')
  })

  it('collapses .settings-shell to single column at max-width: 1024px in static surface CSS', () => {
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('@media (min-width: 1025px) { .sage-desktop .settings-shell { grid-template-columns: minmax(160px, 210px) minmax(0, 1fr); gap: 24px; align-items: start; } }')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('@media (max-width: 1024px) { .sage-desktop .settings-shell { grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; } }')
  })

  it('wires Cousine mono font globally and emits per-theme 4-tier radii and avatar shapes', () => {
    expect(SAGE_MONO_FONT_FAMILY.startsWith('"Cousine"')).toBe(true)
    expect(SAGE_STYLE_FONT_CSS).toContain(`.sage-desktop :is(code, pre, .diff-hunk pre, .edit-draft-field textarea, .edit-draft-diff-body) { font-family: ${SAGE_MONO_FONT_FAMILY}; }`)
    expect(SAGE_STYLE_FONT_CSS).toContain(':root[data-sage-style="minimal-focus"] .sage-desktop :is(.sidebar-badge,')
    expect(resolveSageStyleTokens('sharp-electric', 'light').radius).toBe('18px')
    expect(resolveSageStyleTokens('comfortable-legible', 'light').radius).toBe('12px')
    expect(resolveSageStyleTokens('minimal-focus', 'light').radius).toBe('7px')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(':root[data-sage-style="sharp-electric"] .sage-desktop :is(.sg-field, .sg-select,')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('border-radius: calc(var(--sage-radius) - 10px);')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('border-radius: calc(var(--sage-radius) - 6px);')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('border-radius: var(--sage-radius);')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(':root[data-sage-style="minimal-focus"] .sage-desktop :is(.sg-field, .sg-select,')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('border-radius: calc(var(--sage-radius) - 2px);')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain(':root[data-sage-style="sharp-electric"] .sage-desktop :is(.sg-avatar, .expert-avatar, .expert-avatar-mini)')
  })

  it('keeps Knowledge and Expert UI copy free of seller-visible MCP leaks', () => {
    const files = [
      'knowledge/mcp-kb-create-dialog.tsx',
      'knowledge/knowledge-base-detail.tsx',
      'knowledge/observed-pages.tsx',
      'experts/expert-knowledge-panel.tsx',
    ]
    for (const rel of files) {
      const content = readFileSync(join(SRC_DESKTOP, rel), 'utf8')
      expect(content, `${rel} must not leak MCP 连接器`).not.toContain('MCP 连接器')
      expect(content, `${rel} must not leak 外部 MCP`).not.toContain('外部 MCP')
    }
  })
})
