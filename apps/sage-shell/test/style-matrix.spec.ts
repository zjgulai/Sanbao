/** ADR-0440 / B7-3: the named style matrix (Figma frames 84-98).
 *
 *  The whole risk of this feature is that a style quietly becomes a second palette, or that
 *  choosing one silently changes a role nobody重新 sampled. These specs pin the three properties
 *  that make the overlay model safe: the standard style is inert, an overlay only touches the
 *  roles it names, and every shipped value still comes from the frame PNGs.
 */
import { describe, expect, it } from 'vitest'
import {
  SAGE_STYLE_LABELS,
  SAGE_STYLE_NAMES,
  SAGE_STYLE_OVERLAYS,
  SAGE_THEME_TOKEN_NAMES,
  SAGE_THEME_TOKENS,
  renderSageStyleTokenCss,
  resolveSageStyleTokens,
} from '../src/product/theme-tokens.js'

import { SAGE_APPROVED_PAINTS, SAGE_APPROVED_PAINT_ROLES } from '../src/product/theme-paints.js'
const NON_STANDARD = SAGE_STYLE_NAMES.filter((name) => name !== 'sage')

describe('the Sage style matrix', () => {
  it('ships exactly the five frame styles plus the standard kit, each with its frame label', () => {
    expect([...SAGE_STYLE_NAMES]).toEqual([
      'sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark',
    ])
    // Labels come from the frame notes verbatim so the selector and the design cannot drift.
    expect(SAGE_STYLE_LABELS['sharp-electric']).toBe('新锐 · 电光')
    expect(SAGE_STYLE_LABELS['fashion-editorial']).toBe('时尚 · 编辑')
    expect(SAGE_STYLE_LABELS['comfortable-legible']).toBe('舒适 · 易读')
    expect(SAGE_STYLE_LABELS['minimal-focus']).toBe('极简 · 专注')
    expect(SAGE_STYLE_LABELS.dark).toBe('深色模式')
  })

  it('preserves the standard compatibility palette except explicitly approved A2 paints', () => {
    expect(Object.keys(SAGE_STYLE_OVERLAYS.sage)).toHaveLength(0)
    for (const base of ['light', 'dark'] as const) {
      expect(resolveSageStyleTokens('sage', base)).toEqual({ ...SAGE_THEME_TOKENS[base], ...SAGE_APPROVED_PAINTS.sage[base] })
    }
  })

  it('lets every non-standard style restate only real roles, never a role it invents', () => {
    const known = new Set<string>(SAGE_THEME_TOKEN_NAMES)
    for (const style of NON_STANDARD) {
      const overlay = SAGE_STYLE_OVERLAYS[style]
      // A misspelled role would otherwise be silently dropped by the spread and look "applied".
      for (const role of Object.keys(overlay)) {
        expect(known.has(role), `${style}.${role} is not a theme role`).toBe(true)
      }
      // Each style must actually look different from the kit, or it is a label with no pixels.
      expect(Object.keys(overlay).length, `${style} restates nothing`).toBeGreaterThan(6)
    }
  })

  it('GUI-03-A1: resolves the final dark CSS declarations rather than the light overlay', () => {
    const css = renderSageStyleTokenCss()
    for (const style of NON_STANDARD.filter(name => name !== 'dark')) {
      const selector = `html[data-sage-theme-effective="dark"][data-sage-style="${style}"]`
      const start = css.indexOf(selector)
      expect(start).toBeGreaterThanOrEqual(0)
      const block = css.slice(start, css.indexOf('}', start))
      const resolved = resolveSageStyleTokens(style, 'dark')
      for (const [, role, value] of block.matchAll(/--sage-([a-z0-9-]+):\s*([^;]+);/g)) {
        expect(resolved[role as keyof typeof resolved], `${style}.dark.${role}`).toBe(value)
      }
    }
  })

  it('resolves an overlay onto the base palette without dropping untouched roles', () => {
    for (const style of NON_STANDARD) {
      for (const base of ['light', 'dark'] as const) {
        const resolved = resolveSageStyleTokens(style, base)
        // Every role stays present: a partial overlay must never produce an undefined CSS var.
        expect(Object.keys(resolved)).toEqual([...SAGE_THEME_TOKEN_NAMES])
        for (const role of SAGE_THEME_TOKEN_NAMES) {
          expect(typeof resolved[role], `${style}.${base}.${role}`).toBe('string')
          expect(resolved[role]).not.toBe('')
        }
        // Dark CSS deliberately supersedes some light-overlay roles.
        const css = renderSageStyleTokenCss()
        const selector = `html[data-sage-theme-effective="dark"][data-sage-style="${style}"]`
        const start = css.indexOf(selector)
        const finalDark = start < 0 ? {} : Object.fromEntries(
          [...css.slice(start, css.indexOf('}', start)).matchAll(/--sage-([a-z0-9-]+):\s*([^;]+);/g)]
            .map(([, role, value]) => [role, value]),
        )
        for (const [role, value] of Object.entries(SAGE_STYLE_OVERLAYS[style])) {
          const approved = style !== 'dark' && (SAGE_APPROVED_PAINT_ROLES as readonly string[]).includes(role)
            ? SAGE_APPROVED_PAINTS[style][base][role as keyof typeof SAGE_APPROVED_PAINTS.sage.light] : undefined
          expect(resolved[role as keyof typeof resolved]).toBe(approved ?? (base === 'dark' ? finalDark[role] ?? value : value))
        }
      }
    }
  })

  it('renders one selector per non-standard style, in token syntax', () => {
    const css = renderSageStyleTokenCss()
    for (const style of SAGE_STYLE_NAMES) {
      for (const base of ['light', 'dark'] as const) {
        expect(css).toContain(`html[data-sage-theme-effective="${base}"][data-sage-style="${style}"]`)
      }
    }
    // No second namespace and no second declaration site: every rule must be the attribute
    // selector this file owns. (`data-sage-style=` contains `style=`, so the inline-attribute
    // check has to name the attribute form it forbids rather than a substring that always matches.)
    expect(css).not.toContain('--sb-')
    expect(css).not.toContain('sanbao')
    expect(css).not.toMatch(/\sstyle=/u)
    expect(css.split('html[data-sage-theme-effective="light"]').length - 1).toBe(SAGE_STYLE_NAMES.length)
  })

  it('keeps the sampled frame colours exactly, so a drift shows up as a red test', () => {
    // Values measured from assets/figma-reference/2026-11-06-final/{084,087,090,093,096}.png.
    // ADR-0721 (Wave D1): fashion-editorial adopts Atelier 3.0 Editorial Alabaster (#fcfbf8 / #f3f0ea / #b85a3a);
    // 2026-12-16: minimal-focus rows aligned to the online Stitch 2.7 authority (T-08 batch 1);
    // the other two rows still come from the Figma frames.
    expect(SAGE_STYLE_OVERLAYS['sharp-electric']).toMatchObject({ canvas: '#ffffff', sidebar: '#f8f7ff', brand: '#5b3df5', accent: '#c6f432' })
    expect(SAGE_STYLE_OVERLAYS['fashion-editorial']).toMatchObject({ canvas: '#fcfbf8', sidebar: '#f3f0ea', brand: '#b85a3a' })
    expect(SAGE_STYLE_OVERLAYS['comfortable-legible']).toMatchObject({ canvas: '#ffffff', sidebar: '#f9f8f5', brand: '#0f5e6b' })
    expect(SAGE_STYLE_OVERLAYS['minimal-focus']).toMatchObject({ canvas: '#ffffff', sidebar: '#fbfbfb', accent: '#b53508' })
    // ADR-0641: legacy `dark` keeps Figma S096 dark surfaces and primary fill `#4a76ad`, while raising foreground `brand` to `#7ca6d6` (>= 4.5:1 AA on all surfaces).
    expect(SAGE_STYLE_OVERLAYS.dark).toMatchObject({ canvas: '#0f151c', sidebar: '#141b24', primary: '#4a76ad', brand: '#7ca6d6' })
  })
})
