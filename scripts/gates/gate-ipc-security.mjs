/**
 * IPC 安全门禁（ADR-0652 D7 / T-W0-04）。
 *
 * ## 为什么需要它
 *
 * `path-jail.ts` 只有在被调用时才起作用。LobsterAI 的 `CVE-2026-108156`（路径删除）不是
 * 守卫不存在，而是守卫没有盖住每一个入口。本项静态核验票据 `T-W0-04` 指定的两条：
 * 文件写/删 IPC 路由均经 `assertSafePath` 保护，且无未受控的代理覆写。
 *
 * ## 判据（严格按 T-W0-04 票据的两条，不扩）
 *
 * 1. **写/删路径守卫**：射程内凡有写/删文件系统调用（含同步 fs 原语与 `node:fs/promises` 异步写/删原语），
 *    所在模块必须 import `main/security/path-jail.js` 的 `assertSafePath`。
 * 2. **无未受控代理覆写**：触及代理环境变量的写操作必须经过 `resolveProxyForUrl` 或
 *    `parseChromiumProxyString`。
 *
 * **出站 SSRF 不在本项射程**。票据只要求上面两条；`ssrf-guard.ts` 的覆盖由它自己的单测
 * （`test/wave0-security.spec.ts`）证明，本项不重复判。2026-12-12 实测：把出站规则加进来
 * 会判红 `inbox-provider-feishu-ws.ts` —— 那里 `fetch` 的目标是硬编码常量
 * `https://open.feishu.cn/callback/ws/endpoint`，不是 IPC 入参，不属本项射程。
 *
 * ## 扫描范围：只扫 IPC 边界，不扫内部存储
 *
 * 2026-12-12 实测：把 `main/` 全部 251 个文件当射程会报 30 项，其中绝大多数是内部 store
 * 对**自己固定路径**的写入（`root-lock.json`、`session-vault.sealed.v1`、遥测落盘）。那些
 * 路径不是 IPC 入参，`ADR-0580` 的 `DATA_FILES` 已给它们唯一字面量家，`root-identity.ts`
 * 已给它们 canonical 判定 —— 把它们判红会让这项校验被当成噪声关掉。
 *
 * 本项只扫**接收 IPC 入参**的模块：文件里出现 `request.body` / `payload` / `ServiceRequest`
 * 等入参形态，或位于 `main/app-service*.ts` / `main/index.ts` 派发层。
 *
 * ## 本项不检查什么（诚实写清楚）
 *
 * 数据流。本项只判「守卫是否在这个文件里被 import」，不追踪某个具体调用是否真的走了守卫。
 * 一个 import 了守卫却绕过它的调用点，本项看不见 —— 那是 review 的射程。
 * 内部 store 的固定路径写入不在本项射程内。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const SOURCE_ROOT = 'apps/sage-shell/src/main'

/** IPC 派发层：这些文件天然在射程内。 */
const DISPATCH_FILES = /\b(?:app-service(?:-(?:effects|options|verdicts|inbox-runners))?|index)\.ts$/u

