import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { SAGE_DESKTOP_CRAFT_CSS } from '../../src/product/app/desktop/ui/styles-craft.js'

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_ROOT = join(SHELL_ROOT, '..', '..')
const FROZEN_DESIGN_27_MD_PATH = join(SHELL_ROOT, 'DESIGN.md')
const ATELIER_30_MD_PATH = join(REPO_ROOT, 'docs', 'design', 'DESIGN-3.0-ATELIER.md')
const CRAFT_PATH = join(SHELL_ROOT, 'src', 'product', 'app', 'desktop', 'ui', 'styles-craft.ts')

function parseFrontmatterColors(md: string): Record<string, string> {
  const fmMatch = md.match(/^---\n([\s\S]*?)\n---/u)
  if (fmMatch === null) throw new Error('DESIGN.md missing YAML frontmatter')
  const colorsBlock = fmMatch[1]!.match(/^colors:\n((?:  [^\n]+\n)+)/mu)
  if (colorsBlock === null) throw new Error('DESIGN.md missing colors map')
  const out: Record<string, string> = {}
  for (const line of colorsBlock[1]!.trimEnd().split('\n')) {
    const m = line.match(/^\s{2}([a-z0-9-]+):\s*"(#[0-9a-fA-F]{6})"/u)
    if (m !== null) out[m[1]!] = m[2]!.toLowerCase()
  }
  return out
}

/** 非颜色 token：不参与颜色同步断言。 */
const NON_COLOR_ROLES: ReadonlySet<string> = new Set(['radius', 'shadow', 'shadow-card', 'scrim', 'scrim-drawer', 'spacing', 'motion'])

/**
 * Wave D1 Atelier 3.0 权威色表（ADR-0721，docs/design/DESIGN-3.0-ATELIER.md）。
 *
 * `apps/sage-shell/DESIGN.md` 在 Wave D9 前保持 0 字节冻结作为 Stitch 2.7 历史基线；
 * 默认主题 `fashion-editorial` 的全量 59 个颜色角色（含 S0..S4、实体禁用态与 6 矿物印章域）
 * 逐一钉死在以下 Atelier 3.0 权威表，任何偏移当场判红。
 */
const ATELIER_30_LIGHT: Readonly<Record<string, string>> = Object.freeze({
  canvas: '#fcfbf8',
  sidebar: '#f3f0ea',
  surface: '#ffffff',
  raised: '#efece5',
  overlay: '#ebe6dc',
  bubble: '#f3f0ea',
  highlight: '#1c1917',
  ink: '#1c1917',
  muted: '#57524b',
  faint: '#6b655d',
  quaternary: '#756e65',
  divider: '#e2dcd2',
  'divider-hairline': '#efeae1',
  border: '#eae4da',
  'border-tertiary': '#e2dcd2',
  'brand-border': '#b85a3a',
  brand: '#b85a3a',
  focus: '#b85a3a',
  success: '#1f7a54',
  warning: '#8a5214',
  danger: '#b53d24',
  'success-soft': '#eaf4ee',
  'warning-soft': '#fbf2e3',
  'danger-soft': '#f9ecea',
  action: '#efece5',
  'action-hover': '#ebe6dc',
  'action-pressed': '#e2dbd0',
  'action-text': '#1c1917',
  'brand-action': '#1c1917',
  'brand-action-hover': '#332f2a',
  'tag-text': '#9e472a',
  disabled: '#f1ede5',
  'disabled-text': '#6b655d',
  accent: '#b85a3a',
  primary: '#1c1917',
  'primary-text': '#fcfbf8',
  unread: '#b85a3a',
  'unread-text': '#ffffff',
  attachment: '#efece5',
  link: '#1c1917',
  'field-border': '#b85a3a',
  'canvas-tertiary': '#6b655d',
  s4: '#ffffff',
  's4-border': '#e2dcd2',
  'brand-soft': '#f7ebe5',
  'skeleton-peak': '#f8f6f1',
  'seal-ink': '#ffffff',
  d1: '#b85a3a',
  'd1-soft': '#f7ebe5',
  d2: '#2d6a5b',
  'd2-soft': '#e9f3f0',
  d3: '#8a5a28',
  'd3-soft': '#f7efe6',
  d4: '#35597a',
  'd4-soft': '#ecf1f6',
  d5: '#7a3e54',
  'd5-soft': '#f6ecf0',
  d6: '#4a5559',
  'd6-soft': '#eef1f2',
})

