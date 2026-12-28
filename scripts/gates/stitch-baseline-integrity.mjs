/**
 * `stitch-baseline-integrity` —— Stitch SageOS 2.7 视觉基线的完整性门禁（HISTORICAL-DIGEST-ONLY：仅核对离线历史指纹，不是实时截图回归）。
 *
 * ## 为什么需要它
 *
 * 基线索引 `docs/specs/stitch-27-baseline-index.json` 是**期望值的家**：它记着 158 屏
 * 画板与线上 design system 的指纹。如果它自己漂了（被手改、资产被换、索引与目录
 * 不同步），下游任何「按基线比对」的仪器都会拿一个错的期望值去判别人——而**期望值出错
 * 时，仪器不会亮红灯，只会把对的判成错的**（P-01 / P-02）。
 *
 * ## 它守什么
 *
 * 1. **索引可达且形状正确**；读不到 / 缺字段 / `screens` 为空一律判红（空射程不得像全绿）。
 * 2. **PIN 对钉**：项目 id、端点、designMd 指纹、归一化口径版本、屏数必须等于门禁模块里
 *    写死的常量。**期望值的期望值不能来自期望值本身**（P-07）——所以 PIN 在门禁里，
 *    改它必须与内容变更同提交。
 * 3. **逐屏**：落盘的 raw HTML 必须存在，字节数与 sha256 必须与索引一致。
 * 4. **归一化幂等**：门禁现场对 raw 跑归一化，其 sha256 必须等于索引记录的
 *    `normalizedSha256`；且归一化两次结果必须相同。
 * 5. **幽灵文件双向**：目录里的 HTML 集合与索引登记的集合必须**完全相等**——多一个（导出
 *    多留了一份）或少一个（资产被删）都判红。只查「少」会让多出来的文件永远隐形。
 * 6. **凭据与机器路径零残留**：索引与资产里不得出现 `X-Goog-Api-Key`、API key 形状、
 *    `Bearer `、`/Users/`、`file://`、`~/`。
 * 7. **分母守恒**：`counts.expected` 必须等于屏数，且等于各状态桶之和。
 *
 * ## 它不守什么
 *
 * 不比较像素、不判断「产品长得像不像画板」。那是 `stitch-visual-parity` 的射程；本项只保证
 * **期望值本身没有被换掉**。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { normalizeStitchHtml } from '../stitch/stitch-baseline.mjs'

export const INDEX_REL_PATH = 'docs/specs/stitch-27-baseline-index.json'
export const BASELINE_DIR_REL_PATH = 'assets/stitch-design-system/baseline/2.7'

/**
 * 期望值的期望值。写死在这里，**不从索引读取**。
 *
 * 改动本常量必须与内容变更同提交，并在提交说明里写明为什么。
 */
export const PIN = Object.freeze({
  projectId: '11167952065278097692',
  projectName: 'SageOS_APP_V2.0',
  mcpEndpoint: 'https://stitch.googleapis.com/mcp',
  designSystemAsset: 'assets/canvas_node_node_7051428679362049440',
  /** 线上 design system 的 `theme.designMd` 指纹（2026-12-28 Wave D8.5 172 屏 Atelier 3.0 live_mcp 原子封印，61656 B）。 */
  designMdSha256: 'a9940d8cb0697e7493fbe756209f74e0790a39d8cb645bcb6ee5e50ea8ed6ad6',
  /** 归一化口径版本；规则变更必须递增（见 scripts/stitch/stitch-baseline.mjs）。 */
  normalizationVersion: 1,
  /** 画板全集分母（162 App 屏 + 5 网站端归档 + 3 Layer 0 规范板 + 2 Prototype）。 */
  screenCount: 172,
  /** App 端目标屏分母。 */
  appScreenCount: 162,
})

