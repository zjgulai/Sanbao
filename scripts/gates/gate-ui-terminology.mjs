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
 *    `reason-copy.ts`）；
 * 3b. 跨境经营域文案源 `src/product/commerce/` 里的全部字符串字面量（快照/诊断/命令文案
 *    直接进入卖家可见面；纯结构 ID 值仍按下方白名单豁免）。
 * 4. 技能目录与预设连接器的用户可见标题/简介字段（T-W8-01）：
 *    `paper2skills.json` 的 `title` / `summaryZh`、`skill-display-names.json` 的 `names` 值、
 *    `skill-sop-catalog-a/b/c.ts` 的 `title` / `summary`、生成的 `skill-display-titles.ts`
 *    全部值、`mcp-preset-templates.ts` 的 `displayName` / `summary` / `setupNote`。
 *
 * ## 显式白名单（防误杀）
 *
 * - `data-reason="..."` 属性值 —— 机器码的法定住处；
 * - `[data-tech-detail="true"]` 与 `.sage-tech-detail-flat` 诊断区 —— 默认折叠的技术摘要；
 * - TypeScript 代码标识符与对象属性值（`'design_only'` 是状态值，不是文案）；
 * - IPC 通道名、文件路径字符串、路由常量；
 * - 测试文件；
 * - 技能目录的技术字段：`paper2skills.json` 的 `name`（skill id）、`skill-sop-catalog` 的键名与
 *   `sop` 执行方法原文、预设模板的 `serverName` / `command` / `args` / `url` / `credentialRef`。
 *   `sop` 是技能的执行方法原文（与折叠诊断同性质），标题与简介才是卖家主文案。
 *
 * ## 本项不检查什么
 *
 * 渲染结果。真实 a11y 树由 `all-pages-sweep` 与 agent-desktop 取证管。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DESKTOP_ROOT = 'apps/sage-shell/src/product/app/desktop'
const COMMERCE_ROOT = 'apps/sage-shell/src/product/commerce'

/**
 * A3 核心 20 词（WP13.4）。卖家可见文案与技能执行正文（`SKILL.md` 方法体）共用同一份语义。
 * 技能方法体不是卖家可见面，新增的工程黑话词不得拿来校验它。
 */
export const A3_CORE_TERMS = Object.freeze([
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
  '经营流',
  '价值流',
  'CVS',
  'FLOW-',
  'SCN-',
  '九场景',
  '业务场景',
])

/** Wave H2-Desktop SANBAO-15/35 扩充的非契约卖家 UI 工程黑话词（只用于卖家可见文案与资产）。 */
export const SANBAO_UI_JARGON_TERMS = Object.freeze([
  'PID',
  'hash',
  'root-lock.json',
  '0600',
  'Seatbelt',
  'LaunchAgent',
  'LaunchAgents',
  'PKCE',
  'HMAC',
  'SKILL.md',
  'read_only',
  'partial_blocked',
  'RFC 8707',
  'Cron',
])

/** 卖家可见禁用词全集。命中即判红。 */
export const FORBIDDEN_TERMS = Object.freeze([...A3_CORE_TERMS, ...SANBAO_UI_JARGON_TERMS])

/** Wave U1 (ADR-0713) 新增卖家可见文案禁用规则：独立导出以兼容既有 34 词与 24 条 D04-05 契约计数。 */
export const WAVE_U1_FORBIDDEN_RULES = Object.freeze([
  { id: 'U1-UPPERCASE-CREDITS', term: 'Credits', pattern: /\bCredits\b/u },
  { id: 'U1-CONTEXT-BAR-TAG', term: '<sage_context_bar', pattern: /<sage_context_bar/iu },
  { id: 'U1-OUTPUT-GUIDELINE-TAG', term: '<sage_output_guideline', pattern: /<sage_output_guideline/iu },
  { id: 'U1-WAKERFLOW', term: 'WakerFlow', pattern: /\bWakerFlow\b/u },
  { id: 'U1-MAGPIE', term: 'Magpie', pattern: /\bMagpie\b/u },
  { id: 'U1-ULTRA-REVIEW', term: 'Ultra Review', pattern: /\bUltra Review\b/u },
  { id: 'U1-CASE-CONTROL', term: 'Case Control', pattern: /\bCase Control\b/u },
  { id: 'U1-SKILLS-ASSEMBLY', term: 'Skills装配', pattern: /Skills装配/u },
])