const ATELIER_30_DARK: Readonly<Record<string, string>> = Object.freeze({
  canvas: '#12110f',
  sidebar: '#0b0a09',
  surface: '#181613',
  raised: '#1f1c18',
  overlay: '#27231e',
  bubble: '#0b0a09',
  highlight: '#f2ede6',
  ink: '#f2ede6',
  muted: '#b8b1a6',
  faint: '#9c9589',
  quaternary: '#8e867b',
  divider: '#28241f',
  'divider-hairline': '#221f1b',
  border: '#28241f',
  'border-tertiary': '#24201b',
  'brand-border': '#e07a57',
  brand: '#e07a57',
  focus: '#e07a57',
  success: '#66c298',
  warning: '#e5a95c',
  danger: '#f08a7e',
  'success-soft': '#16261e',
  'warning-soft': '#292014',
  'danger-soft': '#2b1817',
  action: '#f2ede6',
  'action-hover': '#e4dfd6',
  'action-pressed': '#d4cdc2',
  'action-text': '#141210',
  'brand-action': '#e07a57',
  'brand-action-hover': '#e4dfd6',
  'tag-text': '#e88b6a',
  disabled: '#201d19',
  'disabled-text': '#8e867b',
  accent: '#e07a57',
  primary: '#f2ede6',
  'primary-text': '#141210',
  unread: '#e07a57',
  'unread-text': '#141210',
  attachment: '#1f1c18',
  link: '#f2ede6',
  'field-border': '#e07a57',
  'canvas-tertiary': '#9c9589',
  s4: '#23201b',
  's4-border': '#302b24',
  'brand-soft': '#2d1e18',
  'skeleton-peak': '#26221d',
  'seal-ink': '#141210',
  d1: '#e07a57',
  'd1-soft': '#2d1e18',
  d2: '#66b8a3',
  'd2-soft': '#162723',
  d3: '#d69e5c',
  'd3-soft': '#292015',
  d4: '#78a5cc',
  'd4-soft': '#17222c',
  d5: '#c9829b',
  'd5-soft': '#281a20',
  d6: '#95a5ab',
  'd6-soft': '#1c2022',
})

describe('ADR-0635 / ADR-0721 DESIGN.md freeze, Atelier 3.0 single-source sync and Wave 1 craft guardrails', () => {
  it('keeps frozen 2.7 DESIGN.md intact while syncing resolved fashion-editorial tokens with docs/design/DESIGN-3.0-ATELIER.md', () => {
    const frozen27 = readFileSync(FROZEN_DESIGN_27_MD_PATH, 'utf8')
    const frozenColors = parseFrontmatterColors(frozen27)
    expect(Object.keys(frozenColors).length).toBeGreaterThanOrEqual(30)

    const atelierDoc = readFileSync(ATELIER_30_MD_PATH, 'utf8')
    expect(atelierDoc).toContain('3.0.0-atelier-d1')
    expect(atelierDoc).toContain('ADR-0721')

    const light = resolveSageStyleTokens('fashion-editorial', 'light')
    const dark = resolveSageStyleTokens('fashion-editorial', 'dark')
    expect(light.radius).toBe('12px')
    expect(dark.radius).toBe('12px')

    for (const hex of [
      light.sidebar, light.canvas, light.surface, light.raised, light['s4-border'],
      light['divider-hairline'], light.primary, light.brand, light['brand-soft'],
      light.overlay, light['action-pressed'], light.disabled, light['disabled-text'],
      dark.sidebar, dark.canvas, dark.surface, dark.raised, dark.s4,
      dark['divider-hairline'], dark.primary, dark.brand, dark.disabled, dark['disabled-text'],
    ]) {
      expect(atelierDoc.toUpperCase(), `DESIGN-3.0-ATELIER.md must document ${hex}`).toContain(hex.toUpperCase())
    }
  })

  it('traces every fashion-editorial color role (59 light + 59 dark) 1:1 to the Atelier 3.0 ADR-0721 authority', () => {
    const light = resolveSageStyleTokens('fashion-editorial', 'light') as Readonly<Record<string, string>>
    const dark = resolveSageStyleTokens('fashion-editorial', 'dark') as Readonly<Record<string, string>>

    for (const [mode, tokens, authority] of [
      ['light', light, ATELIER_30_LIGHT],
      ['dark', dark, ATELIER_30_DARK],
    ] as const) {
      const roles = Object.keys(tokens).filter((role) => !NON_COLOR_ROLES.has(role))
      expect(roles).toHaveLength(59)
      expect(Object.keys(authority)).toHaveLength(59)
      for (const role of roles) {
        expect(tokens[role], `${mode}.${role} 必须等于 Atelier 3.0 ADR-0721 权威值`).toBe(authority[role])
      }
    }
  })

  it('enforces perceptual oklab mixing (zero in-oklch neutral bug, zero legacy in-srgb mixes) and Wave 1 a11y/craft floors', () => {
    const craftLines = readFileSync(CRAFT_PATH, 'utf8').split('\n').length
    expect(craftLines).toBeLessThan(220)
    expect(SAGE_DESKTOP_CRAFT_CSS).not.toContain('/*')
    expect(SAGE_DESKTOP_CSS).toContain(SAGE_DESKTOP_CRAFT_CSS)
    expect(SAGE_DESKTOP_CSS).not.toContain('color-mix(in oklch')
    expect(SAGE_DESKTOP_CSS).not.toContain('color-mix(in srgb')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('@media (prefers-contrast: more)')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('@media (forced-colors: active)')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('@media (prefers-reduced-transparency: reduce)')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('font-kerning: normal')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('font-optical-sizing: auto')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('overscroll-behavior: none')
    expect(SAGE_DESKTOP_CRAFT_CSS).toContain('.sage-desktop .conversation { scroll-behavior: auto')
  })
})