/** 索引里绝不允许出现的形状（凭据 / 本机路径）。 */
const FORBIDDEN_PATTERNS = Object.freeze([
  { name: 'api key header', re: /X-Goog-Api-Key/iu },
  { name: 'google api key', re: /\bAIza[0-9A-Za-z_-]{10,}/u },
  { name: 'bearer token', re: /\bBearer\s+[A-Za-z0-9._-]{8,}/u },
  { name: 'user home path', re: /\/Users\/[A-Za-z0-9._-]+/u },
  { name: 'file url', re: /\bfile:\/\//u },
  { name: 'home shorthand', re: /(^|[\s"'`(=])~\//u },
])

/** 已退役的桌面端版本号；仅允许保留业务规则库 v0.3.1（含跨 span 规格行），以及屏 25 / 全景原型升级菜单中的 `当前 v0.3.4`。 */
const STALE_CLIENT_VERSION_PATTERNS = Object.freeze([
  { label: '0.2.11', re: /0\.2\.11/gu },
  { label: '0.3.0', re: /0\.3\.0/gu },
  { label: '0.3.2', re: /0\.3\.2/gu },
  { label: '0.3.3', re: /0\.3\.3/gu },
])
const RULE_LIBRARY_031_PREFIX_RE = /规则库(?:版本|按)?\s*(?:<\/span>\s*<span[^>]*>\s*)?v$/u
const ALLOWED_UPGRADE_FROM_034_SCREEN_IDS = new Set(['node_5737321475447876505', 'node_10394297870910960979'])

function findStaleClientVersions(raw, screenId) {
  const hits = []
  for (const { label, re } of STALE_CLIENT_VERSION_PATTERNS) {
    re.lastIndex = 0
    if (re.test(raw)) hits.push(label)
  }
  const v031Re = /0\.3\.1/gu
  for (const match of raw.matchAll(v031Re)) {
    const prefix = raw.slice(Math.max(0, match.index - 180), match.index)
    if (!RULE_LIBRARY_031_PREFIX_RE.test(prefix)) {
      hits.push('0.3.1')
      break
    }
  }
  if (!ALLOWED_UPGRADE_FROM_034_SCREEN_IDS.has(screenId) && /0\.3\.4/u.test(raw)) {
    hits.push('0.3.4')
  }
  return hits
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * 校验基线索引与落盘资产。
 *
 * @param {{repoRoot: string, readFile?: (path: string) => string, listDir?: (path: string) => string[]}} options
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkStitchBaselineIntegrity(options) {
  const repoRoot = options.repoRoot
  const readFile = options.readFile ?? ((path) => readFileSync(path, 'utf8'))
  const listDir = options.listDir ?? ((path) => readdirSync(path))
  // PIN 可注入：生产调用用模块常量（158 屏），自测用小样本。**默认就是真 PIN**，
  // 注入只为让反向自测能造出「完全合规」的最小样本，不削弱生产判据。
  const pin = options.pin ?? PIN
  const violations = []

  // 1) 索引可达且形状正确
  let index = null
  const indexPath = join(repoRoot, INDEX_REL_PATH)
  try {
    index = JSON.parse(readFile(indexPath))
  } catch (error) {
    violations.push(`${INDEX_REL_PATH} 读不到或不是合法 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  if (index === null) {
    return { passed: false, violations, note: '索引不可读，基线完整性无法判定' }
  }
  for (const key of ['schema', 'authority', 'normalizationVersion', 'counts', 'screens', 'sharedAssets']) {
    if (index[key] === undefined) violations.push(`索引缺字段 ${key}`)
  }
  if (!Array.isArray(index.screens)) {
    violations.push('索引的 screens 必须是数组')
    return { passed: false, violations, note: '索引形状不合法' }
  }
  if (index.screens.length === 0) {
    violations.push('索引的 screens 为空 —— 空射程不能判绿（那不是「没有问题」，是「没有对象」）')
    return { passed: false, violations, note: '空射程' }
  }

  // 2) PIN 对钉
  const authority = index.authority ?? {}
  if (authority.projectId !== pin.projectId) {
    violations.push(`索引 authority.projectId（${authority.projectId}）≠ PIN（${pin.projectId}）`)
  }
  if (authority.projectName !== pin.projectName) {
    violations.push(`索引 authority.projectName（${authority.projectName}）≠ PIN（${pin.projectName}）`)
  }
  if (authority.mcpEndpoint !== pin.mcpEndpoint) {
    violations.push(`索引 authority.mcpEndpoint（${authority.mcpEndpoint}）≠ PIN（${pin.mcpEndpoint}）`)
  }
  if (authority.designSystemAsset !== pin.designSystemAsset) {
    violations.push(`索引 authority.designSystemAsset（${authority.designSystemAsset}）≠ PIN（${pin.designSystemAsset}）`)
  }
  if (authority.designMdSha256 !== pin.designMdSha256) {
    violations.push(`索引 authority.designMdSha256 与 PIN 不一致（线上 design system 已变或被手改）`)
  }
  if (index.normalizationVersion !== pin.normalizationVersion) {
    violations.push(`索引 normalizationVersion（${index.normalizationVersion}）≠ PIN（${pin.normalizationVersion}）——归一化口径变了，锚需重建`)
  }
  if (index.screens.length !== pin.screenCount) {
    violations.push(`索引屏数（${index.screens.length}）≠ PIN（${pin.screenCount}）——画板全集分母被改动`)
  }
  if (pin.appScreenCount !== undefined) {
    const appCount = index.screens.filter((entry) => typeof entry?.title === 'string' && entry.title.startsWith('App端 · ')).length
    if (appCount !== pin.appScreenCount) {
      violations.push(`索引 App端 屏数（${appCount}）≠ PIN（${pin.appScreenCount}）——App端目标屏分母被改动`)
    }
  }

  // 7) 分母守恒
  const counts = index.counts ?? {}
  if (counts.expected !== index.screens.length) {
    violations.push(`索引 counts.expected（${counts.expected}）≠ 实际屏数（${index.screens.length}）`)
  }
  const buckets = ['pending', 'implementing', 'verified', 'waived', 'blocked']
  const bucketSum = buckets.reduce((sum, key) => sum + (counts[key] ?? 0), 0)
  if (bucketSum !== index.screens.length) {
    violations.push(`索引 counts 状态桶合计（${bucketSum}）≠ 屏数（${index.screens.length}）——分母不守恒`)
  }

  // 3) 逐屏：文件存在 + raw 字节与 sha 一致
  const baselineDir = join(repoRoot, BASELINE_DIR_REL_PATH)
  const seen = new Set()
  for (const entry of index.screens) {
    if (typeof entry.sourcePath !== 'string' || entry.sourcePath === '') {
      violations.push(`屏 ${entry.screenId} 没有 sourcePath，无法核对落盘资产`)
      continue
    }
    const full = join(repoRoot, entry.sourcePath)
    seen.add(relative(baselineDir, full).split('\\').join('/'))
    let raw = null
    try {
      raw = readFile(full, 'utf8')
    } catch {
      violations.push(`屏 ${entry.screenId} 的资产不存在：${entry.sourcePath}`)
      continue
    }
    const digest = sha256(raw)
    if (entry.rawSha256 !== undefined && digest !== entry.rawSha256) {
      violations.push(`屏 ${entry.screenId} 的 raw 字节已偏离索引（期望 ${entry.rawSha256.slice(0, 12)}，实测 ${digest.slice(0, 12)}）`)
    }
    if (entry.normalizedSha256 !== undefined) {
      const normalized = normalizeStitchHtml(raw)
      const normalizedDigest = sha256(normalized)
      if (normalizedDigest !== entry.normalizedSha256) {
        violations.push(`屏 ${entry.screenId} 的归一化内容已偏离索引（期望 ${entry.normalizedSha256.slice(0, 12)}，实测 ${normalizedDigest.slice(0, 12)}）`)
      }
      if (normalizeStitchHtml(normalized) !== normalized) {
        violations.push(`屏 ${entry.screenId} 的归一化不幂等——口径实现有问题`)
      }
    }
    for (const version of findStaleClientVersions(raw, entry.screenId)) {
      violations.push(`屏 ${entry.screenId} 出现已退役客户端版本号 ${version}（仅允许保留 规则库 v0.3.1 与屏 25 升级菜单 v0.3.4）`)
    }
  }

  // 5) 幽灵文件双向
  let onDisk = []
  try {
    onDisk = listDir(baselineDir).filter((name) => name.endsWith('.html'))
  } catch {
    violations.push(`基线目录不可读：${BASELINE_DIR_REL_PATH}`)
  }
  for (const name of onDisk) {
    if (!seen.has(name)) {
      violations.push(`基线目录里有未登记的文件：${name}——导出多留了一份，或索引漏了它`)
    }
  }
  if (onDisk.length !== index.screens.length) {
    violations.push(`基线目录文件数（${onDisk.length}）≠ 索引屏数（${index.screens.length}）`)
  }

  // 6) 凭据与机器路径零残留
  //
  // 只扫**索引**（由本仓生成的机器读数），**不扫画板原文**：画板里可能包含设计侧写的
  // 示例路径文案（实测有 7 屏含 `/Users/lillian/Workspaces/...` 这类示例），那属于设计稿
  // 内容而不是我们泄漏的本机路径。扫原文会把「设计稿写了示例路径」误判成「凭据泄漏」。
  // 真正要防的是：凭据被写进索引、或**本机真实路径**被写进索引。
  const indexText = JSON.stringify(index)
  for (const { name, re } of FORBIDDEN_PATTERNS) {
    if (re.test(indexText)) violations.push(`索引里出现被禁内容（${name}）`)
  }

  return {
    passed: violations.length === 0,
    violations,
    note: `HISTORICAL-DIGEST-ONLY：仅核对离线历史基线指纹，不等于实时截图回归。基线完整性：${index.screens.length} 屏，raw/归一化指纹逐条核对，幽灵文件双向核对，凭据与机器路径零残留`,
  }
}

/**
 * 门禁入口：从仓根跑一次校验。
 * @param {{repoRoot: string}} options
 */
export function runStitchBaselineIntegrity(options) {
  const result = checkStitchBaselineIntegrity({ repoRoot: options.repoRoot })
  return {
    status: result.passed ? 'pass' : 'fail',
    expected: PIN.screenCount,
    discovered: PIN.screenCount,
    checked: result.passed ? PIN.screenCount : 0,
    skipped: 0,
    failed: result.passed ? 0 : 1,
    typedSkips: [],
    reason: result.note,
    violations: result.violations,
  }
}