/** D04-05 卖家脱敏契约全量 24 条正则规则（对齐 sage-d04-05-seller-sanitization-v1.json Epoch 1.4：
 *  #1..#23 `hard_block`，`#24` `ui_warning`）。 */
export const D04_05_FORBIDDEN_RULES = Object.freeze([
  { id: 'RULE-STORE-ROUTE-CODE', severity: 'hard_block', pattern: /\bST-0[1-6]\b/u },
  { id: 'RULE-DOMAIN-CODE', severity: 'hard_block', pattern: /\bD(?:0[1-9]|10)(?:-\d{2})?\b/u },
  { id: 'RULE-SCENARIO-CODE', severity: 'hard_block', pattern: /\bSCN-[A-Z0-9-]+\b/u },
  { id: 'RULE-BVS-CODE', severity: 'hard_block', pattern: /\bBVS-\d{2}\b/u },
  { id: 'RULE-CVS-CODE', severity: 'hard_block', pattern: /\bCVS-\d{2}\b/u },
  { id: 'RULE-KNOWLEDGE-TIER', severity: 'hard_block', pattern: /\bK[0-8](?:[–-]K[0-8])?\b/u },
  { id: 'RULE-WORK-PACKAGE', severity: 'hard_block', pattern: /\bWP-[A-Z0-9-]+\b/u },
  { id: 'RULE-OPERATING-SCOPE-IDENT', severity: 'hard_block', pattern: /\bOperatingScope\b/u },
  { id: 'RULE-SPECIALIST-SEAT-ID', severity: 'hard_block', pattern: /\b(?:AGT-\d+|specialist-seat-\d+)\b/u },
  { id: 'RULE-MANAGEMENT-SEAT-ID', severity: 'hard_block', pattern: /\bMGT-\d+\b/u },
  { id: 'RULE-DUTY-SLOT-ID', severity: 'hard_block', pattern: /\b(?:DUTY-|SKILL-AGT-\d+-)[A-Z0-9-]*\b/u },
  { id: 'RULE-PLATFORM-PKG-ID', severity: 'hard_block', pattern: /\bP-\d+\b/u },
  { id: 'RULE-UNIFIED-DECISION-ID', severity: 'hard_block', pattern: /\bUD-\d+\b/u },
  { id: 'RULE-ARCHITECTURE-GAP-ID', severity: 'hard_block', pattern: /\bGAP-\d+\b/u },
  { id: 'RULE-LEGACY-AGENT-BRAND', severity: 'hard_block', pattern: /\b(?:SV-Agent|AD\s+Agent|AD-Growth)\b/u },
  { id: 'RULE-INTERNAL-SOURCE-REPO', severity: 'hard_block', pattern: /\b(?:paper_to_skills|paper2skills)\b/iu },
  { id: 'RULE-CLEANROOM-RED-SOURCE', severity: 'hard_block', pattern: /(?:\bBOS\b|\bSRC-015\b|众智之门)/u },
  { id: 'RULE-REAL-ASIN-LITERAL', severity: 'hard_block', pattern: /\bB0[A-Z0-9]{8}\b/u },
  // 新增的 6 条规则（v1.2；Epoch 1.4 中 #24 为 ui_warning）
  { id: 'RULE-OFFICIAL-REVIEW-ID', severity: 'hard_block', pattern: /\bORV-\d{8}-[A-Z0-9-]+\b/u },
  { id: 'RULE-INTERNAL-FLOW-ID', severity: 'hard_block', pattern: /\bFLOW-[A-Z0-9-]+\b/u },
  { id: 'RULE-MGT-SKILL-SLOT-ID', severity: 'hard_block', pattern: /\bSKILL-MGT-\d+-[A-Z0-9-]+\b/u },
  { id: 'RULE-SOURCE-CATALOG-ID', severity: 'hard_block', pattern: /\bSRC-\d{3,4}\b/u },
  { id: 'RULE-INTERNAL-COST-MICROS', severity: 'hard_block', pattern: /\bcost_micros\b/u },
  { id: 'RULE-INTERNAL-PROTOCOL-JARGON', severity: 'ui_warning', pattern: /\b(?:MCP|JSON-RPC|Cordis)\b/u },
])

