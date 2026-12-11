/**
 * A3 界面工程用语清零门禁（ADR-0652 D8 / T-W0-04）。
 *
 * ## 为什么需要它
 *
 * 《规划 v1.1》WP13.4 要求卖家可见界面不得出现工程术语。C4 裁定把口径定成两层：主文案
 * 绝对清零，技术标识只许待在 `data-reason` 属性与默认折叠的诊断区。
 *
 * ## 扫描什么（范围是本项的核心，宽一格就误杀）
 *
 * 只有三类文本是卖家可见文案：
 * 1. JSX 文本节点（`>…<` 之间）；
 * 2. 承载可见语义的 JSX 属性字面量（`aria-label` / `title` / `placeholder` / `alt` / `label` /
 *    `summary` / `aria-description` / `aria-valuetext`）；
 * 3. 文案字典文件里的全部字符串字面量（`copy-catalog.ts` / `copy-catalog-en.ts` /
 *    `reason-copy.ts`）。
 *
 * ## 显式白名单（防误杀）
 *
 * - `data-reason="..."` 属性值 —— 机器码的法定住处；
 * - `[data-tech-detail="true"]` 与 `.sage-tech-detail-flat` 诊断区 —— 默认折叠的技术摘要；
 * - TypeScript 代码标识符与对象属性值（`'design_only'` 是状态值，不是文案）；
 * - IPC 通道名、文件路径字符串、路由常量；
 * - 测试文件。
 *
 * ## 本项不检查什么
 *
 * 渲染结果。真实 a11y 树由 `all-pages-sweep` 与 agent-desktop 取证管。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const DESKTOP_ROOT = 'apps/sage-shell/src/product/app/desktop'

/** 卖家可见禁用词。命中即判红。 */
export const FORBIDDEN_TERMS = Object.freeze([
  'MCP',
  'BVS',
  'design_only',
  'Playbook',
  'Host',
  'DSH',
  'Harness',
  'Provider',
  'generation',
  'requestId',
  'connectionId',
  'data_achieve',
  'Apify',
])

/** 文案字典：整份字面量都是卖家可见文案。 */
export const TERMINOLOGY_DICTIONARIES = Object.freeze([
  'ui/copy-catalog.ts',
  'ui/copy-catalog-en.ts',
  'ui/reason-copy.ts',
])

/** 承载可见语义的 JSX 属性。其余属性值是数据或标识符，不扫。 */
export const VISIBLE_ATTRIBUTES = Object.freeze([
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
  'label',
  'summary',
])

const SOURCE_FILE = /\.(?:tsx|ts)$/u
const TEST_FILE = /\.spec\.(?:tsx|ts)$/u

/** 折叠诊断区的标记。带这些标记的行整行跳过。 */
const TECH_DETAIL_MARKERS = ['data-tech-detail="true"', "data-tech-detail='true'", 'sage-tech-detail-flat']

/** `data-reason` 属性（值内允许出现机器码）。 */
const DATA_REASON_ATTR = /\bdata-reason\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\})/gu

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu
const LINE_COMMENT = /\/\/[^\n]*/gu

/** 大写专名按词边界匹配，避免子串噪声。 */
const WORD_BOUNDARY_TERMS = new Set(['Host', 'MCP', 'BVS', 'DSH', 'Harness', 'Provider', 'Apify'])

/**
 * 剥掉注释与 `data-reason` 属性值，剩下的就是候选文案面。
 *
 * 块注释按**等量换行**替换：把多行注释压成一行会让后面所有行号错位，而报错的行号是
 * 修复者唯一的定位依据。
 */
export function stripToVisibleCopy(source) {
  return source
    .replace(BLOCK_COMMENT, (comment) => '\n'.repeat(comment.split('\n').length - 1))
    .replace(LINE_COMMENT, '')
    .replace(DATA_REASON_ATTR, (attr) => ' '.repeat(attr.length))
}

/**
 * 抽出一份源码里的卖家可见文案片段。
 *
 * @param {string} source
 * @param {{dictionary?: boolean}} options `dictionary: true` 时扫描全部字符串字面量。
 * @returns {Array<{line: number, text: string, kind: string}>}
 */
export function extractVisibleCopy(source, options = {}) {
  const clean = stripToVisibleCopy(source)
  const fragments = []
  const attributeAlternation = VISIBLE_ATTRIBUTES.join('|')
  const attributePattern = new RegExp(`\\b(?:${attributeAlternation})\\s*=\\s*"([^"]*)"`, 'gu')

  for (const [index, line] of clean.split('\n').entries()) {
    if (TECH_DETAIL_MARKERS.some((marker) => line.includes(marker))) continue
    const lineNumber = index + 1

    for (const match of line.matchAll(/>([^<>{}]+)</gu)) {
      const text = match[1].trim()
      if (text !== '') fragments.push({ line: lineNumber, text, kind: 'jsx-text' })
    }
    for (const match of line.matchAll(attributePattern)) {
      const text = (match[1] ?? '').trim()
      if (text !== '') fragments.push({ line: lineNumber, text, kind: 'jsx-attribute' })
    }
    if (options.dictionary === true) {
      for (const match of line.matchAll(/'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"/gu)) {
        const text = (match[1] ?? match[2] ?? '').trim()
        if (text !== '') fragments.push({ line: lineNumber, text, kind: 'dictionary' })
      }
    }
  }
  return fragments
}

/** 词是否出现在文本里。 */
export function containsTerm(text, term) {
  if (WORD_BOUNDARY_TERMS.has(term)) return new RegExp(`\\b${term}\\b`, 'u').test(text)
  return text.includes(term)
}

export function collectTerminologyFiles(repoRoot) {
  const root = join(repoRoot, DESKTOP_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true })
    .filter((entry) => SOURCE_FILE.test(entry) && !TEST_FILE.test(entry))
    .map((entry) => {
      const absolute = join(root, entry)
      return {
        path: relative(repoRoot, absolute).split('\\').join('/'),
        text: readFileSync(absolute, 'utf8'),
      }
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** 该文件是否是文案字典。 */
export function isDictionaryFile(path) {
  return TERMINOLOGY_DICTIONARIES.some((entry) => path.endsWith(entry))
}

/**
 * @param {{files: Array<{path: string, text: string}>}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkUiTerminology({ files }) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${DESKTOP_ROOT} 下读不到任何卖家可见源文件——空射程不得判绿`],
      note: 'scanned 0 files',
    }
  }
  const violations = []
  let scannedFragments = 0
  let dictionaryCount = 0
  for (const file of files) {
    const dictionary = isDictionaryFile(file.path)
    if (dictionary) dictionaryCount += 1
    const fragments = extractVisibleCopy(file.text, { dictionary })
    scannedFragments += fragments.length
    for (const fragment of fragments) {
      for (const term of FORBIDDEN_TERMS) {
        if (!containsTerm(fragment.text, term)) continue
        violations.push(
          `卖家可见文案含禁用词「${term}」：${file.path}:${String(fragment.line)}（${fragment.kind}）→ ${fragment.text.slice(0, 70)}`
          + '——技术标识只许进 data-reason 属性或默认折叠诊断区',
        )
      }
    }
  }
  return {
    passed: violations.length === 0,
    violations,
    note: `扫描 ${String(files.length)} 个源文件（含 ${String(dictionaryCount)} 份文案字典）、${String(scannedFragments)} 段卖家可见文案；`
      + `${String(FORBIDDEN_TERMS.length)} 个禁用词；`
      + '白名单：data-reason 属性、[data-tech-detail="true"]、.sage-tech-detail-flat、代码标识符、IPC 通道名、路径、测试文件',
  }
}
