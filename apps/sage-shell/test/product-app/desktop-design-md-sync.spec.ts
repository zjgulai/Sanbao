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
 * Wave D8.8 Atelier 3.0 默认商务稳重主题权威色表（ADR-0730，`sage`，圆角 14px）。
 */
const ATELIER_30_BUSINESS_LIGHT: Readonly<Record<string, string>> = Object.freeze({
  canvas: '#f8fafc', sidebar: '#eff3f7', surface: '#ffffff', raised: '#e8eef5', overlay: '#dde6f0',
  bubble: '#eff3f7', highlight: '#0f172a', ink: '#0f172a', muted: '#3e4c5e', faint: '#556270',
  quaternary: '#94a3b8', divider: '#e2e8f0', 'divider-hairline': '#e6ecf2', border: '#e2e8f0',
  'border-tertiary': '#e6ecf2', 'brand-border': '#396397', brand: '#396397', focus: '#396397',
  success: '#1f7a54', warning: '#b46914', danger: '#b53d24', 'success-soft': '#edf6f1',
  'warning-soft': '#fbf4e9', 'danger-soft': '#faeded', action: '#e8eef5', 'action-hover': '#dde6f0',
  'action-pressed': '#cfdbe8', 'action-text': '#0f172a', 'brand-action': '#0f172a',
  'brand-action-hover': '#1e293b', 'tag-text': '#2c507d', disabled: '#ebf0f5', 'disabled-text': '#556270',
  accent: '#396397', primary: '#0f172a', 'primary-text': '#f8fafc', unread: '#396397',
  'unread-text': '#ffffff', attachment: '#e8eef5', link: '#0f172a', 'field-border': '#396397',
  'canvas-tertiary': '#556270', s4: '#ffffff', 's4-border': '#cbd5e1', 'brand-soft': '#e8eff8',
  'skeleton-peak': '#f3f6fa', 'seal-ink': '#ffffff',
  d1: '#396397', 'd1-soft': '#e8eff8', d2: '#2d6a5b', 'd2-soft': '#e9f3f0', d3: '#8a5a28', 'd3-soft': '#f7efe6',
  d4: '#35597a', 'd4-soft': '#ecf1f6', d5: '#7a3e54', 'd5-soft': '#f6ecf0', d6: '#4a5559', 'd6-soft': '#eef1f2',
})

const ATELIER_30_BUSINESS_DARK: Readonly<Record<string, string>> = Object.freeze({
  canvas: '#111822', sidebar: '#0b1017', surface: '#17202e', raised: '#1e293a', overlay: '#253347',
  bubble: '#0b1017', highlight: '#f1f5f9', ink: '#f1f5f9', muted: '#b6c2d2', faint: '#97a6ba',
  quaternary: '#47586e', divider: '#253245', 'divider-hairline': '#1d2738', border: '#253245',
  'border-tertiary': '#1f2a3c', 'brand-border': '#7aa5dc', brand: '#7aa5dc', focus: '#7aa5dc',
  success: '#3fb884', warning: '#e29a3b', danger: '#e86f54', 'success-soft': '#142620',
  'warning-soft': '#272015', 'danger-soft': '#291a1e', action: '#1e293a', 'action-hover': '#253347',
  'action-pressed': '#2d3d54', 'action-text': '#f1f5f9', 'brand-action': '#7aa5dc',
  'brand-action-hover': '#93b7e5', 'tag-text': '#b8d2f2', disabled: '#1e293a', 'disabled-text': '#97a6ba',
  accent: '#7aa5dc', primary: '#f1f5f9', 'primary-text': '#0f172a', unread: '#7aa5dc',
  'unread-text': '#0f172a', attachment: '#1e293a', link: '#f1f5f9', 'field-border': '#7aa5dc',
  'canvas-tertiary': '#97a6ba', s4: '#222f42', 's4-border': '#33445c', 'brand-soft': '#1a283b',
  'skeleton-peak': '#263449', 'seal-ink': '#141210',
  d1: '#7aa5dc', 'd1-soft': '#1a283b', d2: '#66b8a3', 'd2-soft': '#162723', d3: '#d69e5c', 'd3-soft': '#292015',
  d4: '#78a5cc', 'd4-soft': '#17222c', d5: '#c9829b', 'd5-soft': '#281a20', d6: '#95a5ab', 'd6-soft': '#1c2022',
})