/** D04-05 规则 severity 统计（Epoch 1.4：23 hard_block + 1 ui_warning）。 */
export const D04_05_RULE_SEVERITY_COUNTS = Object.freeze(
  D04_05_FORBIDDEN_RULES.reduce(
    (counts, rule) => ({ ...counts, [rule.severity]: counts[rule.severity] + 1 }),
    { hard_block: 0, ui_warning: 0 },
  ),
)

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

/** Folded technical-detail blocks may span lines; their whole body is whitelisted. */
const TECH_DETAIL_BLOCK = /<details\b[^>]*?(?:data-tech-detail\s*=\s*["']true["']|sage-tech-detail-flat)[^>]*>[\s\S]*?<\/details>/gu

/** 大写专名与易误伤英文短语按词边界匹配，避免子串噪声。 */
const WORD_BOUNDARY_TERMS = new Set([
  'Host', 'MCP', 'BVS', 'DSH', 'Harness', 'Provider', 'Apify', 'CVS',
  'PID', 'hash', 'root-lock.json', '0600', 'Seatbelt', 'LaunchAgent', 'LaunchAgents',
  'PKCE', 'HMAC', 'SKILL.md', 'read_only', 'partial_blocked', 'RFC 8707', 'Cron',
])

/** 跨境经营域里的纯结构 ID 值（如 ownerExpertIds 数组），属于代码数据而非卖家文案。 */
const COMMERCE_STRUCTURAL_LITERAL = /^(?:AGT-\d+|MGT-\d+|specialist-seat-\d+|SKILL-[A-Z0-9-]+)$/u

/**
 * 剥掉注释与 `data-reason` 属性值，剩下的就是候选文案面。
 *
 * 块注释按**等量换行**替换：把多行注释压成一行会让后面所有行号错位，而报错的行号是
 * 修复者唯一的定位依据。
 */
export function stripToVisibleCopy(source) {
  return source
    .replace(BLOCK_COMMENT, (comment) => '\n'.repeat(comment.split('\n').length - 1))
    .replace(TECH_DETAIL_BLOCK, (block) => '\n'.repeat(block.split('\n').length - 1))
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

    for (const match of line.matchAll(/>([^<>]*)</gu)) {
      // JSX text may embed `{expression}`; the literal parts on both sides are still seller copy.
      for (const chunk of (match[1] ?? '').split(/\{[^{}]*\}/u)) {
        const text = chunk.trim()
        if (text !== '') fragments.push({ line: lineNumber, text, kind: 'jsx-text' })
      }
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

/** 匹配文本命中的所有 D04-05 脱敏规则（附带 Epoch 1.4 severity）。 */
export function matchD0405Rules(text) {
  const hits = []
  for (const rule of D04_05_FORBIDDEN_RULES) {
    const matched = rule.pattern.exec(text)
    if (matched !== null) hits.push({ id: rule.id, severity: rule.severity, matched: matched[0] })
  }
  return hits
}

/** T-W8-01: the skill-catalog and preset-connector copy surfaces. Wave 7's DOM sweep found
 *  visible MCP / Apify strings here that the JSX-only scan could not see. Technical ids, catalog
 *  keys and the long-form `sop` execution text stay outside the range (see the header whitelist). */
export const SKILL_COPY_SURFACES = Object.freeze({
  displayNames: 'assets/experts/skill-display-names.json',
  manifest: 'assets/experts/paper2skills.json',
  displayTitles: 'apps/sage-shell/src/product/experts/skill-display-titles.ts',
  sopCatalogs: Object.freeze([
    'apps/sage-shell/src/product/experts/skill-sop-catalog-a.ts',
    'apps/sage-shell/src/product/experts/skill-sop-catalog-b.ts',
    'apps/sage-shell/src/product/experts/skill-sop-catalog-c.ts',
  ]),
  presetTemplates: 'apps/sage-shell/src/product/app/desktop/extensions/mcp-preset-templates.ts',
})

/** 转义后的 TS 字符串字面量还原为可读文本（只用于命中判定，不还原成代码）。 */
function unescapeTsLiteral(raw) {
  return raw.replace(/\\n/gu, ' ').replace(/\\"/gu, '"').replace(/\\'/gu, "'").replace(/\\\\/gu, '\\')
}

/** `Record<id, {title, summary, sop}>` 形态的目录：只取 title / summary。 */
function catalogEntryFragments(path, text) {
  const fragments = []
  const pattern = /^\s*"([^"]+)"\s*:\s*\{\s*"title"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/gmu
  for (const match of text.matchAll(pattern)) {
    const id = match[1]
    copyFragment(fragments, path, `${id}.title`, unescapeTsLiteral(match[2] ?? ''))
    copyFragment(fragments, path, `${id}.summary`, unescapeTsLiteral(match[3] ?? ''))
  }
  return fragments
}

/** `Record<id, "可见文案">` 形态的目录（Part C 摘要与生成的展示标题）。 */
function visibleRecordFragments(path, text) {
  const fragments = []
  const pattern = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$/gmu
  for (const match of text.matchAll(pattern)) {
    copyFragment(fragments, path, match[1], unescapeTsLiteral(match[2] ?? ''))
  }
  return fragments
}

/** 预设连接器模板：只取三项卖家可见文案。 */
function presetTemplateFragments(path, text) {
  const fragments = []
  const pattern = /^\s*(displayName|summary|setupNote)\s*:\s*'((?:[^'\\]|\\.)*)'/gmu
  let index = 0
  for (const match of text.matchAll(pattern)) {
    index += 1
    copyFragment(fragments, path, `${match[1]}#${String(index)}`, unescapeTsLiteral(match[2] ?? ''))
  }
  return fragments
}