/** IPC 入参形态。出现任一即视为接收 IPC 入参的模块。 */
const IPC_INPUT_SHAPE = /\b(?:request\.body|ServiceRequest|serviceJson\(|payload\??\.)/u

const PATH_GUARD_IMPORT = /from\s+['"][^'"]*security\/path-jail\.js['"]/u
const PATH_GUARD_NAME = /\bassertSafePath\b/u

const PROXY_GUARD_NAME = /\b(?:resolveProxyForUrl|parseChromiumProxyString)\b/u

/** 同步写/删文件系统调用。 */
const SYNC_WRITE_CALLS = /\b(?:unlinkSync|rmSync|writeFileSync|renameSync|copyFileSync|appendFileSync|truncateSync)\s*\(/gu

/** `fs/promises` 异步写/删原语（与同步原语对齐，另含 cp）。 */
const ASYNC_WRITE_PRIMITIVES = Object.freeze([
  'appendFile',
  'copyFile',
  'cp',
  'rename',
  'rm',
  'truncate',
  'unlink',
  'writeFile',
])
const ASYNC_WRITE_PRIMITIVE_SET = new Set(ASYNC_WRITE_PRIMITIVES)
const ASYNC_WRITE_PRIMITIVE_ALT = ASYNC_WRITE_PRIMITIVES.join('|')

const FS_PROMISES_NAMED_IMPORT_RE = /import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*['"](?:node:)?fs\/promises['"]/gu
const FS_PROMISES_NAMESPACE_IMPORT_RE = /import\s+(?:\*\s+as\s+([A-Za-z_$][\w$]*)|([A-Za-z_$][\w$]*))\s+from\s*['"](?:node:)?fs\/promises['"]/gu
const NODE_FS_NAMED_IMPORT_RE = /import\s*(?:type\s+)?\{([^}]*)\}\s*from\s*['"](?:node:)?fs['"]/gu
const NODE_FS_DEFAULT_IMPORT_RE = /import\s+([A-Za-z_$][\w$]*)\s+from\s*['"](?:node:)?fs['"]/gu

/** 代理环境变量写操作。 */
const PROXY_ENV_WRITE = /\b(?:HTTPS_PROXY|HTTP_PROXY|ALL_PROXY|https_proxy|http_proxy|all_proxy)\b/u

const SOURCE_FILE = /\.ts$/u
const TEST_FILE = /\.spec\.ts$/u

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu
const LINE_COMMENT = /\/\/[^\n]*/gu

function stripComments(source) {
  return source.replace(BLOCK_COMMENT, ' ').replace(LINE_COMMENT, '')
}

/** 该文件是否在 IPC 边界射程内。 */
export function isIpcBoundaryFile(path, text) {
  if (DISPATCH_FILES.test(path)) return true
  return IPC_INPUT_SHAPE.test(stripComments(text))
}

export function collectIpcSecurityFiles(repoRoot) {
  const root = join(repoRoot, SOURCE_ROOT)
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
    .filter((file) => isIpcBoundaryFile(file.path, file.text))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

/**
 * 找出 `fs/promises` 异步写/删原语调用位置。
 *
 * 必须按 import 绑定识别具体原语，不能裸匹配 `rename(` / `unlink(`：IPC 边界文件里存在
 * `options.rename(...)`、`matterLinks.unlink(...)` 等非文件系统方法调用，裸正则会把正常
 * 业务方法误报成文件写/删（2026-12-12 同类噪声教训见文件头）。
 */
function collectAsyncWriteCallIndexes(clean) {
  const namedLocals = new Set()
  const namespaceLocals = new Set()
  const fsDefaultLocals = new Set()

  FS_PROMISES_NAMED_IMPORT_RE.lastIndex = 0
  for (const match of clean.matchAll(FS_PROMISES_NAMED_IMPORT_RE)) {
    for (const rawSpec of match[1].split(',')) {
      const spec = rawSpec.trim().replace(/^type\s+/u, '')
      if (spec === '') continue
      const [imported, alias] = spec.split(/\s+as\s+/u).map((part) => part.trim())
      const local = alias ?? imported
      if (ASYNC_WRITE_PRIMITIVE_SET.has(imported) && local) namedLocals.add(local)
    }
  }

  FS_PROMISES_NAMESPACE_IMPORT_RE.lastIndex = 0
  for (const match of clean.matchAll(FS_PROMISES_NAMESPACE_IMPORT_RE)) {
    const local = match[1] ?? match[2]
    if (local) namespaceLocals.add(local)
  }

  NODE_FS_NAMED_IMPORT_RE.lastIndex = 0
  for (const match of clean.matchAll(NODE_FS_NAMED_IMPORT_RE)) {
    for (const rawSpec of match[1].split(',')) {
      const spec = rawSpec.trim().replace(/^type\s+/u, '')
      if (spec === '') continue
      const [imported, alias] = spec.split(/\s+as\s+/u).map((part) => part.trim())
      const local = alias ?? imported
      if (imported === 'promises' && local) namespaceLocals.add(local)
    }
  }

  NODE_FS_DEFAULT_IMPORT_RE.lastIndex = 0
  for (const match of clean.matchAll(NODE_FS_DEFAULT_IMPORT_RE)) {
    if (match[1]) fsDefaultLocals.add(match[1])
  }

  const indexes = new Set()
  const collect = (pattern) => {
    for (const match of clean.matchAll(pattern)) indexes.add(match.index ?? 0)
  }
  for (const local of namedLocals) {
    collect(new RegExp(`(?<![.\\w$])${escapeRegExp(local)}\\s*\\(`, 'gu'))
  }
  if (namespaceLocals.size > 0) {
    const aliases = [...namespaceLocals].map(escapeRegExp).join('|')
    collect(new RegExp(`(?<![.\\w$])(?:${aliases})\\.(?:${ASYNC_WRITE_PRIMITIVE_ALT})\\s*\\(`, 'gu'))
  }
  if (fsDefaultLocals.size > 0) {
    const aliases = [...fsDefaultLocals].map(escapeRegExp).join('|')
    collect(new RegExp(`(?<![.\\w$])(?:${aliases})\\.promises\\.(?:${ASYNC_WRITE_PRIMITIVE_ALT})\\s*\\(`, 'gu'))
  }
  return [...indexes].sort((a, b) => a - b)
}

/**
 * @param {{files: Array<{path: string, text: string}>}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkIpcSecurity({ files }) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${SOURCE_ROOT} 下读不到任何 IPC 边界源文件——空射程不得判绿`],
      note: 'scanned 0 files',
    }
  }
  const violations = []
  let writeCallSites = 0

  for (const file of files) {
    const clean = stripComments(file.text)

    SYNC_WRITE_CALLS.lastIndex = 0
    const syncMatches = [...clean.matchAll(SYNC_WRITE_CALLS)]
    const asyncIndexes = collectAsyncWriteCallIndexes(clean)
    const writeCallCount = syncMatches.length + asyncIndexes.length
    if (writeCallCount > 0) {
      writeCallSites += writeCallCount
      const guarded = PATH_GUARD_IMPORT.test(clean) && PATH_GUARD_NAME.test(clean)
      if (!guarded) {
        const firstIndex = syncMatches[0]?.index ?? asyncIndexes[0] ?? 0
        const asyncNote = asyncIndexes.length > 0
          ? `（含 ${String(asyncIndexes.length)} 处 fs/promises 异步写/删调用）`
          : ''
        violations.push(
          `写/删 IPC 路由未经 assertSafePath 保护：${file.path}:${String(lineOf(clean, firstIndex))}`
          + `（该文件有 ${String(writeCallCount)} 处写/删调用${asyncNote}，但未 import main/security/path-jail.js 的 assertSafePath）`
          + '——路径删除必须过路径监狱（LobsterAI CVE-2026-108156）',
        )
      }
    }

    if (PROXY_ENV_WRITE.test(clean) && !PROXY_GUARD_NAME.test(clean)) {
      violations.push(
        `未受控的代理覆写：${file.path} 触及代理环境变量但未经过 resolveProxyForUrl / parseChromiumProxyString`
        + '——外部配置不得覆盖代理',
      )
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    note: `扫描 ${String(files.length)} 个 IPC 边界源文件（内部 store 的固定路径写入与出站 SSRF 不在射程内）；`
      + `${String(writeCallSites)} 处写/删调用`,
  }
}
