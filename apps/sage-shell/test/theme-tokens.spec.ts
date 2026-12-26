import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  SAGE_DENSITY_TOKEN_NAMES,
  SAGE_DENSITY_TOKENS,
  SAGE_STYLE_NAMES,
  SAGE_TEXT_SCALE_TOKEN_NAMES,
  SAGE_TEXT_SCALE_TOKENS,
  SAGE_THEME_TOKEN_NAMES,
  SAGE_THEME_TOKENS,
  renderSageDensityTokenCss,
  renderSageTextScaleTokenCss,
  renderSageThemeTokenCss,
  resolveSageStyleTokens,
  type SageDensityTokens,
  type SageThemeTokens,
} from '../src/product/theme-tokens.js'

const COLOR_ROLES = [
  'canvas',
  'sidebar',
  'surface',
  'raised',
  'overlay',
  'bubble',
  'highlight',
  'ink',
  'muted',
  'faint',
  'quaternary',
  'divider',
  'divider-hairline',
  'border',
  'border-tertiary',
  'brand-border',
  'brand',
  'focus',
  'success',
  'warning',
  'danger',
  'success-soft',
  'warning-soft',
  'danger-soft',
  'action',
  'action-hover',
  'action-pressed',
  'action-text',
  'brand-action',
  'brand-action-hover',
  'tag-text',
  'disabled',
  'disabled-text',
  // ADR-0440 / B7-3: the second saturated colour the style matrix needs.
  'accent',
  'primary', 'primary-text', 'unread', 'unread-text', 'attachment', 'link', 'field-border', 'canvas-tertiary',
  's4', 's4-border', 'brand-soft', 'skeleton-peak', 'seal-ink',
  'd1', 'd1-soft', 'd2', 'd2-soft', 'd3', 'd3-soft', 'd4', 'd4-soft', 'd5', 'd5-soft', 'd6', 'd6-soft',
] as const

const SURFACE_ROLES = ['canvas', 'sidebar', 'surface', 'raised', 'overlay'] as const
const TEXT_ROLES = ['ink', 'muted', 'faint', 'quaternary'] as const
const NON_TEXT_ROLES = ['divider', 'border', 'border-tertiary', 'brand-border', 'brand', 'focus', 'success', 'warning', 'danger'] as const
const DENSITY_ROLES = [
  'nav-item-padding',
  'main-padding',
  'card-padding',
  'row-gap',
  'control-min-height',
] as const
const PRODUCT_SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'product')

function channel(value: string): number {
  const normalized = Number.parseInt(value, 16) / 255
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
}

function luminance(value: string): number {
  const channels = value.slice(1).match(/.{2}/g)
  if (channels === null || channels.length !== 3) throw new Error(`Expected #RRGGBB, received ${value}`)
  return (0.2126 * channel(channels[0]!)) + (0.7152 * channel(channels[1]!)) + (0.0722 * channel(channels[2]!))
}

function contrast(foreground: string, background: string): number {
  const foregroundLuminance = luminance(foreground)
  const backgroundLuminance = luminance(background)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)
  return (lighter + 0.05) / (darker + 0.05)
}

function contrastFailures(tokens: SageThemeTokens): string[] {
  const failures: string[] = []
  for (const surface of SURFACE_ROLES) {
    for (const text of TEXT_ROLES) {
      if (contrast(tokens[text], tokens[surface]) < 4.5) failures.push(`${text} on ${surface}`)
    }
    for (const role of NON_TEXT_ROLES) {
      if (contrast(tokens[role], tokens[surface]) < 3) failures.push(`${role} on ${surface}`)
    }
  }
  return failures
}