/** 按文件名选择解析器；导出只为反向单测能直接注入文本（不落盘 fixture）。 */
export function extractSkillCopyFragments(relativePath, text) {
  if (relativePath === SKILL_COPY_SURFACES.displayTitles || relativePath.endsWith('skill-sop-catalog-c.ts')) {
    return visibleRecordFragments(relativePath, text)
  }
  if (relativePath === SKILL_COPY_SURFACES.presetTemplates) return presetTemplateFragments(relativePath, text)
  return catalogEntryFragments(relativePath, text)
}

/**
 * 收集技能目录与预设连接器的卖家可见标题/简介。
 *
 * 每个文件解析出 0 段文案都是 issue，不是空结果——射程静默缩小与「全部合规」长得一模一样。
 *
 * @param {string} repoRoot
 * @returns {{fragments: Array<{path: string, field: string, text: string}>, issues: string[]}}
 */
export function collectTerminologySkillCopy(repoRoot) {
  const fragments = []
  const issues = []
  const readText = (relativePath) => {
    const absolute = join(repoRoot, relativePath)
    if (!existsSync(absolute)) {
      issues.push(`${relativePath} 不存在`)
      return null
    }
    return readFileSync(absolute, 'utf8')
  }
  const readJson = (relativePath) => {
    const text = readText(relativePath)
    if (text === null) return null
    try {
      return JSON.parse(text)
    } catch (error) {
      issues.push(`${relativePath} 无法解析：${String(error?.message ?? error)}`)
      return null
    }
  }
  const requireFragments = (relativePath, collected) => {
    if (collected.length === 0) issues.push(`${relativePath} 未解析出任何用户可见文案——射程不得静默缩小`)
    fragments.push(...collected)
  }

  const displayNames = readJson(SKILL_COPY_SURFACES.displayNames)
  if (displayNames !== null) {
    const names = displayNames.names
    const collected = []
    if (names !== null && typeof names === 'object' && !Array.isArray(names)) {
      for (const [id, value] of Object.entries(names)) copyFragment(collected, SKILL_COPY_SURFACES.displayNames, id, value)
    }
    requireFragments(SKILL_COPY_SURFACES.displayNames, collected)
  }

  const manifest = readJson(SKILL_COPY_SURFACES.manifest)
  if (manifest !== null) {
    const collected = []
    for (const entry of Array.isArray(manifest.skills) ? manifest.skills : []) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      const id = String(entry.name ?? 'unknown')
      copyFragment(collected, SKILL_COPY_SURFACES.manifest, `${id}.title`, entry.title)
      copyFragment(collected, SKILL_COPY_SURFACES.manifest, `${id}.summaryZh`, entry.summaryZh)
    }
    requireFragments(SKILL_COPY_SURFACES.manifest, collected)
  }

  for (const relativePath of SKILL_COPY_SURFACES.sopCatalogs) {
    const text = readText(relativePath)
    if (text === null) continue
    requireFragments(relativePath, extractSkillCopyFragments(relativePath, text))
  }

  const displayTitles = readText(SKILL_COPY_SURFACES.displayTitles)
  if (displayTitles !== null) requireFragments(SKILL_COPY_SURFACES.displayTitles, visibleRecordFragments(SKILL_COPY_SURFACES.displayTitles, displayTitles))

  const presets = readText(SKILL_COPY_SURFACES.presetTemplates)
  if (presets !== null) requireFragments(SKILL_COPY_SURFACES.presetTemplates, presetTemplateFragments(SKILL_COPY_SURFACES.presetTemplates, presets))

  return { fragments, issues }
}

