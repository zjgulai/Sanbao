import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SAGE_TEXT_SCALE_TOKEN_NAMES, SAGE_TEXT_SCALE_TOKENS } from '../../src/product/theme-tokens.js'

/** DESIGN.md: type sits on 11 / 12 / 13 / 14 / 16 / 20 / 28 px and corners on 6 / 10 / 14 / 999 px.
 *  A literal off the scale is how 19 font sizes and 13 radii accumulated before 2026-11-16.
 *
 *  The ceilings are a ratchet. A sheet not listed has a ceiling of 0. Avatar-initial glyphs
 *  scale with the avatar, not with text. `styles-overhaul.ts` reached 0 on 2026-11-16 (B7c). */
const desktopDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product', 'app', 'desktop')
const SHEETS = [
  'styles.ts',
  'styles-lifecycle.ts',
  'styles-sidebar.ts',
  'styles-shell.ts',
  'styles-overhaul.ts',
  'styles-ui.ts',
  'ui/styles-static-surface.ts',
  'ui/styles-craft.ts',
  'ui/styles-wave-h1.ts',
  'ui/styles-wave-h2.ts',
  'ui/styles-v2-foundation.ts',
  'workspace/styles-workspace.ts',
  'extensions/styles-mcp.ts',
  'session/styles-session.ts',
  'session/styles-session-editorial.ts',
  'session/styles-atelier-stage.ts',
  'session/styles-deliverable-view.ts',
  'windows/styles-excel-diff.ts',
]
const FONT_SCALE = new Set([11, 12, 13, 14, 16, 20, 28])
// ADR-0721 Atelier 3.0 concentric radius tiers (8 / 12 / 14 / 16 / 999 px) + 10px well / 7px concentric inner thumb + 6px micro-chips.
const RADIUS_SCALE = new Set([6, 7, 8, 10, 12, 14, 16, 999])
const CEILING: Readonly<Record<string, { readonly font: number, readonly radius: number }>> = {}

function offScale(source: string, property: string, scale: ReadonlySet<number>): number {
  let count = 0
  for (const line of source.split('\n')) {
    if (line.includes('expert-avatar-initial')) continue
    for (const match of line.matchAll(new RegExp(`${property}: ?([0-9.]+)px(?=\\s*[;}])`, 'gu'))) {
      if (!scale.has(Number(match[1]))) count += 1
    }
  }
  return count
}

describe('desktop design scale (DESIGN.md)', () => {
  it('keeps font sizes and corner radii on the scale, sheet by sheet', () => {
    const over: string[] = []
    for (const name of SHEETS) {
      const source = readFileSync(join(desktopDir, name), 'utf8')
      const ceiling = CEILING[name] ?? { font: 0, radius: 0 }
      const font = offScale(source, 'font-size', FONT_SCALE)
      const radius = offScale(source, 'border-radius', RADIUS_SCALE)
      if (font > ceiling.font) over.push(`${name}: ${String(font)} off-scale font sizes > ${String(ceiling.font)}`)
      if (radius > ceiling.radius) over.push(`${name}: ${String(radius)} off-scale radii > ${String(ceiling.radius)}`)
    }
    expect(over, 'use a value from the DESIGN.md scale').toEqual([])
  })

  it('keeps Dynamic Type var(--sage-fs-*) references strictly within the 7-tier baseline scale and bans bare px font-sizes (ADR-0636 / ADR-0640)', () => {
    const standardValues = new Set(
      SAGE_TEXT_SCALE_TOKEN_NAMES.map((name) => Number.parseFloat(SAGE_TEXT_SCALE_TOKENS.standard[name])),
    )
    expect(standardValues).toEqual(FONT_SCALE)
    const allowed = new Set<string>(SAGE_TEXT_SCALE_TOKEN_NAMES)
    const unknown: string[] = []
    const barePx: string[] = []
    for (const name of SHEETS) {
      const source = readFileSync(join(desktopDir, name), 'utf8')
      for (const match of source.matchAll(/var\(--sage-fs-([a-z-]+)\)/gu)) {
        if (!allowed.has(match[1]!)) unknown.push(`${name}: --sage-fs-${match[1]!}`)
      }
      for (const [idx, line] of source.split('\n').entries()) {
        if (line.includes('expert-avatar-initial')) continue
        for (const match of line.matchAll(/font-size:\s*([0-9.]+)px\b/gu)) {
          barePx.push(`${name}:${String(idx + 1)} (${match[1]}px)`)
        }
      }
    }
    expect(unknown).toEqual([])
    expect(barePx, 'migrate bare font-size px declarations to var(--sage-fs-*)').toEqual([])
  })

  it('keeps the appearance style cards responsive at narrow windows', () => {
    const source = readFileSync(join(desktopDir, 'styles.ts'), 'utf8')
    expect(source).toContain('.settings-appearance .style-card-grid')
    expect(source).toContain('grid-template-columns: repeat(auto-fit, minmax(160px, 1fr))')
    expect(source).toContain('@media (max-width: 920px)')
    expect(source).toContain('@media (max-width: 620px)')
    const lifecycle = readFileSync(join(desktopDir, 'styles-lifecycle.ts'), 'utf8')
    expect(lifecycle).toContain('@media (max-width: 700px) { .sage-desktop .settings-nav { position: static; max-height: none; } }')
  })
})
