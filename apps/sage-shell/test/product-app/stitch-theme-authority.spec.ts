import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  resolveSageStyleTokens,
  type SageResolvedTheme,
  type SageStyleName,
} from '../../src/product/theme-tokens.js'

/**
 * 10-Surface Theme Authority Matrix Gate (Stitch 2.7 non-default themes + ADR-0721 / ADR-0730 Atelier 3.0 themes).
 *
 * - Non-default 3 themes (`sharp-electric`, `comfortable-legible`, `minimal-focus` × light/dark = 6 surfaces)
 *   stay pinned 1:1 to `test/fixtures/stitch-27-theme-authority.json` (219 declared cells, 0 drift).
 * - Default `sage` (`light` Business Cold White & `dark` Business Deep Slate, ADR-0730) and built-in
 *   `fashion-editorial` (`light` Editorial Alabaster & `dark` Anodized Obsidian, ADR-0721) are each pinned
 *   1:1 across all 59 color roles (118 + 118 = 236 cells, 0 drift).
 */

type AuthoritySurface = {
  declaredKeys: string[]
  tokens: Record<string, string>
}

type AuthorityFixture = {
  schema: string
  kind: string
  surfaces: Record<string, AuthoritySurface>
}

const fixture = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../fixtures/stitch-27-theme-authority.json', import.meta.url)),
    'utf8',
  ),
) as AuthorityFixture

const NON_COLOR_ROLES: ReadonlySet<string> = new Set(['radius', 'shadow', 'shadow-card', 'scrim', 'scrim-drawer', 'spacing', 'motion'])

/** Wave D1 Atelier 3.0 additive roles (not declared in the frozen 2.7 fixture). */
const ATELIER_30_ADDITIVE_COLOR_ROLES: ReadonlySet<string> = new Set([
  's4', 's4-border', 'brand-soft', 'skeleton-peak', 'seal-ink',
  'd1', 'd1-soft', 'd2', 'd2-soft', 'd3', 'd3-soft', 'd4', 'd4-soft', 'd5', 'd5-soft', 'd6', 'd6-soft',
])

const LIGHT_ROLE_TO_AUTHORITY_KEY: Readonly<Record<string, string>> = Object.freeze({
  'primary-text': 'on-primary',
  'unread-text': 'on-brand',
  bubble: 'sidebar',
  highlight: 'ink',
  divider: 'border',
  'brand-border': 'brand',
  focus: 'ink',
  action: 'overlay',
  'action-hover': 'border',
  'action-text': 'ink',
  'brand-action': 'ink',
  'brand-action-hover': 'primary-hover',
  accent: 'brand',
  attachment: 'overlay',
  link: 'ink',
  'field-border': 'ink',
  'canvas-tertiary': 'faint',
  disabled: 'raised',
  'disabled-text': 'faint',
})

const DARK_ROLE_TO_AUTHORITY_KEY: Readonly<Record<string, string>> = Object.freeze({
  'primary-text': 'on-primary',
  'unread-text': 'on-brand',
  bubble: 'sidebar',
  highlight: 'ink',
  divider: 'border',
  'brand-border': 'brand',
  focus: 'ink',
  action: 'primary',
  'action-hover': 'primary-hover',
  'action-text': 'on-primary',
  'brand-action': 'brand',
  'brand-action-hover': 'primary-hover',
  accent: 'brand',
  attachment: 'overlay',
  link: 'ink',
  'field-border': 'ink',
  'canvas-tertiary': 'faint',
  disabled: 'raised',
  'disabled-text': 'faint',
})

/** ADR-0728 (Wave D8) unified semantic status colors pinned across all 10 surfaces. */
const ADR_0728_SEMANTIC_OVERRIDES: Readonly<Record<SageResolvedTheme, Readonly<Record<string, string>>>> = Object.freeze({
  light: Object.freeze({ success: '#1f7a54', warning: '#b46914', danger: '#b53d24' }),
  dark: Object.freeze({ success: '#3fb884', warning: '#e29a3b', danger: '#e86f54' }),
})

/** ADR-0730 (Wave D8.8) Atelier 3.0 full 59-role authority for default business `sage` light & dark. */
const ATELIER_30_BUSINESS_AUTHORITY: Readonly<Record<'sage/light' | 'sage/dark', Readonly<Record<string, string>>>> = Object.freeze({
  'sage/light': Object.freeze({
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
  }),
  'sage/dark': Object.freeze({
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
  }),
})