export function collectTerminologyFiles(repoRoot) {
  const collected = []
  for (const base of [DESKTOP_ROOT, COMMERCE_ROOT]) {
    const root = join(repoRoot, base)
    if (!existsSync(root)) continue
    for (const entry of readdirSync(root, { recursive: true })) {
      if (!SOURCE_FILE.test(entry) || TEST_FILE.test(entry)) continue
      const absolute = join(root, entry)
      collected.push({
        path: relative(repoRoot, absolute).split('\\').join('/'),
        text: readFileSync(absolute, 'utf8'),
      })
    }
  }
  return collected.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** T-W6-03: the user-visible copy fields of the registry assets. Technical ids, skill ids, file
 *  paths, package names, install specs, URLs and status enums stay outside this list — they are
 *  data, not seller copy, and scanning them would either false-positive or bury a real hit. */
const EXPERT_REGISTRY_COPY_FIELDS = Object.freeze([
  'alias', 'display_alias', 'title', 'mission', 'display_mission', 'personality', 'principle', 'soulDigest',
])
const EXPERT_KB_COPY_FIELDS = Object.freeze(['displayName', 'unavailableFallbackText'])
const PLUGIN_ENTRY_COPY_FIELDS = Object.freeze(['displayName', 'summary', 'ecomReason', 'category', 'peerNote', 'permissions'])
const PLUGIN_OWNER_COPY_FIELDS = Object.freeze(['expertAlias', 'expertTitle'])

function copyFragment(fragments, path, field, value) {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (text === '') return
  fragments.push({ path, field, text })
}

/**
 * Collect the seller-visible strings from `assets/experts/*.json` and the plugin-market registry.
 *
 * A file that cannot be read is an issue, never an empty result: the caller turns it into a red
 * gate, because a scanning range that silently shrank is indistinguishable from a clean result.
 *
 * @param {string} repoRoot
 * @returns {{fragments: Array<{path: string, field: string, text: string}>, issues: string[]}}
 */
export function collectTerminologyAssetCopy(repoRoot) {
  const fragments = []
  const issues = []
  const readJson = (relativePath) => {
    const absolute = join(repoRoot, relativePath)
    if (!existsSync(absolute)) {
      issues.push(`${relativePath} 不存在`)
      return null
    }
    try {
      return JSON.parse(readFileSync(absolute, 'utf8'))
    } catch (error) {
      issues.push(`${relativePath} 无法解析：${String(error?.message ?? error)}`)
      return null
    }
  }

  const experts = readJson('assets/experts/expert-registry.json')
  if (experts !== null) {
    for (const expert of Array.isArray(experts.experts) ? experts.experts : []) {
      if (expert === null || typeof expert !== 'object' || Array.isArray(expert)) continue
      const hasDisplayMission = typeof expert.display_mission === 'string' && expert.display_mission.trim() !== ''
      for (const field of EXPERT_REGISTRY_COPY_FIELDS) {
        if (hasDisplayMission && (field === 'mission' || field === 'soulDigest')) continue
        copyFragment(fragments, 'assets/experts/expert-registry.json', `${String(expert.id ?? 'unknown')}.${field}`, expert[field])
      }
    }
  }

  const recommendations = readJson('assets/experts/expert-kb-recommendations.json')
  if (recommendations !== null) {
    for (const entry of Array.isArray(recommendations.recommendations) ? recommendations.recommendations : []) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      const ref = String(entry.serverName ?? 'unknown')
      for (const field of EXPERT_KB_COPY_FIELDS) copyFragment(fragments, 'assets/experts/expert-kb-recommendations.json', `${ref}.${field}`, entry[field])
      for (const [index, seat] of (Array.isArray(entry.seats) ? entry.seats : []).entries()) {
        if (seat === null || typeof seat !== 'object' || Array.isArray(seat)) continue
        copyFragment(fragments, 'assets/experts/expert-kb-recommendations.json', `${ref}.seats[${String(index)}].rationale`, seat.rationale)
      }
    }
  }

  const plugins = readJson('assets/plugin-market/plugin-market-registry.json')
  if (plugins !== null) {
    for (const entry of Array.isArray(plugins.entries) ? plugins.entries : []) {
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      const ref = String(entry.id ?? 'unknown')
      for (const field of PLUGIN_ENTRY_COPY_FIELDS) copyFragment(fragments, 'assets/plugin-market/plugin-market-registry.json', `${ref}.${field}`, entry[field])
      for (const [index, credential] of (Array.isArray(entry.credentials) ? entry.credentials : []).entries()) {
        copyFragment(fragments, 'assets/plugin-market/plugin-market-registry.json', `${ref}.credentials[${String(index)}]`, credential)
      }
      if (entry.ownerExpert !== null && typeof entry.ownerExpert === 'object' && !Array.isArray(entry.ownerExpert)) {
        for (const field of PLUGIN_OWNER_COPY_FIELDS) copyFragment(fragments, 'assets/plugin-market/plugin-market-registry.json', `${ref}.ownerExpert.${field}`, entry.ownerExpert[field])
      }
    }
  }

  return { fragments, issues }
}

