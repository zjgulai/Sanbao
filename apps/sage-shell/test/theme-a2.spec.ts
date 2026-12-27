import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { resolveSageStyleTokens, renderSageStyleTokenCss, type SageStyleName } from '../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../src/product/app/desktop/styles.js'

const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/theme-a2-paints.json', import.meta.url)), 'utf8')) as {
  themes: { style: SageStyleName; mode: 'light' | 'dark'; tokens: Record<string, { value: string }> }[]
}
const roles: Record<string, string> = {
  canvas: 'canvas', sidebar: 'sidebar', ink: 'ink', muted: 'muted', tertiary: 'canvas-tertiary',
  success: 'success', warning: 'warning', action: 'primary', actionText: 'primary-text',
  accent: 'unread', accentText: 'unread-text', raised: 'attachment', link: 'link', focusBorder: 'field-border',
}

function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => hex.slice(1).match(/../g)!.map(value => Number.parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0)
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

describe('GUI-03-A2 approved paint scope', () => {
  it('enforces hue-matched dark surfaces (ADR-0632)', () => {
    // ADR-0632: non-standard dark styles must not fall back to cold slate blue surfaces.
    expect(resolveSageStyleTokens('fashion-editorial', 'dark').surface).not.toBe('#1d2631')
    expect(resolveSageStyleTokens('fashion-editorial', 'light').surface).not.toBe(
      resolveSageStyleTokens('fashion-editorial', 'light').canvas,
    )
    const lum = (hex: string): number => hex.slice(1).match(/../g)!.map(v => Number.parseInt(v, 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)
    for (const style of ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark'] as const) {
      const dark = resolveSageStyleTokens(style, 'dark')
      expect(lum(dark['divider-hairline']), `${style}/dark hairline < border`).toBeLessThan(lum(dark.border))
      expect(lum(dark.border), `${style}/dark border < s4-border`).toBeLessThan(lum(dark['s4-border']))
      expect(dark.scrim, `${style}/dark scrim`).toBe('rgba(11, 10, 9, 0.48)')
    }
  })

  it('keeps legacy DARK_MODE_STYLE compliant with WCAG AA text (>= 4.5:1) and 1.4.11 UI border (>= 3.0:1) contrast (ADR-0641)', () => {
    const surfaces = ['canvas', 'sidebar', 'surface', 'raised', 'overlay'] as const
    for (const mode of ['light', 'dark'] as const) {
      const t = resolveSageStyleTokens('dark', mode)
      for (const surface of surfaces) {
        for (const textRole of ['ink', 'muted', 'faint', 'canvas-tertiary', 'link', 'success', 'warning', 'danger', 'brand'] as const) {
          expect(contrast(t[textRole], t[surface]), `dark/${mode} ${textRole} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
        for (const uiRole of ['border', 'brand-border', 'focus', 'field-border'] as const) {
          expect(contrast(t[uiRole], t[surface]), `dark/${mode} ${uiRole} on ${surface}`).toBeGreaterThanOrEqual(3.0)
        }
      }
      for (const state of ['action', 'action-hover', 'action-pressed'] as const) {
        expect(contrast(t['action-text'], t[state]), `dark/${mode} action-text on ${state}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(t['primary-text'], t.primary), `dark/${mode} primary-text on primary`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['unread-text'], t.unread), `dark/${mode} unread-text on unread`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps approved text and action-state pairs readable (>= 4.5:1) across all named styles', () => {
    for (const { style, mode } of fixture.themes) {
      const t = resolveSageStyleTokens(style, mode)
      for (const [text, background] of [
        [t['primary-text'], t.primary], [t['unread-text'], t.unread],
        [t['canvas-tertiary'], t.canvas], [t.link, t.canvas],
      ]) expect(contrast(text!, background!), `${style}/${mode} ${text}/${background}`).toBeGreaterThanOrEqual(4.5)
      for (const role of ['ink', 'muted'] as const) {
        for (const surface of ['canvas', 'sidebar', 'surface', 'raised', 'overlay', 'attachment'] as const) {
          expect(contrast(t[role], t[surface]), `${style}/${mode}/${role}/${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
      if (style !== 'sage') {
        for (const state of ['action', 'action-hover', 'action-pressed'] as const) {
          expect(contrast(t['action-text'], t[state]), `${style}/${mode} action-text/${state}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
  it.each(fixture.themes)('maps $style/$mode from the independently pinned source', ({ style, mode, tokens }) => {
    const actual = resolveSageStyleTokens(style, mode) as Readonly<Record<string, string>>
    for (const [source, target] of Object.entries(roles)) {
      expect(actual[target], `${style}/${mode}/${source} -> ${target}`).toBe(tokens[source]!.value)
    }
  })

  it('uses scoped paint consumers without replacing unrelated action or surface roles', () => {
    expect(SAGE_DESKTOP_CSS).toContain('background: var(--sage-primary); color: var(--sage-primary-text)')
    expect(SAGE_DESKTOP_CSS).toContain('.composer-mode-chip[data-attachment-stage] { background: var(--sage-attachment); }')
    expect(SAGE_DESKTOP_CSS).toContain(':is(.sg-page-header-zone0, .session-header-zone0) .sidebar-badge { background: var(--sage-unread); color: var(--sage-unread-text); }')
    expect(SAGE_DESKTOP_CSS).toContain('.md-link { color: var(--sage-link);')
    expect(SAGE_DESKTOP_CSS).toContain('border-color: var(--sage-field-border)')
    expect(SAGE_DESKTOP_CSS).toContain('.sidebar-row.active { background: var(--sage-overlay)')
    expect(SAGE_DESKTOP_CSS).toContain('.user-message > span { min-width: 0; max-width: 85%; padding: 16px 20px; background: var(--sage-action); color: var(--sage-action-text)')
    expect(SAGE_DESKTOP_CSS).toContain('background: var(--sage-action-hover); color: var(--sage-action-text)')
  })

  it('preserves complete high-contrast search interaction pairs', () => {
    expect(SAGE_DESKTOP_CSS).toContain('.search-form button:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }')
    expect(SAGE_DESKTOP_CSS).toContain('.search-form button:active:not(:hover):not(:disabled) { background: var(--sage-action); color: var(--sage-action-text); }')
    expect(SAGE_DESKTOP_CSS).toContain('.search-form button:disabled { background: var(--sage-action); color: var(--sage-action-text); }')
  })

  it('applies canvas tertiary paint at the final home selector', () => {
    expect(SAGE_DESKTOP_CSS).toContain('.welcome-content.sg-home .welcome-heading .sg-task-kicker { font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-canvas-tertiary); }')
  })

  it('emits effective and unknown-system overrides from the same resolver', () => {
    const css = renderSageStyleTokenCss()
    for (const { style, mode } of fixture.themes) {
      const selector = `html[data-sage-theme-effective="${mode}"][data-sage-style="${style}"]`
      const start = css.indexOf(selector)
      expect(start, selector).toBeGreaterThanOrEqual(0)
      const block = css.slice(start, css.indexOf('}', start))
      for (const [name, value] of Object.entries(resolveSageStyleTokens(style, mode))) {
        expect(block).toContain(`--sage-${name}: ${value};`)
      }
    }
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(css).toContain('[data-sage-theme-effective="unknown"]')
    expect(css).toContain(':not([data-sage-theme-effective])')
  })
})
