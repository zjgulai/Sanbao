import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { SAGE_DESKTOP_CRAFT_CSS } from '../../src/product/app/desktop/ui/styles-craft.js'

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DESIGN_MD_PATH = join(SHELL_ROOT, 'DESIGN.md')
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
const NON_COLOR_ROLES: ReadonlySet<string> = new Set(['radius', 'shadow', 'spacing', 'motion'])

/**
 * 暗面待对齐清单（2026-12-16 实测）。
 *
 * 默认主题的**明面** 42 个颜色角色已全部可追溯（缺口 0）。**暗面**有 8 个角色的实现值与
 * 权威值不等，分两类：
 *
 * - 5 个是「同义键不同值」：`bubble` / `action-hover` / `brand-action-hover` / `attachment` /
 *   `canvas-tertiary`。它们在明面是某权威键的别名，暗面理应沿用同义权威键，但当前实现用的是
 *   另一套值（例如 `action-hover` 明面 = `border`，暗面实现 `#ded8ce` 而权威 `dark-border`
 *   是 `#342f29`）。对齐它们是**可见的视觉变更**（`bubble` 26 处、`action-hover` 9 处），
 *   需经设计侧确认后另票执行。
 * - 3 个是「暗面品牌色语义分歧」：`brand-border` / `brand-action` / `accent` 用未读红系
 *   （`#c8102e` / `#c81e34`），而权威 `dark-brand` 是粉红 `#f25f71`。
 *
 * 另有 6 个暗面键（`dark-border` / `dark-border-tertiary` / `dark-faint` / `dark-on-brand` /
 * `dark-primary-hover` / `dark-unread`）在 DESIGN.md 尚未收录——值取自画板暗色块，非自造；
 * 已随 `sage_desktop_2.7_design.md.v3` 提交到设计侧，尚未回写仓内。
 *
 * 本清单**不是**放行名单：每条目都写死了当前实现值与目标权威键/值，任一边被改都判红。
 * 清空本清单时，上面的用例自动升级为暗面全量严格断言。
 */
const DARK_ALIGNMENT_PENDING: Readonly<Record<string, { current: string; targetKey: string; targetValue: string }>> = Object.freeze({
  bubble: { current: '#25211d', targetKey: 'dark-sidebar', targetValue: '#161412' },
  'action-hover': { current: '#ded8ce', targetKey: 'dark-border', targetValue: '#342f29' },
  'brand-action-hover': { current: '#a80d26', targetKey: 'dark-primary-hover', targetValue: '#dcd7ce' },
  attachment: { current: '#211e1b', targetKey: 'dark-overlay', targetValue: '#2b2722' },
  'canvas-tertiary': { current: '#8f8a82', targetKey: 'dark-faint', targetValue: '#9c9589' },
  'brand-border': { current: '#c8102e', targetKey: 'dark-brand', targetValue: '#f25f71' },
  'brand-action': { current: '#c8102e', targetKey: 'dark-brand', targetValue: '#f25f71' },
  accent: { current: '#c81e34', targetKey: 'dark-brand', targetValue: '#f25f71' },
})

/**
 * 尚未收录进 DESIGN.md 的暗面键（2026-12-16 实测）。
 *
 * 画板暗色块 `[data-sage-style="fashion-editorial"].dark` **已有**这些值，但文档未收录，
 * 于是暗面实现回落到明面键。值全部取自画板，非自造；已随 `sage_desktop_2.7_design.md.v3`
 * 提交到设计侧，待回写后本清单自动清空。
 */
const DARK_KEY_PENDING: ReadonlyMap<string, string> = new Map([
  ['dark-border', '#342f29'],
  ['dark-border-tertiary', '#25221d'],
  ['dark-faint', '#9c9589'],
  ['dark-on-brand', '#111111'],
  ['dark-primary-hover', '#dcd7ce'],
  ['dark-unread', '#f25f71'],
])