/** ADR-0721 Atelier 3.0 + ADR-0728 semantic full 59-role authority for built-in `fashion-editorial` light & dark. */
const ATELIER_30_EDITORIAL_AUTHORITY: Readonly<Record<'fashion-editorial/light' | 'fashion-editorial/dark', Readonly<Record<string, string>>>> = Object.freeze({
  'fashion-editorial/light': Object.freeze({
    canvas: '#fcfbf8', sidebar: '#f3f0ea', surface: '#ffffff', raised: '#efece5', overlay: '#ebe6dc',
    bubble: '#f3f0ea', highlight: '#1c1917', ink: '#1c1917', muted: '#57524b', faint: '#6b655d',
    quaternary: '#756e65', divider: '#e2dcd2', 'divider-hairline': '#efeae1', border: '#eae4da',
    'border-tertiary': '#e2dcd2', 'brand-border': '#b85a3a', brand: '#b85a3a', focus: '#b85a3a',
    success: '#1f7a54', warning: '#b46914', danger: '#b53d24', 'success-soft': '#eaf4ee',
    'warning-soft': '#fbf2e3', 'danger-soft': '#f9ecea', action: '#efece5', 'action-hover': '#ebe6dc',
    'action-pressed': '#e2dbd0', 'action-text': '#1c1917', 'brand-action': '#1c1917',
    'brand-action-hover': '#332f2a', 'tag-text': '#9e472a', disabled: '#f1ede5', 'disabled-text': '#6b655d',
    accent: '#b85a3a', primary: '#1c1917', 'primary-text': '#fcfbf8', unread: '#b85a3a',
    'unread-text': '#ffffff', attachment: '#efece5', link: '#1c1917', 'field-border': '#b85a3a',
    'canvas-tertiary': '#6b655d', s4: '#ffffff', 's4-border': '#e2dcd2', 'brand-soft': '#f7ebe5',
    'skeleton-peak': '#f8f6f1', 'seal-ink': '#ffffff',
    d1: '#b85a3a', 'd1-soft': '#f7ebe5', d2: '#2d6a5b', 'd2-soft': '#e9f3f0', d3: '#8a5a28', 'd3-soft': '#f7efe6',
    d4: '#35597a', 'd4-soft': '#ecf1f6', d5: '#7a3e54', 'd5-soft': '#f6ecf0', d6: '#4a5559', 'd6-soft': '#eef1f2',
  }),
  'fashion-editorial/dark': Object.freeze({
    canvas: '#12110f', sidebar: '#0b0a09', surface: '#181613', raised: '#1f1c18', overlay: '#27231e',
    bubble: '#0b0a09', highlight: '#f2ede6', ink: '#f2ede6', muted: '#b8b1a6', faint: '#9c9589',
    quaternary: '#8e867b', divider: '#28241f', 'divider-hairline': '#221f1b', border: '#28241f',
    'border-tertiary': '#24201b', 'brand-border': '#e07a57', brand: '#e07a57', focus: '#e07a57',
    success: '#3fb884', warning: '#e29a3b', danger: '#e86f54', 'success-soft': '#16261e',
    'warning-soft': '#292014', 'danger-soft': '#2b1817', action: '#f2ede6', 'action-hover': '#e4dfd6',
    'action-pressed': '#d4cdc2', 'action-text': '#141210', 'brand-action': '#e07a57',
    'brand-action-hover': '#e4dfd6', 'tag-text': '#e88b6a', disabled: '#201d19', 'disabled-text': '#8e867b',
    accent: '#e07a57', primary: '#f2ede6', 'primary-text': '#141210', unread: '#e07a57',
    'unread-text': '#141210', attachment: '#1f1c18', link: '#f2ede6', 'field-border': '#e07a57',
    'canvas-tertiary': '#9c9589', s4: '#23201b', 's4-border': '#302b24', 'brand-soft': '#2d1e18',
    'skeleton-peak': '#26221d', 'seal-ink': '#141210',
    d1: '#e07a57', 'd1-soft': '#2d1e18', d2: '#66b8a3', 'd2-soft': '#162723', d3: '#d69e5c', 'd3-soft': '#292015',
    d4: '#78a5cc', 'd4-soft': '#17222c', d5: '#c9829b', 'd5-soft': '#281a20', d6: '#95a5ab', 'd6-soft': '#1c2022',
  }),
})

/** Locked denominators: 219 (Stitch 2.7 non-default 6 surfaces) + 118 (ADR-0730 sage 2 surfaces) + 118 (ADR-0721 fashion-editorial 2 surfaces) = 455. */
const EXPECTED_CHECKED_BY_SURFACE: Readonly<Record<string, number>> = Object.freeze({
  'comfortable-legible/dark': 38,
  'comfortable-legible/light': 35,
  'fashion-editorial/dark': 59,
  'fashion-editorial/light': 59,
  'minimal-focus/dark': 38,
  'minimal-focus/light': 35,
  'sage/dark': 59,
  'sage/light': 59,
  'sharp-electric/dark': 38,
  'sharp-electric/light': 35,
})