/** 该文件是否是文案字典。 */
export function isDictionaryFile(path) {
  return TERMINOLOGY_DICTIONARIES.some((entry) => path.endsWith(entry))
}

/** 该文件是否属于跨境经营域文案源（按字典式字符串面扫描）。 */
export function isCommerceFile(path) {
  return path.startsWith(`${COMMERCE_ROOT}/`)
}

/**
 * @param {{files: Array<{path: string, text: string}>, assets?: Array<{path: string, field: string, text: string}>, assetIssues?: string[]}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkUiTerminology({ files, assets = [], assetIssues = [] }) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${DESKTOP_ROOT} 下读不到任何卖家可见源文件——空射程不得判绿`],
      warnings: [],
      note: 'scanned 0 files',
    }
  }
  const violations = []
  const warnings = []
  let scannedFragments = 0
  let dictionaryCount = 0
  for (const issue of assetIssues) {
    violations.push(`资产文案门禁无法读取——${issue}——空射程不得判绿`)
  }
  for (const file of files) {
    const dictionary = isDictionaryFile(file.path)
    const commerce = isCommerceFile(file.path)
    if (dictionary) dictionaryCount += 1
    const fragments = extractVisibleCopy(file.text, { dictionary: dictionary || commerce })
    scannedFragments += fragments.length
    for (const fragment of fragments) {
      if (commerce && COMMERCE_STRUCTURAL_LITERAL.test(fragment.text)) continue
      for (const term of FORBIDDEN_TERMS) {
        if (!containsTerm(fragment.text, term)) continue
        violations.push(
          `卖家可见文案含禁用词「${term}」：${file.path}:${String(fragment.line)}（${fragment.kind}）→ ${fragment.text.slice(0, 70)}`
          + '——技术标识只许进 data-reason 属性或默认折叠诊断区',
        )
      }
      for (const hit of matchD0405Rules(fragment.text)) {
        const message = `卖家可见文案命中 D04-05 脱敏规则 [${hit.id}]（${hit.severity}）「${hit.matched}」：${file.path}:${String(fragment.line)}（${fragment.kind}）→ ${fragment.text.slice(0, 70)}`
          + '——技术标识只许进 data-reason 属性或默认折叠诊断区'
        violations.push(message)
        if (hit.severity === 'ui_warning') warnings.push(message)
      }
      for (const rule of WAVE_U1_FORBIDDEN_RULES) {
        if (rule.pattern.source.startsWith('<')) continue
        const matched = rule.pattern.exec(fragment.text)
        if (matched === null) continue
        violations.push(
          `卖家可见文案命中 Wave U1 禁用规则 [${rule.id}]「${matched[0]}」：${file.path}:${String(fragment.line)}（${fragment.kind}）→ ${fragment.text.slice(0, 70)}`
          + '——请改为卖家可理解文案（单位统一小写 credits，内部标签与代号不得透出）',
        )
      }
    }
    // Tag-leak rules (<sage_context_bar / <sage_output_guideline) cannot rely on `>([^<>]*)<`
    // because the tag itself contains `<` and `>`; scan stripped lines excluding regex calls.
    const rawClean = stripToVisibleCopy(file.text)
    for (const [index, line] of rawClean.split('\n').entries()) {
      if (TECH_DETAIL_MARKERS.some((marker) => line.includes(marker))) continue
      if (/\.replace\(\/|\.match\(\/|\.test\(\/|\.exec\(\//u.test(line)) continue
      for (const rule of WAVE_U1_FORBIDDEN_RULES) {
        if (!rule.pattern.source.startsWith('<')) continue
        const matched = rule.pattern.exec(line)
        if (matched === null) continue
        violations.push(
          `卖家可见文案命中 Wave U1 禁用规则 [${rule.id}]「${matched[0]}」：${file.path}:${String(index + 1)}（raw-tag）→ ${line.trim().slice(0, 70)}`
          + '——请改为卖家可理解文案（单位统一小写 credits，内部标签与代号不得透出）',
        )
      }
    }
  }
  for (const asset of assets) {
    for (const term of FORBIDDEN_TERMS) {
      if (!containsTerm(asset.text, term)) continue
      violations.push(
        `卖家可见资产文案含禁用词「${term}」：${asset.path}#${asset.field} → ${asset.text.slice(0, 70)}`
        + '——技术标识只许进 data-reason 属性或默认折叠诊断区',
      )
    }
    for (const hit of matchD0405Rules(asset.text)) {
      const message = `卖家可见资产文案命中 D04-05 脱敏规则 [${hit.id}]（${hit.severity}）「${hit.matched}」：${asset.path}#${asset.field} → ${asset.text.slice(0, 70)}`
        + '——技术标识只许进 data-reason 属性或默认折叠诊断区'
      violations.push(message)
      if (hit.severity === 'ui_warning') warnings.push(message)
    }
    for (const rule of WAVE_U1_FORBIDDEN_RULES) {
      const matched = rule.pattern.exec(asset.text)
      if (matched === null) continue
      violations.push(
        `卖家可见资产文案命中 Wave U1 禁用规则 [${rule.id}]「${matched[0]}」：${asset.path}#${asset.field} → ${asset.text.slice(0, 70)}`
        + '——请改为卖家可理解文案（单位统一小写 credits，内部标签与代号不得透出）',
      )
    }
  }
  return {
    passed: violations.length === 0,
    violations,
    warnings,
    note: `扫描 ${String(files.length)} 个源文件（含 ${String(dictionaryCount)} 份文案字典与 commerce 文案源）、${String(scannedFragments)} 段卖家可见文案，`
      + `${String(assets.length)} 个资产可见字段；`
      + `${String(FORBIDDEN_TERMS.length)} 个禁用词 + ${String(D04_05_FORBIDDEN_RULES.length)} 条 D04-05 脱敏规则`
      + `（${String(D04_05_RULE_SEVERITY_COUNTS.hard_block)} hard_block + ${String(D04_05_RULE_SEVERITY_COUNTS.ui_warning)} ui_warning）`
      + ` + ${String(WAVE_U1_FORBIDDEN_RULES.length)} 条 Wave U1 规则；`
      + `UI 提示 ${String(warnings.length)} 条；`
      + '白名单：data-reason 属性、[data-tech-detail="true"]、.sage-tech-detail-flat、代码标识符、IPC 通道名、路径、测试文件、commerce 纯结构 ID 值、资产技术字段（ID / skillId / installSpec / 状态枚举）',
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repoRoot = resolve(import.meta.dirname, '../..')
  const assetCopy = collectTerminologyAssetCopy(repoRoot)
  const skillCopy = collectTerminologySkillCopy(repoRoot)
  const result = checkUiTerminology({
    files: collectTerminologyFiles(repoRoot),
    assets: [...assetCopy.fragments, ...skillCopy.fragments],
    assetIssues: [...assetCopy.issues, ...skillCopy.issues],
  })
  console.log(result.note)
  if (!result.passed) {
    for (const v of result.violations) console.error(v)
    process.exit(1)
  }
}
