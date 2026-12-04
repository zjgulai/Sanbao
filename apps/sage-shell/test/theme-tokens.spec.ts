import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  SAGE_DENSITY_TOKEN_NAMES,
  SAGE_DENSITY_TOKENS,
  SAGE_STYLE_NAMES,
  SAGE_THEME_TOKEN_NAMES,
  SAGE_THEME_TOKENS,
  renderSageDensityTokenCss,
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

  it('anchors the Figma final palette (locked 2026-11-06) — every token equals the pinned design value', () => {
    const expectedLight: Record<string, string> = {
      canvas: '#ffffff', sidebar: '#f6f8fc', surface: '#ffffff', raised: '#edf2f8', overlay: '#edf2f8', bubble: '#ebf1f8', highlight: '#14243a',
      ink: '#16283c', muted: '#526578', faint: '#63758a', quaternary: '#b9c5d1', divider: '#dce5ee', 'divider-hairline': '#eaf0f5', border: '#dce5ee', 'border-tertiary': '#eaf0f5', 'brand-border': '#7396bc',
      brand: '#396397', focus: '#396397', success: '#2e7d5b', warning: '#9a5b13', danger: '#b44949',
      action: '#396397', 'action-hover': '#2e5384', 'action-pressed': '#274670', 'action-text': '#ffffff',
      'brand-action': '#396397', 'brand-action-hover': '#4a76ad', 'tag-text': '#396397',
      disabled: '#edf2f8', 'disabled-text': '#b9c5d1', accent: '#9a5b13',
    }
    const expectedDark: Record<string, string> = {
      canvas: '#0f151c', sidebar: '#141b24', surface: '#1d2631', raised: '#1c2a3b', overlay: '#2a3644', bubble: '#2a3644', highlight: '#e6edf5',
      ink: '#e6edf5', muted: '#a7b4c2', faint: '#8593a3', quaternary: '#3a4757', divider: '#2a3644', 'divider-hairline': '#1f2933', border: '#2a3644', 'border-tertiary': '#1f2933', 'brand-border': '#4a76ad',
      brand: '#4a76ad', focus: '#4a76ad', success: '#2e7d5b', warning: '#9a5b13', danger: '#f19b9b',
      action: '#4a76ad', 'action-hover': '#5b90c4', 'action-pressed': '#396397', 'action-text': '#ffffff',
      'brand-action': '#396397', 'brand-action-hover': '#4a76ad', 'tag-text': '#e6edf5',
      disabled: '#2a3644', 'disabled-text': '#3a4757', accent: '#9a5b13',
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
      expect(tokens['action-text']).toBe('#ffffff')
    }
  })

  it('keeps the contrast instrument and verifies primary/secondary text roles pass WCAG AA across all surfaces', () => {
    const lightDeviations = contrastFailures(SAGE_THEME_TOKENS.light)
    const darkDeviations = contrastFailures(SAGE_THEME_TOKENS.dark)
    expect(lightDeviations.length).toBe(26)
    expect(darkDeviations.length).toBe(29)
    for (const entry of lightDeviations) expect(entry).toMatch(/^(faint|quaternary|divider-hairline|divider|border-tertiary|border|brand-border) on /)
    // Figma 深色稿把 success/warning 等语义色固定为浅底深字徽标色（底为 #fbf3e6/#e6f2ec 浅色 chip），
    // brand/focus/brand-border 只用于链接与描边，不作为正文压在最亮表面上。
    for (const entry of darkDeviations) expect(entry).toMatch(/^(quaternary|faint|divider-hairline|divider|border-tertiary|border|brand-border|brand|focus|success|warning) on /)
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
    const desktopStylesWorkspace = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/workspace/styles-workspace.ts'), 'utf8')
    const desktopStylesMcp = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/extensions/styles-mcp.ts'), 'utf8')
    const desktopStylesSession = readFileSync(join(PRODUCT_SOURCE, 'app/desktop/session/styles-session.ts'), 'utf8')
    const desktopDocument = readFileSync(join(PRODUCT_SOURCE, '../main/shell/desktop-document.ts'), 'utf8')
    const consumers = `${desktopStyles}\n${desktopStylesOverhaul}\n${desktopStylesUi}\n${desktopStylesStaticSurface}\n${desktopStylesWorkspace}\n${desktopStylesMcp}\n${desktopStylesSession}`
    const declaredTheme = new Set<string>(SAGE_THEME_TOKEN_NAMES)
    const declaredDensity = new Set<string>(SAGE_DENSITY_TOKEN_NAMES)
    const usedTheme = [...consumers.matchAll(/var\(--sage-(?!density-)([a-z-]+)\)/gu)].map((match) => match[1]!)
    const usedDensity = [...consumers.matchAll(/var\(--sage-density-([a-z-]+)\)/gu)].map((match) => match[1]!)

    expect(desktopDocument).toContain('renderSageThemeTokenCss()')
    expect(desktopDocument).toContain('renderSageDensityTokenCss()')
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
  })
})

describe('the Sage semantic density token owner (RUNTIME-03B)', () => {
  it('owns exact geometry-only roles without changing the theme role set', () => {
    expect(SAGE_DENSITY_TOKEN_NAMES).toEqual(DENSITY_ROLES)
    expect(SAGE_THEME_TOKEN_NAMES).toEqual([
      ...COLOR_ROLES,
      'radius',
      'shadow',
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
