import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SAGE_DENSITY_TOKEN_NAMES, SAGE_THEME_TOKEN_NAMES } from '../../src/product/theme-tokens.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { SAGE_DESKTOP_WORKSPACE_CSS } from '../../src/product/app/desktop/workspace/styles-workspace.js'

const SHEET_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'src',
  'product',
  'app',
  'desktop',
  'workspace',
  'styles-workspace.ts',
)

const FONT_SCALE = new Set([11, 12, 13, 14, 16, 20, 28])
const RADIUS_SCALE = new Set([6, 10, 14, 999])

describe('WSX-01 styles-workspace & DESKTOP_COPY.workspace', () => {
  it('stays under 240 lines and uses semantic tokens only without CSS comments or literal colors', () => {
    const source = readFileSync(SHEET_PATH, 'utf8')
    expect(source.split('\n').length).toBeLessThan(240)

    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toContain('/*')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toMatch(/#[0-9a-f]{3,8}(?![0-9a-z_-])/iu)
    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/iu)
    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toMatch(/(?:linear|radial)-gradient\(/iu)
    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toMatch(/--sage-[a-z-]+\s*:/u)
    expect(SAGE_DESKTOP_WORKSPACE_CSS).not.toMatch(/var\(--sage-[a-z-]+\s*,/u)

    const declaredTheme = new Set<string>(SAGE_THEME_TOKEN_NAMES)
    const declaredDensity = new Set<string>(SAGE_DENSITY_TOKEN_NAMES)
    const usedTheme = [...SAGE_DESKTOP_WORKSPACE_CSS.matchAll(/var\(--sage-(?!density-)([a-z-]+)\)/gu)].map((m) => m[1]!)
    const usedDensity = [...SAGE_DESKTOP_WORKSPACE_CSS.matchAll(/var\(--sage-density-([a-z-]+)\)/gu)].map((m) => m[1]!)

    expect([...new Set(usedTheme)].filter((name) => !declaredTheme.has(name))).toEqual([])
    expect([...new Set(usedDensity)].filter((name) => !declaredDensity.has(name))).toEqual([])
  })

  it('obeys DESIGN.md font, radius, 4px spacing, zero-shadow card, and narrow-window breakpoints', () => {
    for (const match of SAGE_DESKTOP_WORKSPACE_CSS.matchAll(/font-size:\s*([0-9.]+)px(?=\s*[;}])/gu)) {
      expect(FONT_SCALE.has(Number(match[1])), `font-size ${match[1]}px`).toBe(true)
    }
    for (const match of SAGE_DESKTOP_WORKSPACE_CSS.matchAll(/border-radius:\s*([0-9.]+)px(?=\s*[;}])/gu)) {
      expect(RADIUS_SCALE.has(Number(match[1])), `border-radius ${match[1]}px`).toBe(true)
    }
    for (const match of SAGE_DESKTOP_WORKSPACE_CSS.matchAll(/(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block))?:\s*([^;{}]+)/gu)) {
      const value = match[1]!
      if (value.includes('calc(') || value.includes('min(')) continue
      for (const pxMatch of value.matchAll(/(-?[0-9.]+)px\b/gu)) {
        expect(Number(pxMatch[1]) % 4, `non-4px spacing "${value}"`).toBe(0)
      }
    }

    const cardLine = SAGE_DESKTOP_WORKSPACE_CSS.split('\n').find((line) => line.startsWith('.sage-desktop .ws-card {'))
    expect(cardLine).toBeDefined()
    expect(cardLine).toContain('box-shadow: none')
    expect(cardLine).not.toContain('var(--sage-shadow)')

    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('.sage-desktop .ws-grid')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('@media (max-width: 800px)')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('@media (max-width: 840px)')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('.sage-desktop .ws-appearance-desc')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('max-width: none')
  })

  it('provides complete seller-native DESKTOP_COPY.workspace copy entries', () => {
    const ws = DESKTOP_COPY.workspace
    expect(ws.title).toBe('工作区')
    expect(ws.subtitle.length).toBeGreaterThan(8)
    expect(ws.adoptButton).toBe('接入工作区')
    expect(ws.adoptPickVerified.length).toBeGreaterThan(5)
    expect(ws.removePreserveDiskNotice).toContain('磁盘')
    expect(ws.rulesAutoInjectNotice).toContain('自动')
    expect(ws.rulesHistoryLimitNotice).toContain('50')
    expect(ws.filesReadOnlyNotice).toContain('只读')
    expect(ws.copyPathDone.length).toBeGreaterThan(2)
  })
})