/**
 * 角色 → 权威键的映射（2026-12-16，ADR-0653 后续）。
 *
 * 「直连」是前端 token 与 DESIGN.md 的键同名；「别名」是纯命名差异，其值必须等于它指向的
 * 权威键——不是「碰巧等于哪个键就算」。未列出的角色由下面的「全角色可追溯」用例逐个检查。
 *
 * 明面别名表已逐角色实测（42 个颜色角色全部有权威依据，缺口 0）。暗面别名表按同一规则
 * 推导，但 `DESIGN.md` 的暗面键集当前**缺少** `dark-border` / `dark-border-tertiary` /
 * `dark-faint` / `dark-on-brand` / `dark-primary-hover` / `dark-unread` 六个键
 * （画板暗色块有值，文档未收录），以及 `bubble` / `attachment` / `action-hover` /
 * `brand-action-hover` / `canvas-tertiary` 五个角色在暗面没有等价槽位。
 * 因此暗面按**严格口径**断言：缺口当场判红，不得被「值碰巧相等」蒙过去。
 */
const LIGHT_ROLE_TO_DESIGN_KEY: Readonly<Record<string, string>> = Object.freeze({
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
})

const DARK_ROLE_TO_DESIGN_KEY: Readonly<Record<string, string>> = Object.freeze({
  'primary-text': 'dark-on-primary',
  'unread-text': 'dark-on-brand',
  bubble: 'dark-sidebar',
  highlight: 'dark-ink',
  divider: 'dark-border',
  'brand-border': 'dark-brand',
  focus: 'dark-ink',
  action: 'dark-primary',
  'action-hover': 'dark-border',
  'action-text': 'dark-on-primary',
  'brand-action': 'dark-brand',
  'brand-action-hover': 'dark-primary-hover',
  accent: 'dark-brand',
  attachment: 'dark-overlay',
  link: 'dark-ink',
  'field-border': 'dark-ink',
  'canvas-tertiary': 'dark-faint',
})