/**
 * Wave D1 Atelier 3.0 内置时尚编辑主题权威色表（ADR-0721，`fashion-editorial`，圆角 12px）。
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
  warning: '#b46914',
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
  success: '#3fb884',
  warning: '#e29a3b',
  danger: '#e86f54',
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

describe('ADR-0635 / ADR-0721 / ADR-0730 DESIGN.md sync, Atelier 3.0 dual-theme authority and Wave 1 craft guardrails', () => {
  it('syncs default sage (14px, ADR-0730) with DESIGN.md and documents both sage and fashion-editorial (12px, ADR-0721) in DESIGN-3.0-ATELIER.md', () => {
    const designMd = readFileSync(FROZEN_DESIGN_27_MD_PATH, 'utf8')
    const designColors = parseFrontmatterColors(designMd)
    expect(Object.keys(designColors).length).toBeGreaterThanOrEqual(30)
    expect(designMd).toMatch(/^\s{2}card:\s*14px$/mu)

    const sageLight = resolveSageStyleTokens('sage', 'light')
    const sageDark = resolveSageStyleTokens('sage', 'dark')
    expect(sageLight.radius).toBe('14px')
    expect(sageDark.radius).toBe('14px')

    const fmPairs: ReadonlyArray<[string, string]> = [
      ['canvas', sageLight.canvas], ['sidebar', sageLight.sidebar], ['surface', sageLight.surface],
      ['raised', sageLight.raised], ['overlay', sageLight.overlay], ['ink', sageLight.ink],
      ['muted', sageLight.muted], ['faint', sageLight.faint], ['quaternary', sageLight.quaternary],
      ['primary', sageLight.primary], ['on-primary', sageLight['primary-text']], ['brand', sageLight.brand],
      ['unread', sageLight.unread], ['on-brand', sageLight['unread-text']], ['border', sageLight.border],
      ['border-tertiary', sageLight['border-tertiary']], ['divider-hairline', sageLight['divider-hairline']],
      ['success', sageLight.success], ['warning', sageLight.warning], ['danger', sageLight.danger],
      ['success-soft', sageLight['success-soft']], ['warning-soft', sageLight['warning-soft']], ['danger-soft', sageLight['danger-soft']],
      ['disabled', sageLight.disabled], ['disabled-text', sageLight['disabled-text']],
      ['action-pressed', sageLight['action-pressed']], ['tag-text', sageLight['tag-text']],
      ['dark-canvas', sageDark.canvas], ['dark-sidebar', sageDark.sidebar], ['dark-surface', sageDark.surface],
      ['dark-raised', sageDark.raised], ['dark-overlay', sageDark.overlay], ['dark-ink', sageDark.ink],
      ['dark-muted', sageDark.muted], ['dark-faint', sageDark.faint], ['dark-quaternary', sageDark.quaternary],
      ['dark-primary', sageDark.primary], ['dark-on-primary', sageDark['primary-text']], ['dark-brand', sageDark.brand],
      ['dark-unread', sageDark.unread], ['dark-on-brand', sageDark['unread-text']], ['dark-border', sageDark.border],
      ['dark-border-tertiary', sageDark['border-tertiary']], ['dark-divider-hairline', sageDark['divider-hairline']],
      ['dark-success', sageDark.success], ['dark-warning', sageDark.warning], ['dark-danger', sageDark.danger],
      ['dark-success-soft', sageDark['success-soft']], ['dark-warning-soft', sageDark['warning-soft']], ['dark-danger-soft', sageDark['danger-soft']],
      ['dark-disabled', sageDark.disabled], ['dark-disabled-text', sageDark['disabled-text']],
      ['dark-action-pressed', sageDark['action-pressed']], ['dark-tag-text', sageDark['tag-text']],
    ]
    for (const [key, expected] of fmPairs) {
      expect(designColors[key], `DESIGN.md colors.${key}`).toBe(expected)
    }

    const atelierDoc = readFileSync(ATELIER_30_MD_PATH, 'utf8')
    expect(atelierDoc).toContain('3.0.0-atelier-d1')
    expect(atelierDoc).toContain('ADR-0721')
    expect(atelierDoc).toContain('ADR-0730')

    for (const hex of [
      sageLight.sidebar, sageLight.canvas, sageLight.surface, sageLight.raised, sageLight['s4-border'],
      sageLight['divider-hairline'], sageLight.primary, sageLight['brand-action-hover'], sageLight.brand,
      sageLight['brand-soft'], sageLight['tag-text'], sageLight.overlay, sageLight['action-pressed'],
      sageLight.disabled, sageLight['disabled-text'],
      sageDark.sidebar, sageDark.canvas, sageDark.surface, sageDark.raised, sageDark.s4,
      sageDark['s4-border'], sageDark['divider-hairline'], sageDark.border, sageDark.primary,
      sageDark.brand, sageDark['disabled-text'],
    ]) {
      expect(atelierDoc.toUpperCase(), `DESIGN-3.0-ATELIER.md must document sage ${hex}`).toContain(hex.toUpperCase())
    }

    const editorialLight = resolveSageStyleTokens('fashion-editorial', 'light')
    const editorialDark = resolveSageStyleTokens('fashion-editorial', 'dark')
    expect(editorialLight.radius).toBe('12px')
    expect(editorialDark.radius).toBe('12px')

    for (const hex of [
      editorialLight.sidebar, editorialLight.canvas, editorialLight.surface, editorialLight.raised, editorialLight['s4-border'],
      editorialLight['divider-hairline'], editorialLight.primary, editorialLight.brand, editorialLight['brand-soft'],
      editorialLight.overlay, editorialLight['action-pressed'], editorialLight.disabled, editorialLight['disabled-text'],
      editorialDark.sidebar, editorialDark.canvas, editorialDark.surface, editorialDark.raised, editorialDark.s4,
      editorialDark['divider-hairline'], editorialDark.primary, editorialDark.brand, editorialDark.disabled, editorialDark['disabled-text'],
    ]) {
      expect(atelierDoc.toUpperCase(), `DESIGN-3.0-ATELIER.md must document fashion-editorial ${hex}`).toContain(hex.toUpperCase())
    }
  })

  it('traces every sage (59+59, ADR-0730) and fashion-editorial (59+59, ADR-0721) color role 1:1 to its authority', () => {
    const cases = [
      ['sage', 'light', ATELIER_30_BUSINESS_LIGHT, 'ADR-0730'],
      ['sage', 'dark', ATELIER_30_BUSINESS_DARK, 'ADR-0730'],
      ['fashion-editorial', 'light', ATELIER_30_LIGHT, 'ADR-0721'],
      ['fashion-editorial', 'dark', ATELIER_30_DARK, 'ADR-0721'],
    ] as const

    for (const [style, mode, authority, adr] of cases) {
      const tokens = resolveSageStyleTokens(style, mode) as Readonly<Record<string, string>>
      const roles = Object.keys(tokens).filter((role) => !NON_COLOR_ROLES.has(role))
      expect(roles).toHaveLength(59)
      expect(Object.keys(authority)).toHaveLength(59)
      for (const role of roles) {
        expect(tokens[role], `${style}.${mode}.${role} 必须等于 Atelier 3.0 ${adr} 权威值`).toBe(authority[role])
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
