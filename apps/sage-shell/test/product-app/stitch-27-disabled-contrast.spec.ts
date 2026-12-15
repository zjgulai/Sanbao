import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

/**
 * Stitch SageOS 2.7 禁用态单一来源断言（ADR-0653 后续，2026-12-16）。
 *
 * ## 为什么需要它
 *
 * `DESIGN.md` 的 Craft Addendum 把禁用态写成两条硬约束（第 540 行、Quick Audit Gate 第 549 行）：
 * 禁止用透明度降级，必须用实色 `var(--sage-raised)` 底 + `var(--sage-faint)` 字，
 * 且文本对比度 `>= 4.5:1`。`gate:craft-27` 只判「有没有写 opacity」，其文件头自述
 * 「本项**不**检查对比度实测值（需渲染）」。于是默认主题 `fashion-editorial` 的
 * `disabled` / `disabled-text` 长期回落到已退役的 2026-11-06 Figma 冷蓝 base
 * （`#edf2f8` / `#b9c5d1`，实测对比度 1.56:1），**明暗两面全部违反设计自己的 AA 红线**，
 * 而 74 条门禁一条都没红——`test/theme-a2.spec.ts` 里那条 AA 断言只对 `style === 'dark'`
 * 的 legacy 别名跑。
 *
 * ## 判据
 *
 * 1. `disabled` 必须等于同表面的 `raised`，`disabled-text` 必须等于同表面的 `faint`
 *    —— 这正是设计文档规定的映射，不引入新色值，改调色板时自动跟随。
 * 2. 明面的 `raised` / `faint` 必须等于 `DESIGN.md` frontmatter 的对应色值
 *    （读仓内文档，不读任何用户机器绝对路径）。
 * 3. `disabled-text` 对 `disabled` 底色必须 `>= 4.5:1`。
 *
 * ## 本项不检查什么
 *
 * 其余 4 套主题（`sage` / `sharp-electric` / `comfortable-legible` / `minimal-focus`）的
 * 禁用态仍来自 Figma 矩阵，尚未按真源对齐（实测 78 处漂移，另票处理）。本票只钉默认主题，
 * 免得把未完成的范围伪装成已完成。
 */

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DESIGN_MD_PATH = join(SHELL_ROOT, 'DESIGN.md')

/** WCAG 2.2 相对亮度与对比度（与 theme-a2.spec.ts 同一算法）。 */
function relativeLuminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)!.map((pair) => Number.parseInt(pair, 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
}

function contrast(a: string, b: string): number {
  const x = relativeLuminance(a)
  const y = relativeLuminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** 只取 `colors:` 块的键，供明面交叉核对。 */
function parseDesignMdColors(): Record<string, string> {
  const fm = readFileSync(DESIGN_MD_PATH, 'utf8').split('---')[1] ?? ''
  const block = fm.match(/^colors:\n((?:  [^\n]+\n)+)/mu)
  if (block === null) throw new Error('DESIGN.md missing colors map')
  const out: Record<string, string> = {}
  for (const line of block[1].trimEnd().split('\n')) {
    const m = line.match(/^\s{2}([a-z0-9-]+):\s*"(#[0-9a-fA-F]{6})"/u)
    if (m !== null) out[m[1]!] = m[2]!.toLowerCase()
  }
  return out
}

describe('ADR-0653 follow-up · Stitch 2.7 disabled state is the solid raised/faint pair', () => {
  const colors = parseDesignMdColors()

  it('light: disabled = raised and disabled-text = faint, matching DESIGN.md', () => {
    const tokens = resolveSageStyleTokens('fashion-editorial', 'light') as Readonly<Record<string, string>>
    expect(tokens.disabled, 'disabled 必须用 raised 实色底').toBe(tokens.raised)
    expect(tokens['disabled-text'], 'disabled 文本必须用 faint').toBe(tokens.faint)
    expect(tokens.raised.toLowerCase()).toBe(colors.raised)
    expect(tokens.faint.toLowerCase()).toBe(colors.faint)
  })

  it('dark: disabled = raised and disabled-text = faint (not the bubble fallback)', () => {
    const tokens = resolveSageStyleTokens('fashion-editorial', 'dark') as Readonly<Record<string, string>>
    expect(tokens.disabled, '暗面 disabled 当前回落成 bubble，必须改为 raised').toBe(tokens.raised)
    expect(tokens['disabled-text'], '暗面 disabled-text 当前是私造值，必须改为 faint').toBe(tokens.faint)
    expect(tokens.raised.toLowerCase()).toBe(colors['dark-raised'])
  })

  it('both surfaces clear WCAG AA 4.5:1 for disabled text (DESIGN.md Craft Addendum)', () => {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = resolveSageStyleTokens('fashion-editorial', mode) as Readonly<Record<string, string>>
      const ratio = contrast(tokens['disabled-text']!, tokens.disabled!)
      expect(ratio, `${mode} 禁用态文本对比度 ${ratio.toFixed(2)}:1 < 4.5:1`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