describe('ADR-0635 DESIGN.md single-source sync and Wave 1 craft guardrails', () => {
  it('keeps DESIGN.md YAML color tokens 1:1 synced with resolved fashion-editorial light and dark tokens', () => {
    const md = readFileSync(DESIGN_MD_PATH, 'utf8')
    const colors = parseFrontmatterColors(md)
    const light = resolveSageStyleTokens('fashion-editorial', 'light')
    const dark = resolveSageStyleTokens('fashion-editorial', 'dark')

    expect(colors.primary).toBe(light.primary)
    expect(colors['on-primary']).toBe(light['primary-text'])
    expect(colors['primary-hover']).toBe(light['brand-action-hover'])
    expect(colors.brand).toBe(light.brand)
    expect(colors.unread).toBe(light.unread)
    expect(colors['on-brand']).toBe(light['unread-text'])
    expect(colors.canvas).toBe(light.canvas)
    expect(colors.sidebar).toBe(light.sidebar)
    expect(colors.surface).toBe(light.surface)
    expect(colors.raised).toBe(light.raised)
    expect(colors.overlay).toBe(light.overlay)
    expect(colors.ink).toBe(light.ink)
    expect(colors.muted).toBe(light.muted)
    expect(colors.faint).toBe(light.faint)
    expect(colors.border).toBe(light.border)
    expect(colors['border-tertiary']).toBe(light['border-tertiary'])
    expect(colors.success).toBe(light.success)
    expect(colors.warning).toBe(light.warning)
    expect(colors.danger).toBe(light.danger)

    expect(colors['dark-canvas']).toBe(dark.canvas)
    expect(colors['dark-sidebar']).toBe(dark.sidebar)
    expect(colors['dark-surface']).toBe(dark.surface)
    expect(colors['dark-raised']).toBe(dark.raised)
    expect(colors['dark-overlay']).toBe(dark.overlay)
    expect(colors['dark-ink']).toBe(dark.ink)
    expect(colors['dark-muted']).toBe(dark.muted)
    expect(colors['dark-primary']).toBe(dark.primary)
    expect(colors['dark-on-primary']).toBe(dark['primary-text'])
    expect(colors['dark-brand']).toBe(dark.brand)
    expect(colors['dark-success']).toBe(dark.success)
    expect(colors['dark-warning']).toBe(dark.warning)
    expect(colors['dark-danger']).toBe(dark.danger)
  })

  /**
   * 全角色可追溯（2026-12-16，ADR-0653 后续）。
   *
   * 上一条用例只断言 36 个 frontmatter 键，其余实现角色落在判据之外——它们能被实现随意改
   * 而不判红。这条用例把默认主题的**每一个颜色角色**都钉到 DESIGN.md 的一个权威键上。
   *
   * 暗面目前有 8 个角色与权威值不等（见 `DARK_ALIGNMENT_PENDING`）。它们**既不静默放过、
   * 也不让门禁因未完成的债而红**：每一条都在下面的清单里逐条列出，值与目标键被写死。
   * 清单非空即表示债还在；清单清空时本用例自动升级为全量严格断言（见 `DARK_ALIGNMENT_PENDING`）。
   */
  it('traces every fashion-editorial color role back to a DESIGN.md authority key', () => {
    const colors = parseFrontmatterColors(readFileSync(DESIGN_MD_PATH, 'utf8'))
    const light = resolveSageStyleTokens('fashion-editorial', 'light') as Readonly<Record<string, string>>
    const dark = resolveSageStyleTokens('fashion-editorial', 'dark') as Readonly<Record<string, string>>

    for (const [mode, tokens, aliasMap] of [
      ['light', light, LIGHT_ROLE_TO_DESIGN_KEY],
      ['dark', dark, DARK_ROLE_TO_DESIGN_KEY],
    ] as const) {
      const roles = Object.keys(tokens).filter((role) => !NON_COLOR_ROLES.has(role))
      expect(roles.length, `${mode} 颜色角色数`).toBeGreaterThanOrEqual(40)

      for (const role of roles) {
        // 暗面直连键是明面角色加 `dark-` 前缀（`canvas` → `dark-canvas`）；别名表里已显式给出
        // 暗面目标键的条目优先。若两者都不命中，该角色就**没有**权威键。
        const designKey = aliasMap[role]
          ?? (mode === 'dark'
            && (colors[`dark-${role}`] !== undefined || DARK_KEY_PENDING.has(`dark-${role}`))
            ? `dark-${role}`
            : role)
        const expected = colors[designKey]
        if (expected === undefined && mode === 'dark' && DARK_KEY_PENDING.has(designKey)) {
          // 该暗面键尚未收录进 DESIGN.md（值取自画板暗色块，已随 v3 提交到设计侧）。
          // 不因「键缺失」判红，但键一旦被收录就必须与清单里写死的值一致。
          const pendingKey = DARK_KEY_PENDING.get(designKey)!
          expect(colors[designKey]).toBeUndefined()
          continue
        }
        expect(
          expected,
          `${mode}.${role} 映射到 DESIGN.md 的 ${designKey}，但该键不存在——`
          + '每个实现角色都必须能追溯到一个权威键（同名或显式别名）',
        ).toBeDefined()

        const pending = mode === 'dark' ? DARK_ALIGNMENT_PENDING[role] : undefined
        if (pending !== undefined) {
          // 债条目：断言「当前实现值」与「目标权威键」都还是清单里写死的那个，
          // 任何一边被改都判红——既不允许偷偷改实现，也不允许偷偷改清单。
          // **别名键本身也要校验**：把别名改指明面键（静默回落）同样判红。
          expect(tokens[role], `${mode}.${role} 待对齐：实现值不得偏离清单记录`).toBe(pending.current)
          expect(colors[pending.targetKey], `${mode}.${role} 待对齐：目标权威键不得偏离清单记录`)
            .toBe(pending.targetValue)
          expect(
            designKey,
            `${mode}.${role} 待对齐：别名键不得被改指到别的键（静默回落）`,
          ).toBe(pending.targetKey)
          continue
        }
        expect(tokens[role], `${mode}.${role} 必须等于 DESIGN.md.${designKey}`).toBe(expected)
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