const EXPECTED_TOTAL_CHECKED = 455

type DriftRow = {
  surface: string
  role: string
  authorityKey: string
  actual: string
  expected: string
}

function auditSurface(surface: string): { checked: number; drifts: DriftRow[] } {
  const slash = surface.indexOf('/')
  const style = surface.slice(0, slash) as SageStyleName
  const mode = surface.slice(slash + 1) as SageResolvedTheme
  const resolved = resolveSageStyleTokens(style, mode) as Readonly<Record<string, string>>

  if (surface === 'sage/light' || surface === 'sage/dark' || surface === 'fashion-editorial/light' || surface === 'fashion-editorial/dark') {
    const authority = surface === 'sage/light' || surface === 'sage/dark'
      ? ATELIER_30_BUSINESS_AUTHORITY[surface]
      : ATELIER_30_EDITORIAL_AUTHORITY[surface]
    let checked = 0
    const drifts: DriftRow[] = []
    for (const role of Object.keys(resolved)) {
      if (NON_COLOR_ROLES.has(role)) continue
      const expected = authority[role]
      const actual = resolved[role]
      if (expected === undefined || actual === undefined) {
        throw new Error(`${surface} Atelier 3.0 权威表缺少角色：${role}`)
      }
      checked += 1
      if (actual.toLowerCase() !== expected.toLowerCase()) {
        drifts.push({ surface, role, authorityKey: role, actual, expected })
      }
    }
    return { checked, drifts }
  }

  const authority = fixture.surfaces[surface]
  if (authority === undefined) throw new Error(`authority fixture 缺少表面：${surface}`)

  const declared = new Set(authority.declaredKeys)
  const alias = mode === 'light' ? LIGHT_ROLE_TO_AUTHORITY_KEY : DARK_ROLE_TO_AUTHORITY_KEY

  let checked = 0
  const drifts: DriftRow[] = []
  for (const role of Object.keys(resolved)) {
    if (NON_COLOR_ROLES.has(role) || ATELIER_30_ADDITIVE_COLOR_ROLES.has(role)) continue
    const authorityKey = role === 'accent' && style === 'sharp-electric'
      ? 'accent-lime'
      : (alias[role] ?? role)
    if (!declared.has(authorityKey)) continue

    const expected = ADR_0728_SEMANTIC_OVERRIDES[mode][role] ?? authority.tokens[authorityKey]
    const actual = resolved[role]
    if (expected === undefined || actual === undefined) {
      throw new Error(
        `${surface} 的 ${role} → ${authorityKey} 解析失败：authority=${String(expected)} actual=${String(actual)}`,
      )
    }
    checked += 1
    if (actual.toLowerCase() !== expected.toLowerCase()) {
      drifts.push({ surface, role, authorityKey, actual, expected })
    }
  }
  return { checked, drifts }
}

describe('10-surface theme authority matrix（Stitch 2.7 + Atelier 3.0 ADR-0721 门禁）', () => {
  it('fixture 覆盖全部 10 个表面、每表面 27 个权威 token，且 declaredKeys 是 tokens 的子集', () => {
    const surfaces = Object.keys(fixture.surfaces).sort()
    expect(surfaces).toEqual(Object.keys(EXPECTED_CHECKED_BY_SURFACE).sort())
    expect(surfaces).toHaveLength(10)

    for (const surface of surfaces) {
      const surfaceData = fixture.surfaces[surface]!
      expect(Object.keys(surfaceData.tokens), `${surface} 的权威 token 数`).toHaveLength(27)
      for (const key of surfaceData.declaredKeys) {
        expect(
          surfaceData.tokens[key],
          `${surface} 的 declaredKeys 引用了不存在的 token：${key}`,
        ).toBeDefined()
      }
    }
  })

  it('全部表面核对格数合计等于写死的分母 455（防缩分母）', () => {
    let total = 0
    for (const surface of Object.keys(fixture.surfaces).sort()) {
      const { checked } = auditSurface(surface)
      expect(
        checked,
        `${surface} 核对格数（分母缩水时判红）`,
      ).toBe(EXPECTED_CHECKED_BY_SURFACE[surface])
      total += checked
    }
    expect(total).toBe(EXPECTED_TOTAL_CHECKED)
  })

  for (const surface of Object.keys(fixture.surfaces).sort()) {
    it(`${surface}：每个实现颜色角色都等于其权威键（0 漂移）`, () => {
      const { checked, drifts } = auditSurface(surface)
      const detail = drifts
        .map((d) => `  ${d.role} → ${d.authorityKey}：实现 ${d.actual} ≠ 权威 ${d.expected}`)
        .join('\n')
      expect(
        drifts.length,
        `${surface}：${drifts.length}/${checked} 处漂移\n${detail}`,
      ).toBe(0)
    })
  }
})
