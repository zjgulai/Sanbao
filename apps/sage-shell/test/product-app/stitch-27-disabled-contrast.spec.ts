import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

/**
 * Atelier 3.0（ADR-0721）与 Stitch 2.7 禁用态单一来源与 WCAG 2.2 AA 对比度门禁。
 *
 * 1. `apps/sage-shell/DESIGN.md` 在 Wave D9 前保持 0 字节冻结，仅校验其存在与结构完整。
 * 2. 默认主题 `fashion-editorial` 按 Atelier 3.0 实色暖石/黑曜石禁用对落地：
 *    - 浅色：`#f1ede5` / `#6b655d`（实测 4.93:1 >= 4.5:1，禁止 opacity 降级）
 *    - 深色：`#201d19` / `#8e867b`（实测 4.67:1 >= 4.5:1，禁止 opacity 降级）
 * 3. 全量 5 主题 × 明暗 = 10 个表面全部硬断言 `disabled-text` 对 `disabled` >= 4.5:1。
 */

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DESIGN_MD_PATH = join(SHELL_ROOT, 'DESIGN.md')
const STYLES = ['fashion-editorial', 'sage', 'sharp-electric', 'comfortable-legible', 'minimal-focus'] as const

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

function parseDesignMdColors(): Record<string, string> {
  const fm = readFileSync(DESIGN_MD_PATH, 'utf8').split('---')[1] ?? ''
  const block = fm.match(/^colors:\n((?:  [^\n]+\n)+)/mu)
  if (block === null) throw new Error('DESIGN.md missing colors map')
  const out: Record<string, string> = {}
  for (const line of block[1]!.trimEnd().split('\n')) {
    const m = line.match(/^\s{2}([a-z0-9-]+):\s*"(#[0-9a-fA-F]{6})"/u)
    if (m !== null) out[m[1]!] = m[2]!.toLowerCase()
  }
  return out
}

describe('ADR-0653 / ADR-0721 · Atelier 3.0 solid disabled pair clears WCAG 2.2 AA across all 10 surfaces', () => {
  const frozen27Colors = parseDesignMdColors()

  it('light: fashion-editorial uses solid warm-stone disabled (#f1ede5 / #6b655d) while frozen 2.7 DESIGN.md stays intact', () => {
    expect(frozen27Colors.raised).toBeDefined()
    const tokens = resolveSageStyleTokens('fashion-editorial', 'light') as Readonly<Record<string, string>>
    expect(tokens.disabled).toBe('#f1ede5')
    expect(tokens['disabled-text']).toBe('#6b655d')
    expect(tokens['disabled-text']).toBe(tokens.faint)
    expect(contrast(tokens['disabled-text']!, tokens.disabled!)).toBeGreaterThanOrEqual(4.9)
  })

  it('dark: fashion-editorial uses solid obsidian disabled (#201d19 / #8e867b) with zero bubble fallback', () => {
    expect(frozen27Colors['dark-raised']).toBeDefined()
    const tokens = resolveSageStyleTokens('fashion-editorial', 'dark') as Readonly<Record<string, string>>
    expect(tokens.disabled).toBe('#201d19')
    expect(tokens['disabled-text']).toBe('#8e867b')
    expect(tokens.disabled).not.toBe(tokens.bubble)
    expect(contrast(tokens['disabled-text']!, tokens.disabled!)).toBeGreaterThanOrEqual(4.65)
  })

  it('all 5 themes × 2 modes (10 surfaces) clear WCAG 2.2 AA >= 4.5:1 for solid disabled text', () => {
    for (const style of STYLES) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = resolveSageStyleTokens(style, mode) as Readonly<Record<string, string>>
        const ratio = contrast(tokens['disabled-text']!, tokens.disabled!)
        expect(ratio, `${style}/${mode} 禁用态文本对比度 ${ratio.toFixed(2)}:1 < 4.5:1`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
