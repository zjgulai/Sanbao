import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SAGE_DENSITY_TOKEN_NAMES, SAGE_TEXT_SCALE_TOKEN_NAMES, SAGE_THEME_TOKEN_NAMES } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { SAGE_DESKTOP_STATIC_SURFACE_CSS } from '../../src/product/app/desktop/ui/styles-static-surface.js'

const SHEET_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'src',
  'product',
  'app',
  'desktop',
  'ui',
  'styles-static-surface.ts',
)

const FONT_SCALE = new Set([11, 12, 13, 14, 16, 20, 28])
const RADIUS_SCALE = new Set([6, 10, 14, 999])

const LEVEL_1_SELECTORS = [
  '.workspace-create',
  '.matter-section',
  '.new-matter',
  '.search-hit',
  '.search-session',
  '.search-form textarea',
  '.settings-appearance fieldset',
  '.settings-observed-card',
  '.settings-observed-group ul',
  '.settings-models-credential',
  '.settings-models-list',
  '.settings-notification-matrix',
  '.usage-card',
  '.suggestion-card',
  '.activity-card',
  '.sg-card',
  '.plan-write',
  '.sg-task-row',
  '.home-attention-card',
  '.usage-compact-status',
] as const

describe('SUI-02 static surface stylesheet scale & elevation guards', () => {
  it('stays under 260 lines and uses semantic tokens with zero literal colors or CSS comments', () => {
    const source = readFileSync(SHEET_PATH, 'utf8')
    const lineCount = source.split('\n').length
    expect(lineCount).toBeLessThan(260)

    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toContain('/*')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toMatch(/#[0-9a-f]{3,8}(?![0-9a-z_-])/iu)
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/iu)
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toMatch(/(?:linear|radial)-gradient\(/iu)
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toMatch(/--sage-[a-z-]+\s*:/u)
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toMatch(/var\(--sage-[a-z-]+\s*,/u)

    const declaredTheme = new Set<string>(SAGE_THEME_TOKEN_NAMES)
    const declaredDensity = new Set<string>(SAGE_DENSITY_TOKEN_NAMES)
    const declaredTextScale = new Set<string>(SAGE_TEXT_SCALE_TOKEN_NAMES)
    const usedTheme = [...SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/var\(--sage-(?!density-|fs-)([a-z-]+)\)/gu)].map((m) => m[1]!)
    const usedDensity = [...SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/var\(--sage-density-([a-z-]+)\)/gu)].map((m) => m[1]!)
    const usedTextScale = [...SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/var\(--sage-fs-([a-z-]+)\)/gu)].map((m) => m[1]!)

    expect([...new Set(usedTheme)].filter((name) => !declaredTheme.has(name))).toEqual([])
    expect([...new Set(usedDensity)].filter((name) => !declaredDensity.has(name))).toEqual([])
    expect([...new Set(usedTextScale)].filter((name) => !declaredTextScale.has(name))).toEqual([])
  })

  it('strictly obeys DESIGN.md font, radius, and 4px spacing scales', () => {
    for (const match of SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/font-size:\s*([0-9.]+)px(?=\s*[;}])/gu)) {
      expect(FONT_SCALE.has(Number(match[1])), `font-size ${match[1]}px`).toBe(true)
    }
    for (const match of SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/border-radius:\s*([0-9.]+)px(?=\s*[;}])/gu)) {
      expect(RADIUS_SCALE.has(Number(match[1])), `border-radius ${match[1]}px`).toBe(true)
    }
    for (const match of SAGE_DESKTOP_STATIC_SURFACE_CSS.matchAll(/(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block))?:\s*([^;{}]+)/gu)) {
      const value = match[1]!
      if (value.includes('calc(') || value.includes('min(')) continue
      for (const pxMatch of value.matchAll(/(-?[0-9.]+)px\b/gu)) {
        const px = Number(pxMatch[1])
        expect(px % 4, `non-4px spacing "${value}"`).toBe(0)
      }
    }
  })

  it('zeroes Level 1 box-shadows, normalizes 20px H1s without overriding hero/first-run, and aligns content widths', () => {
    const level1Rule = SAGE_DESKTOP_STATIC_SURFACE_CSS.split('\n').find((line) => line.includes('box-shadow: none'))
    expect(level1Rule).toBeDefined()
    for (const selector of LEVEL_1_SELECTORS) {
      expect(level1Rule).toContain(selector)
    }
    expect(level1Rule).not.toContain('var(--sage-shadow)')

    // Ensure no rule in this sheet uses var(--sage-shadow) on Level 1 selectors or hover states
    for (const line of SAGE_DESKTOP_STATIC_SURFACE_CSS.split('\n')) {
      if (line.includes('var(--sage-shadow)')) {
        expect(line).toContain('.inbox-channels-drawer')
      }
    }

    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('.sage-desktop .sg-page-header h1')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('font-size: var(--sage-fs-page)')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toContain('.home-hero-title')
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).not.toContain('.first-run-panel h1')

    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('min(760px, calc(100% - 48px))')
    for (const selector of ['.experts-page', '.extensions-page', '.collaboration-page', '.notifications-page']) {
      expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain(`[data-content-width="standard"] ${selector}`)
      expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain(`[data-content-width="wide"] ${selector}`)
    }
    expect(SAGE_DESKTOP_STATIC_SURFACE_CSS).toContain('translateY(4px) scale(0.97)')
  })

  it('wires SAGE_DESKTOP_STATIC_SURFACE_CSS into SAGE_DESKTOP_CSS and converges dialog motion + content widths (SUI-06)', () => {
    expect(SAGE_DESKTOP_CSS).toContain(SAGE_DESKTOP_STATIC_SURFACE_CSS)
    expect(SAGE_DESKTOP_CSS).not.toContain('transform: scale(0.8)')
    expect(SAGE_DESKTOP_CSS).toContain('translateY(4px) scale(0.97)')
    expect(SAGE_DESKTOP_CSS).toContain('[data-content-width="standard"] .experts-page')
    expect(SAGE_DESKTOP_CSS).toContain('[data-content-width="wide"] .notifications-page')
  })
})
