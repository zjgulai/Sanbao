import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  resolveSageStyleTokens,
  type SageResolvedTheme,
  type SageStyleName,
} from '../../src/product/theme-tokens.js'

/**
 * Stitch SageOS 2.7 主题权威矩阵门禁（T-08 第一批：只接门禁，不改色值）。
 *
 * ## 为什么需要它
 *
 * `test/fixtures/stitch-27-theme-authority.json` 是本仓唯一一份「5 主题 × 明暗 = 10 表面」
 * 的 Stitch 2.7 权威色值表（2026-12-16 从线上 `projects/11167952065278097692` 实拉），但
 * 此前**没有任何测试或门禁读它**——它是死数据。于是 `desktop-design-md-sync.spec.ts`
 * 的通过只证明默认主题 `fashion-editorial` 对得上；其余 4 套主题每个表面都有约 10 个同名
 * 角色 + 一批别名角色的漂移，没有任何东西会说话（P-02 仪器假绿、P-04 写了但从没跑到）。
 *
 * ## 判据
 *
 * 1. 遍历 fixture 的全部 10 个表面，不得只测默认主题。
 * 2. 每个实现颜色角色按其别名表映射到权威键后，解析值必须等于该表面的权威值。
 * 3. 口径是对用户 2026-12-16 裁定 **A2** 的落实：只比对**该主题块自己声明的键**
 *    （`declaredKeys`，`fashion-editorial/light` 即 `:root`，按整张表算）。从 `:root`
 *    继承、主题块未声明的键（`quaternary` / `divider-hairline` / `tag-text` /
 *    `action-pressed` / `*-soft` 等）不纳入该表面射程。
 * 4. 别名表按模式取：`light` 取 DESIGN.md「Implementation Role Aliases」表 + disabled 的
 *    `raised` / `faint` 规则；`dark` 取 `desktop-design-md-sync.spec.ts` 的
 *    `DARK_ROLE_TO_DESIGN_KEY` + 同样的 disabled 规则。与 2026-12-16 审计表 A（同名
 *    78 漂移）+ 表 B（别名 136 漂移）的 per-mode 口径一致。
 * 5. 主题特例（2026-12-16 用户裁定）：`sharp-electric` 的 `accent` 是 acid-lime，映射到
 *    权威 `accent-lime`，不是 `brand`。
 * 5. 分母写死：每个表面实际核对的格数必须等于 `EXPECTED_CHECKED_BY_SURFACE`，缩分母
 *    （漏角色、少表面、改别名表）必须判红（P-02）。
 *
 * ## 当前状态（2026-12-16）
 *
 * 用户裁定先只接门禁、不改色值（选项 A）。本 spec 当前**故意为红**：4 个非默认主题
 * 合计 214 处漂移（默认 `fashion-editorial` 明暗两面 0 漂移）。后续按主题分 5 批改
 * `theme-tokens.ts` / `theme-paints.ts` 的色值，每闭合一批，对应表面的用例转绿。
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

/** 与 `desktop-design-md-sync.spec.ts` 同一组非颜色角色，不参与颜色比对。 */
const NON_COLOR_ROLES: ReadonlySet<string> = new Set(['radius', 'shadow', 'spacing', 'motion'])

/**
 * 明面别名表：`DESIGN.md` 第 479 行起的「Shell role → Resolves to」表原文；
 * `disabled` / `disabled-text` 来自 Craft Addendum 的 `raised` / `faint` 规则。
 */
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

/**
 * 暗面别名表：`desktop-design-md-sync.spec.ts` 的 `DARK_ROLE_TO_DESIGN_KEY` 去掉
 * `dark-` 前缀后的权威键名；`disabled` / `disabled-text` 同上。
 */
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

/**
 * 分母：每个表面「实现颜色角色 → 目标键由该主题块声明」的格数（2026-12-16 实测）。
 * 合计 376 = 默认两面 84 + 非默认 292（同名 140 + 别名 152）。
 */
const EXPECTED_CHECKED_BY_SURFACE: Readonly<Record<string, number>> = Object.freeze({
  'comfortable-legible/dark': 38,
  'comfortable-legible/light': 35,
  'fashion-editorial/dark': 42,
  'fashion-editorial/light': 42,
  'minimal-focus/dark': 38,
  'minimal-focus/light': 35,
  'sage/dark': 38,
  'sage/light': 35,
  'sharp-electric/dark': 38,
  'sharp-electric/light': 35,
})

const EXPECTED_TOTAL_CHECKED = 376

type DriftRow = {
  surface: string
  role: string
  authorityKey: string
  actual: string
  expected: string
}

function declaredAuthorityKeys(surface: string, authority: AuthoritySurface): ReadonlySet<string> {
  // `fashion-editorial/light` 的 `declaredKeys` 为空不是缺数据，而是它就是 `:root` 本体：
  // 整张 `tokens` 表都是它自己声明的。
  if (surface === 'fashion-editorial/light') return new Set(Object.keys(authority.tokens))
  return new Set(authority.declaredKeys)
}

function auditSurface(surface: string): { checked: number; drifts: DriftRow[] } {
  const authority = fixture.surfaces[surface]
  if (authority === undefined) throw new Error(`authority fixture 缺少表面：${surface}`)

  const slash = surface.indexOf('/')
  const style = surface.slice(0, slash) as SageStyleName
  const mode = surface.slice(slash + 1) as SageResolvedTheme
  const resolved = resolveSageStyleTokens(style, mode) as Readonly<Record<string, string>>
  const declared = declaredAuthorityKeys(surface, authority)
  const alias = mode === 'light' ? LIGHT_ROLE_TO_AUTHORITY_KEY : DARK_ROLE_TO_AUTHORITY_KEY

  let checked = 0
  const drifts: DriftRow[] = []
  for (const role of Object.keys(resolved)) {
    if (NON_COLOR_ROLES.has(role)) continue
    const authorityKey = role === 'accent' && style === 'sharp-electric'
      ? 'accent-lime'
      : (alias[role] ?? role)
    // A2：主题块没有声明的键（从 :root 继承来的）不在本表面的射程内。
    if (!declared.has(authorityKey)) continue

    const expected = authority.tokens[authorityKey]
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

describe('Stitch SageOS 2.7 theme authority matrix（T-08 门禁）', () => {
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

  it('全部表面核对格数合计等于写死的分母 376（防缩分母）', () => {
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
    it(`${surface}：每个实现颜色角色都等于其 Stitch 2.7 权威键（A2 declared 射程）`, () => {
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