describe('the Sage semantic theme token owner (UI-TOKEN-01)', () => {
  it('owns the exact semantic roles for both palettes and no Sanbao token namespace', () => {
    expect(SAGE_THEME_TOKEN_NAMES).toEqual([
      ...COLOR_ROLES,
      'radius',
      'shadow',
      'shadow-card',
      'scrim',
      'scrim-drawer',
      'spacing',
      'motion',
    ])

    for (const theme of ['light', 'dark'] as const) {
      const tokens = SAGE_THEME_TOKENS[theme]
      expect(Object.keys(tokens)).toEqual(SAGE_THEME_TOKEN_NAMES)
      expect(Object.isFrozen(tokens)).toBe(true)
      for (const role of COLOR_ROLES) expect(tokens[role], `${theme}.${role}`).toMatch(/^#[0-9a-f]{6}$/i)
    }

    const serialized = JSON.stringify(SAGE_THEME_TOKENS)
    expect(serialized).not.toContain('--sb-')
    expect(serialized).not.toContain('Sanbao')
  })

  it('anchors the Stitch SageOS 2.7 standard palette (sage) — every token equals the pinned authority value', () => {
    // Stitch SageOS 2.7 视觉权威：期望值来自 fixtures/stitch-27-theme-authority.json 的
    // sage/light 与 sage/dark；旧 Figma 调色板锚（locked 2026-11-06）随 T-08 退役。
    const expectedLight: Record<string, string> = {
      canvas: '#ffffff', sidebar: '#f4f6f9', surface: '#ffffff', raised: '#eef2f7', overlay: '#e5ebf3', bubble: '#f4f6f9',
      highlight: '#0f151c', ink: '#0f151c', muted: '#424e5c', faint: '#5a6675', quaternary: '#b9c5d1', divider: '#d5dde7',
      'divider-hairline': '#eaf0f5', border: '#d5dde7', 'border-tertiary': '#e6ebf2', 'brand-border': '#396397', brand: '#396397', focus: '#0f151c',
      success: '#1f6f50', warning: '#8d520e', danger: '#a83e3e', 'success-soft': '#edf6f1', 'warning-soft': '#fbf4e9', 'danger-soft': '#faeded',
      action: '#e5ebf3', 'action-hover': '#d5dde7', 'action-pressed': '#c5d1df', 'action-text': '#0f151c', 'brand-action': '#0f151c', 'brand-action-hover': '#2d517d',
      'tag-text': '#396397', disabled: '#eef2f7', 'disabled-text': '#5a6675', accent: '#396397', primary: '#396397', 'primary-text': '#ffffff',
      unread: '#c8102e', 'unread-text': '#ffffff', attachment: '#e5ebf3', link: '#0f151c', 'field-border': '#0f151c', 'canvas-tertiary': '#5a6675',
      s4: '#ffffff', 's4-border': '#ccd6e2', 'brand-soft': '#e8eff8', 'skeleton-peak': '#f6f8fb', 'seal-ink': '#ffffff',
      d1: '#b85a3a', 'd1-soft': '#f7ebe5', d2: '#2d6a5b', 'd2-soft': '#e9f3f0', d3: '#8a5a28', 'd3-soft': '#f7efe6',
      d4: '#35597a', 'd4-soft': '#ecf1f6', d5: '#7a3e54', 'd5-soft': '#f6ecf0', d6: '#4a5559', 'd6-soft': '#eef1f2',
    }
    const expectedDark: Record<string, string> = {
      canvas: '#0f151c', sidebar: '#151d26', surface: '#1a232e', raised: '#222d3b', overlay: '#2b3849', bubble: '#151d26',
      highlight: '#f0f4f8', ink: '#f0f4f8', muted: '#b4c0ce', faint: '#98a6b8', quaternary: '#3a4757', divider: '#2e3c4e',
      'divider-hairline': '#1f2933', border: '#2e3c4e', 'border-tertiary': '#242f3e', 'brand-border': '#7aa3d9', brand: '#7aa3d9', focus: '#f0f4f8',
      success: '#5bb98c', warning: '#e0a458', danger: '#f28b8b', 'success-soft': '#142620', 'warning-soft': '#272015', 'danger-soft': '#291a1e',
      action: '#7aa3d9', 'action-hover': '#92b6e6', 'action-pressed': '#6283af', 'action-text': '#0f151c', 'brand-action': '#7aa3d9', 'brand-action-hover': '#92b6e6',
      'tag-text': '#e6edf5', disabled: '#222d3b', 'disabled-text': '#98a6b8', accent: '#7aa3d9', primary: '#7aa3d9', 'primary-text': '#0f151c',
      unread: '#f25f71', 'unread-text': '#0f151c', attachment: '#2b3849', link: '#f0f4f8', 'field-border': '#f0f4f8', 'canvas-tertiary': '#98a6b8',
      s4: '#263342', 's4-border': '#354558', 'brand-soft': '#1b2a3c', 'skeleton-peak': '#2a3747', 'seal-ink': '#141210',
      d1: '#e07a57', 'd1-soft': '#2d1e18', d2: '#66b8a3', 'd2-soft': '#162723', d3: '#d69e5c', 'd3-soft': '#292015',
      d4: '#78a5cc', 'd4-soft': '#17222c', d5: '#c9829b', 'd5-soft': '#281a20', d6: '#95a5ab', 'd6-soft': '#1c2022',
    }
    for (const [theme, expected] of [['light', expectedLight], ['dark', expectedDark]] as const) {
      const tokens = SAGE_THEME_TOKENS[theme]
      for (const role of COLOR_ROLES) {
        expect(tokens[role], `${theme}.${role}`).toBe(expected[role])
      }
    }
    for (const theme of ['light', 'dark'] as const) {
      const tokens = SAGE_THEME_TOKENS[theme]
      expect(new Set([tokens.brand, tokens.success, tokens.warning, tokens.danger]).size).toBe(4)
      expect(tokens['action-text']).toBe('#0f151c')
    }
  })

  it('keeps the contrast instrument and verifies primary/secondary text roles pass WCAG AA across all surfaces', () => {
    const lightDeviations = contrastFailures(SAGE_THEME_TOKENS.light)
    const darkDeviations = contrastFailures(SAGE_THEME_TOKENS.dark)
    expect(lightDeviations.length).toBe(20)
    expect(darkDeviations.length).toBe(20)
    for (const entry of lightDeviations) expect(entry).toMatch(/^(quaternary|divider|border-tertiary|border) on /)
    for (const entry of darkDeviations) expect(entry).toMatch(/^(quaternary|divider|border-tertiary|border) on /)
    const light = SAGE_THEME_TOKENS.light
    const mutated: SageThemeTokens = Object.freeze({ ...light, faint: light.surface })
    expect(contrastFailures(mutated)).toContain('faint on surface')

    // Every visual style must keep primary button and user-bubble text (action-text on action)
    // readable above WCAG AA (4.5:1) across both base palettes.
    for (const style of SAGE_STYLE_NAMES) {
      for (const base of ['light', 'dark'] as const) {
        const resolved = resolveSageStyleTokens(style, base)
        expect(contrast(resolved['action-text'], resolved.action), `${style}.${base} action-text on action`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('renders explicit effective-theme selectors and an honest system visual fallback', () => {
    const css = renderSageThemeTokenCss()
    expect(css).toContain(':root[data-sage-theme-effective="light"]')
    expect(css).toContain(':root[data-sage-theme-effective="dark"]')
    expect(css).toContain(':root[data-sage-theme-effective="unknown"]')
    expect(css).toContain('@media (prefers-color-scheme: light)')
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).toContain('--sage-canvas:')
    expect(css).toContain('--sage-motion:')
    expect(css).not.toContain('--sb-')
    expect(css).not.toContain('data-sage-theme-effective="system"')
  })

  it('keeps palette literals and token declarations in the sole token owner across shipped desktop styles (B4-5)', () => {
    const desktopStyles = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/styles.ts'), 'utf8')
    const desktopStylesOverhaul = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/styles-overhaul.ts'), 'utf8')
    const desktopStylesUi = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/styles-ui.ts'), 'utf8')
    const desktopStylesStaticSurface = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/ui/styles-static-surface.ts'), 'utf8')
    const desktopStylesCraft = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/ui/styles-craft.ts'), 'utf8')
    const desktopStylesV2Foundation = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/ui/styles-v2-foundation.ts'), 'utf8')
    const desktopStylesWorkspace = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/workspace/styles-workspace.ts'), 'utf8')
    const desktopStylesMcp = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/extensions/styles-mcp.ts'), 'utf8')
    const desktopStylesSession = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/session/styles-session.ts'), 'utf8')
    const desktopStylesSessionEditorial = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/session/styles-session-editorial.ts'), 'utf8')
    const desktopDocument = readFileSync(join(PRODUCT_SOURCE, '../main/shell/desktop-document.ts'), 'utf8')
    const consumers = `${desktopStyles}\n${desktopStylesOverhaul}\n${desktopStylesUi}\n${desktopStylesStaticSurface}\n${desktopStylesCraft}\n${desktopStylesV2Foundation}\n${desktopStylesWorkspace}\n${desktopStylesMcp}\n${desktopStylesSession}\n${desktopStylesSessionEditorial}`
    const declaredTheme = new Set<string>(SAGE_THEME_TOKEN_NAMES)
    const declaredDensity = new Set<string>(SAGE_DENSITY_TOKEN_NAMES)
    const declaredTextScale = new Set<string>(SAGE_TEXT_SCALE_TOKEN_NAMES)
    const usedTheme = [...consumers.matchAll(/var\(--sage-(?!density-|fs-)([a-z0-9-]+)\)/gu)].map((match) => match[1]!)
    const usedDensity = [...consumers.matchAll(/var\(--sage-density-([a-z-]+)\)/gu)].map((match) => match[1]!)
    const usedTextScale = [...consumers.matchAll(/var\(--sage-fs-([a-z-]+)\)/gu)].map((match) => match[1]!)

    expect(desktopDocument).toContain('renderSageThemeTokenCss()')
    expect(desktopDocument).toContain('renderSageDensityTokenCss()')
    expect(desktopDocument).toContain('renderSageTextScaleTokenCss()')
    expect(desktopStyles).toContain('SAGE_DESKTOP_OVERHAUL_CSS')
    expect(desktopStyles).toContain('SAGE_DESKTOP_UI_CSS')
    expect(consumers).not.toMatch(/#[0-9a-f]{3,8}(?![0-9a-z_-])/iu)
    expect(consumers).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/iu)
    expect(consumers).not.toMatch(/(?:linear|radial)-gradient\(/iu)
    expect(consumers).not.toMatch(/--sage-[a-z-]+\s*:/u)
    expect(consumers).not.toMatch(/var\(--sage-[a-z-]+\s*,/u)
    expect(consumers).not.toMatch(/--(?:sb|sanbao)-/u)
    expect([...new Set(usedTheme)].filter((name) => !declaredTheme.has(name))).toEqual([])
    expect([...new Set(usedDensity)].filter((name) => !declaredDensity.has(name))).toEqual([])
    expect([...new Set(usedTextScale)].filter((name) => !declaredTextScale.has(name))).toEqual([])
    expect(new Set(usedTextScale).size).toBe(SAGE_TEXT_SCALE_TOKEN_NAMES.length)
  })
})

describe('the Sage semantic density token owner (RUNTIME-03B)', () => {
  it('owns exact geometry-only roles without changing the theme role set', () => {
    expect(SAGE_DENSITY_TOKEN_NAMES).toEqual(DENSITY_ROLES)
    expect(SAGE_THEME_TOKEN_NAMES).toEqual([
      ...COLOR_ROLES,
      'radius',
      'shadow',
      'shadow-card',
      'scrim',
      'scrim-drawer',
      'spacing',
      'motion',
    ])
    expect(SAGE_DENSITY_TOKEN_NAMES.some((name) => SAGE_THEME_TOKEN_NAMES.includes(name as never))).toBe(false)

    for (const density of ['comfortable', 'compact'] as const) {
      const tokens = SAGE_DENSITY_TOKENS[density]
      expect(Object.keys(tokens)).toEqual(SAGE_DENSITY_TOKEN_NAMES)
      expect(Object.isFrozen(tokens)).toBe(true)
      expect(JSON.stringify(tokens)).not.toMatch(/font|color|#[0-9a-f]{3,8}|\b(?:rgb|hsl)a?\(/iu)
    }
  })

  it('preserves the existing comfortable geometry and makes every compact metric denser', () => {
    expect(SAGE_DENSITY_TOKENS.comfortable).toEqual<SageDensityTokens>({
      'nav-item-padding': '.72rem .75rem',
      'main-padding': '1.5rem clamp(1.25rem, 4vw, 4rem) 2rem',
      'card-padding': '1.25rem',
      'row-gap': '.55rem',
      'control-min-height': '2.5rem',
    })
    expect(SAGE_DENSITY_TOKENS.compact).toEqual<SageDensityTokens>({
      'nav-item-padding': '.5rem .6rem',
      'main-padding': '1rem clamp(.9rem, 3vw, 2.5rem) 1.25rem',
      'card-padding': '1rem',
      'row-gap': '.4rem',
      'control-min-height': '2rem',
    })
    for (const name of SAGE_DENSITY_TOKEN_NAMES) {
      expect(SAGE_DENSITY_TOKENS.compact[name], name).not.toBe(SAGE_DENSITY_TOKENS.comfortable[name])
    }
  })

  it('renders explicit densities plus an honest comfortable visual fallback for unknown state', () => {
    const css = renderSageDensityTokenCss()
    expect(css).toContain(':root[data-sage-density="comfortable"]')
    expect(css).toContain(':root[data-sage-density="compact"]')
    expect(css).toContain(':root[data-sage-density="unknown"]')
    expect(css).toContain(':root:not([data-sage-density])')
    expect(css).toContain('--sage-density-nav-item-padding:')
    expect(css).toContain('--sage-density-control-min-height:')
    expect(css).not.toContain('data-sage-density-effective')
    expect(css).not.toContain('data-sage-density="system"')
    expect(css).not.toContain('font-size')
    expect(css).not.toContain('color-scheme')
    expect(css).not.toMatch(/--sage-(?:canvas|ink|brand|success|warning|danger):/u)
  })

  it('keeps palette rendering independent from density selectors and declarations', () => {
    const themeCss = renderSageThemeTokenCss()
    expect(themeCss).not.toContain('data-sage-density')
    expect(themeCss).not.toContain('--sage-density-')
  })
})

describe('the Sage Dynamic Type text-scale token owner (ADR-0636 / ADR-0640)', () => {
  it('owns the exact 7-tier semantic font scale monotonically increasing across compact, standard, large and x-large', () => {
    expect(SAGE_TEXT_SCALE_TOKEN_NAMES).toEqual(['xs', 'sm', 'body-sm', 'body', 'section', 'page', 'display'])
    expect(SAGE_TEXT_SCALE_TOKENS.compact).toEqual({
      xs: '10px', sm: '11px', 'body-sm': '12px', body: '12.5px', section: '14.5px', page: '18px', display: '25px',
    })
    expect(SAGE_TEXT_SCALE_TOKENS.standard).toEqual({
      xs: '11px', sm: '12px', 'body-sm': '13px', body: '14px', section: '16px', page: '20px', display: '28px',
    })
    for (const scale of ['compact', 'standard', 'large', 'x-large'] as const) {
      const tokens = SAGE_TEXT_SCALE_TOKENS[scale]
      expect(Object.isFrozen(tokens)).toBe(true)
      const values = SAGE_TEXT_SCALE_TOKEN_NAMES.map((name) => Number.parseFloat(tokens[name]))
      expect(values[0]!, `${scale} readability floor`).toBeGreaterThanOrEqual(10)
      for (let i = 1; i < values.length; i += 1) {
        expect(values[i]!, `${scale} monotonic`).toBeGreaterThan(values[i - 1]!)
      }
    }
    for (const name of SAGE_TEXT_SCALE_TOKEN_NAMES) {
      const cmp = Number.parseFloat(SAGE_TEXT_SCALE_TOKENS.compact[name])
      const std = Number.parseFloat(SAGE_TEXT_SCALE_TOKENS.standard[name])
      const lg = Number.parseFloat(SAGE_TEXT_SCALE_TOKENS.large[name])
      const xl = Number.parseFloat(SAGE_TEXT_SCALE_TOKENS['x-large'][name])
      expect(std, `${name} standard > compact`).toBeGreaterThan(cmp)
      expect(lg, `${name} large > standard`).toBeGreaterThan(std)
      expect(xl, `${name} x-large > large`).toBeGreaterThan(lg)
    }
  })

  it('renders explicit :root[data-sage-text-scale] blocks with honest standard default and compact tier', () => {
    const css = renderSageTextScaleTokenCss()
    expect(css).toContain(':root[data-sage-text-scale="compact"]')
    expect(css).toContain(':root,\n:root[data-sage-text-scale="standard"]')
    expect(css).toContain(':root[data-sage-text-scale="large"]')
    expect(css).toContain(':root[data-sage-text-scale="x-large"]')
    expect(css).toContain('--sage-fs-body: 12.5px;')
    expect(css).toContain('--sage-fs-body: 14px;')
    expect(css).toContain('--sage-fs-body: 16px;')
    expect(css).toContain('--sage-fs-body: 18px;')
  })
})
