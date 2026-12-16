/**
 * Craft v2.7 样式门禁（ADR-0652 D8 / T-W0-04）。
 *
 * ## 为什么需要它
 *
 * 《Craft & De-Noising Addendum v2.7》五条硬红线里有四条是静态可判的。写了不拦住，就会
 * 在下一次样式改动时复发 —— 本仓复发故障总账把这形态记为「知道没有变成拦住」。
 *
 * ## 判据
 *
 * 1. **禁用态实色化**：全局清零 `opacity-40` / `opacity-50` 类名与 `opacity: 0.4` /
 *    `opacity: 0.5` 声明，统一用 `var(--sage-raised)` 实色底 + `var(--sage-faint)` 文本。
 *    判定按**数值**而非字面量：`0.4` / `0.5` / `40%` / `50%` 都算，写作 `0.40` 也算。
 * 2. **不引入 `@layer`**：CSS `@layer` 会让注入顺序决定优先级，破坏现有层叠约定。
 * 3. **`sharp-electric` 浅色禁令**：`#ffffff` 底上不得用 `#c6f432` 作文字或细线色。
 *    本项断言 `#c6f432` 不出现在任何 `color` / `border` / `outline` / `text-*` 声明里。
 * 4. **中性灰禁用 `oklch` `color-mix`**：改用 `oklab`。
 *
 * ## 本项不检查什么
 *
 * 对比度实测值（需渲染）、动画时长、间距刻度 —— 那些由 `sage-idle-render` 与实机视觉
 * 验收管。本项只判静态可判的四条。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const SOURCE_ROOT = 'apps/sage-shell/src'

/** 禁用态类名。 */
const FORBIDDEN_OPACITY_CLASSES = /\bopacity-(?:40|50)\b/gu

/**
 * 禁用态 `opacity` 数值声明。
 *
 * 实测（2026-12-12）两次修正：
 * - `0?[45](?:\.0+)?` 会先吃掉 `0` 再要求数字，对 `opacity: 0.5` 判 false —— 门禁因此对
 *   仓内真实存在的 8 处违规全绿。
 * - `0?\.[45]0*` 又把 `0.45` 误判成违规。必须要求值在声明处**结束**。
 *
 * 判据：值本身等于 0.4 / 0.5（写法 `0.4` / `.4` / `0.40` / `40%`），后接 `;` `}` 空白或行尾。
 */
const FORBIDDEN_OPACITY_VALUE = /opacity\s*:\s*(?:0?\.[45]0*|[45]0\s*%)\s*(?=[;}\n]|$)/gu

/** CSS `@layer`。 */
const CSS_LAYER = /@layer\b/gu

/**
 * `#c6f432` 作文字/细线色。只匹配完整属性名，不把 background-color 当作 color。
 * 值段可含换行与函数逗号，但不得跨到下一属性的冒号。
 * 这既保留 var()/color-mix() 的检查，也不把 border 后的 accent 当作边框色。
 */
const SHARP_ELECTRIC_AS_INK =
  /(?<![\w-])(?:color|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?|text-(?:color|decoration)|stroke|fill)['"]?\s*:\s*[^;{}:]*#c6f432/giu

/** 中性灰 `color-mix(in oklch, …)`。 */
const OKLCH_COLOR_MIX = /color-mix\(\s*in\s+oklch/giu

const STYLE_FILE = /\.(?:ts|tsx|css)$/u
const TEST_FILE = /\.spec\.(?:ts|tsx)$/u

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu
const LINE_COMMENT = /\/\/[^\n]*/gu

/** 剥注释但保留换行，避免行号错位。 */
export function stripCommentsKeepingLines(source) {
  return source
    .replace(BLOCK_COMMENT, (comment) => '\n'.repeat(comment.split('\n').length - 1))
    .replace(LINE_COMMENT, '')
}

export function collectCraftFiles(repoRoot) {
  const root = join(repoRoot, SOURCE_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true })
    .filter((entry) => STYLE_FILE.test(entry) && !TEST_FILE.test(entry))
    .map((entry) => {
      const absolute = join(root, entry)
      return {
        path: relative(repoRoot, absolute).split('\\').join('/'),
        text: readFileSync(absolute, 'utf8'),
      }
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

/**
 * @param {{files: Array<{path: string, text: string}>}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkCraft27({ files }) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${SOURCE_ROOT} 下读不到任何样式源文件——空射程不得判绿`],
      note: 'scanned 0 files',
    }
  }
  const violations = []
  const rules = [
    {
      pattern: FORBIDDEN_OPACITY_CLASSES,
      label: '禁用态 opacity 类名',
      remediation: '改用 var(--sage-raised) 实色底 + var(--sage-faint) 文本（Craft v2.7 红线 4）',
    },
    {
      pattern: FORBIDDEN_OPACITY_VALUE,
      label: '禁用态 opacity 数值',
      remediation: '改用 var(--sage-raised) 实色底 + var(--sage-faint) 文本（Craft v2.7 红线 4）',
    },
    {
      pattern: CSS_LAYER,
      label: 'CSS @layer',
      remediation: '本仓不引入 @layer；按既有层叠顺序写（Craft v2.7 红线 4）',
    },
    {
      pattern: SHARP_ELECTRIC_AS_INK,
      label: '#c6f432 作文字/细线色',
      remediation: 'sharp-electric 浅色 #ffffff 上严禁 #c6f432 作文字或细线（Craft v2.7 红线 4）',
    },
    {
      pattern: OKLCH_COLOR_MIX,
      label: 'color-mix(in oklch, …)',
      remediation: '中性灰改用 oklab（Craft v2.7 红线 4）',
    },
  ]

  for (const file of files) {
    const clean = stripCommentsKeepingLines(file.text)
    for (const rule of rules) {
      rule.pattern.lastIndex = 0
      for (const match of clean.matchAll(rule.pattern)) {
        violations.push(
          `${rule.label}：${file.path}:${String(lineOf(clean, match.index ?? 0))} → ${String(match[0]).slice(0, 60)}`
          + `——${rule.remediation}`,
        )
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    note: `扫描 ${String(files.length)} 个样式源文件；5 条判据（禁用态 opacity 数值、@layer、#c6f432 作墨色、oklch color-mix）`,
  }
}
